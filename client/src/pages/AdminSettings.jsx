import { useState, useEffect, useRef, useCallback } from "react";
import { Link } from "react-router-dom";
import { useDispatch } from "react-redux";
import { showAlert } from "../redux/alertSlice";
import API from "../services/api";
import { ADMIN_PATH } from "../config/adminPath";
import { motion } from "framer-motion";
import { HiOutlineCheckCircle, HiOutlineClock, HiOutlineSpeakerphone, HiOutlineArrowRight } from "react-icons/hi";

export default function AdminSettings() {
    const dispatch = useDispatch();
    const [newArrivalsDays, setNewArrivalsDays] = useState(14);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState("");
    const msgTimerRef = useRef(null);

    useEffect(() => () => {
        if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
    }, []);

    const fetchSettings = useCallback(async (signal) => {
        setLoadError("");
        try {
            const { data } = await API.get("/admin/settings", signal ? { signal } : undefined);
            if (!signal?.aborted && data && data.newArrivalsDays !== undefined) {
                setNewArrivalsDays(data.newArrivalsDays);
            }
        } catch (err) {
            if (signal?.aborted || err?.code === "ERR_CANCELED") return;
            setLoadError(err.response?.data?.message || "Failed to load current settings. Retry before saving.");
        } finally {
            if (!signal?.aborted) setLoading(false);
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        fetchSettings(controller.signal);
        return () => controller.abort();
    }, [fetchSettings]);

    const handleSave = async (e) => {
        e.preventDefault();
        if (loadError) return;
        setSaving(true);
        setMessage("");
        try {
            await API.put("/admin/settings", {
                key: "newArrivalsDays",
                value: Number(newArrivalsDays)
            });
            setMessage("Settings saved successfully!");
            if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
            msgTimerRef.current = setTimeout(() => setMessage(""), 3000);
        } catch (err) {
            dispatch(showAlert({ title: "Settings Error", message: err.response?.data?.message || "Failed to save settings. Please try again." }));
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-[400px]">
                <div className="w-8 h-8 border border-line border-t-transparent rounded-full animate-spin" />
            </div>
        );
    }

    return (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
            {/* Header */}
            <div className="mb-8">
                <h2 className="text-[24px] sm:text-[30px] font-extrabold tracking-tight text-slate-900 mb-1.5">Storefront Settings</h2>
                <p style={{ fontSize: "16px", color: "#4a4a4a" }}>Manage storefront configurations and settings.</p>
            </div>

            {loadError && (
                <div role="alert" className="max-w-2xl mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[14px] font-semibold text-rose-700">
                    <span>{loadError}</span>
                    <button type="button" onClick={() => { setLoading(true); fetchSettings(); }} className="min-h-[44px] px-4 py-2 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold">
                        Retry
                    </button>
                </div>
            )}

            <div className="max-w-2xl bg-white rounded-2xl border border-line shadow-sm p-5 sm:p-8">
                <form onSubmit={handleSave} className="space-y-6">
                    <div className="flex items-center gap-3 mb-5">
                        <div className="w-10 h-10 shrink-0 rounded-[10px] bg-[var(--accent-soft)] flex items-center justify-center">
                            <HiOutlineClock className="w-5 h-5" style={{ color: "var(--gold)" }} aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-[18px] font-bold text-slate-900 m-0">New Arrivals Timeframe</h2>
                            <p className="text-[14px] text-[#4a4a4a] m-0">Configure how long products are tagged as "New Arrivals".</p>
                        </div>
                    </div>

                    <div className="space-y-2">
                        <label htmlFor="newArrivalsDays" className="block text-[14px] font-bold text-slate-700 uppercase tracking-wide">
                            New Arrivals Period (Days)
                        </label>
                        <input
                            type="number"
                            id="newArrivalsDays"
                            min="1"
                            max="365"
                            value={newArrivalsDays}
                            onChange={(e) => setNewArrivalsDays(e.target.value)}
                            required
                            className="w-full bg-slate-50 border border-control px-4 py-3 text-[16px] text-slate-900 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary focus:bg-white transition-all placeholder:text-slate-400"
                        />
                        <p className="text-[14px] text-slate-500 leading-relaxed">
                            Specify the number of days a product is highlighted as a "New Arrival" after it is added or updated in the store.
                        </p>
                    </div>

                    {message && (
                        <div className="flex items-center gap-2 text-emerald-600 bg-emerald-50 border border-emerald-100 rounded-xl p-4 text-[14px] font-semibold animate-fadeIn">
                            <HiOutlineCheckCircle className="w-5 h-5 shrink-0" />
                            {message}
                        </div>
                    )}

                    <div className="pt-3">
                        <button
                            type="submit"
                            disabled={saving || Boolean(loadError)}
                            className="min-h-[44px] bg-[#0f172a] text-white hover:bg-slate-800 transition-colors px-6 py-3 text-[15px] font-bold rounded-xl cursor-pointer disabled:opacity-50"
                        >
                            {saving ? "Saving..." : "Save Settings"}
                        </button>
                    </div>
                </form>
            </div>
            <div className="max-w-2xl mt-6 bg-white rounded-2xl border border-line shadow-sm p-5 sm:p-8 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 shrink-0 rounded-[10px] bg-[var(--accent-soft)] flex items-center justify-center">
                        <HiOutlineSpeakerphone className="w-5 h-5" style={{ color: "var(--gold)" }} aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-[18px] font-bold text-slate-900 m-0">Offer Pop-ups &amp; Top Banner</h2>
                        <p className="text-[14px] text-[#4a4a4a] m-0">Create center or top floating offer pop-ups and edit or hide the top announcement strip.</p>
                    </div>
                </div>
                <Link
                    to={`/${ADMIN_PATH}/popups`}
                    className="inline-flex items-center justify-center min-h-[44px] gap-2 bg-[#0f172a] text-white hover:bg-slate-800 transition-colors px-5 py-2.5 text-[14px] font-bold rounded-xl shrink-0"
                >
                    Manage Pop-ups <HiOutlineArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
            </div>
        </motion.div>
    );
}
