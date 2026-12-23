import { useState, useEffect, useCallback } from "react";
import API from "../services/api";
import { Link } from "react-router-dom";
import { ADMIN_PATH } from "../config/adminPath";
import { motion } from "framer-motion";
import {
    HiOutlineCollection, HiOutlineUsers, HiOutlineTrendingUp,
    HiOutlineArrowRight, HiOutlineClipboardList, HiOutlineExclamation
} from "react-icons/hi";

const STATUS_BADGES = {
    paid: "bg-emerald-50 text-emerald-700 border-emerald-100 border",
    shipped: "bg-blue-50 text-blue-700 border-blue-100 border",
    delivered: "bg-indigo-50 text-indigo-700 border-indigo-100 border",
    "return-requested": "bg-amber-50 text-amber-700 border-amber-100 border",
    "return-approved": "bg-amber-50 text-amber-700 border-amber-100 border",
    "exchange-requested": "bg-orange-50 text-orange-700 border-orange-100 border",
    returned: "bg-slate-100 text-slate-600 border-line border",
    exchanged: "bg-slate-100 text-slate-600 border-line border",
    cancelled: "bg-rose-50 text-rose-700 border-rose-100 border",
    failed: "bg-rose-50 text-rose-700 border-rose-100 border",
};

const STATUS_LABELS = {
    paid: "Paid",
    shipped: "Shipped",
    delivered: "Delivered",
    "return-requested": "Return Req.",
    "return-approved": "Return Appr.",
    "exchange-requested": "Exchange Req.",
    returned: "Returned",
    exchanged: "Exchanged",
    cancelled: "Cancelled",
    failed: "Failed",
};

