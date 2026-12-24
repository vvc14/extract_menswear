import { useState, useEffect, useCallback } from "react";
import { useDispatch, useSelector } from "react-redux";
import { showAlert } from "../redux/alertSlice";
import API from "../services/api";
import useDialog from "../hooks/useDialog";
import { lockBodyScroll } from "../utils/scrollLock";
import { motion, AnimatePresence } from "framer-motion";
import { HiOutlineShieldCheck, HiOutlineUser, HiOutlineSearch, HiOutlineUsers, HiOutlineTrash, HiOutlineExclamation } from "react-icons/hi";
import { useConfirm } from "../context/ConfirmContext";

export default function AdminUsers() {
    const dispatch = useDispatch();
    const confirm = useConfirm();
    const currentUser = useSelector((s) => s.auth.user);
    const currentUserId = String(currentUser?.id || currentUser?._id || "");
    const [users, setUsers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [search, setSearch] = useState("");
    const [filterRole, setFilterRole] = useState("all");
    const [deleteModal, setDeleteModal] = useState(null); // user object or null
    const [deleting, setDeleting] = useState(false);
    const [updatingRoleIds, setUpdatingRoleIds] = useState(() => new Set());

    const closeDelete = useCallback(() => { if (!deleting) setDeleteModal(null); }, [deleting]);
    const deleteDialogRef = useDialog(Boolean(deleteModal), closeDelete);

    useEffect(() => {
        if (!deleteModal) return;
        return lockBodyScroll();
    }, [deleteModal]);

    const fetchUsers = useCallback(async (signal) => {
        setLoadError("");
        try {
            const { data } = await API.get("/admin/users", signal ? { signal } : undefined);
            if (!signal?.aborted) setUsers(Array.isArray(data) ? data : []);
        } catch (err) {
            if (signal?.aborted || err?.code === "ERR_CANCELED") return;
            setLoadError(err.response?.data?.message || "Failed to load users. Please try again.");
        } finally {
            if (!signal?.aborted) setLoading(false);
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        fetchUsers(controller.signal);
        return () => controller.abort();
    }, [fetchUsers]);

    const handleRoleChange = async (userId, currentRole) => {
        if (updatingRoleIds.has(userId)) return;
        const newRole = currentRole === "admin" ? "user" : "admin";
        if (!(await confirm(`Change this user's role to "${newRole}"?`))) return;
        setUpdatingRoleIds((prev) => new Set(prev).add(userId));
        try {
            const { data } = await API.put(`/admin/users/${userId}/role`, { role: newRole });
            setUsers((prev) => prev.map((u) => (u._id === data._id ? data : u)));
        } catch (err) {
            dispatch(showAlert({ title: "Could not change role", message: err.response?.data?.message || "Failed to change role. Please try again." }));
        } finally {
            setUpdatingRoleIds((prev) => {
                const next = new Set(prev);
                next.delete(userId);
                return next;
            });
        }
    };

    const handleDeleteUser = async () => {
        if (!deleteModal) return;
        setDeleting(true);
        try {
            await API.delete(`/admin/users/${deleteModal._id}`);
            setUsers((prev) => prev.filter((u) => u._id !== deleteModal._id));
            setDeleteModal(null);
        } catch (err) {
            dispatch(showAlert({ title: "Delete Error", message: err.response?.data?.message || "Failed to delete user" }));
        } finally {
            setDeleting(false);
        }
    };

    const [downloadingCsv, setDownloadingCsv] = useState(false);

    const downloadSubscribers = async () => {
        if (downloadingCsv) return;
        setDownloadingCsv(true);
        try {
            const { data } = await API.get("/admin/subscribers");
            // A leading = + - @ \t \r would run as a formula when the file is opened in a spreadsheet
            const cell = (v) => `"${String(v ?? "").replace(/^([\t\r=+\-@])/, "'$1").replace(/"/g, '""')}"`;
            const rows = [["email", "source", "subscribed"], ...data.map((s) => [s.email, s.source, s.subscribedAt])];
            const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
            const link = Object.assign(document.createElement("a"), { href: url, download: "newsletter-signups.csv" });
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch (err) {
            dispatch(showAlert({ title: "Download failed", message: err.response?.data?.message || "Could not load newsletter signups." }));
        } finally {
            setDownloadingCsv(false);
        }
    };

    const filtered = users.filter((u) => {
        const matchSearch = (u.name || "").toLowerCase().includes(search.toLowerCase()) ||
            (u.email || "").toLowerCase().includes(search.toLowerCase());
        const matchRole = filterRole === "all" || u.role === filterRole;
        return matchSearch && matchRole;
    });

    const adminCount = users.filter((u) => u.role === "admin").length;
    const userCount = users.filter((u) => u.role === "user").length;

    return (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
            {/* Header */}
            <div className="mb-8">
                <h2 className="text-[24px] sm:text-[30px] font-extrabold tracking-tight text-slate-900 mb-1.5">User Directory</h2>
                <p style={{ fontSize: "16px", color: "#4a4a4a" }}>{users.length} registered user{users.length !== 1 ? "s" : ""} · {adminCount} admin{adminCount !== 1 ? "s" : ""}</p>
                <button type="button" onClick={downloadSubscribers} disabled={downloadingCsv} className="mt-3 min-h-[44px] px-4 py-2 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 text-[14px] font-bold disabled:opacity-50">
                    {downloadingCsv ? "Preparing CSV..." : "Download newsletter signups (CSV)"}
                </button>
            </div>

            {loadError && (
                <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[14px] font-semibold text-rose-700">
                    <span>{loadError}</span>
                    <button type="button" onClick={() => { setLoading(true); fetchUsers(); }} className="min-h-[44px] px-4 py-2 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold">
                        Retry
                    </button>
                </div>
            )}

            {/* Search & Filter */}
            <div className="flex flex-col md:flex-row gap-4 mb-8">
                <div className="relative flex-1 min-w-0">
                    <HiOutlineSearch className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                    <input type="text" placeholder="Search by name or email..." value={search} onChange={(e) => setSearch(e.target.value)}
                        className="w-full bg-white border border-control pl-11 pr-4 py-3 text-[16px] text-slate-900 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all placeholder:text-slate-400" />
                </div>
                <div className="flex gap-1.5 bg-white border border-line rounded-xl p-1.5 shrink-0 overflow-x-auto max-w-full">
                    {[
                        { key: "all", label: "All" },
                        { key: "admin", label: `Admins (${adminCount})` },
                        { key: "user", label: `Users (${userCount})` },
                    ].map((f) => (
                        <button key={f.key} type="button" onClick={() => setFilterRole(f.key)}
                            className={`shrink-0 whitespace-nowrap min-h-[44px] px-4 py-2.5 text-[14px] font-bold rounded-lg transition-all ${filterRole === f.key ? "bg-primary text-white shadow-sm" : "text-slate-500 hover:text-slate-700 hover:bg-slate-50"}`}>
                            {f.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Table */}
            {loading ? (
                <div className="space-y-3">
                    {[...Array(4)].map((_, i) => (
                        <div key={i} className="h-20 bg-white rounded-2xl border border-line animate-pulse" />
                    ))}
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-line overflow-hidden overflow-x-auto">
                    <table className="w-full text-[16px]">
                        <thead>
                            <tr className="border-b border-line">
                                <th className="text-left px-4 md:px-6 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider">User</th>
                                <th className="text-left px-5 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden xl:table-cell">Email</th>
                                <th className="text-left px-5 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden sm:table-cell">Role</th>
                                <th className="text-left px-5 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden xl:table-cell">Joined</th>
                                <th className="text-right px-3 md:px-6 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden sm:table-cell">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filtered.map((u) => {
                                const isSelf = currentUserId && String(u._id) === currentUserId;
                                const roleBusy = updatingRoleIds.has(u._id);
                                return (
                                <tr key={u._id} className="border-b border-line last:border-0 hover:bg-slate-50/60 transition-colors">
                                    <td className="px-4 md:px-6 py-4 max-w-0 w-full sm:max-w-none sm:w-auto">
                                        <div className="flex items-center gap-3">
                                            <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${u.role === "admin"
                                                    ? "bg-primary"
                                                    : "bg-gradient-to-br from-slate-200 to-slate-300"
                                                }`}>
                                                <span className={`text-[14px] font-medium ${u.role === "admin" ? "text-white" : "text-slate-600"}`}>
                                                    {u.name?.charAt(0).toUpperCase()}
                                                </span>
                                            </div>
                                            <div className="min-w-0">
                                                <p className="font-semibold text-slate-900 text-[16px] truncate flex items-center gap-2">
                                                    <span className="truncate">{u.name}</span>
                                                    {isSelf && <span className="shrink-0 text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-900 text-white">You</span>}
                                                    <span className={`sm:hidden shrink-0 text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${u.role === "admin" ? "bg-primary/10 text-primary" : "bg-slate-100 text-slate-500"}`}>
                                                        {u.role === "admin" ? "Admin" : "User"}
                                                    </span>
                                                </p>
                                                <p className="text-[14px] text-slate-400 truncate xl:hidden">{u.email}</p>
                                                {/* Phone layout: actions under the name */}
                                                {!isSelf && (
                                                    <div className="sm:hidden mt-2 flex items-center gap-2">
                                                        <button type="button" disabled={roleBusy} onClick={() => handleRoleChange(u._id, u.role)}
                                                            className={`min-h-[44px] text-[14px] font-bold px-3 py-2 rounded-lg whitespace-nowrap disabled:opacity-50 ${u.role === "admin" ? "text-rose-600 bg-rose-50" : "text-primary bg-primary/10"}`}>
                                                            {roleBusy ? "Updating..." : u.role === "admin" ? "Revoke Admin" : "Make Admin"}
                                                        </button>
                                                        <button type="button" onClick={() => setDeleteModal(u)} className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-rose-500 bg-rose-50" aria-label={`Delete ${u.name}`}>
                                                            <HiOutlineTrash className="w-4 h-4" aria-hidden="true" />
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-5 py-4 text-slate-500 hidden xl:table-cell truncate max-w-[220px] text-[15px]">{u.email}</td>
                                    <td className="px-5 py-4 hidden sm:table-cell">
                                        <span className={`inline-flex items-center gap-2 text-[14px] font-bold px-3 py-1.5 rounded-lg whitespace-nowrap ${u.role === "admin"
                                                ? "bg-primary/10 text-primary"
                                                : "bg-slate-100 text-slate-500"
                                            }`}>
                                            {u.role === "admin" ? <HiOutlineShieldCheck className="w-4 h-4" aria-hidden="true" /> : <HiOutlineUser className="w-4 h-4" aria-hidden="true" />}
                                            {u.role === "admin" ? "Admin" : "User"}
                                        </span>
                                    </td>
                                    <td className="px-5 py-4 text-slate-400 text-[15px] hidden xl:table-cell whitespace-nowrap">
                                        {new Date(u.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                                    </td>
                                    <td className="px-3 md:px-6 py-4 text-right hidden sm:table-cell">
                                        {isSelf ? (
                                            <span className="text-[13px] font-semibold text-slate-400">Current session</span>
                                        ) : (
                                            <div className="flex items-center justify-end gap-2">
                                                <button type="button" disabled={roleBusy} onClick={() => handleRoleChange(u._id, u.role)}
                                                    className={`min-h-[44px] text-[14px] font-bold px-3 md:px-4 py-2 rounded-lg whitespace-nowrap transition-all disabled:opacity-50 ${u.role === "admin"
                                                            ? "text-rose-600 bg-rose-50 hover:bg-rose-100"
                                                            : "text-primary bg-primary/10 hover:bg-primary/20"
                                                        }`}>
                                                    {roleBusy ? "Updating..." : u.role === "admin" ? "Revoke Admin" : "Make Admin"}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setDeleteModal(u)}
                                                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg transition-all text-rose-500 bg-rose-50 hover:bg-rose-100 hover:text-rose-700"
                                                    aria-label={`Delete ${u.name}`}
                                                    title="Delete user"
                                                >
                                                    <HiOutlineTrash className="w-4 h-4" aria-hidden="true" />
                                                </button>
                                            </div>
                                        )}
                                    </td>
                                </tr>
                                );
                            })}
                            {filtered.length === 0 && (
                                <tr>
                                    <td colSpan={5} className="px-6 py-24 text-center">
                                        <HiOutlineUsers className="w-12 h-12 text-slate-200 mx-auto mb-4" aria-hidden="true" />
                                        <p className="text-[18px] font-semibold text-slate-900 mb-2">{search || filterRole !== "all" ? "No matching users" : "No users yet"}</p>
                                        <p className="text-[15px] text-slate-400">{search || filterRole !== "all" ? "Try clearing your search or choosing another role filter." : "Users will appear here once they register."}</p>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Delete Confirmation Modal */}
            <AnimatePresence>
                {deleteModal && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[70] flex items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
                        style={{ background: "rgba(15,23,42,0.7)" }}
                        onClick={closeDelete}
                    >
                        <motion.div
                            ref={deleteDialogRef}
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="delete-user-title"
                            initial={{ opacity: 0, scale: 0.95, y: 10 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.95, y: 10 }}
                            transition={{ duration: 0.2 }}
                            className="bg-white rounded-[20px] shadow-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain p-5 sm:p-8"
                            onClick={(e) => e.stopPropagation()}
                        >
                            {/* Warning icon */}
                            <div className="flex justify-center mb-5">
                                <div className="w-16 h-16 rounded-2xl bg-rose-50 flex items-center justify-center">
                                    <HiOutlineExclamation className="w-8 h-8 text-rose-500" aria-hidden="true" />
                                </div>
                            </div>

                            <h2 id="delete-user-title" className="text-[22px] font-medium text-slate-900 text-center mb-2">Delete User</h2>
                            <p className="text-[15px] text-slate-500 text-center mb-2">
                                Are you sure you want to delete this user?
                            </p>

                            {/* User info card */}
                            <div className="bg-slate-50 rounded-xl p-4 mb-6 border border-line">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-slate-200 to-slate-300 flex items-center justify-center shrink-0">
                                        <span className="text-[14px] font-medium text-slate-600">
                                            {deleteModal.name?.charAt(0).toUpperCase()}
                                        </span>
                                    </div>
                                    <div className="min-w-0">
                                        <p className="font-semibold text-slate-900 text-[15px] truncate">{deleteModal.name}</p>
                                        <p className="text-[14px] text-slate-400 truncate">{deleteModal.email}</p>
                                    </div>
                                </div>
                            </div>

                            <p className="text-[14px] text-rose-500 font-semibold text-center mb-6 bg-rose-50 rounded-lg px-4 py-2.5 border border-rose-100">
                                ⚠️ This action is permanent. The user's cart and wishlist data will also be removed.
                            </p>

                            <div className="flex gap-3">
                                <button
                                    type="button"
                                    onClick={() => setDeleteModal(null)}
                                    disabled={deleting}
                                    className="flex-1 min-h-[44px] py-3 text-[15px] font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-all disabled:opacity-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    onClick={handleDeleteUser}
                                    disabled={deleting}
                                    className="flex-1 min-h-[44px] py-3 text-[15px] font-bold text-white bg-rose-500 hover:bg-rose-600 rounded-xl transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                                >
                                    {deleting ? (
                                        "Deleting..."
                                    ) : (
                                        <>
                                            <HiOutlineTrash className="w-4 h-4" />
                                            Delete User
                                        </>
                                    )}
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </motion.div>
    );
}
