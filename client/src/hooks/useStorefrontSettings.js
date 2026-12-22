import { useEffect, useState } from "react";
import API from "../services/api";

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

const DEFAULT_SETTINGS = {
  announcementBar: DEFAULT_ANNOUNCEMENT_BAR,
  offerPopup: DEFAULT_OFFER_POPUP,
};

let cache = null; // { at, data }
let inflight = null;
const listeners = new Set();
const TTL = 30 * 1000;
const FOCUS_REFRESH_GAP = 4 * 1000;

function mergeData(raw) {
  return {
    announcementBar: {
      ...DEFAULT_ANNOUNCEMENT_BAR,
      ...(raw?.announcementBar && typeof raw.announcementBar === "object"
        ? raw.announcementBar
        : {}),
    },
    offerPopup: {
      ...DEFAULT_OFFER_POPUP,
      ...(raw?.offerPopup && typeof raw.offerPopup === "object" ? raw.offerPopup : {}),
    },
  };
}

function fetchStorefront(force = false) {
  if (!force && cache && Date.now() - cache.at < TTL) {
    return Promise.resolve(cache.data);
  }
  if (!force && inflight) return inflight;
  const reqConfig = force
    ? { params: { _t: Date.now() }, headers: { "Cache-Control": "no-cache" } }
    : undefined;
  const promise = API.get("/settings/storefront", reqConfig)
    .then(({ data }) => {
      const merged = mergeData(data);
      cache = { at: Date.now(), data: merged };
      listeners.forEach((fn) => fn(merged));
      return merged;
    })
    .catch(() => cache?.data || DEFAULT_SETTINGS)
    .finally(() => {
      if (inflight === promise) inflight = null;
    });
  inflight = promise;
  return promise;
}

/** Called after an admin saves pop-up / announcement changes so the storefront refreshes immediately. */
export function invalidateStorefrontSettings(updatedPartial) {
  if (updatedPartial) {
    cache = {
      at: Date.now(),
      data: mergeData({ ...(cache?.data || DEFAULT_SETTINGS), ...updatedPartial }),
    };
    listeners.forEach((fn) => fn(cache.data));
  } else {
    cache = null;
  }
  fetchStorefront(true);
}

export default function useStorefrontSettings() {
  const [settings, setSettings] = useState(() => cache?.data || DEFAULT_SETTINGS);

  useEffect(() => {
    let active = true;
    listeners.add(setSettings);
    fetchStorefront(false).then((data) => {
      if (active) setSettings(data);
    });

    // Re-check settings when returning to the storefront tab (e.g. after publishing an offer in Admin)
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (!cache || Date.now() - cache.at > FOCUS_REFRESH_GAP) {
        fetchStorefront(true);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      active = false;
      listeners.delete(setSettings);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  return settings;
}
