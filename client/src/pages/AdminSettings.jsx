import { useState, useEffect, useRef, useCallback } from "react";
import { Link } from "react-router-dom";
import { useDispatch } from "react-redux";
import { showAlert } from "../redux/alertSlice";
import API, { apiErrorMessage } from "../services/api";
import { ADMIN_PATH } from "../config/adminPath";
import {
    DEFAULT_STORE_PROFILE,
    DEFAULT_COD_SETTINGS,
    invalidateStorefrontSettings,
} from "../hooks/useStorefrontSettings";
import { motion } from "framer-motion";
import {
    HiOutlineCheckCircle,
    HiOutlineClock,
    HiOutlineSpeakerphone,
    HiOutlineArrowRight,
    HiOutlineOfficeBuilding,
    HiOutlineCash,
} from "react-icons/hi";

const INPUT_CLS =
    "w-full bg-slate-50 border border-control px-4 py-3 text-[15px] text-slate-900 rounded-[12px] focus:ring-2 focus:ring-primary/20 focus:border-primary focus:bg-white transition-all placeholder:text-slate-400";
const LABEL_CLS = "block text-[13px] font-bold text-slate-700 uppercase tracking-wide";

// Standard Mod-36 GSTIN checksum verifier (warns admin gently without blocking save)
const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
function checkGstinChecksum(raw) {
    const g = String(raw || "").trim().toUpperCase();
    if (g.length !== 15) return { validFormat: false, checksumOk: false };
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) {
        return { validFormat: false, checksumOk: false };
    }
    let sum = 0;
    for (let i = 0; i < 14; i++) {
        const idx = GSTIN_CHARS.indexOf(g[i]);
        if (idx < 0) return { validFormat: false, checksumOk: false };
        const prod = idx * (i % 2 === 0 ? 1 : 2);
        sum += Math.floor(prod / 36) + (prod % 36);
    }
    const expected = GSTIN_CHARS[(36 - (sum % 36)) % 36];
    return { validFormat: true, checksumOk: expected === g[14] };
}

