import { useState, useEffect, useCallback } from "react";
import { useDispatch } from "react-redux";
import { showAlert } from "../redux/alertSlice";
import API from "../services/api";
import useDialog from "../hooks/useDialog";
import { lockBodyScroll } from "../utils/scrollLock";
import { motion, AnimatePresence } from "framer-motion";
import { HiOutlineTag, HiOutlineSearch, HiOutlineTrash, HiOutlineExclamation, HiOutlinePlus, HiOutlinePencilAlt, HiOutlineX } from "react-icons/hi";

const toISTDate = (value = new Date()) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(value));

export default function AdminCoupons() {
    const dispatch = useDispatch();
    const [coupons, setCoupons] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [search, setSearch] = useState("");

    // Modal states
    const [showForm, setShowForm] = useState(false);
    const [editingCoupon, setEditingCoupon] = useState(null);
    const [deleteModal, setDeleteModal] = useState(null);
    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [togglingIds, setTogglingIds] = useState(() => new Set());

    // Form state
    const [form, setForm] = useState({
        code: "",
        discountType: "percentage",
        discountValue: "",
        minOrderValue: "",
        usageLimit: "",
        expiryDate: "",
        isActive: true,
        oncePerUser: false,
        isPublic: true,
    });

    const closeForm = useCallback(() => { if (!saving) setShowForm(false); }, [saving]);
    const closeDelete = useCallback(() => { if (!deleting) setDeleteModal(null); }, [deleting]);
    const formDialogRef = useDialog(showForm, closeForm);
    const deleteDialogRef = useDialog(Boolean(deleteModal), closeDelete);

    useEffect(() => {
        if (!showForm && !deleteModal) return;
        return lockBodyScroll();
    }, [showForm, deleteModal]);

    const fetchCoupons = useCallback(async (signal) => {
        setLoadError("");
        try {
            const { data } = await API.get("/admin/coupons", signal ? { signal } : undefined);
            if (!signal?.aborted) setCoupons(Array.isArray(data) ? data : []);
        } catch (err) {
            if (signal?.aborted || err?.code === "ERR_CANCELED") return;
            setLoadError(err.response?.data?.message || "Failed to load coupons. Please try again.");
        } finally {
            if (!signal?.aborted) setLoading(false);
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        fetchCoupons(controller.signal);
        return () => controller.abort();
    }, [fetchCoupons]);

    const handleOpenForm = (coupon = null) => {
        if (coupon) {
            setEditingCoupon(coupon);
            setForm({
                code: coupon.code,
                discountType: coupon.discountType,
                discountValue: coupon.discountValue,
                minOrderValue: coupon.minOrderValue || "",
                usageLimit: coupon.usageLimit || "",
                expiryDate: coupon.expiryDate ? toISTDate(coupon.expiryDate) : "",
                isActive: coupon.isActive,
                oncePerUser: coupon.oncePerUser || false,
                isPublic: coupon.isPublic !== false,
            });
        } else {
            setEditingCoupon(null);
            setForm({
                code: "",
                discountType: "percentage",
                discountValue: "",
                minOrderValue: "",
                usageLimit: "",
                expiryDate: "",
                isActive: true,
                oncePerUser: false,
                isPublic: true,
            });
        }
        setShowForm(true);
    };

    const handleSave = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            const payload = { ...form };
            // Format empty numbers to null
            if (!payload.minOrderValue) payload.minOrderValue = 0;
            if (!payload.usageLimit) payload.usageLimit = null;
            if (!payload.expiryDate) payload.expiryDate = null;

            if (editingCoupon) {
                await API.put(`/admin/coupons/${editingCoupon._id}`, payload);
            } else {
                await API.post("/admin/coupons", payload);
            }
            await fetchCoupons();
            setShowForm(false);
        } catch (err) {
            dispatch(showAlert({ title: "Coupon Error", message: err.response?.data?.message || "Failed to save coupon" }));
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!deleteModal) return;
        setDeleting(true);
        try {
            await API.delete(`/admin/coupons/${deleteModal._id}`);
            setCoupons(prev => prev.filter(c => c._id !== deleteModal._id));
            setDeleteModal(null);
        } catch (err) {
            dispatch(showAlert({ title: "Coupon Error", message: err.response?.data?.message || "Failed to delete coupon" }));
        } finally {
            setDeleting(false);
        }
    };

    const toggleStatus = async (coupon) => {
        if (togglingIds.has(coupon._id)) return;
        setTogglingIds((prev) => new Set(prev).add(coupon._id));
        try {
            const { data } = await API.put(`/admin/coupons/${coupon._id}`, { isActive: !coupon.isActive });
            setCoupons(prev => prev.map(c => c._id === data._id ? data : c));
        } catch (err) {
            dispatch(showAlert({ title: "Coupon Error", message: err.response?.data?.message || "Failed to update status. Please try again." }));
        } finally {
            setTogglingIds((prev) => {
                const next = new Set(prev);
                next.delete(coupon._id);
                return next;
            });
        }
    };

    const filtered = coupons.filter((c) => c.code.toLowerCase().includes(search.toLowerCase()));

    const inputClass = "w-full bg-slate-50 border border-control text-slate-900 text-[16px] sm:text-[15px] rounded-xl px-4 py-2.5 focus:ring-2 focus:ring-primary/20 focus:border-primary";
    const labelClass = "block text-[14px] font-bold text-slate-500 mb-1.5 uppercase tracking-wider";

    return (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
                <div>
                    <h2 className="text-[24px] sm:text-[30px] font-extrabold tracking-tight text-slate-900 mb-1.5">Discount Codes</h2>
                    <p style={{ fontSize: "16px", color: "#4a4a4a" }}>Manage discount codes and promotions.</p>
                </div>
                <button type="button" onClick={() => handleOpenForm()} className="btn-primary py-2.5 px-5 flex items-center gap-2 rounded-xl text-[14px] self-start md:self-auto">
                    <HiOutlinePlus className="w-5 h-5" aria-hidden="true" /> Add Coupon
                </button>
            </div>

            {loadError && (
                <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[14px] font-semibold text-rose-700">
                    <span>{loadError}</span>
                    <button type="button" onClick={() => { setLoading(true); fetchCoupons(); }} className="min-h-[44px] px-4 py-2 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold">
                        Retry
                    </button>
                </div>
            )}

            {/* Search */}
            <div className="relative mb-8 max-w-md">
                <HiOutlineSearch className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <input type="text" placeholder="Search by coupon code..." value={search} onChange={(e) => setSearch(e.target.value)}
                    className="w-full bg-white border border-control pl-11 pr-4 py-3 text-[16px] text-slate-900 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all placeholder:text-slate-400" />
            </div>

            {/* Table */}
            {loading ? (
                <div className="space-y-3">
                    {[...Array(3)].map((_, i) => (
                        <div key={i} className="h-20 bg-white rounded-2xl border border-line animate-pulse" />
                    ))}
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-line overflow-hidden overflow-x-auto">
                    <table className="w-full text-[15px]">
                        <thead>
                            <tr className="border-b border-line bg-slate-50/50">
                                <th className="text-left px-4 md:px-5 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider">Code</th>
                                <th className="text-left px-4 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden md:table-cell">Discount</th>
                                <th className="text-left px-4 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden lg:table-cell">Usage</th>
                                <th className="text-left px-4 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden md:table-cell">Status</th>
                                <th className="text-right px-3 md:px-5 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filtered.map((c) => {
                                const isExpired = Boolean(c.expiryDate && new Date(c.expiryDate) < new Date());
                                const limitReached = Boolean(c.usageLimit > 0 && c.usedCount >= c.usageLimit);
                                const isToggling = togglingIds.has(c._id);
                                return (
                                <tr key={c._id} className="border-b border-line last:border-0 hover:bg-slate-50/60 transition-colors">
                                    <td className="px-4 md:px-6 py-4 font-bold text-slate-900 text-[16px]">
                                        <span className="break-all">{c.code}</span>
                                        {/* Phone layout: discount, usage and status under the code */}
                                        <div className="md:hidden mt-2 space-y-1.5 font-normal">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded-md text-[14px]">
                                                    {c.discountType === 'percentage' ? `${c.discountValue}% OFF` : `₹${c.discountValue} OFF`}
                                                </span>
                                                <button
                                                    type="button"
                                                    disabled={isToggling}
                                                    onClick={() => toggleStatus(c)}
                                                    className={`inline-flex items-center min-h-[44px] gap-1.5 text-[14px] font-bold px-3 py-1 rounded-full border disabled:opacity-50 ${c.isActive ? "bg-emerald/10 text-emerald border-emerald/20" : "bg-slate-100 text-slate-500 border-line"}`}
                                                >
                                                    <span className={`w-1.5 h-1.5 rounded-full ${c.isActive ? 'bg-emerald' : 'bg-slate-400'}`}></span>
                                                    {c.isActive ? 'Active' : 'Disabled'}
                                                </button>
                                                {isExpired && <span className="text-[12px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 border border-rose-200">Expired</span>}
                                                {limitReached && <span className="text-[12px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">Limit reached</span>}
                                            </div>
                                            <p className="text-[14px] text-slate-500">
                                                Used {c.usedCount}{c.usageLimit ? ` / ${c.usageLimit}` : ""}
                                                {c.minOrderValue > 0 ? ` · Min ₹${c.minOrderValue}` : ""}
                                                {c.expiryDate ? ` · Exp ${new Date(c.expiryDate).toLocaleDateString("en-IN")}` : ""}
                                            </p>
                                        </div>
                                    </td>
                                    <td className="px-4 py-4 hidden md:table-cell">
                                        <span className="font-semibold text-primary bg-primary/10 px-2 py-1 rounded-md text-[14px] whitespace-nowrap">
                                            {c.discountType === 'percentage' ? `${c.discountValue}% OFF` : `₹${c.discountValue} OFF`}
                                        </span>
                                        {c.minOrderValue > 0 && <p className="text-[13px] text-slate-500 mt-1 font-semibold">Min: ₹{c.minOrderValue}</p>}
                                    </td>
                                    <td className="px-4 py-4 text-slate-500 hidden lg:table-cell">
                                        <span className="font-semibold text-slate-700">{c.usedCount}</span>
                                        {c.usageLimit ? ` / ${c.usageLimit}` : " (Unlimited)"}
                                        {c.expiryDate && (
                                            <p className={`text-[13px] font-semibold mt-1 ${isExpired ? 'text-rose-500' : 'text-emerald'}`}>
                                                Exp: {new Date(c.expiryDate).toLocaleDateString("en-IN")}
                                            </p>
                                        )}
                                    </td>
                                    <td className="px-4 py-4 hidden md:table-cell">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <button
                                                type="button"
                                                disabled={isToggling}
                                                onClick={() => toggleStatus(c)}
                                                className={`inline-flex items-center min-h-[44px] gap-1.5 text-[14px] font-bold px-3 py-1 rounded-full border transition-colors disabled:opacity-50 ${
                                                    c.isActive
                                                    ? "bg-emerald/10 text-emerald border-emerald/20 hover:bg-emerald/20"
                                                    : "bg-slate-100 text-slate-500 border-line hover:bg-slate-200"
                                                }`}
                                            >
                                                <span className={`w-1.5 h-1.5 rounded-full ${c.isActive ? 'bg-emerald' : 'bg-slate-400'}`}></span>
                                                {c.isActive ? 'Active' : 'Disabled'}
                                            </button>
                                            {isExpired && <span className="text-[12px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 border border-rose-200">Expired</span>}
                                            {limitReached && <span className="text-[12px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">Limit reached</span>}
                                        </div>
                                    </td>
                                    <td className="px-3 md:px-5 py-4 text-right">
                                        <div className="flex items-center justify-end gap-1">
                                            <button
                                                type="button"
                                                onClick={() => handleOpenForm(c)}
                                                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-primary hover:bg-primary/10 transition-colors"
                                                aria-label={`Edit coupon ${c.code}`}
                                                title="Edit"
                                            >
                                                <HiOutlinePencilAlt className="w-5 h-5" aria-hidden="true" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setDeleteModal(c)}
                                                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-500 hover:bg-rose-50 transition-colors"
                                                aria-label={`Delete coupon ${c.code}`}
                                                title="Delete"
                                            >
                                                <HiOutlineTrash className="w-5 h-5" aria-hidden="true" />
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                                );
                            })}
                            {filtered.length === 0 && (
                                <tr>
                                    <td colSpan={5} className="px-6 py-24 text-center">
                                        <HiOutlineTag className="w-12 h-12 text-slate-200 mx-auto mb-4" />
                                        <p className="text-[18px] font-semibold text-slate-900 mb-2">{search ? "No matching coupons" : "No coupons found"}</p>
                                        <p className="text-[15px] text-slate-400">Create a coupon to offer discounts to your customers.</p>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Form Modal */}
            <AnimatePresence>
                {showForm && (
                    <motion.div
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[70] flex items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))] bg-slate-900/70"
                        onClick={closeForm}
                    >
                        <motion.div
                            ref={formDialogRef}
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="coupon-modal-title"
                            initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
                            className="bg-white rounded-[20px] shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90dvh]"
                            onClick={e => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between p-4 sm:p-6 border-b border-line shrink-0">
                                <h2 id="coupon-modal-title" className="text-xl font-bold text-slate-900">{editingCoupon ? "Edit Coupon" : "Add New Coupon"}</h2>
                                <button type="button" disabled={saving} onClick={closeForm} aria-label="Close coupon dialog" className="w-11 h-11 flex items-center justify-center text-slate-500 hover:text-slate-800 bg-slate-100 rounded-lg disabled:opacity-40">
                                    <HiOutlineX className="w-5 h-5" aria-hidden="true" />
                                </button>
                            </div>

                            <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain">
                                <form id="couponForm" onSubmit={handleSave} className="space-y-5">
                                    <div>
                                        <label htmlFor="coupon-code" className={labelClass}>Coupon Code *</label>
                                        <input id="coupon-code" type="text" required value={form.code} onChange={e => setForm({...form, code: e.target.value.toUpperCase()})}
                                            placeholder="e.g. SUMMER20" className={inputClass} style={{textTransform: 'uppercase'}} />
                                    </div>
                                    
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div className="min-w-0">
                                            <label htmlFor="coupon-type" className={labelClass}>Discount Type *</label>
                                            <select
                                                id="coupon-type"
                                                className={inputClass}
                                                value={form.discountType}
                                                onChange={(e) => {
                                                    const nextType = e.target.value;
                                                    setForm((prev) => ({
                                                        ...prev,
                                                        discountType: nextType,
                                                        discountValue:
                                                            nextType === "percentage" && Number(prev.discountValue) > 100
                                                                ? 100
                                                                : prev.discountValue,
                                                    }));
                                                }}
                                            >
                                                <option value="percentage">Percentage (%)</option>
                                                <option value="fixed">Fixed Amount (₹)</option>
                                            </select>
                                        </div>
                                        <div className="min-w-0">
                                            <label htmlFor="coupon-value" className={labelClass}>Discount Value *</label>
                                            <input id="coupon-value" type="number" required min="1" max={form.discountType === 'percentage' ? 100 : 99999}
                                                value={form.discountValue} onChange={e => setForm({...form, discountValue: e.target.value})}
                                                placeholder={form.discountType === 'percentage' ? "e.g. 20" : "e.g. 500"} className={inputClass} />
                                        </div>
                                    </div>

                                    <div>
                                        <label htmlFor="coupon-min-order" className={labelClass}>Minimum Order Value (₹)</label>
                                        <input id="coupon-min-order" type="number" min="0" value={form.minOrderValue} onChange={e => setForm({...form, minOrderValue: e.target.value})}
                                            placeholder="Optional (e.g. 1000)" className={inputClass} />
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div className="min-w-0">
                                            <label htmlFor="coupon-limit" className={labelClass}>Usage Limit</label>
                                            <input id="coupon-limit" type="number" min="1" value={form.usageLimit} onChange={e => setForm({...form, usageLimit: e.target.value})}
                                                placeholder="Total times it can be used" className={inputClass} />
                                        </div>
                                        <div className="min-w-0">
                                            <label htmlFor="coupon-expiry" className={labelClass}>Expiry Date</label>
                                            <input id="coupon-expiry" type="date" value={form.expiryDate} onChange={e => setForm({...form, expiryDate: e.target.value})}
                                                className={inputClass} min={editingCoupon ? undefined : toISTDate()} />
                                        </div>
                                    </div>

                                    <div className="flex flex-col gap-1.5 pt-2">
                                        <div className="flex items-center gap-3 min-h-[44px]">
                                            <input type="checkbox" id="isActive" checked={form.isActive} onChange={e => setForm({...form, isActive: e.target.checked})}
                                                className="w-5 h-5 shrink-0 text-primary border-control rounded focus:ring-primary" />
                                            <label htmlFor="isActive" className="font-semibold text-slate-700 cursor-pointer text-[15px]">Coupon is active</label>
                                        </div>
                                        <div className="flex items-center gap-3 min-h-[44px]">
                                            <input type="checkbox" id="oncePerUser" checked={form.oncePerUser} onChange={e => setForm({...form, oncePerUser: e.target.checked})}
                                                className="w-5 h-5 shrink-0 text-primary border-control rounded focus:ring-primary" />
                                            <label htmlFor="oncePerUser" className="font-semibold text-slate-700 cursor-pointer text-[15px]">Once per user only</label>
                                        </div>
                                        <div className="flex items-center gap-3 min-h-[44px]">
                                            <input type="checkbox" id="isPublic" checked={form.isPublic !== false} onChange={e => setForm({...form, isPublic: e.target.checked})}
                                                className="w-5 h-5 shrink-0 text-primary border-control rounded focus:ring-primary" />
                                            <label htmlFor="isPublic" className="font-semibold text-slate-700 cursor-pointer text-[15px]">Show in cart suggestions (uncheck for private codes)</label>
                                        </div>
                                    </div>
                                </form>
                            </div>

                            <div className="p-4 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6 border-t border-line bg-slate-50 flex flex-col-reverse sm:flex-row sm:justify-end gap-3 shrink-0">
                                <button type="button" disabled={saving} onClick={closeForm} className="min-h-[44px] px-5 py-2.5 font-bold text-slate-600 bg-white border border-line hover:bg-slate-50 rounded-xl transition-all disabled:opacity-50">
                                    Cancel
                                </button>
                                <button type="submit" form="couponForm" disabled={saving} className="btn-primary min-h-[44px] px-6 py-2.5 rounded-xl text-[14px]">
                                    {saving ? "Saving..." : "Save Coupon"}
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Delete Modal */}
            <AnimatePresence>
                {deleteModal && (
                    <motion.div
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[70] flex items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))] bg-slate-900/70"
                        onClick={closeDelete}
                    >
                        <motion.div
                            ref={deleteDialogRef}
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="delete-coupon-title"
                            initial={{ opacity: 0, scale: 0.95, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 10 }}
                            className="bg-white rounded-[20px] shadow-2xl w-full max-w-sm max-h-[90dvh] overflow-y-auto overscroll-contain p-5 sm:p-8 text-center"
                            onClick={e => e.stopPropagation()}
                        >
                            <div className="w-16 h-16 rounded-2xl bg-rose-50 flex items-center justify-center mx-auto mb-5">
                                <HiOutlineExclamation className="w-8 h-8 text-rose-500" aria-hidden="true" />
                            </div>
                            <h2 id="delete-coupon-title" className="text-[22px] font-medium text-slate-900 mb-2">Delete Coupon</h2>
                            <p className="text-[15px] text-slate-500 mb-6">
                                Are you sure you want to delete <span className="font-bold text-slate-900">{deleteModal.code}</span>? This action cannot be undone.
                            </p>
                            <div className="flex gap-3">
                                <button type="button" onClick={closeDelete} disabled={deleting}
                                    className="flex-1 py-3 text-[15px] font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-all">
                                    Cancel
                                </button>
                                <button type="button" onClick={handleDelete} disabled={deleting}
                                    className="flex-1 py-3 text-[15px] font-bold text-white bg-rose-500 hover:bg-rose-600 rounded-xl transition-all">
                                    {deleting ? "Deleting..." : "Delete"}
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

        </motion.div>
    );
}
