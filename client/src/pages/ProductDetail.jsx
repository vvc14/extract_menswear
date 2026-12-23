import { useState, useEffect, useMemo, useRef } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { addToCart, MAX_QTY_PER_LINE } from "../redux/cartSlice";
import { toggleWishlist } from "../redux/wishlistSlice";
import { showAlert } from "../redux/alertSlice";
import { useConfirm } from "../context/ConfirmContext";
import API, { apiErrorMessage } from "../services/api";
import { stockForSize } from "../utils/stock";
import { motion } from "framer-motion";
import HangTag from "../components/brand/HangTag";
import ImageViewer, { IMAGE_VIEWER_VARIANTS, Lightbox } from "../components/ImageViewer";
import { HiOutlineShoppingCart, HiStar, HiOutlineStar, HiOutlineTruck, HiOutlineRefresh, HiOutlineShieldCheck, HiOutlineHeart, HiHeart, HiOutlineArrowLeft, HiOutlineExclamation, HiOutlineChatAlt2, HiOutlinePhotograph, HiOutlineTrash, HiOutlineLocationMarker, HiOutlineBell, HiOutlineCheck } from "react-icons/hi";
import ProductCard from "../components/ProductCard";
import { swatchFor } from "../utils/colors";
import { fabricNoteFor, fabricCareFor } from "../utils/fabrics";
import { getRecentlyViewed, recordRecentlyViewed } from "../utils/recentlyViewed";
import { estimateDeliveryForPin, readSavedPin, savePin } from "../utils/deliveryEstimate";
import useStorefrontSettings from "../hooks/useStorefrontSettings";
import usePageTitle, { breadcrumbLd, resolveSiteUrl } from "../hooks/usePageTitle";
import { optimizeImageUrl, srcSetFor } from "../utils/imageSrcSet";
import { isLowBandwidth, isOffline } from "../utils/network";

const VIEWER_STORAGE_KEY = "extract-product-viewer";
const VALID_VIEWER_IDS = new Set(IMAGE_VIEWER_VARIANTS.map((v) => v.id));
const ALERT_EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/;
const FIT_LABELS = { small: "Runs small", true: "True to size", large: "Runs large" };

const isTouchPrimary = () =>
    typeof window !== "undefined" && Boolean(window.matchMedia?.("(hover: none)").matches);

const isMobileViewport = () =>
    typeof window !== "undefined" && window.innerWidth < 640;

function readStoredViewer() {
    const fallback = (isTouchPrimary() || isMobileViewport()) ? "carousel" : "lens";
    if (isMobileViewport()) return "carousel";
    try {
        const saved = sessionStorage.getItem(VIEWER_STORAGE_KEY);
        return saved && VALID_VIEWER_IDS.has(saved) ? saved : fallback;
    } catch {
        return fallback;
    }
}