export default function AdminSettings() {
    const dispatch = useDispatch();
    const [newArrivalsDays, setNewArrivalsDays] = useState(14);
    const [profile, setProfile] = useState(DEFAULT_STORE_PROFILE);
    const [cod, setCod] = useState(DEFAULT_COD_SETTINGS);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [savingKeys, setSavingKeys] = useState(() => new Set());
    const [savedMsg, setSavedMsg] = useState({ key: "", text: "" });
    const msgTimerRef = useRef(null);

    useEffect(() => () => {
        if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
    }, []);

    const flashSaved = (key, text) => {
        setSavedMsg({ key, text });
        if (msgTimerRef.current) clearTimeout(msgTimerRef.current);
        msgTimerRef.current = setTimeout(() => setSavedMsg({ key: "", text: "" }), 3500);
    };

    const fetchSettings = useCallback(async (signal) => {
        setLoadError("");
        try {
            const { data } = await API.get("/admin/settings", signal ? { signal } : undefined);
            if (!signal?.aborted && data) {
                if (data.newArrivalsDays !== undefined) setNewArrivalsDays(data.newArrivalsDays);
                if (data.storeProfile) setProfile({ ...DEFAULT_STORE_PROFILE, ...data.storeProfile });
                if (data.cod) setCod({ ...DEFAULT_COD_SETTINGS, ...data.cod });
            }
        } catch (err) {
            if (signal?.aborted || err?.code === "ERR_CANCELED") return;
            setLoadError(apiErrorMessage(err, "Failed to load current settings. Retry before saving."));
        } finally {
            if (!signal?.aborted) setLoading(false);
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        fetchSettings(controller.signal);
        return () => controller.abort();
    }, [fetchSettings]);

    const saveSetting = async (key, value, successText) => {
        if (loadError || savingKeys.has(key)) return;
        setSavingKeys((prev) => new Set(prev).add(key));
        setSavedMsg({ key: "", text: "" });
        try {
            const { data } = await API.put("/admin/settings", { key, value });
            const saved = data?.value;
            if (key === "storeProfile" && saved && typeof saved === "object") {
                setProfile({ ...DEFAULT_STORE_PROFILE, ...saved });
            } else if (key === "cod" && saved && typeof saved === "object") {
                setCod({ ...DEFAULT_COD_SETTINGS, ...saved });
            } else if (key === "newArrivalsDays" && saved !== undefined) {
                setNewArrivalsDays(saved);
            }
            if (key === "storeProfile" || key === "cod") {
                invalidateStorefrontSettings({ [key]: saved || value });
            }
            flashSaved(key, successText);
        } catch (err) {
            dispatch(showAlert({
                title: "Settings Error",
                message: apiErrorMessage(err, "Failed to save settings. Please try again."),
            }));
        } finally {
            setSavingKeys((prev) => {
                const next = new Set(prev);
                next.delete(key);
                return next;
            });
        }
    };

    const gstinStatus = checkGstinChecksum(profile.gstin);

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-[400px]">
                <div className="w-8 h-8 border border-line border-t-transparent rounded-full animate-spin" />
            </div>
        );
    }

    return (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="space-y-6 max-w-3xl">
            <div className="mb-4">
                <h2 className="text-[24px] sm:text-[30px] font-extrabold tracking-tight text-slate-900 mb-1.5">Storefront Settings</h2>
                <p style={{ fontSize: "16px", color: "#4a4a4a" }}>Manage GSTIN, legal compliance details, COD rules, social links, and storefront preferences.</p>
            </div>

            {loadError && (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-rose-200 bg-rose-50 px-4 py-3 text-[14px] font-semibold text-rose-700">
                    <span>{loadError}</span>
                    <button type="button" onClick={() => { setLoading(true); fetchSettings(); }} className="min-h-[44px] px-4 py-2 rounded-[10px] bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold">
                        Retry
                    </button>
                </div>
            )}

            {/* 1. Business, GSTIN, Compliance & Social Links */}
            <div className="bg-white rounded-[16px] border border-line shadow-sm p-5 sm:p-8">
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        saveSetting("storeProfile", profile, "Business & compliance details updated across storefront, receipts, and invoices!");
                    }}
                    className="space-y-5"
                >
                    <div className="flex items-center gap-3 mb-2">
                        <div className="w-10 h-10 shrink-0 rounded-[10px] bg-[var(--accent-soft)] flex items-center justify-center">
                            <HiOutlineOfficeBuilding className="w-5 h-5" style={{ color: "var(--gold)" }} aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-[18px] font-bold text-slate-900 m-0">Business, GSTIN &amp; Compliance</h3>
                            <p className="text-[14px] text-[#4a4a4a] m-0">Updates Footer, About, Terms, Privacy, Product Origin, Receipts, Emails, and PDF Tax Invoices automatically.</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <label htmlFor="sp-legal" className={LABEL_CLS}>Legal Business Name</label>
                            <input
                                id="sp-legal"
                                type="text"
                                value={profile.legalName}
                                onChange={(e) => setProfile((p) => ({ ...p, legalName: e.target.value }))}
                                maxLength={120}
                                required
                                className={INPUT_CLS}
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label htmlFor="sp-gstin" className={LABEL_CLS}>GSTIN (15 characters)</label>
                            <input
                                id="sp-gstin"
                                type="text"
                                value={profile.gstin}
                                onChange={(e) => setProfile((p) => ({ ...p, gstin: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 15) }))}
                                maxLength={15}
                                placeholder="36ANOPH4936K1ZI"
                                className={`${INPUT_CLS} font-mono uppercase`}
                            />
                            {profile.gstin && (
                                <p className={`text-[12px] font-semibold ${gstinStatus.validFormat && gstinStatus.checksumOk ? "text-emerald-700" : "text-amber-700"}`}>
                                    {gstinStatus.validFormat && gstinStatus.checksumOk
                                        ? "Valid GSTIN format & checksum."
                                        : "Check against your GST certificate — standard PAN letters / final check digit does not match."}
                                </p>
                            )}
                        </div>
                    </div>

                    <fieldset className="space-y-2">
                        <legend className={LABEL_CLS}>GST on invoices (ask your accountant; blank rate = no tax breakup)</legend>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            {[
                                ["hsnShirts", "HSN code, shirts"],
                                ["hsnTrousers", "HSN code, trousers"],
                                ["gstRate", "GST rate %"],
                                ["gstRateHigh", "Higher rate % (optional)"],
                                ["gstRateThreshold", "Higher rate above ₹ per piece"],
                            ].map(([key, label]) => (
                                <div key={key} className="space-y-1.5">
                                    <label htmlFor={`sp-${key}`} className={LABEL_CLS}>{label}</label>
                                    <input
                                        id={`sp-${key}`}
                                        type="text"
                                        inputMode="decimal"
                                        value={profile[key] ?? ""}
                                        onChange={(e) => setProfile((p) => ({ ...p, [key]: e.target.value.replace(/[^\d.]/g, "").slice(0, 8) }))}
                                        className={INPUT_CLS}
                                    />
                                </div>
                            ))}
                        </div>
                    </fieldset>

                    <div className="space-y-1.5">
                        <label htmlFor="sp-addr" className={LABEL_CLS}>Registered Office / Store Address</label>
                        <input
                            id="sp-addr"
                            type="text"
                            value={profile.officeAddress}
                            onChange={(e) => setProfile((p) => ({ ...p, officeAddress: e.target.value }))}
                            maxLength={260}
                            placeholder="Shop No., Street, Area, Hyderabad, Telangana - 500001"
                            className={INPUT_CLS}
                        />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="space-y-1.5">
                            <label htmlFor="sp-go-name" className={LABEL_CLS}>Grievance Officer Name</label>
                            <input
                                id="sp-go-name"
                                type="text"
                                value={profile.grievanceOfficerName}
                                onChange={(e) => setProfile((p) => ({ ...p, grievanceOfficerName: e.target.value }))}
                                maxLength={100}
                                placeholder="Full name"
                                className={INPUT_CLS}
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label htmlFor="sp-go-email" className={LABEL_CLS}>Support / Grievance Email</label>
                            <input
                                id="sp-go-email"
                                type="email"
                                value={profile.grievanceOfficerEmail}
                                onChange={(e) => setProfile((p) => ({ ...p, grievanceOfficerEmail: e.target.value }))}
                                maxLength={120}
                                className={INPUT_CLS}
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label htmlFor="sp-go-phone" className={LABEL_CLS}>Grievance Phone</label>
                            <input
                                id="sp-go-phone"
                                type="text"
                                value={profile.grievanceOfficerPhone}
                                onChange={(e) => setProfile((p) => ({ ...p, grievanceOfficerPhone: e.target.value }))}
                                maxLength={40}
                                className={INPUT_CLS}
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <label htmlFor="sp-origin" className={LABEL_CLS}>Country of Origin (Product Pages)</label>
                            <input
                                id="sp-origin"
                                type="text"
                                value={profile.countryOfOrigin}
                                onChange={(e) => setProfile((p) => ({ ...p, countryOfOrigin: e.target.value }))}
                                maxLength={80}
                                placeholder="India"
                                className={INPUT_CLS}
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label htmlFor="sp-mfg" className={LABEL_CLS}>Manufacturer / Packer Details</label>
                            <input
                                id="sp-mfg"
                                type="text"
                                value={profile.manufacturer}
                                onChange={(e) => setProfile((p) => ({ ...p, manufacturer: e.target.value }))}
                                maxLength={200}
                                className={INPUT_CLS}
                            />
                        </div>
                    </div>

                    <div className="pt-2 border-t border-line space-y-4">
                        <p className="text-[13px] font-bold text-slate-600 uppercase tracking-wider">WhatsApp Help &amp; Social Media (Optional)</p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                                <label htmlFor="sp-wa" className={LABEL_CLS}>WhatsApp Number (with 91)</label>
                                <input
                                    id="sp-wa"
                                    type="text"
                                    inputMode="numeric"
                                    value={profile.whatsappNumber}
                                    onChange={(e) => setProfile((p) => ({ ...p, whatsappNumber: e.target.value.replace(/\D/g, "").slice(0, 15) }))}
                                    placeholder="e.g. 916303087021"
                                    className={INPUT_CLS}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <label htmlFor="sp-ig" className={LABEL_CLS}>Instagram URL</label>
                                <input
                                    id="sp-ig"
                                    type="url"
                                    value={profile.instagramUrl}
                                    onChange={(e) => setProfile((p) => ({ ...p, instagramUrl: e.target.value }))}
                                    placeholder="https://instagram.com/extractmenswear"
                                    className={INPUT_CLS}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <label htmlFor="sp-fb" className={LABEL_CLS}>Facebook URL</label>
                                <input
                                    id="sp-fb"
                                    type="url"
                                    value={profile.facebookUrl}
                                    onChange={(e) => setProfile((p) => ({ ...p, facebookUrl: e.target.value }))}
                                    placeholder="https://facebook.com/extractmenswear"
                                    className={INPUT_CLS}
                                />
                            </div>
                            <div className="space-y-1.5">
                                <label htmlFor="sp-yt" className={LABEL_CLS}>YouTube URL</label>
                                <input
                                    id="sp-yt"
                                    type="url"
                                    value={profile.youtubeUrl}
                                    onChange={(e) => setProfile((p) => ({ ...p, youtubeUrl: e.target.value }))}
                                    placeholder="https://youtube.com/@extractmenswear"
                                    className={INPUT_CLS}
                                />
                            </div>
                        </div>
                    </div>

                    {savedMsg.key === "storeProfile" && (
                        <div className="flex items-center gap-2 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-[12px] p-3.5 text-[14px] font-semibold">
                            <HiOutlineCheckCircle className="w-5 h-5 shrink-0" />
                            {savedMsg.text}
                        </div>
                    )}

                    <button
                        type="submit"
                        disabled={savingKeys.has("storeProfile") || Boolean(loadError)}
                        className="min-h-[44px] bg-[#1c1a17] text-[#f7f5f0] hover:bg-black transition-colors px-6 py-3 text-[15px] font-bold rounded-[12px] cursor-pointer disabled:opacity-50"
                    >
                        {savingKeys.has("storeProfile") ? "Saving..." : "Save Business Details"}
                    </button>
                </form>
            </div>

            {/* 2. Cash on Delivery (COD) Settings */}
            <div className="bg-white rounded-[16px] border border-line shadow-sm p-5 sm:p-8">
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        saveSetting(
                            "cod",
                            {
                                enabled: Boolean(cod.enabled),
                                fee: Number(cod.fee) || 0,
                                maxOrderAmount: Number(cod.maxOrderAmount) || 0,
                            },
                            "Cash on Delivery settings saved!",
                        );
                    }}
                    className="space-y-5"
                >
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 shrink-0 rounded-[10px] bg-[var(--accent-soft)] flex items-center justify-center">
                            <HiOutlineCash className="w-5 h-5" style={{ color: "var(--gold)" }} aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-[18px] font-bold text-slate-900 m-0">Cash on Delivery (COD)</h3>
                            <p className="text-[14px] text-[#4a4a4a] m-0">Control whether shoppers can place COD orders, set a small handling fee, and cap high-risk order amounts.</p>
                        </div>
                    </div>

                    <label className="flex items-center gap-3 min-h-[44px] cursor-pointer">
                        <input
                            type="checkbox"
                            checked={Boolean(cod.enabled)}
                            onChange={(e) => setCod((c) => ({ ...c, enabled: e.target.checked }))}
                            className="w-5 h-5 accent-primary cursor-pointer"
                        />
                        <span className="text-[15px] font-bold text-slate-900">Enable Cash on Delivery at checkout</span>
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <label htmlFor="cod-fee" className={LABEL_CLS}>COD Handling Fee (₹)</label>
                            <input
                                id="cod-fee"
                                type="number"
                                min="0"
                                max="500"
                                value={cod.fee}
                                onChange={(e) => setCod((c) => ({ ...c, fee: e.target.value }))}
                                className={INPUT_CLS}
                            />
                            <p className="text-[12.5px] text-slate-500">Added on top of delivery for COD orders (0 = free COD).</p>
                        </div>
                        <div className="space-y-1.5">
                            <label htmlFor="cod-max" className={LABEL_CLS}>Max Order Value for COD (₹)</label>
                            <input
                                id="cod-max"
                                type="number"
                                min="0"
                                max="50000"
                                value={cod.maxOrderAmount}
                                onChange={(e) => setCod((c) => ({ ...c, maxOrderAmount: e.target.value }))}
                                className={INPUT_CLS}
                            />
                            <p className="text-[12.5px] text-slate-500">Orders above this subtotal require online UPI/card payment (0 = no cap).</p>
                        </div>
                    </div>

                    {savedMsg.key === "cod" && (
                        <div className="flex items-center gap-2 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-[12px] p-3.5 text-[14px] font-semibold">
                            <HiOutlineCheckCircle className="w-5 h-5 shrink-0" />
                            {savedMsg.text}
                        </div>
                    )}

                    <button
                        type="submit"
                        disabled={savingKeys.has("cod") || Boolean(loadError)}
                        className="min-h-[44px] bg-[#1c1a17] text-[#f7f5f0] hover:bg-black transition-colors px-6 py-3 text-[15px] font-bold rounded-[12px] cursor-pointer disabled:opacity-50"
                    >
                        {savingKeys.has("cod") ? "Saving..." : "Save COD Settings"}
                    </button>
                </form>
            </div>

            {/* 3. New Arrivals Timeframe */}
            <div className="bg-white rounded-[16px] border border-line shadow-sm p-5 sm:p-8">
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        saveSetting("newArrivalsDays", Number(newArrivalsDays), "New arrivals period saved!");
                    }}
                    className="space-y-5"
                >
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 shrink-0 rounded-[10px] bg-[var(--accent-soft)] flex items-center justify-center">
                            <HiOutlineClock className="w-5 h-5" style={{ color: "var(--gold)" }} aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-[18px] font-bold text-slate-900 m-0">New Arrivals Timeframe</h3>
                            <p className="text-[14px] text-[#4a4a4a] m-0">Configure how long products are tagged as &ldquo;New Arrivals&rdquo;.</p>
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <label htmlFor="newArrivalsDays" className={LABEL_CLS}>New Arrivals Period (Days)</label>
                        <input
                            type="number"
                            id="newArrivalsDays"
                            min="1"
                            max="365"
                            value={newArrivalsDays}
                            onChange={(e) => setNewArrivalsDays(e.target.value)}
                            required
                            className={INPUT_CLS}
                        />
                    </div>

                    {savedMsg.key === "newArrivalsDays" && (
                        <div className="flex items-center gap-2 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-[12px] p-3.5 text-[14px] font-semibold">
                            <HiOutlineCheckCircle className="w-5 h-5 shrink-0" />
                            {savedMsg.text}
                        </div>
                    )}

                    <button
                        type="submit"
                        disabled={savingKeys.has("newArrivalsDays") || Boolean(loadError)}
                        className="min-h-[44px] bg-[#1c1a17] text-[#f7f5f0] hover:bg-black transition-colors px-6 py-3 text-[15px] font-bold rounded-[12px] cursor-pointer disabled:opacity-50"
                    >
                        {savingKeys.has("newArrivalsDays") ? "Saving..." : "Save Settings"}
                    </button>
                </form>
            </div>

            {/* 4. Offer Pop-ups Shortcut */}
            <div className="bg-white rounded-[16px] border border-line shadow-sm p-5 sm:p-8 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 shrink-0 rounded-[10px] bg-[var(--accent-soft)] flex items-center justify-center">
                        <HiOutlineSpeakerphone className="w-5 h-5" style={{ color: "var(--gold)" }} aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                        <h3 className="text-[18px] font-bold text-slate-900 m-0">Offer Pop-ups &amp; Top Banner</h3>
                        <p className="text-[14px] text-[#4a4a4a] m-0">Create center or top floating offer pop-ups and edit or hide the top announcement strip.</p>
                    </div>
                </div>
                <Link
                    to={`/${ADMIN_PATH}/popups`}
                    className="inline-flex items-center justify-center min-h-[44px] gap-2 bg-[#1c1a17] text-[#f7f5f0] hover:bg-black transition-colors px-5 py-2.5 text-[14px] font-bold rounded-[12px] shrink-0"
                >
                    Manage Pop-ups <HiOutlineArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
            </div>
        </motion.div>
    );
}
