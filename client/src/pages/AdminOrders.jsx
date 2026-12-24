import { useState, useEffect, useRef, useCallback, Fragment } from "react";
import API, { apiErrorMessage } from "../services/api";
import { useConfirm, usePrompt } from "../context/ConfirmContext";
import useDialog from "../hooks/useDialog";
import { lockBodyScroll } from "../utils/scrollLock";
import { motion, AnimatePresence } from "framer-motion";
import {
    HiOutlineClipboardList, HiOutlineRefresh, HiOutlineReply, HiOutlineTruck,
    HiOutlineCheck, HiOutlineX, HiOutlineChevronDown, HiOutlineSearch,
    HiOutlineExclamation, HiOutlineShoppingCart, HiOutlineExternalLink
} from "react-icons/hi";

const STUCK_REFUND_MS = 10 * 60 * 1000;
// The server sends at most 200 at a time. An order arriving mid-way can shift one onto two pages, hence the Map.
const fetchEveryOrder = async (signal) => {
    const byId = new Map();
    for (let page = 1, pages = 1; page <= pages; page += 1) {
        const { data } = await API.get("/orders/admin", {
            params: { page, limit: 200 },
            ...(signal ? { signal } : {}),
        });
        pages = data.pages;
        for (const order of data.orders) byId.set(order._id, order);
    }
    return [...byId.values()];
};

// Cash on Delivery refunds are paid by hand, only for parcels that were delivered and came back
const canRecordCodRefund = (order) =>
    order.paymentMethod === "cod" && order.status === "returned" && Boolean(order.deliveredAt || order.returnReason) && order.refund?.status !== "processed";

const canInitiateOrRetryRefund = (order) => {
    if (order.paymentMethod === "cod") return false;
    if (!["cancelled", "returned"].includes(order.status) || !order.razorpayPaymentId) return false;
    const status = order.refund?.status;
    if (!status || status === "failed") return true;
    if (status === "pending" && !order.refund.razorpayRefundId && order.refund.requestedAt) {
        return Date.now() - new Date(order.refund.requestedAt).getTime() > STUCK_REFUND_MS;
    }
    return false;
};

const STATUS_CONFIG = {
    paid: { bg: "bg-emerald-50", text: "text-emerald-700", label: "Paid" },
    shipped: { bg: "bg-blue-50", text: "text-blue-700", label: "Shipped" },
    delivered: { bg: "bg-indigo-50", text: "text-indigo-700", label: "Delivered" },
    "return-requested": { bg: "bg-amber-50", text: "text-amber-700", label: "Return Req." },
    "return-approved": { bg: "bg-amber-50", text: "text-amber-700", label: "Return Approved" },
    "exchange-requested": { bg: "bg-orange-50", text: "text-orange-700", label: "Exchange Req." },
    returned: { bg: "bg-slate-100", text: "text-slate-600", label: "Returned" },
    exchanged: { bg: "bg-slate-100", text: "text-slate-600", label: "Exchanged" },
    failed: { bg: "bg-rose-50", text: "text-rose-700", label: "Failed" },
    cancelled: { bg: "bg-rose-50", text: "text-rose-700", label: "Cancelled" },
};

const FILTERS = [
    { key: "all", label: "All" },
    { key: "paid", label: "Paid" },
    { key: "shipped", label: "Shipped" },
    { key: "delivered", label: "Delivered" },
    { key: "returns", label: "Returns" },
];