export default function ProductDetail() {
    const { id } = useParams();
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const confirm = useConfirm();
    const { storeProfile, cod } = useStorefrontSettings();
    const user = useSelector((s) => s.auth.user);
    const wishlistItems = useSelector((s) => s.wishlist.items);
    const cartItems = useSelector((s) => s.cart.items);
    const [product, setProduct] = useState(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(null); // null | "not-found" | "network"
    const [reloadTick, setReloadTick] = useState(0);
    const [added, setAdded] = useState(false);
    const [qty, setQty] = useState(1);
    const [viewerMode, setViewerMode] = useState(readStoredViewer);
    const [selectedSize, setSelectedSize] = useState("");
    const [colorSiblings, setColorSiblings] = useState([]);
    const [pairProducts, setPairProducts] = useState([]);
    const [similarProducts, setSimilarProducts] = useState([]);
    const [recentlyViewed, setRecentlyViewed] = useState([]);
    const [reviewRating, setReviewRating] = useState(5);
    const [reviewFitRating, setReviewFitRating] = useState("");
    const [reviewComment, setReviewComment] = useState("");
    const [imageFile, setImageFile] = useState(null);
    const [imagePreview, setImagePreview] = useState("");
    const [lightboxImg, setLightboxImg] = useState("");
    const [submittingReview, setSubmittingReview] = useState(false);
    const [deletingReview, setDeletingReview] = useState(false);
    const [reviewSuccess, setReviewSuccess] = useState(false);
    const [showReviewForm, setShowReviewForm] = useState(false);
    // PIN-code delivery estimator
    const [pinInput, setPinInput] = useState(() => readSavedPin());
    const [checkedPin, setCheckedPin] = useState(() => readSavedPin());
    const [pinError, setPinError] = useState("");
    // Back-in-stock alert
    const [alertEmail, setAlertEmail] = useState(() => user?.email || "");
    const alertEmailTouchedRef = useRef(false);
    const [alertState, setAlertState] = useState({ status: "idle", message: "" });
    // Phones & tablets fixed buy bar visibility
    const [ctaVisible, setCtaVisible] = useState(true);
    const ctaRef = useRef(null);
    const addedTimerRef = useRef(null);
    const reviewTimerRef = useRef(null);
    const showReviews = true;
    const isWishlisted = wishlistItems.some((i) => i._id === product?._id);

    useEffect(() => {
        if (user?.email && !alertEmailTouchedRef.current) {
            setAlertEmail(user.email);
        }
    }, [user?.email]);

    useEffect(() => () => {
        if (addedTimerRef.current) clearTimeout(addedTimerRef.current);
        if (reviewTimerRef.current) clearTimeout(reviewTimerRef.current);
    }, []);

    // Phones and tablets: show the fixed buy bar only while the page's own buttons are off-screen
    const showBuyBar = !loading && !loadError && product?.stock > 0 && !ctaVisible && !showReviewForm;
    useEffect(() => {
        if (loading || !ctaRef.current || typeof IntersectionObserver === "undefined") return;
        const observer = new IntersectionObserver(([entry]) => setCtaVisible(entry.isIntersecting));
        observer.observe(ctaRef.current);
        return () => { observer.disconnect(); setCtaVisible(true); };
    }, [loading, product?._id]);
    // Lets the footer, back-to-top button, and alerts make room for the bar
    useEffect(() => {
        if (!showBuyBar) return;
        const root = document.documentElement;
        root.style.setProperty("--buy-bar", "calc(4.5rem + env(safe-area-inset-bottom))");
        return () => root.style.removeProperty("--buy-bar");
    }, [showBuyBar]);

    const selectViewerMode = (mode) => {
        setViewerMode(mode);
        try {
            sessionStorage.setItem(VIEWER_STORAGE_KEY, mode);
        } catch {
            // ignore storage errors in private browsing
        }
    };

    const mediaItems = useMemo(() => {
        if (!product) return [];
        const imgs = product.images && product.images.length > 0
            ? product.images
            : [product.imageUrl].filter(Boolean);
        const list = imgs.map((src, i) => ({
            type: "image",
            src,
            srcSet: srcSetFor(src),
            alt: `${product.name} - Photo ${i + 1}`,
        }));
        if (product.videoUrl) {
            list.push({
                type: "video",
                src: product.videoUrl,
                poster: imgs[0] || "",
                alt: `${product.name} - Product video`,
            });
        }
        return list;
    }, [product]);

    // Dynamic Product + Offer + MerchantReturnPolicy + AggregateRating + BreadcrumbList SEO
    const productSeo = useMemo(() => {
        if (!product) {
            return loadError === "not-found" ? { noindex: true } : {};
        }
        const categoryPath = product.category === "shirt" ? "/shirts" : "/trousers";
        const categoryLabel = product.category === "shirt" ? "Shirts" : "Trousers";
        const heroImg = (product.images?.length ? product.images[0] : product.imageUrl) || "";
        const canonicalPath = `/product/${product._id}`;
        const reviews = Array.isArray(product.reviews) ? product.reviews : [];
        const ratingAvg = reviews.length
            ? Number((reviews.reduce((s, r) => s + (Number(r.rating) || 0), 0) / reviews.length).toFixed(1))
            : null;
        const descParts = [
            product.name,
            [product.fabric, product.style, product.color].filter(Boolean).join(" "),
            `₹${Number(product.price || 0).toLocaleString("en-IN")}`,
            Number(product.shippingCost) > 0 ? `Shipping ₹${product.shippingCost}` : "Free delivery",
            "7-day returns · EXTRACT Premium Wear, Hyderabad.",
        ].filter(Boolean);
        const productLd = {
            "@context": "https://schema.org",
            "@type": "Product",
            name: product.name,
            image: (product.images?.length ? product.images : [product.imageUrl].filter(Boolean)).map((u) => resolveSiteUrl(u)),
            description: descParts.join(" — "),
            sku: product._id,
            category: `Men's ${categoryLabel}`,
            ...(product.color ? { color: product.color } : {}),
            ...(product.fabric ? { material: product.fabric } : {}),
            brand: { "@type": "Brand", name: product.brand || "EXTRACT Premium Wear" },
            offers: {
                "@type": "Offer",
                url: resolveSiteUrl(canonicalPath),
                priceCurrency: "INR",
                price: Number(product.price || 0),
                availability: product.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
                itemCondition: "https://schema.org/NewCondition",
                seller: { "@type": "Organization", name: "EXTRACT Premium Wear" },
                hasMerchantReturnPolicy: {
                    "@type": "MerchantReturnPolicy",
                    applicableCountry: "IN",
                    returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
                    merchantReturnDays: 7,
                    returnMethod: "https://schema.org/ReturnByMail",
                },
            },
            ...(ratingAvg !== null
                ? {
                    aggregateRating: {
                        "@type": "AggregateRating",
                        ratingValue: ratingAvg,
                        reviewCount: reviews.length,
                    },
                }
                : {}),
        };
        return {
            canonical: canonicalPath,
            description: descParts.join(" · "),
            ogType: "product",
            ogImage: heroImg,
            jsonLd: [
                breadcrumbLd([
                    { name: "Home", path: "/" },
                    { name: categoryLabel, path: categoryPath },
                    { name: product.name, path: canonicalPath },
                ]),
                productLd,
            ],
        };
    }, [product, loadError]);

    usePageTitle(product?.name || (loadError === "not-found" ? "Product not found" : undefined), productSeo);

    useEffect(() => {
        const controller = new AbortController();
        setLoading(true);
        setLoadError(null);
        setProduct(null);
        setCtaVisible(true);
        setAdded(false);
        setQty(1);
        setSelectedSize("");
        setColorSiblings([]);
        setPairProducts([]);
        setSimilarProducts([]);
        setRecentlyViewed(getRecentlyViewed(id).slice(0, 4));
        setShowReviewForm(false);
        setReviewComment("");
        setReviewRating(5);
        setReviewFitRating("");
        setAlertState({ status: "idle", message: "" });
        setImageFile(null);
        setImagePreview("");
        setLightboxImg("");

        const fetchProduct = async () => {
            try {
                const { data } = await API.get(`/products/${id}`, { signal: controller.signal });
                if (controller.signal.aborted) return;
                setProduct(data);
                if (data) {
                    recordRecentlyViewed(data);
                    setRecentlyViewed(getRecentlyViewed(data._id).slice(0, 4));
                    try {
                        const oppositeCategory = data.category === "shirt" ? "trouser" : "shirt";
                        const sameParams = new URLSearchParams({ category: data.category, limit: "24" });
                        const pairParams = new URLSearchParams({ category: oppositeCategory, inStock: "true", limit: "12" });
                        const [sameRes, pairRes] = await Promise.all([
                            API.get(`/products?${sameParams.toString()}`, { signal: controller.signal }),
                            API.get(`/products?${pairParams.toString()}`, { signal: controller.signal }).catch(() => ({ data: [] })),
                        ]);
                        if (controller.signal.aborted) return;
                        const list = Array.isArray(sameRes.data) ? sameRes.data : [];
                        const targetName = (data.name || "").trim().toLowerCase();
                        // Collect sibling color variants sharing the exact same garment name
                        const seenColors = new Set();
                        const siblings = [];
                        for (const item of [data, ...list]) {
                            if ((item.name || "").trim().toLowerCase() !== targetName) continue;
                            const cKey = (item.color || "").trim().toLowerCase();
                            if (!cKey || seenColors.has(cKey)) continue;
                            seenColors.add(cKey);
                            siblings.push(item);
                        }
                        setColorSiblings(siblings.length > 1 ? siblings : []);

                        const seenNames = new Set([data.name]);
                        const filtered = list.filter((p) => {
                            if (p._id === id || seenNames.has(p.name)) return false;
                            seenNames.add(p.name);
                            return true;
                        });
                        const inStock = filtered.filter((p) => p.stock > 0);
                        setSimilarProducts((inStock.length >= 4 ? inStock : filtered).slice(0, 4));

                        // "Pairs well with" from the complementary rack (prefer matching style, deduplicated by name)
                        const rawPairs = Array.isArray(pairRes.data) ? pairRes.data : [];
                        const pairSeen = new Set();
                        const dedupPairs = rawPairs.filter((p) => {
                            if (!p || p.stock <= 0 || pairSeen.has(p.name)) return false;
                            pairSeen.add(p.name);
                            return true;
                        });
                        const styleMatches = data.style
                            ? dedupPairs.filter((p) => (p.style || "").toLowerCase() === data.style.toLowerCase())
                            : [];
                        const others = dedupPairs.filter((p) => !styleMatches.includes(p));
                        setPairProducts([...styleMatches, ...others].slice(0, 4));
                    } catch {
                        if (!controller.signal.aborted) {
                            setColorSiblings([]);
                            setPairProducts([]);
                            setSimilarProducts([]);
                        }
                    }
                }
            } catch (err) {
                if (controller.signal.aborted || err?.code === "ERR_CANCELED") return;
                setProduct(null);
                setLoadError(err?.response?.status === 404 ? "not-found" : "network");
            } finally {
                if (!controller.signal.aborted) setLoading(false);
            }
        };
        fetchProduct();
        return () => controller.abort();
    }, [id, reloadTick]);

    // Auto-retry product fetch if the user opened this page offline and reconnects
    useEffect(() => {
        if (loadError !== "network") return;
        const onOnline = () => setReloadTick((t) => t + 1);
        window.addEventListener("online", onOnline);
        return () => window.removeEventListener("online", onOnline);
    }, [loadError]);

    // Refresh stock periodically so shoppers see sell-outs without reloading (paused offline / low-bandwidth / hidden)
    useEffect(() => {
        if (!id) return;
        let controller = null;
        const interval = setInterval(async () => {
            if (document.hidden || isOffline() || isLowBandwidth()) return;
            controller?.abort();
            controller = new AbortController();
            try {
                const { data } = await API.get(`/products/${id}`, { signal: controller.signal });
                if (controller.signal.aborted) return;
                setProduct((prev) => {
                    if (!prev || prev._id !== data._id) return prev;
                    const same = prev.stock === data.stock && prev.price === data.price
                        && JSON.stringify(prev.sizeStock || []) === JSON.stringify(data.sizeStock || []);
                    return same ? prev : { ...prev, stock: data.stock, sizeStock: data.sizeStock, price: data.price };
                });
            } catch {
                // ignore transient polling errors
            }
        }, 15000);

        return () => {
            clearInterval(interval);
            controller?.abort();
        };
    }, [id]);

    // Units of the selected size the shopper can still add (stock minus what is already in the cart)
    const addableFor = (size) => {
        if (!product) return 0;
        const available = Math.min(stockForSize(product, size), MAX_QTY_PER_LINE);
        const inCart = cartItems.find((i) => i._id === product._id && (i.size || "") === (size || ""))?.quantity || 0;
        return Math.max(0, available - inCart);
    };

    const tryAdd = () => {
        if (!product || product.stock <= 0) return false;
        const sized = product.sizes?.length > 0;
        if (sized && !selectedSize) {
            dispatch(showAlert({ title: "Select Size", message: "Please select a size first" }));
            return false;
        }
        const size = sized ? selectedSize : "";
        const addable = addableFor(size);
        if (addable <= 0) {
            dispatch(showAlert({
                title: "Not Available",
                message: stockForSize(product, size) > 0
                    ? "You already have all available units of this item in your cart."
                    : "This size is out of stock.",
            }));
            return false;
        }
        const quantity = Math.min(qty, addable);
        dispatch(addToCart({ ...product, size, qtyToAdd: quantity, stock: stockForSize(product, size) }));
        setQty(1);
        return true;
    };

    const handleAdd = () => {
        if (!tryAdd()) return;
        setAdded(true);
        if (addedTimerRef.current) clearTimeout(addedTimerRef.current);
        addedTimerRef.current = setTimeout(() => setAdded(false), 2000);
    };

    const handleBuyNow = () => {
        if (tryAdd()) navigate("/cart");
    };

    const myReview = user ? product?.reviews?.find((r) => String(r.userId) === String(user.id || user._id)) : null;

    const handleDeleteReview = async () => {
        if (deletingReview) return;
        if (!(await confirm("Delete your review? This cannot be undone."))) return;
        setDeletingReview(true);
        try {
            const { data } = await API.delete(`/products/${id}/reviews`);
            setProduct(data);
        } catch (err) {
            dispatch(showAlert({ title: "Could not delete review", message: apiErrorMessage(err) }));
        } finally {
            setDeletingReview(false);
        }
    };

    const handleReviewSubmit = async (e) => {
        e.preventDefault();
        if (!user) {
            navigate(`/login?redirect=/product/${id}`);
            return;
        }
        if (!reviewComment.trim()) return;
        setSubmittingReview(true);
        try {
            const formData = new FormData();
            formData.append("rating", reviewRating);
            formData.append("comment", reviewComment);
            if (reviewFitRating) {
                formData.append("fitRating", reviewFitRating);
            }
            if (imageFile) {
                formData.append("image", imageFile);
            }

            const { data } = await API.post(`/products/${id}/reviews`, formData, {
                timeout: 45000,
                headers: {
                    "Content-Type": "multipart/form-data"
                }
            });
            setProduct(data);
            setReviewComment("");
            setReviewFitRating("");
            setImageFile(null);
            setImagePreview("");
            setReviewRating(5);
            setReviewSuccess(true);
            if (reviewTimerRef.current) clearTimeout(reviewTimerRef.current);
            reviewTimerRef.current = setTimeout(() => setReviewSuccess(false), 3000);
        } catch (err) {
            dispatch(showAlert({ title: "Could not submit review", message: apiErrorMessage(err, "Failed to submit your review. Please try again.") }));
        } finally {
            setSubmittingReview(false);
        }
    };

    const handleImageChange = (e) => {
        const file = e.target.files[0];
        if (file) {
            setImageFile(file);
            const reader = new FileReader();
            reader.onloadend = () => {
                setImagePreview(reader.result);
            };
            reader.readAsDataURL(file);
        }
    };

    const removeSelectedImage = () => {
        setImageFile(null);
        setImagePreview("");
    };

    const handleCheckPincode = (e) => {
        e.preventDefault();
        const cleaned = pinInput.replace(/\D/g, "").slice(0, 6);
        setPinInput(cleaned);
        if (!/^[1-9]\d{5}$/.test(cleaned)) {
            setPinError("Enter a valid 6-digit Indian PIN code.");
            setCheckedPin("");
            return;
        }
        setPinError("");
        setCheckedPin(cleaned);
        savePin(cleaned);
    };

    const handleStockAlert = async (e) => {
        e.preventDefault();
        const email = alertEmail.trim().toLowerCase();
        if (!ALERT_EMAIL_RE.test(email)) {
            setAlertState({ status: "error", message: "Enter a valid email address." });
            return;
        }
        setAlertState({ status: "submitting", message: "" });
        try {
            const { data } = await API.post(`/products/${product._id}/stock-alert`, {
                email,
                size: isSized ? selectedSize : "",
            });
            setAlertState({ status: "done", message: data?.message || "We'll email you as soon as this piece is restocked." });
        } catch (err) {
            setAlertState({ status: "error", message: apiErrorMessage(err, "Could not save alert right now.") });
        }
    };

    const deliveryEstimate = useMemo(() => (checkedPin ? estimateDeliveryForPin(checkedPin) : null), [checkedPin]);

    const fitSummary = useMemo(() => {
        const list = (product?.reviews || []).filter((r) => ["small", "true", "large"].includes(r.fitRating));
        if (list.length === 0) return null;
        const counts = { small: 0, true: 0, large: 0 };
        for (const r of list) counts[r.fitRating] += 1;
        const total = list.length;
        const winner = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
        return {
            total,
            counts,
            pct: {
                small: Math.round((counts.small / total) * 100),
                true: Math.round((counts.true / total) * 100),
                large: Math.round((counts.large / total) * 100),
            },
            winner,
            winnerLabel: FIT_LABELS[winner],
        };
    }, [product?.reviews]);

    const originalPrice = product?.originalPrice || 0;
    const discount = product?.discount || 0;
    // Ratings shown on this page come only from reviews left on this site
    const reviewCount = product?.reviews?.length || 0;
    const reviewAvg = reviewCount ? product.reviews.reduce((s, r) => s + (Number(r.rating) || 0), 0) / reviewCount : null;
    const isSized = Boolean(product?.sizes?.length);
    const selectedStock = product ? (isSized ? (selectedSize ? stockForSize(product, selectedSize) : null) : stockForSize(product, "")) : null;
    const maxQty = Math.max(1, product ? addableFor(isSized ? selectedSize : "") : 1);
    const cannotBuy = !product || product.stock <= 0 || (isSized && selectedSize && selectedStock <= 0);
    const codEligibleForPiece = cod.enabled && (cod.maxOrderAmount === 0 || (product?.price || 0) <= cod.maxOrderAmount);

    // Clamp qty cleanly whenever live stock drops or items are added to bag
    useEffect(() => {
        setQty((q) => Math.min(q, maxQty));
    }, [maxQty]);

    if (loading) {
        return (
            <main id="main-content" className="page-wrap pt-6 pb-16">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-14 animate-pulse">
                    <div className="mx-auto w-full max-w-[540px] h-[clamp(300px,50svh,460px)] bg-slate-100 dark:bg-slate-800 rounded-[24px]" />
                    <div className="space-y-5 py-4">
                        <div className="h-4 bg-slate-100 dark:bg-slate-700 rounded-full w-1/4" />
                        <div className="h-8 bg-slate-100 dark:bg-slate-700 rounded-full w-3/4" />
                        <div className="h-4 bg-slate-100 dark:bg-slate-700 rounded-full w-1/2" />
                        <div className="h-6 bg-slate-100 dark:bg-slate-700 rounded-full w-1/3" />
                        <div className="h-14 bg-slate-100 dark:bg-slate-700 rounded-[14px] w-full mt-8" />
                    </div>
                </div>
            </main>
        );
    }

    if (!product) {
        return (
            <main id="main-content" className="page-wrap py-28 text-center">
                <h1 className="display text-[32px] text-slate-900 dark:text-white mb-3">
                    {loadError === "network" ? "Could not load this piece" : "Product not found"}
                </h1>
                <p className="text-[15px] text-slate-600 dark:text-slate-400 mb-6">
                    {loadError === "network"
                        ? "We couldn't reach the store just now. Check your connection and try again."
                        : "This piece may have been removed or moved off the rack."}
                </p>
                <div className="flex items-center justify-center gap-4">
                    {loadError === "network" && (
                        <button type="button" onClick={() => setReloadTick((t) => t + 1)} className="btn-primary">
                            Try again
                        </button>
                    )}
                    <Link to="/" className="text-primary dark:text-gold font-bold hover:underline">Back to Home</Link>
                </div>
            </main>
        );
    }

    return (
        <main id="main-content">
            {/* Breadcrumb bar */}
            <div className="bg-slate-50 dark:bg-night border-b border-line">
                <div className="page-wrap py-[5px]">
                    <nav aria-label="Breadcrumb" className="flex items-center gap-3 sm:gap-4 min-w-0">
                        <button type="button" onClick={() => navigate(-1)} className="flex items-center min-h-[44px] gap-1.5 text-[14px] font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0">
                            <HiOutlineArrowLeft className="w-4 h-4" /> Back
                        </button>
                        <span className="text-slate-400 dark:text-slate-500">|</span>
                        <ol className="flex items-center gap-2 text-[14px] sm:text-[15px] min-w-0">
                            <li className="hidden sm:block shrink-0"><Link to="/" className="tap text-slate-400 hover:text-primary dark:hover:text-gold transition-colors">Home</Link></li>
                            <li className="hidden sm:block shrink-0 text-slate-400 dark:text-slate-500">/</li>
                            <li className="shrink-0"><Link to={product.category === "shirt" ? "/shirts" : "/trousers"} className="text-slate-400 hover:text-primary dark:hover:text-gold transition-colors capitalize tap">{product.category}s</Link></li>
                            <li className="shrink-0 text-slate-400 dark:text-slate-500">/</li>
                            <li className="text-slate-900 dark:text-white font-semibold truncate min-w-0">{product.name}</li>
                        </ol>
                    </nav>
                </div>
            </div>

            <div className="page-wrap pt-4 sm:pt-6 pb-24 lg:pb-20">
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.3 }}
                    className="grid grid-cols-1 md:grid-cols-12 gap-6 md:gap-8 lg:gap-10 xl:gap-14 items-start"
                >
                    {/* Image Viewer */}
                    <div className="md:col-span-6 mx-auto w-full max-w-[540px] md:sticky md:top-24 md:self-start">
                        <ImageViewer
                            key={product._id}
                            variant={viewerMode}
                            images={mediaItems}
                            zoomLevel={2.5}
                            lensShape="circle"
                            enableLightbox
                            badges={
                                discount > 0 || (product.stock <= 5 && product.stock > 0) ? (
                                    <>
                                        {discount > 0 && (
                                            <span className="stamp text-[13px] rounded-full !px-3 !py-1">{discount}% off</span>
                                        )}
                                        {product.stock <= 5 && product.stock > 0 && (
                                            <span className="self-start rounded-full bg-[#ffffff]/95 dark:bg-[#302e2a]/95 text-[#9c2a21] dark:text-[#f08a82] border border-[#9c2a21]/40 text-[12px] font-medium uppercase tracking-[0.06em] px-3 py-1 backdrop-blur-sm">
                                                Only {product.stock} left
                                            </span>
                                        )}
                                    </>
                                ) : null
                            }
                        />

                        {/* Viewer style switcher: shown on tablet/desktop; hidden on small phones to keep price & Add to bag higher */}
                        <div className="mt-3 hidden sm:flex flex-col gap-1.5">
                            <div
                                role="group"
                                aria-label="Image viewer style"
                                className="flex flex-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden items-center gap-1 rounded-[18px] bg-[#f2efe8] dark:bg-[#292724] p-1 border border-[#e6e1d7] dark:border-[#413e39]"
                            >
                                {IMAGE_VIEWER_VARIANTS.map((v) => {
                                    const selected = viewerMode === v.id;
                                    return (
                                        <button
                                            key={v.id}
                                            type="button"
                                            onClick={() => selectViewerMode(v.id)}
                                            aria-label={`View mode: ${v.label}`}
                                            aria-pressed={selected}
                                            className={`flex-1 shrink-0 min-h-[42px] sm:min-h-[38px] px-3 py-1.5 rounded-full text-[12px] font-medium tracking-[0.02em] transition-all cursor-pointer whitespace-nowrap ${
                                                selected
                                                    ? "bg-[#1c1a17] text-[#f7f5f0] dark:bg-[#dcd6cc] dark:text-[#22211f] shadow-[0_2px_8px_rgba(28,26,23,0.16)]"
                                                    : "text-[#45413b] dark:text-[#beb8ae] hover:text-[#1c1a17] dark:hover:text-[#e0dbd2] hover:bg-[#ffffff]/70 dark:hover:bg-[#35332f]"
                                            }`}
                                        >
                                            {v.label}
                                        </button>
                                    );
                                })}
                            </div>
                            <p className="text-[12px] text-[#4d4943] dark:text-[#b8b2a8] px-1">
                                {(() => {
                                    const activeVariant = IMAGE_VIEWER_VARIANTS.find((v) => v.id === viewerMode);
                                    return isTouchPrimary()
                                        ? (activeVariant?.touchHint || activeVariant?.hint)
                                        : activeVariant?.hint;
                                })()}
                            </p>
                        </div>
                    </div>

                    {/* Details */}
                    <div className="md:col-span-6 py-1">
                        {/* Badges */}
                        <div className="flex flex-wrap items-center gap-2 mb-2.5">
                            {product.brand && (
                                <span className="text-[13px] font-bold uppercase tracking-[0.08em] text-white bg-ink dark:bg-[#ece8e1] dark:text-ink border border-line px-2.5 py-1">{product.brand}</span>
                            )}
                            {product.fabric && (
                                <span className="text-[13px] font-medium uppercase text-ink bg-sign border border-line px-2.5 py-1">{product.fabric}</span>
                            )}
                            {product.fit && (
                                <span className="text-[13px] font-medium uppercase text-slate-700 dark:text-slate-200 border border-line px-2.5 py-1">{product.fit}</span>
                            )}
                            {product.style && (
                                <span className="text-[13px] font-medium uppercase text-slate-700 dark:text-slate-200 border border-line px-2.5 py-1">{product.style}</span>
                            )}
                            {product.color && (
                                <span className="inline-flex items-center gap-2 text-[13px] font-medium uppercase text-slate-700 dark:text-slate-200 border border-line px-2.5 py-1">
                                    {swatchFor(product.color) && <span className="w-3.5 h-3.5 border border-line" style={{ background: swatchFor(product.color) }} aria-hidden="true" />}
                                    {product.color}
                                </span>
                            )}
                            <span className="text-[13px] font-medium uppercase text-slate-700 dark:text-slate-200 border border-line px-2.5 py-1">{product.category}</span>
                        </div>

                        {/* Name */}
                        <h1 className="text-[24px] sm:text-[30px] lg:text-[34px] font-medium text-slate-900 dark:text-white leading-tight mb-2.5">
                            {product.name}
                        </h1>

                        {/* Ratings: only shown when there are reviews on this site to back them up */}
                        {reviewAvg !== null ? (
                            <button
                                type="button"
                                onClick={() => document.getElementById("reviews-section")?.scrollIntoView({ behavior: "smooth" })}
                                className="flex items-center gap-3 mb-4 min-h-[44px] group"
                                aria-label={`Rated ${reviewAvg.toFixed(1)} out of 5 from ${reviewCount} reviews. Go to reviews`}
                            >
                                <span className="flex items-center gap-1 bg-primary text-white dark:bg-sign dark:text-ink border border-line text-[15px] font-medium px-3 min-h-[36px]">
                                    {reviewAvg.toFixed(1)} <HiStar className="w-3.5 h-3.5" aria-hidden="true" />
                                </span>
                                <span className="flex gap-0.5" aria-hidden="true">
                                    {[...Array(5)].map((_, i) => (
                                        <HiStar key={i} className={`w-4 h-4 ${i < Math.round(reviewAvg) ? "text-primary dark:text-sign" : "text-slate-300 dark:text-slate-600"}`} />
                                    ))}
                                </span>
                                <span className="text-[15px] font-semibold text-slate-600 dark:text-slate-400 group-hover:underline underline-offset-4">
                                    {reviewCount} review{reviewCount !== 1 ? "s" : ""}
                                </span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => document.getElementById("reviews-section")?.scrollIntoView({ behavior: "smooth" })}
                                className="mb-4 min-h-[44px] text-[15px] font-semibold text-slate-600 dark:text-slate-400 underline underline-offset-4 hover:text-primary dark:hover:text-sign"
                            >
                                No reviews yet. Bought it? Be the first.
                            </button>
                        )}

                        {/* Price */}
                        <div className="mb-5">
                            <div className="flex flex-wrap items-center gap-3 mb-2">
                                <span className="price-tag text-[32px] sm:text-[40px]">₹{product.price.toLocaleString("en-IN")}</span>
                                {originalPrice > product.price && (
                                    <span className="text-[20px] text-slate-500 dark:text-slate-400 line-through">₹{originalPrice.toLocaleString("en-IN")}</span>
                                )}
                                {discount > 0 && (
                                    <span className="stamp text-[15px]">{discount}% off</span>
                                )}
                            </div>
                            <p className="text-[15px] text-slate-600 dark:text-slate-400">
                                Inclusive of all taxes
                                {originalPrice > product.price && (
                                    <> · <strong className="font-medium text-hot dark:text-rose-400">You save ₹{(originalPrice - product.price).toLocaleString("en-IN")}</strong></>
                                )}
                            </p>
                        </div>

                        {/* Color Variant Switcher (when this garment is stocked in multiple shades) */}
                        {colorSiblings.length > 1 && (
                            <div className="mb-5">
                                <p className="text-[14px] font-medium text-slate-700 dark:text-slate-300 mb-2.5">
                                    Colour: <span className="font-semibold text-slate-900 dark:text-white">{product.color}</span>
                                </p>
                                <div className="flex flex-wrap items-center gap-2.5">
                                    {colorSiblings.map((variant) => {
                                        const isCurrent = variant._id === product._id;
                                        const hex = swatchFor(variant.color);
                                        return (
                                            <Link
                                                key={variant._id}
                                                to={`/product/${variant._id}`}
                                                aria-current={isCurrent ? "page" : undefined}
                                                className={`inline-flex items-center gap-2 min-h-[42px] px-3 border text-[13px] font-medium transition-colors ${
                                                    isCurrent
                                                        ? "border-primary dark:border-sign bg-primary/5 dark:bg-sign/10 text-slate-900 dark:text-white ring-1 ring-primary dark:ring-sign"
                                                        : "border-line bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-500"
                                                }`}
                                            >
                                                <span
                                                    className="size-4 rounded-full border border-black/15 dark:border-white/25 shrink-0"
                                                    style={{ backgroundColor: hex || "#b8b2a6" }}
                                                    aria-hidden="true"
                                                />
                                                <span>{variant.color}</span>
                                            </Link>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Stock */}
                        {product.stock <= 0 ? (
                            <p className="text-[15px] font-bold text-hot dark:text-rose-400 mb-4">Out of Stock</p>
                        ) : selectedStock === null ? (
                            <p className="text-[15px] font-bold text-emerald mb-4 flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full bg-emerald inline-block" aria-hidden="true"></span>
                                In stock: pick a size to see how many
                            </p>
                        ) : selectedStock > 0 ? (
                            <p className="text-[15px] font-bold text-emerald mb-4 flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full bg-emerald inline-block" aria-hidden="true"></span>
                                In stock: {selectedStock} left{isSized ? ` in size ${selectedSize}` : ""}
                            </p>
                        ) : (
                            <p className="text-[15px] font-bold text-hot dark:text-rose-400 mb-4">Size {selectedSize} is out of stock</p>
                        )}

                        {/* Size Selection */}
                        {product.sizes && product.sizes.length > 0 && (
                            <div className="mb-5 scroll-mt-24">
                                <div className="flex items-center justify-between gap-2 mb-2">
                                    <div className="flex items-center gap-2.5 flex-wrap">
                                        <p className="text-[15px] font-medium text-slate-900 dark:text-white">Pick a size</p>
                                        {fitSummary && (
                                            <span className="text-[12px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-line">
                                                Buyers say: {fitSummary.winnerLabel}
                                            </span>
                                        )}
                                    </div>
                                    <Link
                                        to="/size-guide"
                                        state={{ tab: product.category === "trouser" ? "trousers" : "shirts" }}
                                        className="min-h-[44px] inline-flex items-center text-[14px] font-bold text-primary dark:text-sign underline underline-offset-4 shrink-0"
                                    >
                                        Size guide
                                    </Link>
                                </div>
                                {product.modelInfo && (
                                    <p className="mb-2.5 text-[13px] font-medium text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/70 border border-line px-3 py-2">
                                        {product.modelInfo}
                                    </p>
                                )}
                                <div className="flex flex-wrap gap-2">
                                    {product.sizes.map((s) => (
                                        <button
                                            key={s}
                                            type="button"
                                            onClick={() => { setSelectedSize(s); setQty(1); setAlertState({ status: "idle", message: "" }); }}
                                            title={stockForSize(product, s) <= 0 ? "Out of stock" : undefined}
                                            aria-pressed={selectedSize === s}
                                            className={`min-w-[50px] h-[46px] px-3 text-[15px] font-medium border transition-colors cursor-pointer ${stockForSize(product, s) <= 0 ? "line-through opacity-50 " : ""}${
                                                selectedSize === s
                                                    ? "bg-primary border-line text-white dark:bg-sign dark:text-ink"
                                                    : "bg-white border-line text-slate-900 dark:bg-slate-900 dark:text-white dark:hover:border-sign"
                                            }`}
                                        >
                                            {s}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Quantity */}
                        {selectedStock > 0 && (
                            <div className="flex items-center gap-4 mb-4">
                                <p className="text-[15px] font-medium text-slate-900 dark:text-white" id="qty-label">Quantity</p>
                                <div className="flex items-center border border-line bg-white dark:bg-slate-900" role="group" aria-labelledby="qty-label">
                                    <button
                                        disabled={qty <= 1}
                                        onClick={() => setQty(Math.max(1, qty - 1))}
                                        className="w-11 h-11 text-[18px] font-medium text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                        aria-label="Decrease quantity"
                                    >−</button>
                                    <span className="px-5 leading-[44px] text-[16px] font-medium tabular-nums text-slate-900 dark:text-white border-x border-line min-w-[52px] text-center" aria-live="polite">
                                        {qty}
                                    </span>
                                    <button
                                        disabled={qty >= maxQty}
                                        onClick={() => setQty(Math.min(maxQty, qty + 1))}
                                        className="w-11 h-11 text-[18px] font-medium text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                        aria-label="Increase quantity"
                                    >+</button>
                                </div>
                            </div>
                        )}

                        {/* CTA buttons */}
                        <div ref={ctaRef} className="flex flex-col sm:flex-row gap-3 mb-5">
                            <button
                                type="button"
                                onClick={handleAdd}
                                disabled={cannotBuy}
                                className={`btn-primary flex-1 !px-4 xl:!px-6 text-[15px] sm:text-[16px] py-3.5 whitespace-nowrap ${added ? "!bg-emerald !text-white dark:!text-ink" : ""}`}
                            >
                                {added ? "Added to bag" : (
                                    <>
                                        <HiOutlineShoppingCart className="w-5 h-5 shrink-0" aria-hidden="true" />
                                        {cannotBuy ? "Out of stock" : "Add to bag"}
                                    </>
                                )}
                            </button>
                            <button
                                type="button"
                                onClick={handleBuyNow}
                                disabled={cannotBuy}
                                className="btn-buy flex-1 !px-4 xl:!px-6 text-[15px] sm:text-[16px] py-3.5 whitespace-nowrap"
                            >
                                Buy now
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    if (!user) {
                                        navigate("/login?redirect=/product/" + id);
                                        return;
                                    }
                                    dispatch(toggleWishlist(product));
                                }}
                                aria-pressed={isWishlisted}
                                className={`flex items-center justify-center min-h-[50px] px-5 border border-line transition-colors cursor-pointer ${isWishlisted ? "bg-hot text-white" : "bg-white dark:bg-slate-900 text-slate-900 dark:text-white hover:bg-sign hover:text-ink"}`}
                                aria-label="Save to wishlist"
                            >
                                {isWishlisted ? <HiHeart className="w-5.5 h-5.5" aria-hidden="true" /> : <HiOutlineHeart className="w-5.5 h-5.5" aria-hidden="true" />}
                            </button>
                        </div>

                        {/* Notify me when back in stock */}
                        {cannotBuy && (
                            <form onSubmit={handleStockAlert} className="mb-5 max-w-[440px] border border-line bg-slate-50 dark:bg-slate-900/70 p-4 space-y-2.5" noValidate>
                                <p className="flex items-center gap-2 text-[14px] font-bold text-slate-900 dark:text-white">
                                    <HiOutlineBell className="w-4 h-4 text-primary dark:text-sign shrink-0" aria-hidden="true" />
                                    Notify me when {isSized && selectedSize ? `size ${selectedSize} is` : "this piece is"} back
                                </p>
                                <div className="flex items-stretch gap-2">
                                    <label htmlFor="stock-alert-email" className="sr-only">Email for restock alert</label>
                                    <input
                                        id="stock-alert-email"
                                        type="email"
                                        inputMode="email"
                                        value={alertEmail}
                                        onChange={(e) => { alertEmailTouchedRef.current = true; setAlertEmail(e.target.value); if (alertState.status !== "idle") setAlertState({ status: "idle", message: "" }); }}
                                        placeholder="you@example.com"
                                        className="flex-1 min-w-0 min-h-[44px] px-3.5 text-[14px] bg-white dark:bg-slate-950 border border-control text-slate-900 dark:text-white outline-none focus:border-primary dark:focus:border-sign"
                                    />
                                    <button
                                        type="submit"
                                        disabled={alertState.status === "submitting"}
                                        className="btn-primary !min-h-[44px] !px-4 text-[13px] shrink-0"
                                    >
                                        {alertState.status === "submitting" ? "..." : "Notify me"}
                                    </button>
                                </div>
                                {alertState.status === "done" && (
                                    <p role="status" className="flex items-center gap-1.5 text-[13px] font-semibold text-emerald">
                                        <HiOutlineCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                                        {alertState.message}
                                    </p>
                                )}
                                {alertState.status === "error" && (
                                    <p role="alert" className="text-[13px] font-semibold text-hot dark:text-rose-400">
                                        {alertState.message}
                                    </p>
                                )}
                            </form>
                        )}

                        {/* PIN-code delivery date estimator */}
                        <div className="mb-5 max-w-[440px] border border-line bg-white dark:bg-slate-900/60 p-4">
                            <form onSubmit={handleCheckPincode} className="space-y-2.5" noValidate>
                                <label htmlFor="pdp-pincode" className="flex items-center gap-1.5 text-[13px] font-bold uppercase tracking-[0.08em] text-slate-800 dark:text-slate-200">
                                    <HiOutlineLocationMarker className="w-4 h-4 text-primary dark:text-sign shrink-0" aria-hidden="true" />
                                    Check delivery date
                                </label>
                                <div className="flex items-stretch gap-2">
                                    <input
                                        id="pdp-pincode"
                                        type="text"
                                        inputMode="numeric"
                                        maxLength={6}
                                        value={pinInput}
                                        onChange={(e) => {
                                            const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
                                            setPinInput(digits);
                                            if (pinError) setPinError("");
                                        }}
                                        placeholder="Enter 6-digit PIN code"
                                        className="flex-1 min-w-0 min-h-[44px] px-3.5 text-[15px] tabular-nums bg-slate-50 dark:bg-slate-950 border border-control text-slate-900 dark:text-white outline-none focus:border-primary dark:focus:border-sign"
                                    />
                                    <button type="submit" className="min-h-[44px] px-4 border border-line bg-ink text-white dark:bg-sign dark:text-ink text-[13px] font-bold uppercase tracking-[0.06em] hover:opacity-90 transition-opacity shrink-0">
                                        Check
                                    </button>
                                </div>
                                {pinError && <p role="alert" className="text-[13px] font-semibold text-hot dark:text-rose-400">{pinError}</p>}
                                {deliveryEstimate && (
                                    <div className="pt-1 space-y-1 text-[13px] text-slate-700 dark:text-slate-300" role="status">
                                        <p className="font-semibold text-slate-900 dark:text-white">
                                            Estimated delivery to {checkedPin} ({deliveryEstimate.zone}):{" "}
                                            <span className="text-emerald">{deliveryEstimate.rangeLabel}</span>
                                        </p>
                                        <p className="text-slate-600 dark:text-slate-400">
                                            {deliveryEstimate.dispatchNote} ·{" "}
                                            {Number(product.shippingCost) > 0
                                                ? `Delivery ₹${Number(product.shippingCost).toLocaleString("en-IN")}/pc`
                                                : "Free delivery"}
                                            {codEligibleForPiece ? ` · COD available${cod.fee > 0 ? ` (+₹${cod.fee})` : ""}` : ""}
                                        </p>
                                    </div>
                                )}
                            </form>
                        </div>

                        {/* The shop tag tied to every piece: this piece's real delivery charge and the store's policies */}
                        <HangTag tone="white" className="max-w-[440px] mt-2" tagClassName="pt-6">
                            <p className="text-[14px] font-medium uppercase tracking-[0.1em] text-[#474747]" >Shop tag</p>
                            <dl className="mt-2 divide-y divide-line">
                                {[
                                    { icon: HiOutlineTruck, label: "Delivery", value: Number(product.shippingCost) > 0 ? `₹${Number(product.shippingCost).toLocaleString("en-IN")} per piece` : "Free on this piece", to: "/shipping" },
                                    { icon: HiOutlineRefresh, label: "Returns", value: "7 days from delivery for returns", to: "/returns" },
                                    { icon: HiOutlineShieldCheck, label: "Sold by", value: `${storeProfile.legalName || "EXTRACT Premium Wear"}, Hyderabad`, to: "/about" },
                                ].map((row) => (
                                    <div key={row.label} className="flex items-start gap-3 py-3">
                                        <dt className="flex items-center gap-2 w-[92px] shrink-0 text-[14px] font-medium text-ink">
                                            <row.icon className="w-5 h-5 text-primary" aria-hidden="true" />{row.label}
                                        </dt>
                                        <dd className="text-[15px] font-semibold text-ink">
                                            <Link to={row.to} className="hover:underline underline-offset-4 tap">{row.value}</Link>
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </HangTag>
                        {/* Fabric, Fit, Specs & Statutory Origin */}
                        <div className="mt-6 max-w-[440px] border-t border-line divide-y divide-line">
                            <details open className="group py-3.5">
                                <summary className="list-none [&::-webkit-details-marker]:hidden flex items-center justify-between cursor-pointer text-[14px] font-semibold uppercase tracking-[0.08em] text-slate-900 dark:text-white">
                                    <span>Fabric, Fit &amp; Product Details</span>
                                    <span className="text-[18px] leading-none text-slate-500 group-open:rotate-45 transition-transform" aria-hidden="true">+</span>
                                </summary>
                                <dl className="mt-3 space-y-2 text-[14px] leading-relaxed text-slate-600 dark:text-slate-300">
                                    {product.brand && (
                                        <div>
                                            <dt className="inline font-semibold text-slate-900 dark:text-white">Brand: </dt>
                                            <dd className="inline">{product.brand}</dd>
                                        </div>
                                    )}
                                    {product.fabric && (
                                        <div>
                                            <dt className="inline font-semibold text-slate-900 dark:text-white">Fabric: </dt>
                                            <dd className="inline">
                                                {product.fabric}
                                                {fabricNoteFor(product.fabric) ? ` — ${fabricNoteFor(product.fabric)}` : ""}
                                            </dd>
                                        </div>
                                    )}
                                    {product.fit && (
                                        <div>
                                            <dt className="inline font-semibold text-slate-900 dark:text-white">Fit: </dt>
                                            <dd className="inline">{product.fit}</dd>
                                        </div>
                                    )}
                                    {product.pattern && (
                                        <div>
                                            <dt className="inline font-semibold text-slate-900 dark:text-white">Pattern: </dt>
                                            <dd className="inline">{product.pattern}</dd>
                                        </div>
                                    )}
                                    {product.collar && (
                                        <div>
                                            <dt className="inline font-semibold text-slate-900 dark:text-white">Collar: </dt>
                                            <dd className="inline">{product.collar}</dd>
                                        </div>
                                    )}
                                    {product.sleeve && (
                                        <div>
                                            <dt className="inline font-semibold text-slate-900 dark:text-white">Sleeve: </dt>
                                            <dd className="inline">{product.sleeve}</dd>
                                        </div>
                                    )}
                                    {product.style && (
                                        <div>
                                            <dt className="inline font-semibold text-slate-900 dark:text-white">Style: </dt>
                                            <dd className="inline">{product.style} · Standard Indian sizing</dd>
                                        </div>
                                    )}
                                    <div>
                                        <dt className="inline font-semibold text-slate-900 dark:text-white">Wash care: </dt>
                                        <dd className="inline">{fabricCareFor(product.fabric)}</dd>
                                    </div>
                                    <div>
                                        <dt className="inline font-semibold text-slate-900 dark:text-white">Country of origin: </dt>
                                        <dd className="inline">{storeProfile.countryOfOrigin || "India"}</dd>
                                    </div>
                                    <div>
                                        <dt className="inline font-semibold text-slate-900 dark:text-white">Packed &amp; marketed by: </dt>
                                        <dd className="inline">{storeProfile.manufacturer || "EXTRACT Premium Wear, Hyderabad, Telangana"}</dd>
                                    </div>
                                    <div>
                                        <dt className="inline font-semibold text-slate-900 dark:text-white">Payment: </dt>
                                        <dd className="inline">
                                            Prepaid via Razorpay (UPI, cards, net banking, wallets){codEligibleForPiece ? ` or Cash on Delivery${cod.fee > 0 ? ` (+₹${cod.fee})` : ""}` : ""}.
                                        </dd>
                                    </div>
                                </dl>
                            </details>
                        </div>
                    </div>
                </motion.div>

                {/* ════════════════════ PAIRS WELL WITH (Complete the Look) ════════════════════ */}
                {pairProducts.length > 0 && (
                    <div className="mt-14 border-t border-line pt-12">
                        <div className="flex items-end justify-between gap-4 mb-7">
                            <div>
                                <p className="text-[12px] font-bold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">Complete the look</p>
                                <h2 className="display text-[32px] sm:text-[44px] text-slate-900 dark:text-white">
                                    Pairs Well With
                                </h2>
                            </div>
                            <Link
                                to={product.category === "shirt" ? "/trousers" : "/shirts"}
                                className="min-h-[44px] inline-flex items-center text-[14px] font-bold text-primary dark:text-sign underline underline-offset-4 shrink-0"
                            >
                                See all {product.category === "shirt" ? "trousers" : "shirts"} →
                            </Link>
                        </div>
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
                            {pairProducts.map((p) => (
                                <ProductCard key={p._id} product={p} compact={true} />
                            ))}
                        </div>
                    </div>
                )}

                {/* ════════════════════ SIMILAR PRODUCTS (You Might Also Like) ════════════════════ */}
                {similarProducts.length > 0 && (
                    <div className="mt-16 border-t border-line pt-12">
                        {product.stock <= 0 && (
                            <div className="flex items-center gap-3 mb-6 bg-sign text-ink p-4 border border-line">
                                <HiOutlineExclamation className="w-5 h-5 shrink-0" aria-hidden="true" />
                                <p className="text-[15px] font-bold">This product is currently out of stock, but you might like these similar items.</p>
                            </div>
                        )}
                        <h2 className="display text-[34px] sm:text-[48px] text-slate-900 dark:text-white mb-8">
                            You Might Also Like
                        </h2>
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
                            {similarProducts.map((p) => (
                                <ProductCard key={p._id} product={p} compact={true} />
                            ))}
                        </div>
                    </div>
                )}

                {/* ════════════════════ RECENTLY VIEWED ════════════════════ */}
                {recentlyViewed.length > 0 && (
                    <div className="mt-14 border-t border-line pt-10">
                        <h2 className="display text-[28px] sm:text-[38px] text-slate-900 dark:text-white mb-6">
                            Recently Viewed
                        </h2>
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
                            {recentlyViewed.map((p) => (
                                <ProductCard key={p._id} product={p} compact={true} />
                            ))}
                        </div>
                    </div>
                )}

                {/* ════════════════════ RATINGS & REVIEWS ════════════════════ */}
                {showReviews && (
                    <div id="reviews-section" className="mt-16 border-t border-line pt-12">
                        <h2 className="display text-[34px] sm:text-[48px] text-slate-900 dark:text-white mb-8">
                            Customer Ratings & Reviews
                        </h2>

                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">
                            {/* Overall Stats */}
                            <div className="bg-white dark:bg-slate-900 p-6 h-fit">
                                <div className="text-center pb-6 border-b border-line">
                                    {/* Average of the reviews on this site only; nothing shown until someone rates it */}
                                    {reviewAvg !== null ? (
                                        <p className="display text-[56px] text-slate-900 dark:text-white leading-none mb-2">{reviewAvg.toFixed(1)}</p>
                                    ) : (
                                        <p className="text-[20px] font-medium text-slate-900 dark:text-white mb-1">Not rated yet</p>
                                    )}
                                    {reviewAvg !== null && (
                                        <div className="flex justify-center gap-1 mb-2" aria-hidden="true">
                                            {[...Array(5)].map((_, i) => (
                                                <HiStar key={i} className={`w-5 h-5 ${i < Math.round(reviewAvg) ? "text-[var(--accent)]" : "text-slate-300 dark:text-slate-600"}`} />
                                            ))}
                                        </div>
                                    )}
                                    <p className="text-[14px] text-slate-600 dark:text-slate-400 font-semibold">
                                        {reviewCount ? `From ${reviewCount} review${reviewCount !== 1 ? "s" : ""}` : "No ratings on this piece yet"}
                                    </p>
                                </div>

                                {/* Stars breakdown */}
                                <div className="py-6 space-y-3">
                                    {[5, 4, 3, 2, 1].map((stars) => {
                                        const count = product.reviews?.filter((r) => r.rating === stars).length || 0;
                                        const percent = product.reviews?.length ? (count / product.reviews.length) * 100 : 0;
                                        return (
                                            <div key={stars} className="flex items-center gap-3 text-[14px]">
                                                <span className="font-semibold text-slate-600 dark:text-slate-400 w-3">{stars}</span>
                                                <HiStar className="w-4 h-4 text-[var(--accent)] shrink-0" />
                                                <div className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                                    <div className="h-full bg-[var(--accent)] rounded-full" style={{ width: `${percent}%` }} />
                                                </div>
                                                <span className="font-bold text-slate-500 w-6 text-right">{count}</span>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Fit Feedback Meter */}
                                {fitSummary && (
                                    <div className="pb-6 pt-4 border-t border-line space-y-2.5">
                                        <p className="text-[13px] font-bold uppercase tracking-[0.1em] text-slate-600 dark:text-slate-300">
                                            Fit feedback ({fitSummary.total})
                                        </p>
                                        {[
                                            { key: "small", label: "Runs small" },
                                            { key: "true", label: "True to size" },
                                            { key: "large", label: "Runs large" },
                                        ].map(({ key, label }) => (
                                            <div key={key} className="flex items-center gap-3 text-[13px]">
                                                <span className="w-24 text-slate-600 dark:text-slate-400 font-medium">{label}</span>
                                                <div className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                                    <div className="h-full bg-primary dark:bg-sign rounded-full" style={{ width: `${fitSummary.pct[key]}%` }} />
                                                </div>
                                                <span className="w-9 text-right font-bold tabular-nums text-slate-600 dark:text-slate-300">{fitSummary.pct[key]}%</span>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {/* Write Review trigger or Login prompt */}
                                {user ? (
                                    <button
                                        onClick={() => setShowReviewForm(!showReviewForm)}
                                        className="w-full bg-slate-900 text-white dark:bg-white dark:text-slate-900 py-3.5 rounded-xl text-[14px] font-bold flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 transition-all"
                                    >
                                        <HiOutlineChatAlt2 className="w-5 h-5" />
                                        {showReviewForm ? "Close Rating Form" : "Rate this Product"}
                                    </button>
                                ) : (
                                    <div className="text-center pt-4 border-t border-line">
                                        <Link to={`/login?redirect=/product/${id}`} className="inline-flex items-center min-h-[44px] text-[14px] font-bold text-[var(--accent)] hover:underline">
                                            Sign in to rate this product
                                        </Link>
                                    </div>
                                )}
                            </div>

                            {/* Review Form & List */}
                            <div className="lg:col-span-2 space-y-8">
                                {user && showReviewForm && (
                                    <motion.div
                                        initial={{ opacity: 0, y: -10 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        className="bg-white dark:bg-slate-800/40 border border-line p-6 rounded-2xl shadow-sm"
                                    >
                                        <h3 className="text-[18px] font-bold text-slate-900 dark:text-white mb-4">Rate this Product</h3>
                                        <form onSubmit={handleReviewSubmit} className="space-y-5">
                                            <div>
                                                <p id="review-stars-label" className="block text-[14px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-2">Select Stars</p>
                                                <div className="flex gap-2" role="group" aria-labelledby="review-stars-label">
                                                    {[1, 2, 3, 4, 5].map((star) => {
                                                        const Star = star <= reviewRating ? HiStar : HiOutlineStar;
                                                        return (
                                                            <button
                                                                key={star}
                                                                type="button"
                                                                onClick={() => setReviewRating(star)}
                                                                aria-label={`${star} star${star > 1 ? "s" : ""}`}
                                                                aria-pressed={star === reviewRating}
                                                                className="min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer transition-transform hover:scale-110"
                                                            >
                                                                <Star
                                                                    aria-hidden="true"
                                                                    className={`w-8 h-8 ${star <= reviewRating ? "text-primary dark:text-sign" : "text-slate-500 dark:text-slate-400"}`}
                                                                />
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                            <div>
                                                <p id="review-fit-label" className="block text-[14px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-2">How did it fit? (Optional)</p>
                                                <div className="flex flex-wrap gap-2" role="group" aria-labelledby="review-fit-label">
                                                    {[
                                                        { id: "small", label: "Runs small" },
                                                        { id: "true", label: "True to size" },
                                                        { id: "large", label: "Runs large" },
                                                    ].map((opt) => {
                                                        const active = reviewFitRating === opt.id;
                                                        return (
                                                            <button
                                                                key={opt.id}
                                                                type="button"
                                                                onClick={() => setReviewFitRating(active ? "" : opt.id)}
                                                                aria-label={`Fit rating: ${opt.label}`}
                                                                aria-pressed={active}
                                                                className={`min-h-[40px] px-3.5 rounded-full text-[13px] font-semibold border transition-colors cursor-pointer ${
                                                                    active
                                                                        ? "bg-primary text-white border-primary dark:bg-sign dark:text-ink dark:border-sign"
                                                                        : "bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-line hover:border-slate-500"
                                                                }`}
                                                            >
                                                                {opt.label}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                            <div>
                                                <label htmlFor="review-comment" className="block text-[14px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-2">Comment</label>
                                                <textarea
                                                    id="review-comment"
                                                    value={reviewComment}
                                                    onChange={(e) => setReviewComment(e.target.value)}
                                                    required
                                                    rows={4}
                                                    placeholder="Share your thoughts about this product's style, fabric, or fit..."
                                                    className="w-full bg-slate-50 dark:bg-slate-900 border border-control rounded-xl p-4 text-[16px] sm:text-[15px] text-slate-900 dark:text-white focus:ring-2 focus:ring-[var(--accent)]/20"
                                                />
                                            </div>
                                            
                                            {/* Review image uploader */}
                                            <div>
                                                <label className="block text-[14px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-2">Attach Photo (Optional)</label>
                                                {imagePreview ? (
                                                    <div className="relative w-32 h-32 rounded-xl overflow-hidden border border-line group mt-1">
                                                        <img src={imagePreview} alt="Review upload preview" className="w-full h-full object-cover" />
                                                        <button
                                                            type="button"
                                                            onClick={removeSelectedImage}
                                                            className="absolute top-1.5 right-1.5 w-10 h-10 flex items-center justify-center bg-black/75 hover:bg-black/90 text-white rounded-full transition-all opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer shadow-md"
                                                            aria-label="Remove image"
                                                        >
                                                            <HiOutlineTrash className="w-4 h-4" />
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <label className="flex flex-col items-center justify-center w-full h-32 border border-dashed border-line dark:hover:border-slate-600 rounded-xl cursor-pointer bg-slate-50 dark:bg-slate-900 transition-colors py-4 mt-1 focus-within:ring-2 focus-within:ring-[var(--accent)]">
                                                        <div className="flex flex-col items-center justify-center pt-2">
                                                            <HiOutlinePhotograph className="w-8 h-8 text-slate-400 mb-2" />
                                                            <p className="text-[14px] font-semibold text-slate-500 dark:text-slate-400">Tap to upload photo</p>
                                                            <p className="text-[14px] text-slate-400 mt-1">PNG, JPG or JPEG (Max 5MB)</p>
                                                        </div>
                                                        <input
                                                            type="file"
                                                            accept="image/*"
                                                            onChange={handleImageChange}
                                                            className="sr-only"
                                                        />
                                                    </label>
                                                )}
                                            </div>

                                            {reviewSuccess && (
                                                <p className="text-[14px] font-semibold text-emerald">Thanks, your rating is in.</p>
                                            )}
                                            <button
                                                type="submit"
                                                disabled={submittingReview}
                                                className="min-h-[44px] bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-[14px] font-bold px-6 py-3 rounded-xl hover:opacity-90 transition-all cursor-pointer"
                                            >
                                                {submittingReview ? "Submitting..." : "Submit Rating"}
                                            </button>
                                        </form>
                                    </motion.div>
                                )}

                                {/* Custom Reviews List */}
                                <div className="space-y-4">
                                    {product.reviews && product.reviews.length > 0 ? (
                                        product.reviews.map((review) => (
                                            <div
                                                key={review._id}
                                                className="bg-white dark:bg-slate-800/10 border border-line p-5 sm:p-6 rounded-2xl shadow-sm"
                                            >
                                                <div className="flex items-start justify-between gap-3 mb-3.5">
                                                    <div className="min-w-0">
                                                        <p className="text-[15px] font-bold text-slate-900 dark:text-white break-words">{review.userName}</p>
                                                        <p className="text-[14px] text-slate-400 mt-0.5">
                                                            {new Date(review.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                                                        </p>
                                                    </div>
                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <div className="flex gap-0.5">
                                                            {[...Array(5)].map((_, i) => (
                                                                <HiStar
                                                                    key={i}
                                                                    className={`w-4 h-4 ${i < review.rating ? "text-primary dark:text-sign" : "text-slate-200 dark:text-slate-700"}`}
                                                                />
                                                            ))}
                                                        </div>
                                                        {myReview && String(review.userId) === String(myReview.userId) && (
                                                            <button
                                                                type="button"
                                                                disabled={deletingReview}
                                                                onClick={handleDeleteReview}
                                                                className="min-w-[44px] min-h-[44px] -my-2 -mr-2 flex items-center justify-center text-slate-400 hover:text-rose-500 cursor-pointer disabled:opacity-40"
                                                                aria-label="Delete your review"
                                                            >
                                                                <HiOutlineTrash className="w-4 h-4" aria-hidden="true" />
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2 -mt-2 mb-2">
                                                    {review.verifiedPurchase && (
                                                        <span className="text-[13px] font-bold text-emerald">Verified purchase</span>
                                                    )}
                                                    {review.fitRating && FIT_LABELS[review.fitRating] && (
                                                        <span className="text-[12px] font-semibold px-2 py-0.5 rounded-full border border-line bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                                            Fit: {FIT_LABELS[review.fitRating]}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[15px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                                    {review.comment}
                                                </p>
                                                {review.imageUrl && (
                                                    <div className="mt-3">
                                                        <button
                                                            type="button"
                                                            onClick={() => setLightboxImg(review.imageUrl)}
                                                            aria-label="View full-size review photo"
                                                            className="block rounded-xl overflow-hidden border border-line hover:opacity-90 transition-opacity cursor-pointer"
                                                        >
                                                            <img
                                                                src={optimizeImageUrl(review.imageUrl, 240)}
                                                                alt={`Customer review photo by ${review.userName}`}
                                                                width={112}
                                                                height={112}
                                                                loading="lazy"
                                                                decoding="async"
                                                                className="w-24 h-24 sm:w-28 sm:h-28 object-cover"
                                                            />
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        ))
                                    ) : (
                                        <div className="text-center py-12 bg-slate-50 dark:bg-slate-800/10 border border-line rounded-2xl">
                                            <HiOutlineChatAlt2 className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                                            <p className="text-[16px] font-bold text-slate-700 dark:text-slate-300">No reviews yet</p>
                                            <p className="text-[14px] text-slate-400 dark:text-slate-500 mt-1">Be the first to share your experience with this product!</p>
                                            {user && !showReviewForm && (
                                                <button
                                                    type="button"
                                                    onClick={() => setShowReviewForm(true)}
                                                    className="mt-4 min-h-[44px] inline-flex items-center px-3 text-[14px] font-bold text-[var(--accent)] hover:underline cursor-pointer"
                                                >
                                                    Write a Review Now
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                )}
                {/* Review Photo Lightbox (reuses AvaraUI zoom & pan Lightbox) */}
                {lightboxImg && (
                    <Lightbox
                        images={[{ type: "image", src: lightboxImg, alt: `${product.name} - Customer review photo` }]}
                        index={0}
                        onIndex={() => {}}
                        onClose={() => setLightboxImg("")}
                    />
                )}
            </div>

            {showBuyBar && (
                <section
                    aria-label="Quick buy"
                    className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-line bg-[#ffffff] dark:bg-[#2b2926] pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-12px_rgb(28_26_23/0.3)]"
                >
                    <div className="page-wrap flex items-center gap-3">
                        <p className="shrink-0 text-[18px] font-semibold tabular-nums text-slate-900 dark:text-white">₹{Number(product.price).toLocaleString("en-IN")}</p>
                        {isSized && (
                            <select
                                aria-label="Size"
                                value={selectedSize}
                                onChange={(e) => { setSelectedSize(e.target.value); setQty(1); setAlertState({ status: "idle", message: "" }); }}
                                className="h-12 w-[84px] shrink-0 border border-line bg-[#ffffff] dark:bg-[#22211f] px-2 text-[16px] font-medium text-slate-900 dark:text-white cursor-pointer"
                            >
                                <option value="" disabled>Size</option>
                                {product.sizes.map((s) => (
                                    <option key={s} value={s} disabled={stockForSize(product, s) <= 0}>{s}</option>
                                ))}
                            </select>
                        )}
                        <button
                            type="button"
                            onClick={handleAdd}
                            disabled={cannotBuy}
                            className={`btn-primary flex-1 min-w-0 h-12 !min-h-0 !px-2 !py-0 text-[15px] whitespace-nowrap ${added ? "!bg-emerald !text-white dark:!text-ink" : ""}`}
                        >
                            {added ? "Added to bag" : cannotBuy ? "Out of stock" : "Add to bag"}
                        </button>
                    </div>
                </section>
            )}
        </main>
    );
}
