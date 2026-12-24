import { useEffect, useState } from "react";
import API from "../services/api";
import { isOffline } from "../utils/network";

export const DEFAULT_ANNOUNCEMENT_BAR = {
    enabled: true,
    includeDeliveryLine: true,
    items: ["7-day returns", "Wholesale and retail", "Pay by UPI, cards or wallets"],
    link: "",
};

export const DEFAULT_OFFER_POPUP = {
    enabled: false,
    style: "center",
    theme: "light",
    badge: "LIMITED OFFER",
    title: "",
    message: "",
    couponCode: "",
    imageUrl: "",
    ctaLabel: "Shop the offer",
    ctaLink: "/shirts?sale=1",
    frequency: "session",
    delaySeconds: 1.5,
    version: 0,
};

export const DEFAULT_STORE_PROFILE = {
    legalName: "EXTRACT Premium Wear",
    gstin: "36ANOPH4936K1ZI",
    officeAddress: "Hyderabad, Telangana, India",
    grievanceOfficerName: "",
    grievanceOfficerEmail: "support@extractmenswear.com",
    grievanceOfficerPhone: "+91 63030 87021",
    gstRate: "",
    gstRateHigh: "",
    gstRateThreshold: "",
    hsnShirts: "",
    hsnTrousers: "",
    countryOfOrigin: "India",
    manufacturer: "EXTRACT Premium Wear, Hyderabad, Telangana",
    whatsappNumber: "",
    instagramUrl: "",
    facebookUrl: "",
    youtubeUrl: "",
};

export const DEFAULT_COD_SETTINGS = {
    enabled: true,
    fee: 49,
    maxOrderAmount: 3000,
};

const DEFAULT_SETTINGS = {
    announcementBar: DEFAULT_ANNOUNCEMENT_BAR,
    offerPopup: DEFAULT_OFFER_POPUP,
    storeProfile: DEFAULT_STORE_PROFILE,
    cod: DEFAULT_COD_SETTINGS,
};

const STORAGE_KEY = "extractStorefrontSettings";
const TTL = 30 * 1000;
const FOCUS_REFRESH_GAP = 5 * 1000;

const hasControlChars = (s) => {
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c <= 0x1f || c === 0x7f) return true;
    }
    return false;
};

// Reject javascript:/data:/protocol-relative URLs on both API responses and cached localStorage settings
function sanitizeStoreUrl(raw, fallback = "") {
    if (typeof raw !== "string") return fallback;
    const s = raw.trim();
    if (!s || hasControlChars(s)) return fallback;
    if (/^https?:\/\//i.test(s)) {
        try {
            const u = new URL(s);
            return u.protocol === "http:" || u.protocol === "https:" ? s : fallback;
        } catch {
            return fallback;
        }
    }
    if (s.startsWith("/") && !s.startsWith("//") && !s.includes("\\")) return s;
    return fallback;
}

function mergeData(raw) {
    const rawBar = raw?.announcementBar && typeof raw.announcementBar === "object" ? raw.announcementBar : {};
    const rawPopup = raw?.offerPopup && typeof raw.offerPopup === "object" ? raw.offerPopup : {};
    const rawProfile = raw?.storeProfile && typeof raw.storeProfile === "object" ? raw.storeProfile : {};
    const rawCod = raw?.cod && typeof raw.cod === "object" ? raw.cod : {};
    const codFee = Number(rawCod.fee);
    const codMax = Number(rawCod.maxOrderAmount);
    return {
        announcementBar: {
            ...DEFAULT_ANNOUNCEMENT_BAR,
            ...rawBar,
            link: sanitizeStoreUrl(rawBar.link, ""),
        },
        offerPopup: {
            ...DEFAULT_OFFER_POPUP,
            ...rawPopup,
            ctaLink: sanitizeStoreUrl(rawPopup.ctaLink, DEFAULT_OFFER_POPUP.ctaLink),
            imageUrl: sanitizeStoreUrl(rawPopup.imageUrl, ""),
        },
        storeProfile: {
            ...DEFAULT_STORE_PROFILE,
            ...rawProfile,
            whatsappNumber: String(rawProfile.whatsappNumber ?? "").replace(/\D/g, "").slice(0, 15),
            instagramUrl: sanitizeStoreUrl(rawProfile.instagramUrl, ""),
            facebookUrl: sanitizeStoreUrl(rawProfile.facebookUrl, ""),
            youtubeUrl: sanitizeStoreUrl(rawProfile.youtubeUrl, ""),
        },
        cod: {
            enabled: rawCod.enabled !== undefined ? Boolean(rawCod.enabled) : DEFAULT_COD_SETTINGS.enabled,
            fee: Number.isFinite(codFee) && codFee >= 0 ? Math.round(codFee) : DEFAULT_COD_SETTINGS.fee,
            maxOrderAmount: Number.isFinite(codMax) && codMax >= 0 ? Math.round(codMax) : DEFAULT_COD_SETTINGS.maxOrderAmount,
        },
    };
}