export default function AdminOrders() {
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState("all");
    const [search, setSearch] = useState("");
    const [expandedId, setExpandedId] = useState(null);
    const [updatingIds, setUpdatingIds] = useState(() => new Set());
    const [toast, setToast] = useState("");
    const [stats, setStats] = useState(null);
    const confirm = useConfirm();
    const prompt = usePrompt();
    const toastTimerRef = useRef(null);

    const setRowBusy = useCallback((id, busy) => {
        setUpdatingIds((prev) => {
            const next = new Set(prev);
            if (busy) next.add(id);
            else next.delete(id);
            return next;
        });
    }, []);

    const showToast = useCallback((message) => {
        setToast(message);
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => setToast(""), 5000);
    }, []);

    useEffect(() => () => {
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    }, []);

    // Shipping details modal state
    const [shippingModal, setShippingModal] = useState(null); // { orderId }
    const [carrierName, setCarrierName] = useState("");
    const [trackingNumber, setTrackingNumber] = useState("");

    const isShippingSaving = Boolean(shippingModal && updatingIds.has(shippingModal.orderId));
    const closeShippingModal = useCallback(() => {
        if (isShippingSaving) return;
        setShippingModal(null);
        setCarrierName("");
        setTrackingNumber("");
    }, [isShippingSaving]);
    const shipDialogRef = useDialog(Boolean(shippingModal), closeShippingModal);

    useEffect(() => {
        if (!shippingModal) return;
        return lockBodyScroll();
    }, [shippingModal]);

    const fetchSeqRef = useRef(0);
    const fetchAbortRef = useRef(null);

    const fetchOrders = useCallback(async () => {
        fetchAbortRef.current?.abort();
        const controller = new AbortController();
        fetchAbortRef.current = controller;
        const seq = ++fetchSeqRef.current;
        try {
            const [data, statsRes] = await Promise.all([
                fetchEveryOrder(controller.signal),
                API.get("/orders/admin/stats", { signal: controller.signal }).catch(() => ({ data: null })),
            ]);
            if (controller.signal.aborted || seq !== fetchSeqRef.current) return;
            setOrders(data);
            setStats(statsRes.data);
        } catch (err) {
            if (controller.signal.aborted || err?.code === "ERR_CANCELED" || seq !== fetchSeqRef.current) return;
            showToast(apiErrorMessage(err, "Failed to load orders"));
        } finally {
            if (!controller.signal.aborted && seq === fetchSeqRef.current) setLoading(false);
        }
    }, [showToast]);

    useEffect(() => {
        fetchOrders();
        return () => { fetchAbortRef.current?.abort(); };
    }, [fetchOrders]);

    const filtered = orders.filter((o) => {
        const q = search.trim().toLowerCase();
        const matchSearch = !q ||
            (o.invoiceNumber || "").toLowerCase().includes(q) ||
            (o.userName || "").toLowerCase().includes(q) ||
            (o.userEmail || "").toLowerCase().includes(q);
        if (filter === "all") return matchSearch;
        if (filter === "returns") return matchSearch && ["return-requested", "return-approved", "returned", "exchange-requested"].includes(o.status);
        return matchSearch && o.status === filter;
    });

    const handleStatusUpdate = async (order, newStatus, label) => {
        const orderId = order._id;
        const currentStatus = order.status;
        const isCod = order.paymentMethod === "cod";
        if (updatingIds.has(orderId)) return;
        if (newStatus === "cancelled") {
            const ok = await confirm(isCod
                ? "Cancel this Cash on Delivery order? Stock will be restored immediately."
                : "Cancel this order? Stock will be restored and a full Razorpay refund will be initiated immediately.");
            if (!ok) return;
        } else if (newStatus === "returned" && currentStatus === "shipped") {
            const ok = await confirm(isCod
                ? "Mark this COD shipment as RTO (returned undelivered)? Stock will be restored."
                : "Mark this shipment as RTO (returned undelivered)? Stock will be restored and a full refund will be initiated.");
            if (!ok) return;
        } else if (newStatus === "returned") {
            const ok = await confirm(`${label || newStatus}: the returned items go back into stock.${isCod ? "" : " You start the refund in the next step."} Continue?`);
            if (!ok) return;
        } else if (newStatus === "return-requested") {
            const ok = await confirm("Record a return request for this order? Use this when the customer has written to you about a return.");
            if (!ok) return;
        } else if (newStatus === "delivered" && currentStatus === "return-approved") {
            const ok = await confirm("Close this return approval without refunding? The order will revert to Delivered.");
            if (!ok) return;
        }
        setRowBusy(orderId, true);
        try {
            const { data } = await API.put(`/orders/${orderId}/status`, { status: newStatus });
            showToast(data.message || `Order updated to "${newStatus}"`);
            await fetchOrders();
        } catch (err) {
            showToast(apiErrorMessage(err, "Update failed"));
            if (err.response?.status === 409) fetchOrders();
        } finally {
            setRowBusy(orderId, false);
        }
    };

    const handleRetryRefund = async (orderId) => {
        if (updatingIds.has(orderId)) return;
        if (!(await confirm("Refund the customer in full through Razorpay? This cannot be undone."))) return;
        setRowBusy(orderId, true);
        try {
            const { data } = await API.post(`/orders/${orderId}/refund`);
            showToast(data.message || "Refund initiated");
            await fetchOrders();
        } catch (err) {
            showToast(apiErrorMessage(err, "Refund failed"));
            if (err.response?.status === 409) fetchOrders();
        } finally {
            setRowBusy(orderId, false);
        }
    };

    const handleRecordRefund = async (orderId, amount) => {
        if (updatingIds.has(orderId)) return;
        const reference = await prompt({
            title: "Record refund",
            message: `Send ₹${amount.toLocaleString("en-IN")} to the customer by UPI or bank first, then enter the payment reference.`,
            label: "Payment reference",
            confirmLabel: "Record refund",
        });
        if (!reference) return;
        setRowBusy(orderId, true);
        try {
            const { data } = await API.post(`/orders/${orderId}/refund`, { reference });
            showToast(data.message || "Refund recorded");
            await fetchOrders();
        } catch (err) {
            showToast(apiErrorMessage(err, "Could not record the refund"));
        } finally {
            setRowBusy(orderId, false);
        }
    };

    const handleShipOrderSubmit = async (e) => {
        e.preventDefault();
        if (!shippingModal) return;
        const carrier = carrierName.trim();
        const tracking = trackingNumber.trim();
        if (!carrier || !tracking) {
            showToast("Please enter both carrier name and tracking number.");
            return;
        }

        const { orderId } = shippingModal;
        if (updatingIds.has(orderId)) return;
        setRowBusy(orderId, true);
        try {
            await API.put(`/orders/${orderId}/status`, {
                status: "shipped",
                carrierName: carrier,
                trackingNumber: tracking,
            });
            showToast('Order updated to "shipped"');
            setShippingModal(null);
            setCarrierName("");
            setTrackingNumber("");
            await fetchOrders();
        } catch (err) {
            showToast(apiErrorMessage(err, "Shipping update failed"));
            if (err.response?.status === 409) {
                setShippingModal(null);
                fetchOrders();
            }
        } finally {
            setRowBusy(orderId, false);
        }
    };

    const getNextActions = (status) => {
        switch (status) {
            case "paid": return [
                { label: "Mark Shipped", value: "shipped", icon: HiOutlineTruck },
                { label: "Cancel Order", value: "cancelled", icon: HiOutlineX, danger: true },
            ];
            case "shipped": return [
                { label: "Mark Delivered", value: "delivered", icon: HiOutlineCheck },
                { label: "Mark RTO", value: "returned", icon: HiOutlineReply, danger: true },
            ];
            case "delivered": return [
                { label: "Record Return", value: "return-requested", icon: HiOutlineReply },
            ];
            case "return-requested": return [
                { label: "Approve Return", value: "return-approved", icon: HiOutlineCheck },
                { label: "Reject", value: "delivered", icon: HiOutlineX, danger: true },
            ];
            case "return-approved": return [
                { label: "Mark Items Received", value: "returned", icon: HiOutlineReply },
                { label: "Close Return", value: "delivered", icon: HiOutlineX, danger: true },
            ];
            case "exchange-requested": return [
                { label: "Reject", value: "delivered", icon: HiOutlineX, danger: true },
            ];
            default: return [];
        }
    };

    // Action buttons for an order row (shared by the desktop column and the phone layout)
    const renderActions = (order, actions, align) => {
        const busy = updatingIds.has(order._id);
        const showRefundBtn = canInitiateOrRetryRefund(order);
        const showRecordBtn = canRecordCodRefund(order);
        return (
        <div className={`flex items-center gap-1.5 flex-wrap ${align}`}>
            {actions.map((a) => (
                <button
                    key={a.value}
                    type="button"
                    onClick={() => {
                        if (a.value === "shipped") {
                            setShippingModal({ orderId: order._id });
                        } else {
                            handleStatusUpdate(order, a.value, a.label);
                        }
                    }}
                    disabled={busy}
                    className={`inline-flex items-center min-h-[44px] gap-1.5 px-3 py-1.5 rounded-lg text-[14px] font-bold whitespace-nowrap transition-colors disabled:opacity-50 ${
                        a.danger
                            ? "bg-rose-50 text-rose-600 hover:bg-rose-100"
                            : "bg-primary/10 text-primary hover:bg-primary/20"
                    }`}
                >
                    <a.icon className="w-3.5 h-3.5" aria-hidden="true" />
                    {busy ? "..." : a.label}
                </button>
            ))}
            {showRefundBtn && (
                <button
                    type="button"
                    onClick={() => handleRetryRefund(order._id)}
                    disabled={busy}
                    className="inline-flex items-center min-h-[44px] gap-1.5 px-3 py-1.5 rounded-lg text-[14px] font-bold whitespace-nowrap bg-amber-50 text-amber-700 hover:bg-amber-100 disabled:opacity-50"
                >
                    <HiOutlineRefresh className="w-3.5 h-3.5" aria-hidden="true" />
                    {busy ? "..." : order.refund?.status ? "Retry refund" : "Initiate refund"}
                </button>
            )}
            {showRecordBtn && (
                <button
                    type="button"
                    onClick={() => handleRecordRefund(order._id, (order.totalAmount || 0) + (order.shipping || 0) + (order.codFee || 0))}
                    disabled={busy}
                    className="inline-flex items-center min-h-[44px] gap-1.5 px-3 py-1.5 rounded-lg text-[14px] font-bold whitespace-nowrap bg-amber-50 text-amber-700 hover:bg-amber-100 disabled:opacity-50"
                >
                    <HiOutlineRefresh className="w-3.5 h-3.5" aria-hidden="true" />
                    {busy ? "..." : "Record refund"}
                </button>
            )}
            {actions.length === 0 && !showRefundBtn && !showRecordBtn && <span className="text-[14px] text-slate-400">No actions</span>}
        </div>
        );
    };

    // Revenue comes from the server so every admin screen uses the same definition
    const totalOrders = stats?.totalOrders ?? orders.length;
    const pendingReturns = stats?.pendingReturns ?? orders.filter((o) => o.status === "return-requested").length;
    const totalRevenue = stats?.revenue ?? 0;

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-[50vh]">
                <div className="w-10 h-10 border border-line border-t-primary rounded-full animate-spin" />
            </div>
        );
    }

    return (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
            {/* Header */}
            <div className="mb-8">
                <h2 className="text-[24px] sm:text-[30px] font-extrabold tracking-tight text-slate-900 mb-1.5">Order Management</h2>
                <p style={{ fontSize: "16px", color: "#4a4a4a" }}>{totalOrders} total order{totalOrders !== 1 ? "s" : ""}</p>
            </div>

            {/* Stat Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-5 mb-10">
                {[
                    { label: "Total Orders", value: totalOrders, icon: HiOutlineClipboardList },
                    { label: "Revenue", value: `₹${totalRevenue.toLocaleString("en-IN")}`, icon: HiOutlineShoppingCart },
                    { label: "Pending Returns", value: pendingReturns, icon: HiOutlineReply, alert: pendingReturns > 0 },
                ].map((c) => (
                    <div key={c.label} className="bg-white rounded-2xl border border-line p-4 sm:p-6 relative min-w-0">
                        {c.alert && <span className="absolute top-4 right-4 w-2.5 h-2.5 bg-rose-500 rounded-full animate-pulse" />}
                        <div className="w-10 h-10 bg-primary border border-line flex items-center justify-center mb-3 sm:mb-4">
                            <c.icon className="w-5 h-5 text-white" />
                        </div>
                        <p className="text-[12px] sm:text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-1">{c.label}</p>
                        <p className="text-[22px] sm:text-[28px] font-medium text-slate-900 leading-tight tabular-nums break-words">{c.value}</p>
                    </div>
                ))}
            </div>

            {/* Search + Filters */}
            <div className="flex flex-col xl:flex-row gap-4 mb-8">
                <div className="relative flex-1 min-w-0">
                    <HiOutlineSearch className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                    <input
                        type="text" placeholder="Search by invoice, name, or email..." value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="w-full bg-white border border-control pl-11 pr-4 py-3 text-[16px] sm:text-[15px] text-slate-900 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all placeholder:text-slate-400"
                    />
                </div>
                <div className="flex gap-1.5 bg-white border border-line rounded-xl p-1.5 overflow-x-auto max-w-full">
                    {FILTERS.map((f) => (
                        <button key={f.key} type="button" onClick={() => setFilter(f.key)}
                            className={`shrink-0 min-h-[44px] px-4 py-2 text-[14px] font-bold rounded-lg whitespace-nowrap transition-all ${filter === f.key ? "bg-primary text-white shadow-sm" : "text-slate-500 hover:text-slate-700 hover:bg-slate-50"}`}>
                            {f.label}
                            {f.key === "returns" && pendingReturns > 0 && <span className="ml-1.5 bg-rose-500 text-white text-[12px] font-bold px-1.5 py-0.5 rounded-full">{pendingReturns}</span>}
                        </button>
                    ))}
                </div>
            </div>

            {/* Orders Table */}
            <div className="bg-white rounded-2xl border border-line overflow-hidden overflow-x-auto" style={{ marginTop: "8px" }}>
                <table className="w-full text-[15px]">
                    <thead>
                        <tr className="border-b border-line">
                            <th className="text-left px-3.5 sm:px-5 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider">Invoice</th>
                            <th className="text-left px-4 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden md:table-cell">Customer</th>
                            <th className="text-left px-4 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden xl:table-cell">Date</th>
                            <th className="text-right px-4 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden md:table-cell">Total</th>
                            <th className="text-center px-4 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden md:table-cell">Status</th>
                            <th className="text-right px-4 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden md:table-cell">Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filtered.map((order) => {
                            const st = STATUS_CONFIG[order.status] || { bg: "bg-slate-100", text: "text-slate-700", label: order.status || "Unknown" };
                            const isCod = order.paymentMethod === "cod";
                            const orderTotal = (order.totalAmount || 0) + (order.shipping || 0) + (order.codFee || 0);
                            const trackUrl = order.trackingUrl;
                            const actions = getNextActions(order.status);
                            const isExpanded = expandedId === order._id;
                            const hasReason = order.returnReason || order.exchangeReason || order.cancelReason;
                            const isActionable = ["return-requested", "return-approved", "exchange-requested"].includes(order.status);

                            return (
                                <Fragment key={order._id}>
                                <tr className={`border-b border-line last:border-0 transition-colors ${isExpanded ? "bg-slate-50/70" : isActionable ? "bg-amber-50/30" : "hover:bg-slate-50/60"}`}>
                                    <td className="px-3.5 sm:px-5 py-4">
                                        <button type="button" aria-expanded={isExpanded} onClick={() => setExpandedId(isExpanded ? null : order._id)} className="text-left group min-h-[44px] inline-flex flex-col justify-center">
                                            <p className="text-[14px] font-bold text-slate-900 group-hover:text-primary transition-colors flex items-center gap-1.5 whitespace-nowrap">
                                                {order.invoiceNumber || "Pending"}
                                                {isCod && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px] font-bold uppercase">COD</span>}
                                                {order.isGuest && <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-bold uppercase">Guest</span>}
                                                <HiOutlineChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${isExpanded ? "rotate-180" : ""}`} aria-hidden="true" />
                                            </p>
                                            <p className="text-[14px] text-slate-400 md:hidden">{order.userName || "Guest"}</p>
                                        </button>
                                        <div className="md:hidden mt-2 space-y-2.5">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className={`inline-flex px-2.5 py-1 rounded-lg text-[13px] font-bold uppercase tracking-wide ${st.bg} ${st.text}`}>{order.status === "paid" && isCod ? "COD Confirmed" : st.label}</span>
                                                <span className="font-bold text-slate-900 text-[15px] tabular-nums">₹{orderTotal.toLocaleString("en-IN")}</span>
                                            </div>
                                            {renderActions(order, actions, "justify-start")}
                                        </div>
                                    </td>
                                    <td className="px-4 py-4 hidden md:table-cell">
                                        <p className="text-[14px] font-semibold text-slate-900">{order.userName || "Guest"}</p>
                                        <p className="text-[13px] text-slate-400 truncate max-w-[160px]">{order.userEmail || "No email"}</p>
                                    </td>
                                    <td className="px-4 py-4 hidden xl:table-cell text-[14px] text-slate-500 whitespace-nowrap">
                                        {new Date(order.paidAt || order.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                                    </td>
                                    <td className="px-4 py-4 text-right hidden md:table-cell whitespace-nowrap">
                                        <span className="font-bold text-slate-900 text-[15px] tabular-nums">₹{orderTotal.toLocaleString("en-IN")}</span>
                                        {(order.shipping || 0) > 0 && <p className="text-[13px] text-slate-400">+₹{order.shipping} ship</p>}
                                        {(order.codFee || 0) > 0 && <p className="text-[13px] text-amber-700">+₹{order.codFee} COD</p>}
                                    </td>
                                    <td className="px-4 py-4 text-center hidden md:table-cell">
                                        <span className={`inline-flex px-2.5 py-1 rounded-lg text-[13px] font-bold uppercase tracking-wide whitespace-nowrap ${st.bg} ${st.text}`}>
                                            {order.status === "paid" && isCod ? "COD Confirmed" : st.label}
                                        </span>
                                    </td>
                                    <td className="px-4 py-4 text-right hidden md:table-cell">
                                        {renderActions(order, actions, "justify-end")}
                                    </td>
                                </tr>
                                {isExpanded && (
                                    <tr className="border-b border-line bg-slate-50/70">
                                        <td colSpan={6} className="px-3 sm:px-5 py-5">
                                            <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                                                <div className="min-w-0 space-y-2.5">
                                                    <p className="text-[14px] font-bold text-slate-400 uppercase tracking-wider">Items</p>
                                                    {order.items.map((item, i) => (
                                                            <div key={i} className="flex items-center gap-3">
                                                                <div className="w-9 h-11 bg-slate-100 rounded-lg overflow-hidden shrink-0 border border-line">
                                                                    {(item.images?.[0] || item.imageUrl) ? <img src={item.images?.[0] || item.imageUrl} alt={item.name} className="w-full h-full object-cover" /> : <HiOutlineShoppingCart className="w-4 h-4 text-slate-300 m-auto mt-3" />}
                                                                </div>
                                                                <div className="flex-1 min-w-0">
                                                                    <p className="text-[14px] font-semibold text-slate-800 line-clamp-2">{item.name}</p>
                                                                    <p className="text-[14px] text-slate-400">{item.size ? `Size ${item.size} · ` : ""}Qty: {item.quantity} × ₹{item.price?.toLocaleString("en-IN")}</p>
                                                                </div>
                                                                <p className="text-[14px] font-bold text-slate-700 shrink-0 tabular-nums">₹{(item.price * item.quantity).toLocaleString("en-IN")}</p>
                                                            </div>
                                                        ))}
                                                    <div className="flex flex-wrap justify-between gap-2 pt-2 mt-1 border-t border-line text-[14px]">
                                                        <span className="text-slate-500 break-words">
                                                            {order.discountAmount ? `Discount (${order.couponCode}) −₹${order.discountAmount.toLocaleString("en-IN")} · ` : ""}
                                                            Shipping {order.shipping ? `₹${order.shipping.toLocaleString("en-IN")}` : "free"}
                                                            {order.codFee ? ` · COD fee ₹${order.codFee.toLocaleString("en-IN")}` : ""}
                                                        </span>
                                                        <span className="font-bold text-slate-900 shrink-0 tabular-nums">Total ₹{orderTotal.toLocaleString("en-IN")}</span>
                                                    </div>
                                                </div>
                                                <div className="min-w-0 space-y-3">
                                                    {order.shippingAddress && order.shippingAddress.street && (
                                                            <div className="bg-white rounded-xl p-3 border border-line text-[14px] text-slate-600 break-words">
                                                                <p className="font-bold text-slate-800 mb-1 flex items-center gap-1.5">
                                                                    <HiOutlineTruck className="w-4 h-4 text-primary shrink-0" /> Delivery Details
                                                                </p>
                                                                <p>
                                                                    <strong>Recipient:</strong> {order.shippingAddress.name} ({order.shippingAddress.phone})
                                                                </p>
                                                                <p>
                                                                    <strong>Address:</strong> {order.shippingAddress.street}, {order.shippingAddress.city}, {order.shippingAddress.state} - {order.shippingAddress.pincode}, {order.shippingAddress.country}
                                                                </p>
                                                            </div>
                                                        )}
                                                        {(order.carrierName || order.trackingNumber) && (
                                                            <div className="bg-blue-50 rounded-xl p-3 border border-blue-200 text-[14px] text-blue-900 break-words">
                                                                <p className="font-bold uppercase tracking-wider text-[12px] mb-0.5">Shipment Tracking</p>
                                                                <p>
                                                                    <strong>{order.carrierName || "Carrier"}:</strong>{" "}
                                                                    {trackUrl ? (
                                                                        <a href={trackUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4 hover:no-underline break-all font-mono">
                                                                            {order.trackingNumber}
                                                                            <HiOutlineExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                                                        </a>
                                                                    ) : (
                                                                        <span className="break-all">{order.trackingNumber || "N/A"}</span>
                                                                    )}
                                                                </p>
                                                            </div>
                                                        )}
                                                        {order.exchangeItems?.length > 0 && (
                                                            <div className="p-2.5 bg-orange-50 rounded-lg border border-orange-200 text-[14px] text-orange-800 break-words">
                                                                <p className="text-[14px] font-bold uppercase tracking-wider mb-0.5">Size exchange{order.status === "exchange-requested" ? " (replacement reserved)" : ""}</p>
                                                                {order.exchangeItems.map((x, i) => (
                                                                    <p key={i}>{x.name} × {x.quantity}: {x.fromSize || "no size"} → {x.toSize}</p>
                                                                ))}
                                                            </div>
                                                        )}
                                                        {order.refund?.status && (
                                                            <div className={`p-2.5 rounded-lg border text-[14px] break-words ${order.refund.status === "failed" ? "bg-rose-50 border-rose-200 text-rose-800" : "bg-emerald-50 border-emerald-200 text-emerald-800"}`}>
                                                                <p className="text-[14px] font-bold uppercase tracking-wider mb-0.5">Refund {order.refund.status}</p>
                                                                <p className="break-all">₹{Number(order.refund.amount || 0).toLocaleString("en-IN")}{order.refund.razorpayRefundId || order.refund.reference ? ` · ${order.refund.razorpayRefundId || order.refund.reference}` : ""}</p>
                                                                {order.refund.error && <p>{order.refund.error}</p>}
                                                            </div>
                                                        )}
                                                        {hasReason && (
                                                            <div className="flex items-start gap-2 p-2.5 bg-amber-50 rounded-lg border border-amber-200">
                                                                <HiOutlineExclamation className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                                                <div className="min-w-0 break-words">
                                                                    <p className="text-[14px] font-bold text-amber-700 uppercase tracking-wider mb-0.5">
                                                                        {order.returnReason ? "Return Reason" : order.exchangeReason ? "Exchange Reason" : "Cancellation Reason"}
                                                                    </p>
                                                                    <p className="text-[14px] text-amber-800">{order.returnReason || order.exchangeReason || order.cancelReason}</p>
                                                                </div>
                                                            </div>
                                                        )}
                                                </div>
                                            </div>
                                        </td>
                                    </tr>
                                )}
                                </Fragment>
                            );
                        })}
                        {filtered.length === 0 && (
                            <tr>
                                <td colSpan={6} className="px-6 py-20 text-center">
                                    <HiOutlineClipboardList className="w-10 h-10 text-slate-200 mx-auto mb-3" />
                                    <p className="text-[16px] font-semibold text-slate-900 mb-1">{search || filter !== "all" ? "No matching orders" : "No orders yet"}</p>
                                    <p className="text-[14px] text-slate-400">{search || filter !== "all" ? "Try clearing your search or choosing another status filter." : "Orders will appear here once customers make purchases."}</p>
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {/* Toast */}
            <AnimatePresence>
                {toast && (
                    <motion.div
                        role="status"
                        aria-live="polite"
                        initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 30 }}
                        className="fixed inset-x-4 sm:inset-x-auto sm:left-1/2 lg:left-[calc(50%+120px)] sm:-translate-x-1/2 bottom-[max(1.5rem,env(safe-area-inset-bottom))] max-w-[calc(100vw-2rem)] sm:max-w-md text-center bg-slate-900 text-white px-5 py-3.5 rounded-[14px] text-[14px] font-semibold shadow-2xl z-[80]"
                    >
                        {toast}
                    </motion.div>
                )}
            </AnimatePresence>
            {/* Shipping Details Modal */}
            <AnimatePresence>
                {shippingModal && (
                    <div
                        className="fixed inset-0 bg-slate-900/70 flex items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))] z-[70]"
                        onClick={closeShippingModal}
                    >
                        <motion.div
                            ref={shipDialogRef}
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="ship-modal-title"
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.95 }}
                            onClick={(e) => e.stopPropagation()}
                            className="bg-white rounded-[20px] max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-contain p-5 sm:p-6 shadow-2xl border border-line"
                        >
                            <h3 id="ship-modal-title" className="text-[18px] font-medium text-slate-900 mb-2">Ship Order</h3>
                            <p className="text-[14px] text-slate-500 mb-4">
                                Enter the carrier and tracking details below to notify the customer.
                            </p>
                            <form onSubmit={handleShipOrderSubmit} className="flex flex-col gap-4">
                                <div>
                                    <label htmlFor="ship-carrier" className="block text-[14px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                                        Carrier Name
                                    </label>
                                    <input
                                        id="ship-carrier"
                                        type="text"
                                        value={carrierName}
                                        onChange={(e) => setCarrierName(e.target.value)}
                                        placeholder="e.g. BlueDart, Delhivery, DTDC"
                                        maxLength={100}
                                        className="w-full bg-slate-50 border border-control rounded-xl px-4 py-3 text-[16px] sm:text-[15px] text-slate-900 focus:ring-2 focus:ring-primary/45"
                                        required
                                    />
                                </div>
                                <div>
                                    <label htmlFor="ship-tracking" className="block text-[14px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                                        Tracking Number
                                    </label>
                                    <input
                                        id="ship-tracking"
                                        type="text"
                                        value={trackingNumber}
                                        onChange={(e) => setTrackingNumber(e.target.value)}
                                        placeholder="e.g. 1234567890"
                                        maxLength={100}
                                        className="w-full bg-slate-50 border border-control rounded-xl px-4 py-3 text-[16px] sm:text-[15px] text-slate-900 focus:ring-2 focus:ring-primary/45"
                                        required
                                    />
                                </div>
                                <div className="flex justify-end gap-3 mt-2">
                                    <button
                                        type="button"
                                        disabled={isShippingSaving}
                                        onClick={closeShippingModal}
                                        className="min-h-[44px] px-4 py-2.5 rounded-xl border border-line text-[14px] font-bold text-slate-600 hover:bg-slate-50 transition-colors disabled:opacity-50"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={isShippingSaving}
                                        className="min-h-[44px] px-4 py-2.5 rounded-xl bg-primary text-white text-[14px] font-bold hover:bg-primary/95 transition-colors disabled:opacity-50"
                                    >
                                        {isShippingSaving ? "Updating..." : "Confirm Shipment"}
                                    </button>
                                </div>
                            </form>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>
        </motion.div>
    );
}
