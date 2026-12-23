import Setting from "../models/Setting.js";
import { cacheGet, cacheSet } from "./cache.js";

export const DEFAULT_STORE_PROFILE = {
    legalName: process.env.STORE_LEGAL_NAME || "EXTRACT Premium Wear",
    gstin: process.env.STORE_GSTIN || "36ANOPH4936K1ZI",
    officeAddress: process.env.STORE_ADDRESS || "Hyderabad, Telangana, India",
    grievanceOfficerName: process.env.STORE_GRIEVANCE_OFFICER || "",
    grievanceOfficerEmail: process.env.STORE_EMAIL || "support@extractmenswear.com",
    grievanceOfficerPhone: process.env.STORE_GRIEVANCE_PHONE || "+91 63030 87021",
    // GST on invoices: left blank, the invoice shows no tax breakup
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

export const getStoreProfile = async () => {
    if (process.env.NODE_ENV !== "test") {
        const cached = cacheGet("setting:storeProfile");
        if (cached) return cached;
    }
    try {
        const row = await Setting.findOne({ key: "storeProfile" }).lean();
        const merged = {
            ...DEFAULT_STORE_PROFILE,
            ...(row?.value && typeof row.value === "object" ? row.value : {}),
        };
        if (process.env.NODE_ENV !== "test") cacheSet("setting:storeProfile", merged, 60_000);
        return merged;
    } catch {
        return { ...DEFAULT_STORE_PROFILE };
    }
};

export const getCodSettings = async () => {
    if (process.env.NODE_ENV !== "test") {
        const cached = cacheGet("setting:cod");
        if (cached) return cached;
    }
    try {
        const row = await Setting.findOne({ key: "cod" }).lean();
        const merged = {
            ...DEFAULT_COD_SETTINGS,
            ...(row?.value && typeof row.value === "object" ? row.value : {}),
        };
        if (process.env.NODE_ENV !== "test") cacheSet("setting:cod", merged, 60_000);
        return merged;
    } catch {
        return { ...DEFAULT_COD_SETTINGS };
    }
};

/** Build a clickable courier tracking URL from a carrier name and tracking number. */
export const trackingUrlFor = (carrierName = "", trackingNumber = "") => {
    const num = String(trackingNumber || "").trim();
    if (!num) return "";
    const enc = encodeURIComponent(num);
    const c = String(carrierName || "").toLowerCase();
    if (c.includes("delhivery")) return `https://www.delhivery.com/track-v2/package/${enc}`;
    if (c.includes("bluedart") || c.includes("blue dart")) return `https://www.bluedart.com/tracking?trackFor=0&trackNo=${enc}`;
    if (c.includes("dtdc")) return `https://www.dtdc.in/tracking.asp?strCnno=${enc}`;
    if (c.includes("xpressbees")) return `https://www.xpressbees.com/shipment/tracking?awbNo=${enc}`;
    if (c.includes("ecom")) return `https://ecomexpress.in/tracking/?awb_field=${enc}`;
    if (c.includes("shadowfax")) return `https://tracker.shadowfax.in/#/track/${enc}`;
    if (c.includes("shiprocket")) return `https://shiprocket.co/tracking/${enc}`;
    if (c.includes("ekart")) return `https://ekartlogistics.com/shipmenttrack/${enc}`;
    if (c.includes("india post") || c.includes("speed post") || c.includes("indiapost")) {
        return `https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx`;
    }
    if (c.includes("trackon")) return `https://trackon.in/data/SingleShipment?awb=${enc}`;
    if (c.includes("professional")) return `https://www.tpcindia.com/`;
    if (c.includes("amazon")) return `https://track.amazon.in/tracking/${enc}`;
    return `https://www.google.com/search?q=${encodeURIComponent(`${carrierName || "courier"} track ${num}`)}`;
};