export default function AdminDashboard() {
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [stats, setStats] = useState({
        totalProducts: 0,
        recentProducts: [],
    });
    const [ordersStats, setOrdersStats] = useState({
        totalOrders: 0,
        totalRevenue: 0,
        recentOrders: [],
    });
    const [userCount, setUserCount] = useState(0);

    const fetchStats = useCallback(async (signal) => {
        setLoading(true);
        setLoadError("");
        const opts = signal ? { signal } : {};
        const [productsRes, usersRes, ordersRes, orderStatsRes] = await Promise.allSettled([
            API.get("/products", { ...opts, params: { page: 1, limit: 5, sort: "newest" } }),
            API.get("/admin/users", opts),
            API.get("/orders/admin", { ...opts, params: { page: 1, limit: 5 } }),
            API.get("/orders/admin/stats", opts),
        ]);
        if (signal?.aborted) return;

        const failed = [];
        if (productsRes.status === "fulfilled") {
            const payload = productsRes.value.data;
            const list = Array.isArray(payload) ? payload : (payload?.products || []);
            const total = Array.isArray(payload) ? payload.length : (payload?.total ?? list.length);
            setStats({ totalProducts: total, recentProducts: list.slice(0, 5) });
        } else {
            failed.push("products");
        }

        if (usersRes.status === "fulfilled") {
            setUserCount(Array.isArray(usersRes.value.data) ? usersRes.value.data.length : 0);
        } else {
            failed.push("users");
        }

        const recentOrders = ordersRes.status === "fulfilled"
            ? (Array.isArray(ordersRes.value.data) ? ordersRes.value.data.slice(0, 5) : (ordersRes.value.data?.orders || []))
            : (failed.push("orders"), []);

        const orderStats = orderStatsRes.status === "fulfilled"
            ? orderStatsRes.value.data
            : (failed.push("revenue stats"), null);

        setOrdersStats({
            totalOrders: orderStats?.totalOrders ?? 0,
            totalRevenue: orderStats?.revenue ?? 0,
            recentOrders,
        });

        if (failed.length > 0) {
            setLoadError(`Could not load ${failed.join(", ")}. Some figures below may be incomplete.`);
        }
        setLoading(false);
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        fetchStats(controller.signal);
        return () => controller.abort();
    }, [fetchStats]);

    const cards = [
        { label: "Total Revenue", value: `₹${ordersStats.totalRevenue.toLocaleString("en-IN")}`, icon: HiOutlineTrendingUp, grad: "from-emerald-500 to-teal-500", link: `/${ADMIN_PATH}/orders` },
        { label: "Total Orders", value: ordersStats.totalOrders, icon: HiOutlineClipboardList, grad: "from-primary to-blue-600", link: `/${ADMIN_PATH}/orders` },
        { label: "Total Products", value: stats.totalProducts, icon: HiOutlineCollection, grad: "from-amber-500 to-orange-500", link: `/${ADMIN_PATH}/products` },
        { label: "Registered Users", value: userCount, icon: HiOutlineUsers, grad: "from-violet-500 to-purple-600", link: `/${ADMIN_PATH}/users` },
    ];

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-[50vh]">
                <div className="w-10 h-10 border border-line border-t-primary rounded-full animate-spin" />
            </div>
        );
    }

    return (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
            {/* Welcome header */}
            <div className="mb-8">
                <h2 className="text-[24px] sm:text-[30px] font-extrabold tracking-tight text-slate-900 mb-1.5">Store Overview</h2>
                <p style={{ fontSize: "16px", color: "#4a4a4a" }}>Here's what's happening with your store today.</p>
            </div>

            {loadError && (
                <div role="alert" className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[14px] font-semibold text-amber-800">
                    <span className="flex items-center gap-2">
                        <HiOutlineExclamation className="w-5 h-5 shrink-0" aria-hidden="true" />
                        {loadError}
                    </span>
                    <button
                        type="button"
                        onClick={() => fetchStats()}
                        className="min-h-[44px] px-4 py-2 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold"
                    >
                        Retry
                    </button>
                </div>
            )}

            {/* Stat cards */}
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-5 xl:gap-6 mb-10 sm:mb-12">
                {cards.map((card) => (
                    <Link
                        to={card.link}
                        key={card.label}
                        className="group bg-white rounded-2xl border border-line p-4 sm:p-5 xl:p-6 hover:shadow-xl hover:shadow-slate-200/50 transition-all duration-300 cursor-pointer min-w-0"
                    >
                        <div className="flex items-start justify-between mb-4 sm:mb-5">
                            <div className="w-11 h-11 sm:w-12 sm:h-12 bg-primary border border-line flex items-center justify-center shrink-0">
                                <card.icon className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
                            </div>
                            <HiOutlineArrowRight className="w-5 h-5 text-slate-300 group-hover:text-primary transition-all shrink-0" />
                        </div>
                        <p className="text-[12px] sm:text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-1.5 sm:mb-2">{card.label}</p>
                        <p className="text-[22px] sm:text-[28px] 2xl:text-[34px] font-medium text-slate-900 leading-tight tabular-nums break-words">{card.value}</p>
                    </Link>
                ))}
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-8 mb-12">
                {/* Recent Orders */}
                <div className="min-w-0">
                    <div className="flex items-center justify-between mb-5">
                        <h2 className="text-[20px] font-bold text-slate-900">Recent Orders</h2>
                        <Link to={`/${ADMIN_PATH}/orders`} className="tap text-[14px] font-semibold text-primary hover:underline flex items-center gap-1">
                            Manage <HiOutlineArrowRight className="w-4 h-4" />
                        </Link>
                    </div>
                    <div className="bg-white rounded-2xl border border-line overflow-hidden overflow-x-auto">
                        <table className="w-full text-[14px]">
                            <thead>
                                <tr className="border-b border-line">
                                    <th className="text-left px-3 sm:px-5 py-3.5 text-[13px] sm:text-[14px] font-bold text-slate-400 uppercase tracking-wider">Invoice</th>
                                    <th className="text-left px-4 py-3.5 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden sm:table-cell">Customer</th>
                                    <th className="text-center px-1.5 sm:px-4 py-3.5 text-[13px] sm:text-[14px] font-bold text-slate-400 uppercase tracking-wider">Status</th>
                                    <th className="text-right px-3 sm:px-5 py-3.5 text-[13px] sm:text-[14px] font-bold text-slate-400 uppercase tracking-wider">Total</th>
                                </tr>
                            </thead>
                            <tbody>
                                {ordersStats.recentOrders.map((o) => (
                                    <tr key={o._id} className="border-b border-line last:border-0 hover:bg-slate-50/60 transition-colors">
                                        <td className="px-3 sm:px-5 py-3 font-bold text-slate-900 whitespace-nowrap text-[13px] sm:text-[14px]">{o.invoiceNumber || "Pending"}</td>
                                        <td className="px-4 py-3 text-slate-600 hidden sm:table-cell truncate max-w-[140px]">{o.userName || "Guest"}</td>
                                        <td className="px-1.5 sm:px-4 py-3 text-center">
                                            <span className={`inline-block px-2 py-0.5 rounded text-[11px] sm:text-[12px] font-bold uppercase tracking-wider whitespace-nowrap ${STATUS_BADGES[o.status] || "bg-slate-100 text-slate-700 border-line border"}`}>
                                                {STATUS_LABELS[o.status] || o.status}
                                            </span>
                                        </td>
                                        <td className="px-3 sm:px-5 py-3 text-right font-bold text-slate-900 whitespace-nowrap text-[13px] sm:text-[14px] tabular-nums">₹{((o.totalAmount || 0) + (o.shipping || 0) + (o.codFee || 0)).toLocaleString("en-IN")}</td>
                                    </tr>
                                ))}
                                {ordersStats.recentOrders.length === 0 && (
                                    <tr>
                                        <td colSpan={4} className="px-5 py-12 text-center text-slate-400">No orders yet</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Recently Added Products */}
                <div className="min-w-0">
                    <div className="flex items-center justify-between mb-5">
                        <h2 className="text-[20px] font-bold text-slate-900">Recently Added Products</h2>
                        <Link to={`/${ADMIN_PATH}/products`} className="tap text-[14px] font-semibold text-primary hover:underline flex items-center gap-1">
                            Manage <HiOutlineArrowRight className="w-4 h-4" />
                        </Link>
                    </div>
                    <div className="bg-white rounded-2xl border border-line overflow-hidden overflow-x-auto">
                        <table className="w-full text-[14px]">
                            <thead>
                                <tr className="border-b border-line">
                                    <th className="text-left px-3 sm:px-5 py-3.5 text-[14px] font-bold text-slate-400 uppercase tracking-wider">Product</th>
                                    <th className="text-left px-5 py-3.5 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden sm:table-cell">Category</th>
                                    <th className="text-right px-3 sm:px-5 py-3.5 text-[14px] font-bold text-slate-400 uppercase tracking-wider">Price</th>
                                </tr>
                            </thead>
                            <tbody>
                                {stats.recentProducts.map((p) => (
                                    <tr key={p._id} className="border-b border-line last:border-0 hover:bg-slate-50/60 transition-colors">
                                        <td className="px-3 sm:px-5 py-3">
                                            <div className="flex items-center gap-3">
                                                <div className="w-8 h-10 bg-slate-100 rounded overflow-hidden shrink-0">
                                                    <img src={p.images && p.images.length > 0 ? p.images[0] : p.imageUrl} alt={p.name} className="w-full h-full object-cover" />
                                                </div>
                                                <span className="font-semibold text-slate-900 truncate max-w-[120px] sm:max-w-[150px]">{p.name}</span>
                                            </div>
                                        </td>
                                        <td className="px-5 py-3 hidden sm:table-cell">
                                            <span className="text-[14px] font-bold text-slate-500 bg-slate-100 px-2 py-1 rounded capitalize">{p.category}</span>
                                        </td>
                                        <td className="px-3 sm:px-5 py-3 text-right font-bold text-slate-900 whitespace-nowrap">₹{p.price?.toLocaleString("en-IN")}</td>
                                    </tr>
                                ))}
                                {stats.recentProducts.length === 0 && (
                                    <tr>
                                        <td colSpan={3} className="px-5 py-12 text-center text-slate-400">No products yet</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </motion.div>
    );
}