function readStored() {
    try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (raw && raw.data) return { at: raw.at || 0, data: mergeData(raw.data) };
    } catch { /* ignore */ }
    return null;
}

function writeStored(data) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ at: Date.now(), data }));
    } catch { /* ignore */ }
}

let cache = null; // { at, data }
let inflight = null;
let fetchSeq = 0;
const listeners = new Set();

function fetchStorefront(force = false) {
    if (isOffline()) {
        const fallback = cache || readStored();
        return Promise.resolve(fallback?.data || DEFAULT_SETTINGS);
    }
    if (!force && cache && Date.now() - cache.at < TTL) {
        return Promise.resolve(cache.data);
    }
    // Deduplicate concurrent requests (e.g. visibilitychange + focus firing together)
    if (inflight) return inflight;

    const seq = ++fetchSeq;
    const reqConfig = force
        ? { params: { _t: Date.now() }, headers: { "Cache-Control": "no-cache" } }
        : undefined;
    const promise = API.get("/settings/storefront", reqConfig)
        .then(({ data }) => {
            if (seq !== fetchSeq) return (cache || readStored())?.data || DEFAULT_SETTINGS;
            const merged = mergeData(data);
            cache = { at: Date.now(), data: merged };
            writeStored(merged);
            listeners.forEach((fn) => fn(merged));
            return merged;
        })
        .catch(() => (cache || readStored())?.data || DEFAULT_SETTINGS)
        .finally(() => {
            if (inflight === promise) inflight = null;
        });
    inflight = promise;
    return promise;
}

/** Called after an admin saves pop-up / announcement changes so the storefront refreshes immediately. */
export function invalidateStorefrontSettings(updatedPartial) {
    fetchSeq += 1;
    if (updatedPartial) {
        const merged = mergeData({ ...(cache?.data || DEFAULT_SETTINGS), ...updatedPartial });
        cache = { at: Date.now(), data: merged };
        writeStored(merged);
        listeners.forEach((fn) => fn(merged));
    } else {
        cache = null;
    }
    inflight = null;
    fetchStorefront(true);
}

export default function useStorefrontSettings() {
    const [settings, setSettings] = useState(() => (cache || readStored())?.data || DEFAULT_SETTINGS);

    useEffect(() => {
        let active = true;
        listeners.add(setSettings);
        fetchStorefront(false).then((data) => {
            if (active) setSettings(data);
        });

        // Re-check settings when returning to the storefront tab or regaining connectivity
        const onRefresh = () => {
            if (isOffline()) return;
            if (document.visibilityState && document.visibilityState !== "visible") return;
            if (!cache || Date.now() - cache.at > FOCUS_REFRESH_GAP) {
                fetchStorefront(true);
            }
        };
        document.addEventListener("visibilitychange", onRefresh);
        window.addEventListener("focus", onRefresh);
        window.addEventListener("online", onRefresh);
        return () => {
            active = false;
            listeners.delete(setSettings);
            document.removeEventListener("visibilitychange", onRefresh);
            window.removeEventListener("focus", onRefresh);
            window.removeEventListener("online", onRefresh);
        };
    }, []);

    return settings;
}
