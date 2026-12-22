import { useEffect, useState, useCallback, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { motion, AnimatePresence } from "framer-motion";
import { HiOutlineDownload, HiOutlineReply, HiOutlineX, HiOutlineShoppingCart, HiOutlineArrowLeft } from "react-icons/hi";
import API, { apiErrorMessage, downloadInvoice } from "../services/api";
import { usePrompt } from "../context/ConfirmContext";
import Receipt, { ReceiptHead, ReceiptRule } from "../components/brand/Receipt";
import usePageTitle from "../hooks/usePageTitle";
import useDialog from "../hooks/useDialog";
import { lockBodyScroll } from "../utils/scrollLock";
import { optimizeImageUrl } from "../utils/imageSrcSet";

// Status stamps: white = paid, mid grey = moving, black = done, light grey = closed, red = cancelled
const STATUS_STYLES = {
    paid: { bg: "bg-white", text: "text-ink", label: "Paid" },
    shipped: { bg: "bg-slate-300", text: "text-ink", label: "Shipped" },
    delivered: { bg: "bg-primary", text: "text-white", label: "Delivered" },
    "return-requested": { bg: "bg-slate-300", text: "text-ink", label: "Return requested" },
    "return-approved": { bg: "bg-slate-300", text: "text-ink", label: "Return approved" },
    "exchange-requested": { bg: "bg-slate-300", text: "text-ink", label: "Exchange requested" },
    returned: { bg: "bg-slate-200", text: "text-ink", label: "Returned" },
    exchanged: { bg: "bg-slate-200", text: "text-ink", label: "Exchanged" },
    cancelled: { bg: "bg-hot", text: "text-white", label: "Cancelled" },
};

export default function Orders() {
    usePageTitle("My orders", { noindex: true });
    const navigate = useNavigate();
    const prompt = usePrompt();
    const location = useLocation();

    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [modal, setModal] = useState(null); // { type: "return", orderId }
    const [reason, setReason] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [downloadingId, setDownloadingId] = useState(null);
    const [toast, setToast] = useState("");
    const toastTimerRef = useRef(null);
    const loadAbortRef = useRef(null);

    const showToast = useCallback((message, durationMs = 5000) => {
        setToast(message);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => setToast(""), durationMs);
    }, []);

    // Back from the bank (redirect-mode payment on phones) with something to explain
    useEffect(() => {
        const status = new URLSearchParams(location.search).get("payment");
        if (status === "pending") {
            showToast("We're confirming your payment. If money was deducted, the order will appear here within a few minutes. Please don't pay again.", 8000);
        } else if (status === "refunded") {
            showToast("An item sold out while you were paying. The order was cancelled and a full refund has been started.", 8000);
        } else {
            return;
        }
        navigate("/orders", { replace: true });
    }, [location.search, navigate, showToast]);

    const closeReturnModal = useCallback(() => setModal(null), []);
    const returnModalRef = useDialog(!!modal, closeReturnModal);

    useEffect(() => {
        if (!modal) return;
        return lockBodyScroll();
    }, [modal]);

    useEffect(() => () => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        loadAbortRef.current?.abort();
    }, []);

    const isSignedIn = useSelector((s) => !!s.auth.token);

    const loadOrders = useCallback(() => {
        loadAbortRef.current?.abort();
        const controller = new AbortController();
        loadAbortRef.current = controller;
        setLoadError(false);
        return API.get("/orders", { signal: controller.signal })
            .then(({ data }) => {
                if (!controller.signal.aborted) setOrders(Array.isArray(data) ? data : []);
            })
            .catch((err) => {
                if (controller.signal.aborted || err?.code === "ERR_CANCELED") return;
                setLoadError(true);
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false);
            });
    }, []);

    useEffect(() => {
        if (!isSignedIn) {
            navigate("/login?redirect=/orders", { replace: true });
            return;
        }
        loadOrders();
    }, [isSignedIn, navigate, loadOrders]);

    useEffect(() => {
        if (!loadError || !isSignedIn) return;
        const onOnline = () => { setLoading(true); loadOrders(); };
        window.addEventListener("online", onOnline);
        return () => window.removeEventListener("online", onOnline);
    }, [loadError, isSignedIn, loadOrders]);

    // Return window: 7 days from delivery (payment date for older orders)
    const canRequestAction = (order) => {
        if (order.status !== "delivered") return false;
        const from = order.deliveredAt || order.paidAt || order.createdAt;
        return Date.now() - new Date(from).getTime() <= 7 * 24 * 60 * 60 * 1000;
    };

    const openModal = (type, order) => {
        setReason("");
        setModal({ type, orderId: order._id, items: order.items });
    };

    const canCancel = (order) => {
        return order.status === "paid";
    };

    const handleCancelOrder = async (orderId) => {
        const reason = await prompt({
            title: "Cancel this order?",
            message: "Your items will be released and a full refund will be sent to your original payment method.",
            label: "Reason for cancelling (optional)",
            placeholder: "e.g. Ordered the wrong size",
            confirmLabel: "Cancel Order",
            cancelLabel: "Keep Order",
        });
        if (reason === null) return;
        setSubmitting(true);
        try {
            const { data } = await API.post(`/orders/${orderId}/cancel`, { reason });
            showToast(data.message || "Order cancelled successfully!");
            await loadOrders();
        } catch (err) {
            showToast(apiErrorMessage(err, "Cancellation failed. Please try again."));
        } finally {
            setSubmitting(false);
        }
    };

    const canSubmitRequest = modal && reason.trim();

    const handleSubmitRequest = async () => {
        if (!canSubmitRequest) return;
        setSubmitting(true);
        try {
            await API.post(`/orders/${modal.orderId}/${modal.type}`, { reason });
            showToast("Return request submitted successfully!");
            setModal(null);
            setReason("");
            await loadOrders();
        } catch (err) {
            showToast(apiErrorMessage(err, "Request failed. Please try again."));
        } finally {
            setSubmitting(false);
        }
    };

    const handleDownload = async (order) => {
        if (downloadingId === order._id) return;
        setDownloadingId(order._id);
        try {
            await downloadInvoice(order);
        } catch (err) {
            showToast(apiErrorMessage(err, "Could not generate the invoice. Please try again."));
        } finally {
            setDownloadingId(null);
        }
    };

    if (loading) {
        return (
            <main id="main-content" className="page-wrap py-16 min-h-[70dvh]">
                <div className="flex flex-col items-center justify-center min-h-[50dvh]">
                    <div className="w-12 h-12 border border-line border-t-primary rounded-full animate-spin" />
                    <p className="mt-4 text-[15px] text-slate-500 font-semibold">Loading your orders...</p>
                </div>
            </main>
        );
    }

    if (orders.length === 0) {
        return (
            <main id="main-content" className="page-wrap py-32 text-center min-h-[70dvh] flex flex-col items-center justify-center">
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col items-center gap-8">
                    <div className="w-full max-w-sm" aria-hidden="true">
                        <Receipt>
                            <ReceiptHead sub="No bills yet" />
                            <ReceiptRule />
                            <div className="space-y-2">
                                <div className="h-3 bg-slate-200 dark:bg-slate-700 w-4/5" />
                                <div className="h-3 bg-slate-200 dark:bg-slate-700 w-3/5" />
                            </div>
                        </Receipt>
                    </div>
                    <h1 className="display text-[40px] sm:text-[56px] text-slate-900 dark:text-white">
                        {loadError ? "Could not load your orders" : "No orders yet"}
                    </h1>
                    <p className="text-[16px] text-slate-600 dark:text-slate-400 max-w-md text-center leading-[1.7]">
                        {loadError
                            ? "We couldn't reach the store just now. Check your connection and try again."
                            : "When you buy something, its bill, delivery stamps and tracking number land here."}
                    </p>
                    <div className="flex flex-wrap justify-center gap-3">
                        {loadError ? (
                            <button type="button" onClick={() => { setLoading(true); loadOrders(); }} className="btn-primary">
                                Try again
                            </button>
                        ) : (
                            <>
                                <Link to="/shirts" className="btn-buy">Shop shirts</Link>
                                <Link to="/trousers" className="btn-primary">Shop trousers</Link>
                            </>
                        )}
                    </div>
                </motion.div>
            </main>
        );
    }

    return (
        <main id="main-content" className="page-wrap py-10 sm:py-16">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
                {/* Breadcrumb */}
                <nav aria-label="Breadcrumb" style={{ marginBottom: "21px" }} className="flex items-center gap-4">
                    <button type="button" onClick={() => navigate(-1)} className="flex items-center min-h-[44px] gap-1.5 text-[14px] font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0">
                        <HiOutlineArrowLeft className="w-4 h-4" /> Back
                    </button>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">|</span>
                    <ol className="flex items-center gap-2 text-[15px]">
                        <li><Link to="/" className="text-slate-400 hover:text-primary dark:hover:text-gold transition-colors tap">Home</Link></li>
                        <li aria-hidden="true" className="text-slate-300 dark:text-slate-600">/</li>
                        <li className="text-slate-900 dark:text-white font-semibold">My Orders</li>
                    </ol>
                </nav>

                <h1 className="display text-[40px] sm:text-[60px] text-slate-900 dark:text-white" style={{ marginBottom: "8px" }}>My Orders</h1>
                <p className="text-[16px] text-slate-500 dark:text-slate-400" style={{ marginBottom: "40px" }}>{orders.length} order{orders.length !== 1 ? "s" : ""}</p>

                <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
                    {orders.map((order) => {
                        const status = STATUS_STYLES[order.status] || STATUS_STYLES.paid;
                        const orderDate = new Date(order.paidAt || order.createdAt).toLocaleDateString("en-IN", {
                            day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata",
                        });
                        const canAct = canRequestAction(order);

                        return (
                            <motion.div
                                key={order._id}
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="bg-white dark:bg-slate-900 border border-line border-t-2 border-t-ink dark:border-t-sign"
                            >
                                {/* Order header: the top of the bill */}
                                <div className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-6 py-4 bg-slate-50 dark:bg-[var(--surface)] border-b border-line">
                                    <div className="flex flex-wrap items-center gap-4">
                                        <div>
                                            <p className="text-[14px] text-slate-400 font-semibold uppercase tracking-wider">Invoice</p>
                                            <p className="text-[15px] font-bold text-slate-900 dark:text-white">{order.invoiceNumber || "Pending"}</p>
                                        </div>
                                        <div className="hidden sm:block w-px h-8 bg-slate-200 dark:bg-slate-700" />
                                        <div>
                                            <p className="text-[14px] text-slate-400 font-semibold uppercase tracking-wider">Date</p>
                                            <p className="text-[15px] font-semibold text-slate-700 dark:text-slate-300">{orderDate}</p>
                                        </div>
                                        <div className="hidden sm:block w-px h-8 bg-slate-200 dark:bg-slate-700" />
                                        <div>
                                            <p className="text-[14px] text-slate-400 font-semibold uppercase tracking-wider">Total</p>
                                            <p className="text-[15px] font-medium text-slate-900 dark:text-white">₹{(order.totalAmount + (order.shipping || 0)).toLocaleString("en-IN")}</p>
                                        </div>
                                        {order.trackingNumber && (
                                            <>
                                                <div className="hidden sm:block w-px h-8 bg-slate-200 dark:bg-slate-700" />
                                                <div className="min-w-0">
                                                    <p className="text-[14px] text-slate-400 font-semibold uppercase tracking-wider">Tracking</p>
                                                    <p className="text-[14px] font-bold text-slate-800 dark:text-slate-200 break-words">
                                                        {order.carrierName}: <span className="font-mono text-[14px] break-all">{order.trackingNumber}</span>
                                                    </p>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                    <span className={`px-3 py-1 border border-line text-[14px] font-medium uppercase   ${status.bg} ${status.text}`} >
                                        {status.label}
                                    </span>
                                </div>

                                {/* Order Tracking Progress Timeline */}
                                {["paid", "shipped", "delivered"].includes(order.status) && (
                                    <div className="px-4 sm:px-6 py-5 bg-slate-50/50 dark:bg-slate-800/20 border-b border-line">
                                        <div className="max-w-md mx-auto relative isolate flex items-start justify-between text-[13px] sm:text-[14px] font-bold text-slate-400 dark:text-slate-500">
                                            {/* Connector line centered through the 28px (h-7) step squares */}
                                            <div className="absolute left-[14%] right-[14%] top-[13px] h-1 bg-slate-200 dark:bg-slate-700 z-0 rounded-full overflow-hidden">
                                                <div 
                                                    className="h-full bg-primary dark:bg-gold transition-all duration-500" 
                                                    style={{ 
                                                        width: order.status === "delivered" ? "100%" : order.status === "shipped" ? "50%" : "0%" 
                                                    }}
                                                />
                                            </div>

                                            {/* Steps */}
                                            {[
                                                { label: "Placed", key: "paid", active: true },
                                                { label: "Shipped", key: "shipped", active: ["shipped", "delivered"].includes(order.status) },
                                                { label: "Delivered", key: "delivered", active: order.status === "delivered" },
                                            ].map((step, idx) => (
                                                <div key={idx} className="flex flex-col items-center gap-1.5 px-2 relative z-10">
                                                    <div
                                                        className={`w-7 h-7 flex items-center justify-center border transition-all duration-300 ${
                                                            step.active
                                                                ? "border-line bg-sign text-ink "
                                                                : "border-line  bg-white dark:bg-slate-900"
                                                        }`}
                                                        aria-hidden="true"
                                                    >
                                                        {step.active && <span className="w-2 h-2 bg-ink" />}
                                                    </div>
                                                    <span className={step.active ? "text-slate-900 dark:text-white" : "text-slate-600 dark:text-slate-400"}>
                                                        {step.label}<span className="sr-only">{step.active ? ": done" : ": not yet"}</span>
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Order items */}
                                <div className="divide-y divide-line">
                                    {order.items.map((item, idx) => {
                                        const thumb = (item.images && item.images.length > 0 ? item.images[0] : "") || item.imageUrl;
                                        return (
                                            <div key={idx} className="flex items-center gap-3 sm:gap-4 px-4 sm:px-6 py-4">
                                                <div className="w-[56px] h-[70px] bg-slate-100 dark:bg-slate-900 rounded-lg overflow-hidden border border-line shrink-0">
                                                    {thumb ? (
                                                        <img src={optimizeImageUrl(thumb, 140)} alt={item.name} width={56} height={70} loading="lazy" decoding="async" className="w-full h-full object-cover object-center" />
                                                    ) : (
                                                        <div className="w-full h-full flex items-center justify-center">
                                                            <HiOutlineShoppingCart className="w-5 h-5 text-slate-400" aria-hidden="true" />
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-[15px] font-semibold text-slate-900 dark:text-white line-clamp-2">{item.name}</p>
                                                    <p className="text-[14px] text-slate-500 dark:text-slate-400">{item.size ? `Size ${item.size} · ` : ""}Qty: {item.quantity} × ₹{Number(item.price || 0).toLocaleString("en-IN")}</p>
                                                </div>
                                                <p className="text-[15px] font-bold text-slate-900 dark:text-white shrink-0 tabular-nums">
                                                    ₹{(item.price * item.quantity).toLocaleString("en-IN")}
                                                </p>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Order actions */}
                                <div className="flex flex-wrap items-center gap-3 px-5 sm:px-6 py-4 border-t border-line">
                                    {order.invoiceNumber && (
                                        <button
                                            onClick={() => handleDownload(order)}
                                            type="button"
                                            disabled={downloadingId === order._id}
                                            className="btn-primary text-[14px] px-4 py-2"
                                        >
                                            <HiOutlineDownload className="w-4 h-4" aria-hidden="true" />
                                            {downloadingId === order._id ? "Preparing PDF..." : "Download invoice"}
                                        </button>
                                    )}
                                    {canAct && !order.returnRejected && (
                                        <button
                                            onClick={() => openModal("return", order)}
                                            className="inline-flex items-center gap-2 min-h-[44px] px-4 border border-line text-[14px] font-medium text-slate-900 dark:text-white hover:bg-sign hover:text-ink transition-colors"
                                        >
                                            <HiOutlineReply className="w-4 h-4" />
                                            Request Return
                                        </button>
                                    )}
                                    {canCancel(order) && (
                                        <button
                                            type="button"
                                            disabled={submitting}
                                            onClick={() => handleCancelOrder(order._id)}
                                            className="inline-flex items-center gap-2 min-h-[44px] px-4 border border-hot dark:border-rose-400 text-[14px] font-medium text-hot dark:text-rose-400 hover:bg-hot hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            <HiOutlineX className="w-4 h-4" aria-hidden="true" />
                                            Cancel Order
                                        </button>
                                    )}
                                    {order.status === "return-approved" && (
                                        <p className="text-[14px] text-slate-600 dark:text-slate-300 font-semibold">Return approved. Our courier partner will arrange a doorstep pickup; your refund starts once the items reach us and are checked.</p>
                                    )}
                                    {!canAct && ["return-requested", "exchange-requested"].includes(order.status) && (
                                        <p className="text-[14px] text-slate-600 dark:text-slate-300 font-semibold">Your request is being processed</p>
                                    )}
                                    {order.status === "cancelled" && (
                                        <p className="text-[14px] text-rose-600 dark:text-rose-400 font-semibold">This order has been cancelled{order.cancelReason ? `: ${order.cancelReason}` : ""}</p>
                                    )}
                                    {order.refund?.status && (
                                        <p className={`text-[14px] font-semibold ${order.refund.status === "processed" ? "text-emerald" : order.refund.status === "failed" ? "text-rose-600 dark:text-rose-400" : "text-slate-600 dark:text-slate-300"}`}>
                                            {order.refund.status === "processed"
                                                ? `Refund of ₹${Number(order.refund.amount || 0).toLocaleString("en-IN")} completed`
                                                : order.refund.status === "failed"
                                                    ? "Refund is being handled by our team"
                                                    : `Refund of ₹${Number(order.refund.amount || 0).toLocaleString("en-IN")} initiated (5-7 business days)`}
                                        </p>
                                    )}
                                </div>
                            </motion.div>
                        );
                    })}
                </div>
            </motion.div>

            {/* Toast */}
            <AnimatePresence>
                {toast && (
                    <motion.div
                        role="status"
                        aria-live="polite"
                        initial={{ opacity: 0, y: 30 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 30 }}
                        className="fixed inset-x-4 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:max-w-md bottom-[max(1.5rem,env(safe-area-inset-bottom))] bg-slate-900 text-white dark:bg-[#ece8e1] dark:text-[#12110f] border border-line px-5 py-3.5 rounded-[14px] text-[14px] font-semibold text-center shadow-2xl z-[80]"
                    >
                        {toast}
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Return Modal */}
            <AnimatePresence>
                {modal && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-slate-900/70 z-[70] flex items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
                        onClick={closeReturnModal}
                    >
                        <motion.div
                            ref={returnModalRef}
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="return-modal-title"
                            initial={{ scale: 0.95, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            exit={{ scale: 0.95, opacity: 0 }}
                            className="bg-white dark:bg-slate-800 rounded-[20px] shadow-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain p-5 sm:p-7 border border-line"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between mb-5">
                                <h2 id="return-modal-title" className="text-[20px] font-medium text-slate-900 dark:text-white">
                                    Request Return
                                </h2>
                                <button type="button" onClick={closeReturnModal} aria-label="Close return dialog" className="w-11 h-11 flex items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer">
                                    <HiOutlineX className="w-5 h-5 text-slate-500 dark:text-slate-300" aria-hidden="true" />
                                </button>
                            </div>
                            <label htmlFor="return-reason" className="block text-[14px] text-slate-500 dark:text-slate-400 mb-3 leading-relaxed">
                                Please tell us why you'd like to return this order. Refund will be processed within 5-7 business days.
                            </label>
                            <textarea
                                id="return-reason"
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                                placeholder="e.g. Size doesn't fit, damaged product..."
                                rows={4}
                                className="w-full border border-control rounded-[14px] p-4 text-[16px] sm:text-[15px] text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-900 resize-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all mb-6"
                            />
                            <div className="flex gap-3">
                                <button
                                    type="button"
                                    onClick={closeReturnModal}
                                    className="flex-1 min-h-[44px] py-3 rounded-full border border-line text-[14px] font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSubmitRequest}
                                    disabled={!canSubmitRequest || submitting}
                                    className="flex-1 min-h-[44px] py-3 rounded-full bg-primary text-white hover:bg-primary-dark dark:bg-sign dark:text-ink dark:hover:bg-white text-[14px] font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                                >
                                    {submitting ? "Submitting..." : "Submit Request"}
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </main>
    );
}
