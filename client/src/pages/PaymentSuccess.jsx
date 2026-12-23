import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useDispatch } from "react-redux";
import { clearCart } from "../redux/cartSlice";
import { HiOutlineCheck, HiOutlineDownload, HiOutlineClipboardList } from "react-icons/hi";
import API, { downloadInvoice } from "../services/api";
import Receipt, { ReceiptHead, ReceiptLine, ReceiptRule } from "../components/brand/Receipt";
import { inr } from "../utils/priceBands";
import usePageTitle from "../hooks/usePageTitle";

const VALID_INVOICE_RE = /^EXT-\d{4}-\d+$/;

export default function PaymentSuccess() {
    usePageTitle("Payment received", { noindex: true });
    const location = useLocation();
    const dispatch = useDispatch();
    // Arrives either from the in-page Checkout (router state) or from the bank redirect (query string)
    const query = new URLSearchParams(location.search);
    const queryInvoice = (query.get("invoice") || "").trim();
    const safeQueryInvoice = VALID_INVOICE_RE.test(queryInvoice) ? queryInvoice : "";
    const state = {
        orderId: location.state?.orderId || query.get("orderId"),
        invoiceNumber: location.state?.invoiceNumber || safeQueryInvoice,
    };
    const [order, setOrder] = useState(null);
    const [orderStatus, setOrderStatus] = useState(state.orderId ? "loading" : "none"); // loading | ready | error | none
    const [downloading, setDownloading] = useState(false);
    const [downloadError, setDownloadError] = useState(false);
    const downloadTimerRef = useRef(null);

    useEffect(() => () => {
        if (downloadTimerRef.current) clearTimeout(downloadTimerRef.current);
    }, []);

    useEffect(() => {
        if (!state.orderId) {
            setOrder(null);
            setOrderStatus("none");
            return;
        }
        // Only clear the cart once per completed orderId so reloading a bookmarked receipt doesn't wipe a newer bag
        try {
            const key = `extractClearedOrder:${state.orderId}`;
            if (!sessionStorage.getItem(key)) {
                sessionStorage.setItem(key, "1");
                dispatch(clearCart());
            }
        } catch {
            dispatch(clearCart());
        }
        const controller = new AbortController();
        setOrder(null);
        setOrderStatus("loading");
        API.get(`/orders/${state.orderId}`, { signal: controller.signal })
            .then(({ data }) => {
                if (controller.signal.aborted) return;
                setOrder(data);
                setOrderStatus("ready");
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.code === "ERR_CANCELED") return;
                setOrderStatus("error");
            });
        return () => controller.abort();
    }, [state.orderId, dispatch]);

    const handleDownload = async () => {
        if (!order) return;
        setDownloading(true);
        setDownloadError(false);
        try {
            await downloadInvoice(order);
        } catch (err) {
            console.error("Invoice download error:", err);
            setDownloadError(true);
        }
        if (downloadTimerRef.current) clearTimeout(downloadTimerRef.current);
        downloadTimerRef.current = setTimeout(() => setDownloading(false), 1000);
    };

    const invoice = order?.invoiceNumber || state?.invoiceNumber;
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

    return (
        <main id="main-content" className="bg-sign text-ink dark:bg-night dark:text-[#ece8e1]">
            <div className="page-wrap py-12 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
                <div className="lg:col-span-6 lg:sticky lg:top-36">
                    <span className="inline-flex items-center justify-center w-16 h-16 bg-ink text-sign dark:bg-sign dark:text-ink border border-line mb-6" aria-hidden="true">
                        <HiOutlineCheck className="w-10 h-10" />
                    </span>
                    <h1 className="display text-[clamp(36px,11vw,84px)]">
                        {state.orderId ? "Paid. Packing it now." : "Order confirmation"}
                    </h1>
                    <p className="mt-5 max-w-xl text-[17px] sm:text-[19px] font-medium">
                        {state.orderId
                            ? "Your order is confirmed. When it leaves the shop, the courier and tracking number appear on your Orders page."
                            : "View your confirmed orders, invoices, and delivery tracking on your Orders page."}
                    </p>

                    <div className="mt-9 flex flex-col sm:flex-row gap-4">
                        <Link to="/orders" className="btn-primary text-[16px]">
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
                        Your invoice is also on your Orders page.{" "}
                        <Link to="/" className="tap font-medium underline underline-offset-4 hover:no-underline">Keep shopping</Link>
                    </p>
                </div>

                {/* The bill */}
                <div className="lg:col-span-5 lg:col-start-8 w-full max-w-[460px] mx-auto lg:mx-0">
                    <Receipt aria-live="polite">
                        <ReceiptHead />
                        <p className="mt-1 text-center text-[12px] font-semibold tracking-[0.08em] text-slate-600 dark:text-slate-300">GSTIN 36ANOPH4936K1ZI</p>
                        <ReceiptRule />
                        {(invoice || paidOnText || order?.razorpayPaymentId || deliverTo) && (
                            <dl className="flex flex-col gap-1.5">
                                {invoice && <ReceiptLine label="Invoice" value={invoice} />}
                                {paidOnText && <ReceiptLine label="Paid on (IST)" value={paidOnText} />}
                                {order?.razorpayPaymentId && <ReceiptLine label="Payment ID" value={order.razorpayPaymentId} className="break-all" />}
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
                            <p className="mt-5 text-[15px] text-slate-600 dark:text-slate-300">The itemised bill could not load here. It is on your Orders page.</p>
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
                                </dl>
                                <ReceiptRule />
                                {/* server: totalAmount = items - discount, shipping is charged on top */}
                                <dl><ReceiptLine label="Total paid" value={inr((order.totalAmount || 0) + (order.shipping || 0))} strong /></dl>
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
