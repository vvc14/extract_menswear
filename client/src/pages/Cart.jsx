import { useState, useEffect, useRef, useMemo } from "react";
import { useSelector, useDispatch } from "react-redux";
import { removeFromCart, updateQuantity, clearCart, updateCartStocks, MAX_QTY_PER_LINE } from "../redux/cartSlice";
import { showAlert } from "../redux/alertSlice";
import { useNavigate, Link, useLocation } from "react-router-dom";
import { initiateRazorpayPayment, preloadRazorpay, preconnectRazorpay } from "../services/razorpay";
import API, { apiErrorMessage } from "../services/api";
import { stockForSize } from "../utils/stock";
import { addressPrints, ADDRESS_LETTERS_MESSAGE } from "../utils/invoiceText";
import { 
    HiOutlineTrash, HiMinus, HiPlus,
    HiOutlineShieldCheck, HiOutlineArrowLeft, HiOutlineHome,
    HiOutlinePhone, HiOutlineUser, HiOutlinePlus,
    HiOutlinePencil, HiOutlineCash, HiOutlineCreditCard, HiOutlineTruck
} from "react-icons/hi";
import Receipt, { ReceiptHead, ReceiptLine, ReceiptRule } from "../components/brand/Receipt";
import Hanger from "../components/brand/Hanger";
import { motion, AnimatePresence } from "framer-motion";
import { useConfirm } from "../context/ConfirmContext";
import { suppressBackToTop } from "../components/BackToTop";
import usePageTitle from "../hooks/usePageTitle";
import useStorefrontSettings, { invalidateStorefrontSettings } from "../hooks/useStorefrontSettings";
import { estimateDeliveryForPin, readSavedPin, savePin } from "../utils/deliveryEstimate";
import { optimizeImageUrl, srcSetFor } from "../utils/imageSrcSet";
import { isLowBandwidth, isOffline, useNetworkStatus } from "../utils/network";

const GUEST_EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/;

