import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useDispatch } from "react-redux";
import { clearCart } from "../redux/cartSlice";
import { HiOutlineCheck, HiOutlineDownload, HiOutlineClipboardList } from "react-icons/hi";
import API, { downloadInvoice } from "../services/api";
import Receipt, { ReceiptHead, ReceiptLine, ReceiptRule } from "../components/brand/Receipt";
import { inr } from "../utils/priceBands";
import useStorefrontSettings from "../hooks/useStorefrontSettings";
import usePageTitle from "../hooks/usePageTitle";

const VALID_INVOICE_RE = /^EXT-\d{4}-\d+$/;

function readGuestToken(orderId, stateToken) {
    if (!orderId) return "";
    if (stateToken) {
        try { sessionStorage.setItem(`extractGuestOrder:${orderId}`, stateToken); } catch { /* ignore */ }
        return stateToken;
    }
    try { return sessionStorage.getItem(`extractGuestOrder:${orderId}`) || ""; } catch { return ""; }
}

export default function PaymentSuccess() {
    const location = useLocation();
    const dispatch = useDispatch();
    const { storeProfile } = useStorefrontSettings();
    // Arrives either from the in-page Checkout (router state) or from the bank redirect (query string)
    const query = new URLSearchParams(location.search);
    const queryInvoice = (query.get("invoice") || "").trim();
    const safeQueryInvoice = VALID_INVOICE_RE.test(queryInvoice) ? queryInvoice : "";
    const orderId = location.state?.orderId || query.get("orderId");
    const invoiceNumber = location.state?.invoiceNumber || safeQueryInvoice;
    const initialMethod = location.state?.paymentMethod || "";
    const guestToken = readGuestToken(orderId, location.state?.guestToken || "");

    const [order, setOrder] = useState(null);
    const [orderStatus, setOrderStatus] = useState(orderId ? "loading" : "none"); // loading | ready | error | none
    const [downloading, setDownloading] = useState(false);
    const [downloadError, setDownloadError] = useState(false);
    const downloadTimerRef = useRef(null);

    const isCod = (order?.paymentMethod || initialMethod) === "cod";
    usePageTitle(isCod ? "Order confirmed" : "Payment received", { noindex: true });

    useEffect(() => () => {
        if (downloadTimerRef.current) clearTimeout(downloadTimerRef.current);
    }, []);

    useEffect(() => {
        if (!orderId) {
            setOrder(null);
            setOrderStatus("none");
            return;
        }
        const controller = new AbortController();
        setOrder(null);
        setOrderStatus("loading");
        const reqOpts = { signal: controller.signal };
        if (guestToken) reqOpts.headers = { "X-Guest-Token": guestToken };
        API.get(`/orders/${orderId}`, reqOpts)
            .then(({ data }) => {
                if (controller.signal.aborted) return;
                setOrder(data);
                setOrderStatus("ready");
                // Clear the cart only after the server confirms a valid order, and only once per orderId
                // so reloading a bookmarked receipt doesn't wipe a newer bag.
                try {
                    const key = `extractClearedOrder:${orderId}`;
                    if (!sessionStorage.getItem(key)) {
                        sessionStorage.setItem(key, "1");
                        dispatch(clearCart());
                    }
                } catch {
                    dispatch(clearCart());
                }
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.code === "ERR_CANCELED") return;
                setOrderStatus("error");
            });
        return () => controller.abort();
    }, [orderId, guestToken, dispatch]);

    const handleDownload = async () => {
        if (!order) return;
        setDownloading(true);
        setDownloadError(false);
        try {
            await downloadInvoice(order, guestToken);
        } catch (err) {
            console.error("Invoice download error:", err);
            setDownloadError(true);
        }
        if (downloadTimerRef.current) clearTimeout(downloadTimerRef.current);
        downloadTimerRef.current = setTimeout(() => setDownloading(false), 1000);
    };

    const invoice = order?.invoiceNumber || invoiceNumber;
    const items = order?.items || [];
    const subtotal = items.reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.quantity) || 0), 0);
    const paidOn = order ? new Date(order.paidAt || order.createdAt) : null;
    const paidOnText = paidOn && !Number.isNaN(paidOn.getTime())
        ? paidOn.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
        : null;
    const addr = order?.shippingAddress;
    const deliverTo = addr
        ? [addr.city, addr.state, addr.pincode].filter(Boolean).join(", ")
        : "";
    const grandTotal = (order?.totalAmount || 0) + (order?.shipping || 0) + (order?.codFee || 0);

    return (
        <main id="main-content" className="bg-sign text-ink dark:bg-night dark:text-[#ece8e1]">
            <div className="page-wrap py-12 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
                <div className="lg:col-span-6 lg:sticky lg:top-36">
                    <span className="inline-flex items-center justify-center w-16 h-16 bg-ink text-sign dark:bg-sign dark:text-ink border border-line mb-6" aria-hidden="true">
                        <HiOutlineCheck className="w-10 h-10" />
                    </span>
                    <h1 className="display text-[clamp(36px,11vw,84px)]">
                        {orderId ? (isCod ? "Confirmed. Packing it now." : "Paid. Packing it now.") : "Order confirmation"}
                    </h1>
                    <p className="mt-5 max-w-xl text-[17px] sm:text-[19px] font-medium">
                        {orderId
                            ? isCod
                                ? "Your Cash on Delivery order is confirmed. Pay in cash or UPI when the parcel reaches your door. We have also emailed your order summary."
                                : "Your order is confirmed. When it leaves the shop, the courier and tracking number appear on your Orders page and in your email."
                            : "View your confirmed orders, invoices, and delivery tracking on your Orders page."}
                    </p>
                    {order?.isGuest && invoice && (
                        <p className="mt-3 max-w-xl text-[14px] font-semibold opacity-90">
                            Save your invoice number <span className="font-mono underline">{invoice}</span> — you can track this guest order anytime on the Orders page with your email.
                        </p>
                    )}

                    <div className="mt-9 flex flex-col sm:flex-row gap-4">
                        <Link
                            to="/orders"
                            state={order?.isGuest && invoice ? { trackInvoice: invoice, trackEmail: order?.userEmail || "" } : undefined}
                            className="btn-primary text-[16px]"
                        >
                            <HiOutlineClipboardList className="w-5 h-5" aria-hidden="true" />
                            Track my order
                        </Link>
                        {order && (
                            <button type="button" onClick={handleDownload} disabled={downloading} className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 text-[16px] font-medium border border-line bg-white text-ink dark:bg-slate-900 dark:text-white hover:bg-ink hover:text-sign dark:hover:bg-sign dark:hover:text-ink transition-colors disabled:opacity-60">
                                <HiOutlineDownload className="w-5 h-5" aria-hidden="true" />
                                {downloading ? "Preparing PDF..." : "Download invoice"}
                            </button>
                        )}
                    </div>
                    {downloadError && (
                        <p role="alert" className="mt-4 text-[15px] font-bold text-hot dark:text-rose-400">The invoice could not be generated here. Try again, or download it from your Orders page.</p>
                    )}
                    <p className="mt-8 text-[15px] font-medium">
                        Your invoice has also been emailed to you.{" "}
                        <Link to="/" className="tap font-medium underline underline-offset-4 hover:no-underline">Keep shopping</Link>
                    </p>
                </div>

                {/* The bill */}
                <div className="lg:col-span-5 lg:col-start-8 w-full max-w-[460px] mx-auto lg:mx-0">
                    <Receipt aria-live="polite">
                        <ReceiptHead sub={isCod ? "Cash on Delivery" : "Paid online"} />
                        {storeProfile.gstin && (
                            <p className="mt-1 text-center text-[12px] font-semibold tracking-[0.08em] text-slate-600 dark:text-slate-300">GSTIN {storeProfile.gstin}</p>
                        )}
                        <ReceiptRule />
                        {(invoice || paidOnText || order?.razorpayPaymentId || deliverTo) && (
                            <dl className="flex flex-col gap-1.5">
                                {invoice && <ReceiptLine label="Invoice" value={invoice} />}
                                {paidOnText && <ReceiptLine label={isCod ? "Confirmed on (IST)" : "Paid on (IST)"} value={paidOnText} />}
                                <ReceiptLine label="Payment" value={isCod ? "Cash on Delivery" : "Online (Razorpay)"} />
                                {!isCod && order?.razorpayPaymentId && <ReceiptLine label="Payment ID" value={order.razorpayPaymentId} className="break-all" />}
                                {deliverTo && <ReceiptLine label="Deliver to" value={deliverTo} />}
                            </dl>
                        )}

                        {orderStatus === "loading" && (
                            <div className="mt-5 space-y-3 animate-pulse" role="status" aria-label="Printing your bill">
                                <div className="h-4 bg-slate-200 dark:bg-slate-700 w-full" />
                                <div className="h-4 bg-slate-200 dark:bg-slate-700 w-4/5" />
                                <div className="h-6 bg-slate-200 dark:bg-slate-700 w-1/2 ml-auto" />
                            </div>
                        )}

                        {orderStatus === "error" && (
                            <p className="mt-5 text-[15px] text-slate-600 dark:text-slate-300">The itemised bill could not load here. Check your email or track it on the Orders page.</p>
                        )}

                        {orderStatus === "none" && !invoice && (
                            <p className="mt-2 text-[15px] text-slate-600 dark:text-slate-300">Your bill is on your Orders page.</p>
                        )}

                        {orderStatus === "ready" && (
                            <>
                                <ReceiptRule />
                                <ul className="flex flex-col gap-3">
                                    {items.map((it, i) => (
                                        <li key={i} className="flex justify-between gap-4 text-[15px]">
                                            <span className="min-w-0">
                                                <span className="block font-bold leading-snug line-clamp-2">{it.name}</span>
                                                <span className="text-[14px] text-slate-600 dark:text-slate-300">{it.size ? `Size ${it.size} · ` : ""}{it.quantity} × {inr(it.price)}</span>
                                            </span>
                                            <span className="tabular-nums font-bold shrink-0">{inr(it.price * it.quantity)}</span>
                                        </li>
                                    ))}
                                </ul>
                                <ReceiptRule />
                                <dl className="flex flex-col gap-2">
                                    <ReceiptLine label="Items subtotal" value={inr(subtotal)} />
                                    {order.discountAmount > 0 && (
                                        <ReceiptLine label={`Discount${order.couponCode ? ` (${order.couponCode})` : ""}`} value={`- ${inr(order.discountAmount)}`} tone="text-hot dark:text-rose-400" />
                                    )}
                                    <ReceiptLine label="Delivery" value={order.shipping ? inr(order.shipping) : "Free"} />
                                    {order.codFee > 0 && (
                                        <ReceiptLine label="COD handling fee" value={inr(order.codFee)} />
                                    )}
                                </dl>
                                <ReceiptRule />
                                <dl><ReceiptLine label={isCod ? "Payable on delivery" : "Total paid"} value={inr(grandTotal)} strong /></dl>
                                <p className="mt-1.5 text-right text-[12px] text-slate-500 dark:text-slate-400">All prices inclusive of applicable GST</p>
                            </>
                        )}
                        <p className="mt-5 text-center text-[13px] font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">Thank you, visit again</p>
                    </Receipt>
                </div>
            </div>
        </main>
    );
}
