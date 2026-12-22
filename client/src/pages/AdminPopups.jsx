import { useState, useEffect, useRef, useCallback } from "react";
import { useDispatch } from "react-redux";
import { motion } from "framer-motion";
import {
  HiOutlineSpeakerphone,
  HiOutlineSparkles,
  HiOutlineEye,
  HiOutlineCheckCircle,
  HiOutlinePlus,
  HiOutlineTrash,
  HiOutlineTag,
} from "react-icons/hi";
import API from "../services/api";
import { showAlert } from "../redux/alertSlice";
import OfferPopup from "../components/OfferPopup";
import {
  DEFAULT_ANNOUNCEMENT_BAR,
  DEFAULT_OFFER_POPUP,
  invalidateStorefrontSettings,
} from "../hooks/useStorefrontSettings";

const TEMPLATES = [
  {
    name: "Festive Discount (Center)",
    preset: {
      style: "center",
      theme: "dark",
      badge: "FESTIVE OFFER",
      title: "Flat 20% off new arrivals",
      message: "Crisp cottons and summer linens straight off our Hyderabad racks. Apply the code at checkout.",
      couponCode: "EXTRACT20",
      imageUrl: "/images/site/category-shirts.jpg",
      ctaLabel: "Shop the sale",
      ctaLink: "/shirts?sale=1",
      frequency: "session",
      delaySeconds: 1.5,
    },
  },
  {
    name: "Top Flash Deal (Upward)",
    preset: {
      style: "top",
      theme: "light",
      badge: "FLASH OFFER",
      title: "Extra 15% off on Shirts & Trousers today",
      message: "Limited-time storewide savings. Tap the code to copy.",
      couponCode: "SAVE15",
      imageUrl: "",
      ctaLabel: "Shop now",
      ctaLink: "/shirts?sale=1",
      frequency: "session",
      delaySeconds: 1,
    },
  },
  {
    name: "New Drop (Center)",
    preset: {
      style: "center",
      theme: "light",
      badge: "JUST IN",
      title: "Fresh Linen & Oxford Shirts",
      message: "Breathable weaves tailored for everyday wear. Delivered across India.",
      couponCode: "",
      imageUrl: "/images/site/home-hero.jpg",
      ctaLabel: "Explore new arrivals",
      ctaLink: "/shirts",
      frequency: "session",
      delaySeconds: 2,
    },
  },
  {
    name: "Bulk / Wedding Order (Upward)",
    preset: {
      style: "top",
      theme: "dark",
      badge: "WHOLESALE & EVENTS",
      title: "Ordering for a wedding or team?",
      message: "Ask our Hyderabad counter for direct wholesale pricing on shirts and trousers.",
      couponCode: "",
      imageUrl: "",
      ctaLabel: "Get bulk rates",
      ctaLink: "/contact",
      frequency: "session",
      delaySeconds: 1.5,
    },
  },
];

const QUICK_LINKS = [
  { label: "Sale Shirts", href: "/shirts?sale=1" },
  { label: "All Shirts", href: "/shirts" },
  { label: "All Trousers", href: "/trousers" },
  { label: "Sale Trousers", href: "/trousers?sale=1" },
  { label: "Contact", href: "/contact" },
];

const QUICK_IMAGES = [
  { label: "None", url: "" },
  { label: "Shirts Photo", url: "/images/site/category-shirts.jpg" },
  { label: "Trousers Photo", url: "/images/site/category-trousers.jpg" },
  { label: "Shop Flatlay", url: "/images/site/home-hero.jpg" },
];

const INPUT_CLASS =
  "w-full min-w-0 bg-slate-50 border border-control px-3.5 py-2.5 text-[16px] sm:text-[15px] text-slate-900 focus:ring-2 focus:ring-primary/20 focus:border-primary focus:bg-white transition-all";