export default function Cart() {
    usePageTitle("Your bag", { noindex: true });
    const { online } = useNetworkStatus();
    const offline = !online;
    const { cod } = useStorefrontSettings();
    const items = useSelector((s) => s.cart.items);
    const user = useSelector((s) => s.auth.user);
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const confirm = useConfirm();
    const location = useLocation();
    const [paymentMethod, setPaymentMethod] = useState("razorpay"); // "razorpay" | "cod"
    const [guestEmail, setGuestEmail] = useState("");
    const [guestAddress, setGuestAddress] = useState(() => ({
        name: "",
        phone: "",
        street: "",
        city: "",
        state: "",
        pincode: readSavedPin(),
        country: "India",
    }));
    const guestSectionRef = useRef(null);

    // Back from the bank (redirect-mode payment on phones) after a failed or cancelled payment
    useEffect(() => {
        const params = new URLSearchParams(location.search);
        if (params.get("payment") !== "failed") return;
        dispatch(showAlert({
            title: "Payment not completed",
            // Fixed text on purpose: anyone can craft this URL, so its "reason" must never be shown
            message: "The payment was not completed. Your cart is still here, so you can try again.",
        }));
        navigate("/cart", { replace: true });
    }, [location.search, dispatch, navigate]);

    const subtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const totalItems = items.reduce((sum, i) => sum + i.quantity, 0);
    const shipping = items.reduce((sum, i) => sum + (Number(i.shippingCost) || 0) * i.quantity, 0);

    // Warm up Razorpay DNS/TLS on every connection; preload full checkout JS only on fast networks
    useEffect(() => {
        if (items.length === 0 || isOffline()) return;
        preconnectRazorpay();
        if (!isLowBandwidth()) preloadRazorpay();
    }, [items.length]);

    const lineKeys = useMemo(
        () => [...new Set(items.map((i) => `${i._id}::${i.size || ""}`))].sort().join("|"),
        [items],
    );

    // Refresh price and per-size stock whenever the bag's set of product lines changes (including post-login hydration)
    useEffect(() => {
        if (!lineKeys || isOffline()) return;
        const controller = new AbortController();
        const lines = lineKeys.split("|").map((k) => {
            const sep = k.indexOf("::");
            return { id: k.slice(0, sep), size: k.slice(sep + 2) };
        });

        const syncStock = async () => {
            const ids = [...new Set(lines.map((l) => l.id))];
            const results = await Promise.all(ids.map(async (id) => {
                try {
                    const { data } = await API.get(`/products/${id}`, { signal: controller.signal });
                    return [id, data];
                } catch (err) {
                    if (controller.signal.aborted || err?.code === "ERR_CANCELED") return [id, undefined];
                    return [id, err.response?.status === 404 ? null : undefined];
                }
            }));
            if (controller.signal.aborted) return;
            const byId = new Map(results);
            const updates = lines.map(({ id, size }) => {
                const product = byId.get(id);
                if (product === null) return { id, size, deleted: true };
                if (!product) return null;
                return {
                    id,
                    size,
                    stock: stockForSize(product, size),
                    price: product.price,
                    shippingCost: product.shippingCost || 0,
                    name: product.name,
                    sizes: product.sizes || [],
                };
            }).filter(Boolean);
            if (updates.length > 0) dispatch(updateCartStocks(updates));
        };

        syncStock();
        return () => controller.abort();
    }, [lineKeys, dispatch]);

    // Check if any item has stock issues
    const hasStockIssues = items.some((item) => {
        const stock = Number.isFinite(item.stock) ? item.stock : 0;
        return stock === 0 || item.quantity > stock;
    });

    // "" | "creating" | "loading-gateway" | "verifying"
    const [checkoutStage, setCheckoutStage] = useState("");
    const placingOrder = Boolean(checkoutStage);
    const [checkoutError, setCheckoutError] = useState("");

    // Reset busy state if the user hits browser Back from a mobile redirect-mode bank page (bfcache restore)
    useEffect(() => {
        const onPageShow = (e) => {
            if (e.persisted) setCheckoutStage("");
        };
        window.addEventListener("pageshow", onPageShow);
        return () => window.removeEventListener("pageshow", onPageShow);
    }, []);

    const [addresses, setAddresses] = useState([]);
    const [selectedIdx, setSelectedIdx] = useState(null);
    const [profileError, setProfileError] = useState("");
    const [profileRetryTick, setProfileRetryTick] = useState(0);
    
    // Inline Add Address Form state
    const [showForm, setShowForm] = useState(false);
    const [savingAddress, setSavingAddress] = useState(false);

    useEffect(() => {
        if (!showForm) return;
        return suppressBackToTop();
    }, [showForm]);
    const [addressForm, setAddressForm] = useState({
        name: "",
        phone: "",
        street: "",
        city: "",
        state: "",
        pincode: "",
        country: "India",
    });

    // Coupon state
    const [couponInput, setCouponInput] = useState("");
    const [appliedCoupon, setAppliedCoupon] = useState(null);
    const [couponError, setCouponError] = useState("");
    const [couponSuccess, setCouponSuccess] = useState("");
    const [applyingCoupon, setApplyingCoupon] = useState(false);
    const [addDropdownOpen, setAddDropdownOpen] = useState(false);
    const [availableCoupons, setAvailableCoupons] = useState([]);
    const [showCoupons, setShowCoupons] = useState(false);
    const [editAddressIdx, setEditAddressIdx] = useState(null);
    const addMenuRef = useRef(null);

    const actualDiscount = appliedCoupon ? Math.min(appliedCoupon.discountAmount, subtotal) : 0;

    useEffect(() => {
        const controller = new AbortController();
        const fetchCoupons = async () => {
            try {
                const { data } = await API.get("/coupons", { signal: controller.signal });
                if (!controller.signal.aborted) setAvailableCoupons(data || []);
            } catch (err) {
                if (controller.signal.aborted || err?.code === "ERR_CANCELED") return;
                console.error("Failed to fetch available coupons:", err);
            }
        };
        fetchCoupons();
        return () => controller.abort();
    }, []);

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (addMenuRef.current && !addMenuRef.current.contains(event.target)) {
                setAddDropdownOpen(false);
            }
        };
        document.addEventListener("pointerdown", handleClickOutside);
        return () => document.removeEventListener("pointerdown", handleClickOutside);
    }, []);

    useEffect(() => {
        if (!user) {
            setAddresses([]);
            setSelectedIdx(null);
            setShowForm(false);
            setEditAddressIdx(null);
            setProfileError("");
            return;
        }
        const controller = new AbortController();
        const fetchProfile = async () => {
            setProfileError("");
            try {
                const { data } = await API.get("/auth/profile", { signal: controller.signal });
                if (controller.signal.aborted) return;
                const userAddresses = data.addresses || [];
                setAddresses(userAddresses);

                if (userAddresses.length > 0) {
                    const defaultIdx = userAddresses.findIndex(a => a.isDefault);
                    setSelectedIdx(defaultIdx !== -1 ? defaultIdx : 0);
                    setShowForm(false);
                } else {
                    setShowForm(true);
                }
            } catch (err) {
                if (controller.signal.aborted || err?.code === "ERR_CANCELED") return;
                console.error("Failed to load user profile for shipping addresses:", err);
                setProfileError(apiErrorMessage(err, "Couldn't load your saved addresses. Check your connection and try again."));
            }
        };
        fetchProfile();
        return () => controller.abort();
    }, [user, profileRetryTick]);

    // Auto-reload saved addresses when connection returns after an offline error
    useEffect(() => {
        if (!profileError || !user) return;
        const onOnline = () => setProfileRetryTick((t) => t + 1);
        window.addEventListener("online", onOnline);
        return () => window.removeEventListener("online", onOnline);
    }, [profileError, user]);

    const handleAddAddress = async (e) => {
        e.preventDefault();
        
        // Strict Validation
        if (!/^[6-9]\d{9}$/.test(addressForm.phone)) {
            dispatch(showAlert({ title: "Validation Error", message: "Phone number must be 10 digits and start with 6, 7, 8 or 9." }));
            return;
        }
        if (!/^[1-9]\d{5}$/.test(addressForm.pincode)) {
            dispatch(showAlert({ title: "Validation Error", message: "Pin code must be 6 digits and cannot start with 0." }));
            return;
        }
        if (!addressPrints(addressForm)) {
            dispatch(showAlert({ title: "Validation Error", message: ADDRESS_LETTERS_MESSAGE }));
            return;
        }

        setSavingAddress(true);
        try {
            let updatedAddresses = [...addresses];
            if (editAddressIdx !== null) {
                updatedAddresses[editAddressIdx] = { ...addressForm };
            } else {
                const isFirst = addresses.length === 0;
                const newAddress = { ...addressForm, isDefault: isFirst };
                updatedAddresses.push(newAddress);
            }

            const { data } = await API.put("/auth/profile", {
                addresses: updatedAddresses,
            });

            setAddresses(data.addresses || updatedAddresses);
            setSelectedIdx(editAddressIdx !== null ? editAddressIdx : updatedAddresses.length - 1);
            setShowForm(false);
            setEditAddressIdx(null);
            setAddressForm({
                name: "",
                phone: "",
                street: "",
                city: "",
                state: "",
                pincode: "",
                country: "India",
            });
        } catch (err) {
            console.error("Failed to save shipping address:", err);
            dispatch(showAlert({ title: "Error Saving Address", message: apiErrorMessage(err, "Failed to save address. Please try again.") }));
        } finally {
            setSavingAddress(false);
        }
    };

    const handleDeleteAddress = async (e, idx) => {
        e.stopPropagation();
        if (!(await confirm("Are you sure you want to delete this address?"))) return;
        
        const updatedAddresses = addresses.filter((_, i) => i !== idx);
        if (addresses[idx]?.isDefault && updatedAddresses.length > 0) {
            updatedAddresses[0] = { ...updatedAddresses[0], isDefault: true };
        }
        try {
            const { data } = await API.put("/auth/profile", { addresses: updatedAddresses });
            setAddresses(data.addresses || updatedAddresses);
            if (selectedIdx === idx) {
                setSelectedIdx(updatedAddresses.length > 0 ? 0 : null);
            } else if (selectedIdx > idx) {
                setSelectedIdx(selectedIdx - 1);
            }
        } catch (err) {
            console.error("Failed to delete address:", err);
            dispatch(showAlert({ title: "Delete Failed", message: apiErrorMessage(err, "Failed to delete address. Please try again.") }));
        }
    };

    const handleEditAddressClick = (e, idx) => {
        e.stopPropagation();
        setEditAddressIdx(idx);
        setAddressForm({ ...addresses[idx] });
        setShowForm(true);
    };

    const handleApplyCoupon = async (codeOverride) => {
        const code = codeOverride || couponInput;
        if (!code || !code.trim()) return;
        setApplyingCoupon(true);
        setCouponError("");
        setCouponSuccess("");
        const currentSubtotal = subtotal;
        try {
            const { data } = await API.post("/coupons/validate", { code, subtotal: currentSubtotal });
            lastCouponSubtotalRef.current = currentSubtotal;
            setAppliedCoupon(data);
            setCouponSuccess(`Coupon applied! You saved ₹${data.discountAmount.toLocaleString("en-IN")}`);
            setCouponInput("");
        } catch (err) {
            setCouponError(apiErrorMessage(err, "Invalid coupon code"));
            setAppliedCoupon(null);
        } finally {
            setApplyingCoupon(false);
        }
    };
    
    const handleRemoveCoupon = () => {
        setAppliedCoupon(null);
        setCouponSuccess("");
        setCouponError("");
    };

    // Silently re-validate an applied coupon when subtotal changes; only remove it if no longer eligible
    const couponCodeApplied = appliedCoupon?.code || "";
    const lastCouponSubtotalRef = useRef(null);
    useEffect(() => {
        if (!couponCodeApplied) {
            lastCouponSubtotalRef.current = null;
            return;
        }
        if (lastCouponSubtotalRef.current === null) {
            lastCouponSubtotalRef.current = subtotal;
            return;
        }
        if (lastCouponSubtotalRef.current === subtotal) return;
        lastCouponSubtotalRef.current = subtotal;
        if (subtotal <= 0) {
            setAppliedCoupon(null);
            setCouponSuccess("");
            return;
        }
        const controller = new AbortController();
        API.post("/coupons/validate", { code: couponCodeApplied, subtotal }, { signal: controller.signal })
            .then(({ data }) => {
                if (controller.signal.aborted) return;
                setAppliedCoupon(data);
                setCouponSuccess(`Coupon applied! You saved ₹${data.discountAmount.toLocaleString("en-IN")}`);
                setCouponError("");
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.code === "ERR_CANCELED") return;
                // Only clear the coupon if the server explicitly rejected eligibility (4xx); keep it on transient network/5xx blips
                const status = err?.response?.status;
                if (status && status >= 400 && status < 500) {
                    setAppliedCoupon(null);
                    setCouponSuccess("");
                    dispatch(showAlert({
                        title: "Coupon removed",
                        message: err.response?.data?.message || "Your bag no longer qualifies for this coupon.",
                    }));
                }
            });
        return () => controller.abort();
    }, [couponCodeApplied, subtotal, dispatch]);

    // Server-priced lines → cart updates (stock is unchanged)
    const refreshedLines = (lines) => (lines || []).map((line) => ({
        id: String(line.productId),
        size: line.size,
        price: line.price,
        shippingCost: line.shippingCost,
        stock: items.find((i) => i._id === String(line.productId) && (i.size || "") === line.size)?.stock,
    }));

    const handleCheckout = async () => {
        if (placingOrder) return;
        setCheckoutError("");
        if (isOffline()) {
            setCheckoutError("You're offline. Reconnect to complete your order.");
            return;
        }

        // Block checkout if any item has stock issues
        if (hasStockIssues) {
            dispatch(showAlert({ title: "Stock Issue", message: "Some items in your cart are out of stock or exceed available stock. Please update your cart before proceeding." }));
            return;
        }

        // Validate that all items requiring a size actually have a size selected
        const missingSizeItem = items.find((item) => item.sizes && item.sizes.length > 0 && !item.size);
        if (missingSizeItem) {
            dispatch(showAlert({
                title: "Size Selection Required",
                message: `Please select a size for "${missingSizeItem.name}" before proceeding to checkout.`
            }));
            return;
        }

        let selectedAddress = null;
        let normalizedGuestEmail = "";

        if (user) {
            if (selectedIdx === null || !addresses[selectedIdx]) {
                dispatch(showAlert({ title: "Address Required", message: "Please provide and select a delivery address before proceeding." }));
                setShowForm(true);
                return;
            }
            selectedAddress = addresses[selectedIdx];
        } else {
            normalizedGuestEmail = guestEmail.trim().toLowerCase();
            if (!GUEST_EMAIL_RE.test(normalizedGuestEmail)) {
                setCheckoutError("Enter a valid email address so we can send your invoice and tracking link.");
                guestSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                return;
            }
            const trimmedGuest = {
                name: guestAddress.name.trim(),
                phone: guestAddress.phone.trim(),
                street: guestAddress.street.trim(),
                city: guestAddress.city.trim(),
                state: guestAddress.state.trim(),
                pincode: guestAddress.pincode.trim(),
                country: guestAddress.country.trim() || "India",
            };
            if (!trimmedGuest.name || !trimmedGuest.street || !trimmedGuest.city || !trimmedGuest.state) {
                setCheckoutError("Please fill in your full name, street address, city, and state.");
                guestSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                return;
            }
            selectedAddress = trimmedGuest;
        }

        if (!/^[6-9]\d{9}$/.test(selectedAddress.phone)) {
            dispatch(showAlert({ title: "Invalid Phone Number", message: "Phone number must be 10 digits and start with 6, 7, 8 or 9." }));
            return;
        }
        if (!/^[1-9]\d{5}$/.test(selectedAddress.pincode)) {
            dispatch(showAlert({ title: "Invalid Pin Code", message: "Pin code must be 6 digits and cannot start with 0." }));
            return;
        }
        if (!addressPrints(selectedAddress)) {
            dispatch(showAlert({ title: "Check your address", message: ADDRESS_LETTERS_MESSAGE }));
            return;
        }
        savePin(selectedAddress.pincode);

        const baseTotal = subtotal - actualDiscount + shipping;
        const canUseCod = cod.enabled && (cod.maxOrderAmount === 0 || baseTotal <= cod.maxOrderAmount);
        const chosenMethod = paymentMethod === "cod" && canUseCod ? "cod" : "razorpay";
        const orderPayload = {
            shippingAddress: selectedAddress,
            couponCode: appliedCoupon ? appliedCoupon.code : undefined,
            items: items.map((i) => ({ productId: i._id, quantity: i.quantity, size: i.size || "" })),
            ...(!user ? { guestEmail: normalizedGuestEmail } : {}),
        };

        // Cash on Delivery path
        if (chosenMethod === "cod") {
            setCheckoutStage("creating");
            try {
                const placeCod = (expectedTotal) => API.post("/payment/cod/order", { ...orderPayload, expectedTotal }, { timeout: 45000 });
                const seenTotal = baseTotal + cod.fee;
                let response;
                try {
                    response = await placeCod(seenTotal);
                } catch (err) {
                    const changed = err.response?.data;
                    if (changed?.code !== "PRICE_CHANGED") throw err;
                    dispatch(updateCartStocks(refreshedLines(changed.items)));
                    invalidateStorefrontSettings({ cod: { ...cod, fee: changed.summary.codFee } });
                    const proceed = await confirm(
                        `Prices were updated. Your new total is ₹${changed.summary.total.toLocaleString("en-IN")} (was ₹${seenTotal.toLocaleString("en-IN")}). Place the order?`
                    );
                    if (!proceed) return;
                    response = await placeCod(changed.summary.total);
                }
                const { data } = response;
                if (data.guestToken && data.orderId) {
                    try { sessionStorage.setItem(`extractGuestOrder:${data.orderId}`, data.guestToken); } catch { /* ignore */ }
                }
                dispatch(clearCart());
                navigate("/payment-success", {
                    state: {
                        orderId: data.orderId,
                        invoiceNumber: data.invoiceNumber,
                        paymentMethod: "cod",
                        guestToken: data.guestToken || "",
                    },
                });
            } catch (err) {
                setCheckoutError(apiErrorMessage(err, "Could not place Cash on Delivery order. Please try again."));
            } finally {
                setCheckoutStage("");
            }
            return;
        }

        // Prepaid Razorpay path
        setCheckoutStage("creating");
        let razorpayOrderId = null;
        let guestToken = "";
        try {
            // The server prices everything from the database; we only send what was chosen
            const { data } = await API.post("/payment/razorpay/order", orderPayload, { timeout: 45000 });
            razorpayOrderId = data.orderId;
            guestToken = data.guestToken || "";
            if (guestToken && data.orderDbId) {
                try { sessionStorage.setItem(`extractGuestOrder:${data.orderDbId}`, guestToken); } catch { /* ignore */ }
            }

            // Prices may have changed since the items were added: confirm the real amount first
            if (data.summary && Math.round(data.summary.total) !== Math.round(baseTotal)) {
                const proceed = await confirm(
                    `Prices were updated since you added these items. Your new total is ₹${data.summary.total.toLocaleString("en-IN")} (was ₹${baseTotal.toLocaleString("en-IN")}). Continue to payment?`
                );
                if (!proceed) {
                    await API.post("/payment/razorpay/cancel", { razorpayOrderId, ...(guestToken ? { guestToken } : {}) }).catch(() => {});
                    dispatch(updateCartStocks(refreshedLines(data.items)));
                    setCheckoutStage("");
                    return;
                }
            }

            setCheckoutStage("loading-gateway");
            await initiateRazorpayPayment({
                orderId: data.orderId,
                amount: data.amount,
                currency: data.currency,
                prefill: {
                    name: user ? user.name : selectedAddress.name,
                    email: user ? user.email : normalizedGuestEmail,
                    contact: selectedAddress.phone,
                },
                onSuccess: async (response) => {
                    setCheckoutStage("verifying");
                    try {
                        // /payment/razorpay/verify is idempotent on the server: retry transient cellular/timeout blips
                        // so shoppers on 2G/3G get instant confirmation after paying instead of waiting for the webhook.
                        let verifyRes = null;
                        for (let attempt = 0; attempt < 3; attempt++) {
                            try {
                                verifyRes = await API.post("/payment/razorpay/verify", response, { timeout: 45000 });
                                break;
                            } catch (err) {
                                const status = err?.response?.status;
                                const isRetryable = !status || status >= 500;
                                if (!isRetryable || attempt === 2) throw err;
                                await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
                            }
                        }
                        if (guestToken && verifyRes.data.orderId) {
                            try { sessionStorage.setItem(`extractGuestOrder:${verifyRes.data.orderId}`, guestToken); } catch { /* ignore */ }
                        }
                        dispatch(clearCart());
                        navigate("/payment-success", {
                            state: {
                                orderId: verifyRes.data.orderId,
                                invoiceNumber: verifyRes.data.invoiceNumber,
                                paymentMethod: "razorpay",
                                guestToken,
                            },
                        });
                    } catch (err) {
                        if (err.response?.status === 409) {
                            dispatch(clearCart());
                            dispatch(showAlert({ title: "Order Cancelled", message: apiErrorMessage(err) }));
                        } else {
                            // The payment went through; the server also confirms it via the Razorpay webhook
                            dispatch(showAlert({
                                title: "Payment Received",
                                message: user
                                    ? "Your payment was received but we could not confirm it just now. It will appear in your orders within a few minutes. Please do not pay again."
                                    : "Your payment was received, and we're confirming it now. Your order confirmation and invoice number will arrive by email within a few minutes. Please do not pay again.",
                            }));
                        }
                        navigate("/orders");
                    } finally {
                        setCheckoutStage("");
                    }
                },
                onDismiss: () => {
                    API.post("/payment/razorpay/cancel", { razorpayOrderId, ...(guestToken ? { guestToken } : {}) }).catch(() => {});
                    setCheckoutStage("");
                },
                onFailure: (message) => setCheckoutError(message),
            });
        } catch (err) {
            if (razorpayOrderId) {
                API.post("/payment/razorpay/cancel", { razorpayOrderId, ...(guestToken ? { guestToken } : {}) }).catch(() => {});
            }
            setCheckoutError(apiErrorMessage(err, "Could not start checkout. Please try again."));
            setCheckoutStage("");
        }
    };

    const inputClass = "w-full bg-white dark:bg-slate-900 border border-control text-slate-900 dark:text-white text-[16px] sm:text-[15px] px-4 py-2.5 outline-none focus:border-primary dark:focus:border-sign transition-shadow";
    const labelClass = "block text-[14px] font-medium text-slate-700 dark:text-slate-300 mb-1.5";
    const hintClass = "text-[14px] text-slate-600 dark:text-slate-400 mt-1";
    const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`;
    const baseTotal = subtotal - actualDiscount + shipping;
    const codAvailable = cod.enabled && (cod.maxOrderAmount === 0 || baseTotal <= cod.maxOrderAmount);
    const effectivePaymentMethod = paymentMethod === "cod" && codAvailable ? "cod" : "razorpay";
    const codFee = effectivePaymentMethod === "cod" ? cod.fee : 0;
    const total = baseTotal + codFee;
    const activePincode = user ? addresses[selectedIdx]?.pincode : guestAddress.pincode;
    const activeEta = activePincode && /^[1-9]\d{5}$/.test(activePincode) ? estimateDeliveryForPin(activePincode) : null;

    if (items.length === 0) {
        return (
            <main id="main-content" className="bg-slate-50 dark:bg-[var(--page)] flex flex-col justify-center">
                <div className="page-wrap py-20 sm:py-28 flex flex-col items-center text-center">
                    {/* an empty rail: the bag is the customer's own rack */}
                    <div className="hang-rail w-full max-w-md text-slate-400 dark:text-slate-500" aria-hidden="true">
                        <div className="rail-rod" />
                        <Hanger className="hanger hang-settle" />
                        <Hanger className="hanger hang-settle [animation-delay:0.15s]" />
                        <Hanger className="hanger hang-settle [animation-delay:0.3s]" />
                    </div>
                    <h1 className="mt-10 display text-[40px] sm:text-[60px] text-slate-900 dark:text-white">Your bag is empty</h1>
                    <p className="mt-4 text-[17px] text-slate-600 dark:text-slate-400 max-w-md leading-relaxed">
                        Nothing on your hangers yet. Both racks are open.
                    </p>
                    <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
                        <Link to="/shirts" className="btn-buy">Shop shirts</Link>
                        <Link to="/trousers" className="btn-primary">Shop trousers</Link>
                    </div>
                </div>
            </main>
        );
    }

    return (
        <main id="main-content" className="page-wrap py-10 sm:py-14">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
                <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-4">
                    <button type="button" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/"))} className="flex items-center gap-1.5 min-h-[44px] text-[14px] font-bold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0">
                        <HiOutlineArrowLeft className="w-4 h-4" aria-hidden="true" /> Back
                    </button>
                    <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">|</span>
                    <ol className="flex items-center gap-2 text-[15px]">
                        <li><Link to="/" className="text-slate-600 dark:text-slate-400 hover:text-primary dark:hover:text-sign transition-colors tap">Home</Link></li>
                        <li className="text-slate-300 dark:text-slate-600" aria-hidden="true">/</li>
                        <li className="text-slate-900 dark:text-white font-semibold" aria-current="page">Your bag</li>
                    </ol>
                </nav>

                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-5 mb-10">
                    <div>
                        <h1 className="display text-[44px] sm:text-[68px] text-slate-900 dark:text-white">Your bag</h1>
                        <p className="text-[16px] text-slate-600 dark:text-slate-400 mt-2">
                            <span className="price-tag text-[15px] mr-2">{totalItems}</span>
                            piece{totalItems !== 1 ? "s" : ""} ready to bill
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <div className="relative" ref={addMenuRef}>
                            <button
                                type="button"
                                onClick={() => setAddDropdownOpen(!addDropdownOpen)}
                                onKeyDown={(e) => e.key === "Escape" && setAddDropdownOpen(false)}
                                className="flex items-center gap-2 min-h-[44px] px-4 border border-line text-slate-900 dark:text-white hover:bg-sign hover:text-ink text-[14px] font-medium transition-colors"
                                aria-expanded={addDropdownOpen}
                                aria-haspopup="true"
                            >
                                <HiOutlinePlus className="w-4 h-4" aria-hidden="true" /> Add more pieces
                            </button>
                            <AnimatePresence>
                                {addDropdownOpen && (
                                    <motion.div
                                        initial={{ opacity: 0, y: 8 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        exit={{ opacity: 0, y: 8 }}
                                        transition={{ duration: 0.15 }}
                                        className="absolute left-0 sm:left-auto sm:right-0 top-full mt-2 w-44 border border-line bg-white dark:bg-slate-900 shadow-lg z-50"
                                    >
                                        {[["/shirts", "Shirts rack"], ["/trousers", "Trousers rack"]].map(([to, label]) => (
                                            <Link key={to} to={to} onClick={() => setAddDropdownOpen(false)} className="flex items-center min-h-[44px] px-4 text-[14px] font-bold text-slate-900 dark:text-white hover:bg-sign hover:text-ink">
                                                {label}
                                            </Link>
                                        ))}
                                    </motion.div>
                                )}
                            </AnimatePresence>
                        </div>
                        <button
                            type="button"
                            onClick={async () => {
                                if (await confirm("Take every piece out of your bag?")) dispatch(clearCart());
                            }}
                            className="flex items-center gap-2 min-h-[44px] px-4 border border-hot text-hot dark:text-rose-400 dark:border-rose-400 hover:bg-hot hover:text-white dark:hover:text-white text-[14px] font-medium transition-colors"
                        >
                            <HiOutlineTrash className="w-4 h-4" aria-hidden="true" /> Empty bag
                        </button>
                    </div>
                </div>

                <div className="flex flex-col lg:flex-row gap-10 lg:gap-14">
                    <div className="flex-1 min-w-0 space-y-10">
                        {/* Pieces */}
                        <ul className="bg-white dark:bg-slate-900 divide-y divide-line" aria-label="Pieces in your bag">
                            {items.map((item) => (
                                <li key={`${item._id}-${item.size || ""}`} className="flex gap-3 sm:gap-5 p-3 sm:p-6">
                                    <Link to={`/product/${item._id}`} className="shrink-0" tabIndex={-1} aria-hidden="true">
                                        <img src={optimizeImageUrl(item.images?.[0] || item.imageUrl, 240)} srcSet={srcSetFor(item.images?.[0] || item.imageUrl)} sizes="110px" alt="" width="110" height="140" loading="lazy" decoding="async" className="w-[78px] h-[102px] sm:w-[110px] sm:h-[140px] object-cover object-center border border-line bg-slate-50" />
                                    </Link>

                                    <div className="flex-1 flex flex-col justify-between min-w-0 py-0.5">
                                        <div>
                                            <Link to={`/product/${item._id}`} className="text-[15px] sm:text-[17px] font-bold text-slate-900 dark:text-white hover:text-primary dark:hover:text-sign transition-colors line-clamp-2">
                                                {item.name}
                                            </Link>
                                            <p className="mt-1.5 flex flex-wrap gap-1.5 text-[14px]">
                                                {item.size && <span className="px-2 py-0.5 border border-line font-medium text-slate-900 dark:text-white">Size {item.size}</span>}
                                                {item.fabric && <span className="px-2 py-0.5 text-slate-600 dark:text-slate-400 font-semibold">{item.fabric}</span>}
                                                {item.style && <span className="px-2 py-0.5 text-slate-600 dark:text-slate-400 font-semibold">{item.style}</span>}
                                            </p>
                                            {item.stock !== undefined && item.stock === 0 ? (
                                                <p className="mt-2 w-fit text-[14px] font-medium uppercase bg-hot text-white px-2 py-1">Sold out: remove it to pay</p>
                                            ) : item.stock !== undefined && item.quantity > item.stock ? (
                                                <p className="mt-2 w-fit text-[14px] font-medium uppercase border border-hot text-hot dark:text-rose-400 dark:border-rose-400 px-2 py-0.5">Only {item.stock} left: lower the quantity</p>
                                            ) : item.stock !== undefined && item.stock <= 5 ? (
                                                <p className="mt-2 w-fit text-[14px] font-medium uppercase text-hot dark:text-rose-400">Only {item.stock} left</p>
                                            ) : null}
                                        </div>

                                        <div className="flex flex-wrap items-center justify-between mt-3 sm:mt-4 gap-3">
                                            <div className="flex items-center border border-line bg-white dark:bg-slate-900 h-11" role="group" aria-label={`Quantity of ${item.name}`}>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (item.quantity === 1) dispatch(removeFromCart({ id: item._id, size: item.size }));
                                                        else dispatch(updateQuantity({ id: item._id, size: item.size, quantity: item.quantity - 1 }));
                                                    }}
                                                    className="w-11 h-full flex items-center justify-center text-slate-900 dark:text-white hover:bg-sign hover:text-ink transition-colors"
                                                    aria-label={item.quantity === 1 ? "Remove from bag" : "Decrease quantity"}
                                                >
                                                    <HiMinus className="w-4 h-4" aria-hidden="true" />
                                                </button>
                                                <span className="min-w-[40px] h-full flex items-center justify-center text-[16px] font-medium tabular-nums text-slate-900 dark:text-white border-x border-line" aria-live="polite">
                                                    {item.quantity}
                                                </span>
                                                <button
                                                    type="button"
                                                    disabled={item.quantity >= Math.min(item.stock || 0, MAX_QTY_PER_LINE)}
                                                    onClick={() => dispatch(updateQuantity({ id: item._id, size: item.size, quantity: item.quantity + 1 }))}
                                                    className="w-11 h-full flex items-center justify-center text-slate-900 dark:text-white hover:bg-sign hover:text-ink transition-colors disabled:opacity-40 disabled:hover:bg-transparent"
                                                    aria-label="Increase quantity"
                                                >
                                                    <HiPlus className="w-4 h-4" aria-hidden="true" />
                                                </button>
                                            </div>

                                            <div className="flex items-center gap-2 ml-auto">
                                                <span className="price-tag text-[16px] sm:text-[19px]">{inr(item.price * item.quantity)}</span>
                                                <button
                                                    type="button"
                                                    onClick={() => dispatch(removeFromCart({ id: item._id, size: item.size }))}
                                                    className="w-11 h-11 flex items-center justify-center text-slate-600 dark:text-slate-400 hover:text-white hover:bg-hot transition-colors shrink-0"
                                                    aria-label={`Remove ${item.name} from bag`}
                                                >
                                                    <HiOutlineTrash className="w-5 h-5" aria-hidden="true" />
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </li>
                            ))}
                        </ul>

                        {/* Delivery address */}
                        {user ? (
                            <section aria-labelledby="address-heading" className="bg-white dark:bg-slate-900 p-5 sm:p-8">
                                <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                                    <h2 id="address-heading" className="flex items-center gap-2.5 text-[22px] font-medium text-slate-900 dark:text-white">
                                        <HiOutlineHome className="w-6 h-6 text-primary dark:text-sign" aria-hidden="true" />
                                        {editAddressIdx !== null ? "Edit address" : "Deliver to"}
                                    </h2>
                                    {!showForm && !profileError && (
                                        <button type="button" onClick={() => setShowForm(true)} className="flex items-center gap-1.5 min-h-[44px] px-3 border border-line text-[14px] font-medium text-slate-900 dark:text-white hover:bg-sign hover:text-ink">
                                            <HiOutlinePlus className="w-4 h-4" aria-hidden="true" /> New address
                                        </button>
                                    )}
                                </div>

                                {profileError && !showForm && (
                                    <div role="alert" className="mb-4 p-4 border border-line bg-slate-50 dark:bg-slate-800/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                        <p className="text-[14px] font-medium text-slate-700 dark:text-slate-300">{profileError}</p>
                                        <button
                                            type="button"
                                            onClick={() => setProfileRetryTick((t) => t + 1)}
                                            className="btn-primary shrink-0 text-[14px] px-4 py-2"
                                        >
                                            Try again
                                        </button>
                                    </div>
                                )}

                                <AnimatePresence mode="wait">
                                    {showForm ? (
                                        <motion.form
                                            initial={{ opacity: 0, height: 0 }}
                                            animate={{ opacity: 1, height: "auto" }}
                                            exit={{ opacity: 0, height: 0 }}
                                            onSubmit={handleAddAddress}
                                            className="space-y-4 overflow-hidden p-1"
                                        >
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                <div>
                                                    <label htmlFor="addr-name" className={labelClass}>Recipient name</label>
                                                    <input id="addr-name" type="text" autoComplete="name" value={addressForm.name} onChange={(e) => setAddressForm({ ...addressForm, name: e.target.value })} placeholder="Full name" required className={inputClass} />
                                                </div>
                                                <div>
                                                    <label htmlFor="addr-phone" className={labelClass}>Phone number</label>
                                                    <input id="addr-phone" type="tel" autoComplete="tel-national" inputMode="numeric" value={addressForm.phone} onChange={(e) => setAddressForm({ ...addressForm, phone: e.target.value })} placeholder="10-digit number" required className={inputClass} />
                                                    <p className={hintClass}>10 digits, starting with 6, 7, 8 or 9.</p>
                                                </div>
                                            </div>
                                            <div>
                                                <label htmlFor="addr-street" className={labelClass}>Street address</label>
                                                <input id="addr-street" type="text" autoComplete="street-address" value={addressForm.street} onChange={(e) => setAddressForm({ ...addressForm, street: e.target.value })} placeholder="Flat / house no., street, area" required className={inputClass} />
                                            </div>
                                            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-4 gap-4">
                                                <div>
                                                    <label htmlFor="addr-city" className={labelClass}>City</label>
                                                    <input id="addr-city" type="text" autoComplete="address-level2" value={addressForm.city} onChange={(e) => setAddressForm({ ...addressForm, city: e.target.value })} placeholder="City" required className={inputClass} />
                                                </div>
                                                <div>
                                                    <label htmlFor="addr-state" className={labelClass}>State</label>
                                                    <input id="addr-state" type="text" autoComplete="address-level1" value={addressForm.state} onChange={(e) => setAddressForm({ ...addressForm, state: e.target.value })} placeholder="State" required className={inputClass} />
                                                </div>
                                                <div>
                                                    <label htmlFor="addr-pin" className={labelClass}>Pin code</label>
                                                    <input id="addr-pin" type="text" autoComplete="postal-code" inputMode="numeric" value={addressForm.pincode} onChange={(e) => setAddressForm({ ...addressForm, pincode: e.target.value })} placeholder="6 digits" required className={inputClass} />
                                                </div>
                                                <div>
                                                    <label htmlFor="addr-country" className={labelClass}>Country</label>
                                                    <input id="addr-country" type="text" autoComplete="country-name" value={addressForm.country} onChange={(e) => setAddressForm({ ...addressForm, country: e.target.value })} placeholder="Country" required className={inputClass} />
                                                </div>
                                            </div>
                                            <div className="flex justify-end gap-3 pt-2">
                                                {addresses.length > 0 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => { setShowForm(false); setEditAddressIdx(null); setAddressForm({ name: "", phone: "", street: "", city: "", state: "", pincode: "", country: "India" }); }}
                                                        className="min-h-[44px] px-5 text-[14px] font-medium border border-line text-slate-700 dark:text-slate-300 dark:hover:border-sign"
                                                    >
                                                        Cancel
                                                    </button>
                                                )}
                                                <button type="submit" disabled={savingAddress} className="btn-primary text-[14px]">
                                                    {savingAddress ? "Saving..." : "Save address"}
                                                </button>
                                            </div>
                                        </motion.form>
                                    ) : (
                                        <fieldset className="space-y-3">
                                            <legend className="sr-only">Choose a delivery address</legend>
                                            {addresses.map((addr, idx) => {
                                                const picked = selectedIdx === idx;
                                                return (
                                                    <div key={idx} className={`relative border transition-colors ${picked ? "border-line dark:border-sign bg-sign/25 dark:bg-sign/10 " : "border-line   dark:hover:border-slate-400"}`}>
                                                        <label className="flex gap-3 sm:gap-4 p-4 sm:p-5 sm:pr-28 cursor-pointer break-words">
                                                            <input type="radio" name="delivery-address" checked={picked} onChange={() => setSelectedIdx(idx)} className="mt-1 w-5 h-5 shrink-0 accent-primary dark:accent-[#ffffff]" />
                                                            <span className="space-y-1 min-w-0">
                                                                <span className="flex items-center gap-2 flex-wrap">
                                                                    <span className="font-medium text-slate-900 dark:text-white text-[16px] break-words min-w-0">{addr.name}</span>
                                                                    {addr.isDefault && <span className="text-[14px] font-medium uppercase px-1.5 py-0.5 bg-ink text-sign">Default</span>}
                                                                </span>
                                                                <span className="block text-slate-700 dark:text-slate-300 text-[14px] leading-relaxed">
                                                                    {addr.street}<br />{addr.city}, {addr.state} {addr.pincode}<br />{addr.country}
                                                                </span>
                                                                <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 text-[14px] pt-1">
                                                                    <HiOutlinePhone className="w-4 h-4" aria-hidden="true" />{addr.phone}
                                                                </span>
                                                            </span>
                                                        </label>
                                                        <div className="flex items-center justify-end border-t border-line/60 px-2 py-1 sm:border-0 sm:p-0 sm:absolute sm:top-2 sm:right-2">
                                                            <button type="button" onClick={(e) => handleEditAddressClick(e, idx)} className="w-11 h-11 flex items-center justify-center text-slate-600 dark:text-slate-400 hover:text-ink hover:bg-sign" aria-label={`Edit address for ${addr.name}`}>
                                                                <HiOutlinePencil className="w-4 h-4" aria-hidden="true" />
                                                            </button>
                                                            <button type="button" onClick={(e) => handleDeleteAddress(e, idx)} className="w-11 h-11 flex items-center justify-center text-slate-600 dark:text-slate-400 hover:text-white hover:bg-hot" aria-label={`Delete address for ${addr.name}`}>
                                                                <HiOutlineTrash className="w-4 h-4" aria-hidden="true" />
                                                            </button>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </fieldset>
                                    )}
                                </AnimatePresence>
                            </section>
                        ) : (
                            <section ref={guestSectionRef} aria-labelledby="guest-checkout-heading" className="bg-white dark:bg-slate-900 border border-line p-5 sm:p-8 space-y-6">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-line">
                                    <div>
                                        <p className="text-[12px] font-bold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">No account needed</p>
                                        <h2 id="guest-checkout-heading" className="mt-1 flex items-center gap-2 text-[22px] font-medium text-slate-900 dark:text-white">
                                            <HiOutlineHome className="w-6 h-6 text-primary dark:text-sign" aria-hidden="true" />
                                            Guest delivery details
                                        </h2>
                                    </div>
                                    <Link to="/login?redirect=cart" className="inline-flex items-center gap-2 min-h-[44px] px-4 border border-line text-[14px] font-semibold text-slate-900 dark:text-white hover:bg-sign hover:text-ink transition-colors shrink-0 self-start sm:self-center">
                                        <HiOutlineUser className="w-4 h-4" aria-hidden="true" />
                                        Have an account? Sign in
                                    </Link>
                                </div>

                                <div className="space-y-4">
                                    <div>
                                        <label htmlFor="guest-email" className={labelClass}>Email for invoice &amp; tracking</label>
                                        <input
                                            id="guest-email"
                                            type="email"
                                            autoComplete="email"
                                            inputMode="email"
                                            value={guestEmail}
                                            onChange={(e) => { setGuestEmail(e.target.value); if (checkoutError) setCheckoutError(""); }}
                                            placeholder="you@example.com"
                                            required
                                            className={inputClass}
                                        />
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div>
                                            <label htmlFor="guest-name" className={labelClass}>Recipient name</label>
                                            <input id="guest-name" type="text" autoComplete="name" value={guestAddress.name} onChange={(e) => setGuestAddress({ ...guestAddress, name: e.target.value })} placeholder="Full name" required className={inputClass} />
                                        </div>
                                        <div>
                                            <label htmlFor="guest-phone" className={labelClass}>Phone number</label>
                                            <input id="guest-phone" type="tel" autoComplete="tel-national" inputMode="numeric" maxLength={10} value={guestAddress.phone} onChange={(e) => setGuestAddress({ ...guestAddress, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })} placeholder="10-digit mobile number" required className={inputClass} />
                                        </div>
                                    </div>

                                    <div>
                                        <label htmlFor="guest-street" className={labelClass}>Street address</label>
                                        <input id="guest-street" type="text" autoComplete="street-address" value={guestAddress.street} onChange={(e) => setGuestAddress({ ...guestAddress, street: e.target.value })} placeholder="Flat / house no., street, landmark" required className={inputClass} />
                                    </div>

                                    <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-3 gap-4">
                                        <div>
                                            <label htmlFor="guest-city" className={labelClass}>City</label>
                                            <input id="guest-city" type="text" autoComplete="address-level2" value={guestAddress.city} onChange={(e) => setGuestAddress({ ...guestAddress, city: e.target.value })} placeholder="City" required className={inputClass} />
                                        </div>
                                        <div>
                                            <label htmlFor="guest-state" className={labelClass}>State</label>
                                            <input id="guest-state" type="text" autoComplete="address-level1" value={guestAddress.state} onChange={(e) => setGuestAddress({ ...guestAddress, state: e.target.value })} placeholder="State" required className={inputClass} />
                                        </div>
                                        <div className="min-[380px]:col-span-2 sm:col-span-1">
                                            <label htmlFor="guest-pin" className={labelClass}>Pin code</label>
                                            <input id="guest-pin" type="text" autoComplete="postal-code" inputMode="numeric" maxLength={6} value={guestAddress.pincode} onChange={(e) => setGuestAddress({ ...guestAddress, pincode: e.target.value.replace(/\D/g, "").slice(0, 6) })} placeholder="6 digits" required className={inputClass} />
                                        </div>
                                    </div>
                                </div>
                            </section>
                        )}
                        {activeEta && (
                            <p className="flex items-center gap-2 text-[14px] font-medium text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/60 border border-line px-4 py-3">
                                <HiOutlineTruck className="w-4 h-4 text-primary dark:text-sign shrink-0" aria-hidden="true" />
                                <span>
                                    Estimated delivery to <strong>{activePincode}</strong> ({activeEta.zone}): <strong>{activeEta.rangeLabel}</strong> · {activeEta.dispatchNote}
                                </span>
                            </p>
                        )}
                    </div>

                    {/* The bill */}
                    <aside aria-labelledby="bill-heading" className="lg:w-[400px] shrink-0">
                        <div className="lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto filter-scroll">
                            <Receipt>
                                <ReceiptHead />
                                <h2 id="bill-heading" className="mt-3 text-center text-[14px] font-medium uppercase tracking-[0.2em] text-slate-600 dark:text-slate-300">Your bill</h2>
                                <ReceiptRule />
                                <dl className="flex flex-col gap-2.5">
                                    <ReceiptLine label={`${totalItems} piece${totalItems !== 1 ? "s" : ""}`} value={inr(subtotal)} />
                                    {appliedCoupon && <ReceiptLine label={`Coupon ${appliedCoupon.code}`} value={`- ${inr(actualDiscount)}`} tone="text-hot dark:text-rose-400" />}
                                    <ReceiptLine label="Delivery" value={shipping === 0 ? "Free" : inr(shipping)} tone={shipping === 0 ? "text-slate-900 dark:text-white" : ""} />
                                    {codFee > 0 && <ReceiptLine label="COD handling fee" value={inr(codFee)} />}
                                </dl>

                                {cod.enabled && (
                                    <>
                                        <ReceiptRule />
                                        <fieldset className="space-y-2">
                                            <legend className="text-[13px] font-semibold uppercase tracking-[0.12em] text-slate-600 dark:text-slate-300 mb-2">
                                                Payment method
                                            </legend>
                                            <label className={`flex items-start gap-3 p-3 border cursor-pointer transition-colors ${effectivePaymentMethod === "razorpay" ? "border-ink dark:border-sign bg-sign/20 dark:bg-sign/10" : "border-line"}`}>
                                                <input
                                                    type="radio"
                                                    name="payment-method"
                                                    value="razorpay"
                                                    checked={effectivePaymentMethod === "razorpay"}
                                                    onChange={() => setPaymentMethod("razorpay")}
                                                    className="mt-0.5 w-4 h-4 accent-primary dark:accent-[#ffffff]"
                                                />
                                                <span className="flex-1 min-w-0">
                                                    <span className="flex items-center justify-between gap-2 text-[14px] font-bold text-slate-900 dark:text-white">
                                                        <span className="inline-flex items-center gap-1.5">
                                                            <HiOutlineCreditCard className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                            Pay Online
                                                        </span>
                                                        <span className="text-[12px] font-semibold text-emerald-700 dark:text-emerald-400">No extra fee</span>
                                                    </span>
                                                    <span className="block text-[12px] text-slate-600 dark:text-slate-400 mt-0.5">UPI, debit/credit cards, net banking, wallets</span>
                                                </span>
                                            </label>
                                            <label className={`flex items-start gap-3 p-3 border transition-colors ${!codAvailable ? "border-line opacity-60 cursor-not-allowed" : effectivePaymentMethod === "cod" ? "border-ink dark:border-sign bg-sign/20 dark:bg-sign/10 cursor-pointer" : "border-line cursor-pointer"}`}>
                                                <input
                                                    type="radio"
                                                    name="payment-method"
                                                    value="cod"
                                                    disabled={!codAvailable}
                                                    checked={effectivePaymentMethod === "cod"}
                                                    onChange={() => setPaymentMethod("cod")}
                                                    className="mt-0.5 w-4 h-4 accent-primary dark:accent-[#ffffff]"
                                                />
                                                <span className="flex-1 min-w-0">
                                                    <span className="flex items-center justify-between gap-2 text-[14px] font-bold text-slate-900 dark:text-white">
                                                        <span className="inline-flex items-center gap-1.5">
                                                            <HiOutlineCash className="w-4 h-4 shrink-0" aria-hidden="true" />
                                                            Cash on Delivery
                                                        </span>
                                                        <span className="text-[12px] font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                                                            {cod.fee > 0 ? `+${inr(cod.fee)}` : "Free"}
                                                        </span>
                                                    </span>
                                                    <span className="block text-[12px] text-slate-600 dark:text-slate-400 mt-0.5">
                                                        {codAvailable
                                                            ? "Pay in cash or UPI at your doorstep"
                                                            : `Available for orders up to ${inr(cod.maxOrderAmount)}`}
                                                    </span>
                                                </span>
                                            </label>
                                        </fieldset>
                                    </>
                                )}

                                <ReceiptRule />
                                <div>
                                    <label htmlFor="coupon-code" className="block text-[14px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">Coupon code</label>
                                    <div className="flex flex-col min-[360px]:flex-row gap-2">
                                        <input
                                            id="coupon-code"
                                            type="text"
                                            placeholder="e.g. FESTIVE10"
                                            value={couponInput}
                                            onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                                            onKeyDown={(e) => { if (e.key === "Enter" && !appliedCoupon) { e.preventDefault(); handleApplyCoupon(); } }}
                                            disabled={appliedCoupon || applyingCoupon}
                                            className={`${inputClass} flex-1 min-w-0 uppercase tracking-[0.06em] font-bold disabled:opacity-60`}
                                        />
                                        {appliedCoupon ? (
                                            <button type="button" onClick={handleRemoveCoupon} className="min-h-[44px] px-4 font-medium border border-hot text-hot dark:text-rose-400 dark:border-rose-400 hover:bg-hot hover:text-white">Remove</button>
                                        ) : (
                                            <button type="button" onClick={() => handleApplyCoupon()} disabled={applyingCoupon || !couponInput.trim()} className="btn-primary px-5">
                                                {applyingCoupon ? "..." : "Apply"}
                                            </button>
                                        )}
                                    </div>
                                    {couponError && <p role="alert" className="text-hot dark:text-rose-400 text-[14px] font-bold mt-2">{couponError}</p>}
                                    {couponSuccess && <p role="status" className="text-emerald text-[14px] font-bold mt-2">{couponSuccess}</p>}

                                    {availableCoupons.length > 0 && (
                                        <div className="mt-3">
                                            <button type="button" onClick={() => setShowCoupons(!showCoupons)} aria-expanded={showCoupons} className="min-h-[44px] text-[14px] font-medium text-primary dark:text-sign underline underline-offset-4 hover:no-underline">
                                                {showCoupons ? "Hide coupons" : `See ${availableCoupons.length} coupon${availableCoupons.length !== 1 ? "s" : ""} for you`}
                                            </button>
                                            <AnimatePresence>
                                                {showCoupons && (
                                                    <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden mt-2 space-y-2">
                                                        {availableCoupons.map((c) => {
                                                            const isMinMet = subtotal >= c.minOrderValue;
                                                            return (
                                                                <li key={c._id} className={`p-3 border border-dashed text-[14px] flex items-center justify-between gap-3 ${isMinMet ? "border-line " : "border-line  opacity-70"}`}>
                                                                    <div className="min-w-0">
                                                                        <p className="flex items-center gap-2 flex-wrap">
                                                                            <span className="font-medium text-[14px] bg-sign text-ink px-1.5 py-0.5 border border-line tracking-[0.06em]">{c.code}</span>
                                                                            <span className="font-medium text-slate-900 dark:text-white">{c.discountType === "percentage" ? `${c.discountValue}% off` : `${inr(c.discountValue)} off`}</span>
                                                                        </p>
                                                                        <p className="text-[14px] text-slate-600 dark:text-slate-400 mt-1">On bills over {inr(c.minOrderValue)}{!isMinMet ? `: add ${inr(c.minOrderValue - subtotal)} more` : ""}</p>
                                                                    </div>
                                                                    {isMinMet && !appliedCoupon && (
                                                                        <button type="button" onClick={() => handleApplyCoupon(c.code)} className="min-h-[44px] px-3 font-medium text-primary dark:text-sign underline underline-offset-4 hover:no-underline shrink-0">Apply</button>
                                                                    )}
                                                                </li>
                                                            );
                                                        })}
                                                    </motion.ul>
                                                )}
                                            </AnimatePresence>
                                        </div>
                                    )}
                                </div>

                                <ReceiptRule />
                                <dl><ReceiptLine label={effectivePaymentMethod === "cod" ? "Payable on delivery" : "To pay"} value={inr(total)} strong /></dl>
                                <p className="mt-1 text-right text-[12px] text-slate-500 dark:text-slate-400">All prices inclusive of applicable GST</p>
                                {actualDiscount > 0 && <p className="mt-1 text-right text-[14px] font-medium text-hot dark:text-rose-400">You save {inr(actualDiscount)} with the coupon</p>}

                                <button
                                    type="button"
                                    onClick={handleCheckout}
                                    disabled={hasStockIssues || placingOrder || offline}
                                    className="btn-buy w-full mt-6 text-[17px] py-4"
                                >
                                    {offline
                                        ? "Reconnect to pay"
                                        : hasStockIssues
                                            ? "Fix the bag to pay"
                                            : checkoutStage === "creating"
                                                ? "Reserving your pieces..."
                                                : checkoutStage === "loading-gateway"
                                                    ? "Opening Razorpay..."
                                                    : checkoutStage === "verifying"
                                                        ? "Confirming your order..."
                                                        : effectivePaymentMethod === "cod"
                                                            ? `Place COD order · ${inr(total)}`
                                                            : `Pay ${inr(total)}`}
                                </button>
                                {checkoutStage === "verifying" && (
                                    <p role="status" aria-live="polite" className="mt-3 text-[13px] font-semibold text-slate-600 dark:text-slate-300 text-center">
                                        Confirming your payment — please don&apos;t close this page.
                                    </p>
                                )}
                                {checkoutError && <p role="alert" className="text-hot dark:text-rose-400 text-[14px] font-bold mt-3 text-center">{checkoutError}</p>}
                                {hasStockIssues && (
                                    <p className="mt-3 text-[14px] font-bold text-hot dark:text-rose-400 text-center">Some pieces are sold out or over the stock left. Remove or adjust them above.</p>
                                )}
                                <p className="mt-4 flex items-center justify-center gap-2 text-[14px] font-semibold text-slate-600 dark:text-slate-400">
                                    <HiOutlineShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                                    {effectivePaymentMethod === "cod"
                                        ? "Pay by cash or UPI when your order arrives"
                                        : "Paid through Razorpay: UPI, cards, wallets"}
                                </p>
                                <p className="mt-2.5 text-center text-[12px] leading-relaxed text-slate-500 dark:text-slate-400">
                                    By paying, you agree to our{" "}
                                    <Link to="/terms" className="underline underline-offset-4 hover:text-slate-900 dark:hover:text-white">Terms</Link>,{" "}
                                    <Link to="/privacy" className="underline underline-offset-4 hover:text-slate-900 dark:hover:text-white">Privacy Policy</Link>
                                    {" "}&amp;{" "}
                                    <Link to="/returns" className="underline underline-offset-4 hover:text-slate-900 dark:hover:text-white">Returns</Link>.
                                </p>
                            </Receipt>
                        </div>
                    </aside>
                </div>
            </motion.div>
        </main>
    );
}