const isValidHref = (raw) => {
  const s = String(raw ?? "").trim();
  if (!s) return true;
  if (s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\")) return true;
  return /^https?:\/\/\S+$/i.test(s);
};

export default function AdminPopups() {
  const dispatch = useDispatch();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [offer, setOffer] = useState(DEFAULT_OFFER_POPUP);
  const [savedOffer, setSavedOffer] = useState(DEFAULT_OFFER_POPUP);
  const [bar, setBar] = useState(DEFAULT_ANNOUNCEMENT_BAR);
  const [savedBar, setSavedBar] = useState(DEFAULT_ANNOUNCEMENT_BAR);
  const [newLine, setNewLine] = useState("");
  const [coupons, setCoupons] = useState([]);

  const [savingOffer, setSavingOffer] = useState(false);
  const [savingBar, setSavingBar] = useState(false);
  const [offerSavedMsg, setOfferSavedMsg] = useState("");
  const [barSavedMsg, setBarSavedMsg] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const offerTimerRef = useRef(null);
  const barTimerRef = useRef(null);

  useEffect(() => () => {
    if (offerTimerRef.current) window.clearTimeout(offerTimerRef.current);
    if (barTimerRef.current) window.clearTimeout(barTimerRef.current);
  }, []);

  const loadData = useCallback(async (signal) => {
    setLoadError("");
    try {
      const [settingsRes, couponsRes] = await Promise.all([
        API.get("/admin/settings", signal ? { signal } : undefined),
        API.get("/admin/coupons", signal ? { signal } : undefined).catch(() => ({ data: [] })),
      ]);
      if (signal?.aborted) return;
      if (settingsRes.data?.offerPopup) {
        const merged = { ...DEFAULT_OFFER_POPUP, ...settingsRes.data.offerPopup };
        setOffer(merged);
        setSavedOffer(merged);
      }
      if (settingsRes.data?.announcementBar) {
        const merged = { ...DEFAULT_ANNOUNCEMENT_BAR, ...settingsRes.data.announcementBar };
        setBar(merged);
        setSavedBar(merged);
      }
      const now = new Date();
      const activeCoupons = (Array.isArray(couponsRes.data) ? couponsRes.data : []).filter(
        (c) =>
          c.isActive !== false &&
          (!c.expiryDate || new Date(c.expiryDate) > now) &&
          (!c.usageLimit || (c.usedCount || 0) < c.usageLimit),
      );
      setCoupons(activeCoupons);
    } catch (err) {
      if (signal?.aborted || err?.code === "ERR_CANCELED") return;
      setLoadError(err.response?.data?.message || "Failed to load pop-up settings. Retry before making changes.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const applyTemplate = (preset) => {
    setOffer((prev) => ({
      ...prev,
      ...preset,
      enabled: true,
      // Only populate a real active coupon code; never insert a fake placeholder that fails at checkout
      couponCode: preset.couponCode ? (coupons[0]?.code || "") : "",
    }));
  };

  const offerDirty = JSON.stringify(offer) !== JSON.stringify(savedOffer);
  const barDirty = JSON.stringify(bar) !== JSON.stringify(savedBar) || Boolean(newLine.trim());

  const handleSaveOffer = async (e) => {
    e.preventDefault();
    if (loadError) return;
    if (offer.enabled && !offer.title.trim()) {
      dispatch(
        showAlert({
          title: "Headline required",
          message: "Enter a headline for your offer before turning the pop-up on.",
        }),
      );
      return;
    }
    if (!isValidHref(offer.ctaLink)) {
      dispatch(showAlert({ title: "Invalid button link", message: "Button link must start with / or https://" }));
      return;
    }
    if (!isValidHref(offer.imageUrl)) {
      dispatch(showAlert({ title: "Invalid image URL", message: "Image URL must start with / or https://" }));
      return;
    }
    const rawDelay = offer.delaySeconds === "" || offer.delaySeconds === null || offer.delaySeconds === undefined ? 1.5 : Number(offer.delaySeconds);
    const normalizedOffer = {
      ...offer,
      delaySeconds: Number.isFinite(rawDelay) ? Math.max(0, Math.min(30, Number(rawDelay.toFixed(1)))) : 1.5,
    };

    setSavingOffer(true);
    setOfferSavedMsg("");
    try {
      const { data } = await API.put("/admin/settings", {
        key: "offerPopup",
        value: normalizedOffer,
      });
      const saved = { ...DEFAULT_OFFER_POPUP, ...(data?.value || normalizedOffer) };
      setOffer(saved);
      setSavedOffer(saved);
      invalidateStorefrontSettings({ offerPopup: saved });
      setOfferSavedMsg(
        saved.enabled
          ? "Offer pop-up published live to the storefront!"
          : "Offer pop-up saved (currently turned off).",
      );
      if (offerTimerRef.current) window.clearTimeout(offerTimerRef.current);
      offerTimerRef.current = window.setTimeout(() => setOfferSavedMsg(""), 4000);
    } catch (err) {
      dispatch(
        showAlert({
          title: "Could not save pop-up",
          message: err.response?.data?.message || "Please check your inputs and try again.",
        }),
      );
    } finally {
      setSavingOffer(false);
    }
  };

  const handleSaveBar = async (e) => {
    e.preventDefault();
    if (loadError) return;
    const pendingLine = newLine.trim();
    const cleanedItems = [
      ...bar.items.map((x) => x.trim()).filter(Boolean),
      ...(pendingLine && bar.items.length < 8 ? [pendingLine] : []),
    ];
    if (bar.enabled && !bar.includeDeliveryLine && cleanedItems.length === 0) {
      dispatch(
        showAlert({
          title: "Add an announcement",
          message: "Enable the live delivery line or add at least one message before showing the strip.",
        }),
      );
      return;
    }
    if (!isValidHref(bar.link)) {
      dispatch(showAlert({ title: "Invalid link", message: "Announcement click link must start with / or https://" }));
      return;
    }
    const nextBar = { ...bar, items: cleanedItems };
    if (pendingLine) setNewLine("");
    setBar(nextBar);
    setSavingBar(true);
    setBarSavedMsg("");
    try {
      const { data } = await API.put("/admin/settings", {
        key: "announcementBar",
        value: nextBar,
      });
      const saved = { ...DEFAULT_ANNOUNCEMENT_BAR, ...(data?.value || nextBar) };
      setBar(saved);
      setSavedBar(saved);
      invalidateStorefrontSettings({ announcementBar: saved });
      setBarSavedMsg(
        saved.enabled
          ? "Top announcement bar updated live!"
          : "Top announcement bar hidden from storefront.",
      );
      if (barTimerRef.current) window.clearTimeout(barTimerRef.current);
      barTimerRef.current = window.setTimeout(() => setBarSavedMsg(""), 4000);
    } catch (err) {
      dispatch(
        showAlert({
          title: "Could not save announcement bar",
          message: err.response?.data?.message || "Please check your inputs and try again.",
        }),
      );
    } finally {
      setSavingBar(false);
    }
  };

  const addBarLine = () => {
    const clean = newLine.trim();
    if (!clean || bar.items.length >= 8) return;
    setBar((prev) => ({ ...prev, items: [...prev.items, clean] }));
    setNewLine("");
  };

  const updateBarLine = (idx, text) => {
    setBar((prev) => ({
      ...prev,
      items: prev.items.map((item, i) => (i === idx ? text : item)),
    }));
  };

  const removeBarLine = (idx) => {
    setBar((prev) => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== idx),
    }));
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[360px]">
        <div className="w-8 h-8 border-2 border-slate-900 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="max-w-4xl space-y-8"
    >
      <div>
        <h2 className="display text-[24px] sm:text-[32px] text-slate-900">Offer Pop-ups &amp; Top Banner</h2>
        <p className="mt-1 text-[15px] text-slate-600">
          Launch storefront offer pop-ups (center modal or upward floating banner) and manage the
          top announcement strip without touching code.
        </p>
      </div>

      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[14px] font-semibold text-rose-700">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => { setLoading(true); loadData(); }}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold"
          >
            Retry
          </button>
        </div>
      )}

      {/* ═══════════ 1. OFFER POP-UP BUILDER ═══════════ */}
      <form
        onSubmit={handleSaveOffer}
        className="bg-white border border-line shadow-sm p-4 sm:p-8 space-y-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-line">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 bg-slate-100 flex items-center justify-center shrink-0">
              <HiOutlineSparkles className="w-5 h-5 text-slate-900" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[19px] font-bold text-slate-900">Storefront Offer Pop-up</h3>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                    savedOffer.enabled
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {savedOffer.enabled ? "Live" : "Off"}
                </span>
                {offerDirty && (
                  <span className="rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800">
                    Unsaved changes
                  </span>
                )}
              </div>
              <p className="text-[14px] text-slate-600 mt-0.5">
                AvaraUI-styled pop-up shown to shoppers on your storefront.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={offer.enabled}
            onClick={() => setOffer((p) => ({ ...p, enabled: !p.enabled }))}
            className="inline-flex items-center min-h-[44px] gap-3 cursor-pointer select-none"
          >
            <span
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                offer.enabled ? "bg-emerald-600" : "bg-slate-300"
              }`}
            >
              <span
                className={`inline-block size-5 transform rounded-full bg-white shadow-sm transition-transform ${
                  offer.enabled ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </span>
            <span className="text-[14px] font-bold text-slate-900">
              {offer.enabled ? "Enabled (Live)" : "Disabled (Hidden)"}
            </span>
          </button>
        </div>

        {/* Quick Templates */}
        <div>
          <p className="text-[12px] font-bold uppercase tracking-wider text-slate-500 mb-2">
            Quick templates (1-click fill)
          </p>
          <div className="flex flex-wrap gap-2">
            {TEMPLATES.map((tpl) => (
              <button
                key={tpl.name}
                type="button"
                onClick={() => applyTemplate(tpl.preset)}
                className="min-h-[40px] rounded-full border border-line bg-slate-50 hover:bg-slate-900 hover:text-white px-3.5 py-2 text-[13px] font-semibold text-slate-800 transition-colors"
              >
                {tpl.name}
              </button>
            ))}
          </div>
        </div>

        {/* Style & Theme Pickers */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <p className="text-[13px] font-bold uppercase tracking-wide text-slate-700 mb-2">
              Pop-up Style
            </p>
            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2.5">
              {[
                {
                  id: "center",
                  label: "Center Pop-up",
                  desc: "Normal offer modal (bottom sheet on phones)",
                },
                {
                  id: "top",
                  label: "Upward Pop-up",
                  desc: "Floating card at top of screen (non-blocking)",
                },
              ].map((opt) => {
                const active = offer.style === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setOffer((p) => ({ ...p, style: opt.id }))}
                    className={`p-3.5 text-left border transition-colors ${
                      active
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-line bg-slate-50 text-slate-900 hover:border-slate-400"
                    }`}
                  >
                    <span className="block text-[14px] font-bold">{opt.label}</span>
                    <span
                      className={`block mt-1 text-[12px] leading-snug ${
                        active ? "text-white/80" : "text-slate-600"
                      }`}
                    >
                      {opt.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-[13px] font-bold uppercase tracking-wide text-slate-700 mb-2">
              Card Surface
            </p>
            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2.5">
              {[
                { id: "light", label: "Light Ivory", desc: "Crisp white surface, dark ink CTA" },
                { id: "dark", label: "Dark Ink", desc: "Solid charcoal surface, ivory CTA" },
              ].map((opt) => {
                const active = offer.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setOffer((p) => ({ ...p, theme: opt.id }))}
                    className={`p-3.5 text-left border transition-colors ${
                      active
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-line bg-slate-50 text-slate-900 hover:border-slate-400"
                    }`}
                  >
                    <span className="block text-[14px] font-bold">{opt.label}</span>
                    <span
                      className={`block mt-1 text-[12px] leading-snug ${
                        active ? "text-white/80" : "text-slate-600"
                      }`}
                    >
                      {opt.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Content Fields */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="offer-badge"
              className="block text-[13px] font-bold uppercase tracking-wide text-slate-700 mb-1.5"
            >
              Small Badge / Tag
            </label>
            <input
              id="offer-badge"
              type="text"
              maxLength={40}
              value={offer.badge}
              onChange={(e) => setOffer((p) => ({ ...p, badge: e.target.value }))}
              placeholder="e.g. FESTIVE OFFER"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label
              htmlFor="offer-title"
              className="block text-[13px] font-bold uppercase tracking-wide text-slate-700 mb-1.5"
            >
              Headline {offer.enabled && <span className="text-rose-600">*</span>}
            </label>
            <input
              id="offer-title"
              type="text"
              maxLength={100}
              value={offer.title}
              onChange={(e) => setOffer((p) => ({ ...p, title: e.target.value }))}
              placeholder="e.g. Flat 20% off Linen Shirts"
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="offer-message"
            className="block text-[13px] font-bold uppercase tracking-wide text-slate-700 mb-1.5"
          >
            Description / Message
          </label>
          <textarea
            id="offer-message"
            rows={2}
            maxLength={320}
            value={offer.message}
            onChange={(e) => setOffer((p) => ({ ...p, message: e.target.value }))}
            placeholder="Short details about the offer..."
            className={INPUT_CLASS}
          />
        </div>

        {/* Coupon + Image */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="offer-coupon"
              className="block text-[13px] font-bold uppercase tracking-wide text-slate-700 mb-1.5"
            >
              Coupon Code (optional — 1-click copy)
            </label>
            <input
              id="offer-coupon"
              type="text"
              maxLength={32}
              value={offer.couponCode}
              onChange={(e) =>
                setOffer((p) => ({ ...p, couponCode: e.target.value.toUpperCase() }))
              }
              placeholder="e.g. EXTRACT20"
              className={`${INPUT_CLASS} uppercase tracking-wider font-semibold`}
            />
            {coupons.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[12px] text-slate-500">Active coupons:</span>
                {coupons.slice(0, 6).map((c) => (
                  <button
                    key={c._id || c.code}
                    type="button"
                    onClick={() => setOffer((p) => ({ ...p, couponCode: c.code }))}
                    className="min-h-[38px] inline-flex items-center gap-1 rounded-full border border-line bg-slate-50 hover:bg-slate-900 hover:text-white px-3 py-1 text-[12px] font-bold transition-colors"
                  >
                    <HiOutlineTag className="w-3 h-3" aria-hidden="true" />
                    {c.code}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label
              htmlFor="offer-image"
              className="block text-[13px] font-bold uppercase tracking-wide text-slate-700 mb-1.5"
            >
              Image URL (optional)
            </label>
            <input
              id="offer-image"
              type="text"
              maxLength={500}
              value={offer.imageUrl}
              onChange={(e) => setOffer((p) => ({ ...p, imageUrl: e.target.value }))}
              placeholder="/images/site/category-shirts.jpg or https://..."
              className={INPUT_CLASS}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {QUICK_IMAGES.map((img) => (
                <button
                  key={img.label}
                  type="button"
                  onClick={() => setOffer((p) => ({ ...p, imageUrl: img.url }))}
                  className={`min-h-[38px] rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${
                    offer.imageUrl === img.url
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-line bg-slate-50 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {img.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* CTA Button + Behavior */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="offer-cta-label"
              className="block text-[13px] font-bold uppercase tracking-wide text-slate-700 mb-1.5"
            >
              Button Text
            </label>
            <input
              id="offer-cta-label"
              type="text"
              maxLength={40}
              value={offer.ctaLabel}
              onChange={(e) => setOffer((p) => ({ ...p, ctaLabel: e.target.value }))}
              placeholder="Shop the offer"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label
              htmlFor="offer-cta-link"
              className="block text-[13px] font-bold uppercase tracking-wide text-slate-700 mb-1.5"
            >
              Button Link
            </label>
            <input
              id="offer-cta-link"
              type="text"
              maxLength={300}
              value={offer.ctaLink}
              onChange={(e) => setOffer((p) => ({ ...p, ctaLink: e.target.value }))}
              placeholder="/shirts?sale=1"
              className={INPUT_CLASS}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {QUICK_LINKS.map((l) => (
                <button
                  key={l.href}
                  type="button"
                  onClick={() => setOffer((p) => ({ ...p, ctaLink: l.href }))}
                  className={`min-h-[38px] rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ${
                    offer.ctaLink === l.href
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-line bg-slate-50 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="offer-frequency"
              className="block text-[13px] font-bold uppercase tracking-wide text-slate-700 mb-1.5"
            >
              Show Frequency
            </label>
            <select
              id="offer-frequency"
              value={offer.frequency}
              onChange={(e) => setOffer((p) => ({ ...p, frequency: e.target.value }))}
              className={INPUT_CLASS}
            >
              <option value="session">Once per visit / session (Recommended)</option>
              <option value="once">Once per shopper (re-shows when you update the offer)</option>
              <option value="always">Every page load (urgent flash offer)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="offer-delay"
              className="block text-[13px] font-bold uppercase tracking-wide text-slate-700 mb-1.5"
            >
              Delay Before Showing (seconds)
            </label>
            <input
              id="offer-delay"
              type="number"
              min="0"
              max="30"
              step="0.1"
              value={offer.delaySeconds}
              onChange={(e) => setOffer((p) => ({ ...p, delaySeconds: e.target.value }))}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        {offerSavedMsg && (
          <div className="flex items-center gap-2 text-emerald-700 bg-emerald-50 border border-emerald-200 p-3.5 text-[14px] font-semibold">
            <HiOutlineCheckCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
            {offerSavedMsg}
          </div>
        )}

        {!offer.enabled && offer.title.trim() && (
          <p className="text-[13px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-3.5 py-2.5">
            This pop-up is currently turned <strong>OFF</strong> and will not appear on your storefront. Turn the switch ON above before saving to publish it live.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={savingOffer || Boolean(loadError)}
            className="bg-[#1c1a17] text-[#f7f5f0] hover:bg-black transition-colors px-6 py-3 text-[14px] font-bold uppercase tracking-wider disabled:opacity-50"
          >
            {savingOffer ? "Saving..." : offer.enabled ? "Save & Publish Live" : "Save (Currently Off)"}
          </button>

          <button
            type="button"
            onClick={() => {
              if (!offer.title.trim()) {
                dispatch(
                  showAlert({
                    title: "Add a headline first",
                    message: "Pick a template or type a headline to preview your pop-up.",
                  }),
                );
                return;
              }
              setPreviewOpen(true);
            }}
            className="inline-flex items-center gap-2 border border-slate-900 px-5 py-3 text-[14px] font-bold uppercase tracking-wider text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <HiOutlineEye className="w-4 h-4" aria-hidden="true" />
            Live Preview
          </button>
        </div>
      </form>

      {/* ═══════════ 2. TOP ANNOUNCEMENT STRIP ═══════════ */}
      <form
        onSubmit={handleSaveBar}
        className="bg-white border border-line shadow-sm p-4 sm:p-8 space-y-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-line">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 bg-slate-100 flex items-center justify-center shrink-0">
              <HiOutlineSpeakerphone className="w-5 h-5 text-slate-900" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[19px] font-bold text-slate-900">Top Announcement Strip</h3>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                    savedBar.enabled
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {savedBar.enabled ? "Visible" : "Hidden"}
                </span>
                {barDirty && (
                  <span className="rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800">
                    Unsaved changes
                  </span>
                )}
              </div>
              <p className="text-[14px] text-slate-600 mt-0.5">
                The dark bar at the very top of the page (returns, delivery, or temporary offers).
                Turn it off anytime or customize its messages.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center min-h-[44px] gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              role="switch"
              checked={bar.enabled}
              onChange={(e) => setBar((p) => ({ ...p, enabled: e.target.checked }))}
              className="w-5 h-5 accent-primary cursor-pointer"
            />
            <span className="text-[14px] font-bold text-slate-900">
              {bar.enabled ? "Shown" : "Hidden"}
            </span>
          </label>
        </div>

        {/* Mini Preview */}
        {bar.enabled && (
          <div className="overflow-hidden border border-line bg-[#1c1a17] text-[#f7f5f0] px-4 py-2 text-[12px] font-medium uppercase tracking-[0.06em] truncate">
            {[
              ...(bar.includeDeliveryLine ? ["Free delivery on everything in stock"] : []),
              ...bar.items.filter(Boolean),
            ].join("  ·  ") || "Add at least one line below"}
          </div>
        )}

        <label className="flex items-center min-h-[44px] gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={bar.includeDeliveryLine}
            onChange={(e) => setBar((p) => ({ ...p, includeDeliveryLine: e.target.checked }))}
            className="w-5 h-5 shrink-0 accent-primary cursor-pointer"
          />
          <span className="text-[14px] font-semibold text-slate-800">
            Automatically include live delivery message (computed from your stock)
          </span>
        </label>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-bold uppercase tracking-wide text-slate-700">
              Announcement Messages
            </span>
            <button
              type="button"
              onClick={() => setBar((p) => ({ ...p, items: DEFAULT_ANNOUNCEMENT_BAR.items }))}
              className="min-h-[44px] inline-flex items-center px-1 text-[13px] font-semibold text-slate-600 underline hover:text-slate-900"
            >
              Reset defaults
            </button>
          </div>

          {bar.items.map((line, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                type="text"
                maxLength={120}
                aria-label={`Announcement message ${i + 1}`}
                value={line}
                onChange={(e) => updateBarLine(i, e.target.value)}
                className={`${INPUT_CLASS} flex-1`}
              />
              <button
                type="button"
                onClick={() => removeBarLine(i)}
                aria-label={`Remove announcement ${i + 1}`}
                className="shrink-0 w-11 h-11 flex items-center justify-center border border-line text-slate-600 hover:bg-rose-50 hover:text-rose-600"
              >
                <HiOutlineTrash className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ))}

          {bar.items.length < 8 && (
            <div className="flex flex-col min-[380px]:flex-row items-stretch min-[380px]:items-center gap-2 pt-1">
              <input
                type="text"
                maxLength={120}
                value={newLine}
                onChange={(e) => setNewLine(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addBarLine();
                  }
                }}
                placeholder="Add new announcement (e.g. Diwali Sale — Flat 20% off)"
                className={`${INPUT_CLASS} flex-1`}
              />
              <button
                type="button"
                onClick={addBarLine}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 border border-slate-900 text-[13px] font-bold text-slate-900 hover:bg-slate-900 hover:text-white transition-colors"
              >
                <HiOutlinePlus className="w-4 h-4" aria-hidden="true" />
                Add
              </button>
            </div>
          )}
        </div>

        <div>
          <label
            htmlFor="bar-link"
            className="block text-[13px] font-bold uppercase tracking-wide text-slate-700 mb-1.5"
          >
            Click Link (optional)
          </label>
          <input
            id="bar-link"
            type="text"
            maxLength={300}
            value={bar.link}
            onChange={(e) => setBar((p) => ({ ...p, link: e.target.value }))}
            placeholder="Leave empty or set e.g. /shirts?sale=1"
            className={INPUT_CLASS}
          />
        </div>

        {barSavedMsg && (
          <div className="flex items-center gap-2 text-emerald-700 bg-emerald-50 border border-emerald-200 p-3.5 text-[14px] font-semibold">
            <HiOutlineCheckCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
            {barSavedMsg}
          </div>
        )}

        <div className="pt-1">
          <button
            type="submit"
            disabled={savingBar || Boolean(loadError)}
            className="bg-[#1c1a17] text-[#f7f5f0] hover:bg-black transition-colors px-6 py-3 text-[14px] font-bold uppercase tracking-wider disabled:opacity-50"
          >
            {savingBar ? "Saving..." : "Save Announcement Strip"}
          </button>
        </div>
      </form>

      {/* Live preview rendered with the exact storefront AvaraUI OfferPopup component */}
      {previewOpen && (
        <OfferPopup
          previewConfig={{ ...offer, enabled: true }}
          onPreviewClose={() => setPreviewOpen(false)}
        />
      )}
    </motion.div>
  );
}
