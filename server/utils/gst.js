// GST on the invoice. Store prices already include tax, so this works backwards from them.
// Rates and HSN codes are entered by the admin; nothing here assumes what they should be.

// GSTIN state code → state name, for telling a same-state sale (CGST + SGST) from an inter-state one (IGST)
const STATES = {
    "01": "jammuandkashmir", "02": "himachalpradesh", "03": "punjab", "04": "chandigarh", "05": "uttarakhand",
    "06": "haryana", "07": "delhi", "08": "rajasthan", "09": "uttarpradesh", "10": "bihar", "11": "sikkim",
    "12": "arunachalpradesh", "13": "nagaland", "14": "manipur", "15": "mizoram", "16": "tripura",
    "17": "meghalaya", "18": "assam", "19": "westbengal", "20": "jharkhand", "21": "odisha", "22": "chhattisgarh",
    "23": "madhyapradesh", "24": "gujarat", "26": "dadraandnagarhavelianddamananddiu", "27": "maharashtra",
    "29": "karnataka", "30": "goa", "31": "lakshadweep", "32": "kerala", "33": "tamilnadu", "34": "puducherry",
    "35": "andamanandnicobarislands", "36": "telangana", "37": "andhrapradesh", "38": "ladakh",
};

// The HSN code and rate for one piece sold at unitValue (after discount). Empty when not set up.
export const gstForLine = (profile, category, unitValue) => {
    const rate = Number(profile?.gstRate);
    if (!(rate > 0)) return {};
    const high = Number(profile.gstRateHigh);
    const threshold = Number(profile.gstRateThreshold);
    return {
        hsn: (category === "trouser" ? profile.hsnTrousers : profile.hsnShirts) || "",
        gstRate: high > 0 && threshold > 0 && unitValue > threshold ? high : rate,
    };
};

const paise = (n) => Math.round(n * 100) / 100;

// Rows grouped by HSN and rate, or null when the order was placed without GST details.
// Discount, delivery and COD fee are shared across the lines in proportion to their value.
export const gstBreakup = (order, storeGstin) => {
    const items = order.items || [];
    if (!items.length || !items.every((i) => i.gstRate > 0)) return null;
    const listed = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    if (!(listed > 0)) return null;
    const charged = (order.totalAmount || 0) + (order.shipping || 0) + (order.codFee || 0);
    const state = String(order.shippingAddress?.state || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z]/g, "");
    // shortcut: a state typed as an abbreviation ("TS") reads as inter-state; use a dropdown in the address form if it happens
    const sameState = state === STATES[String(storeGstin || "").slice(0, 2)];

    const groups = new Map();
    let left = charged;
    items.forEach((item, idx) => {
        const gross = idx === items.length - 1 ? left : paise((charged * item.price * item.quantity) / listed);
        left = paise(left - gross);
        const key = `${item.hsn}|${item.gstRate}`;
        const group = groups.get(key) || { hsn: item.hsn, rate: item.gstRate, gross: 0 };
        group.gross = paise(group.gross + gross);
        groups.set(key, group);
    });

    return [...groups.values()].map(({ hsn, rate, gross }) => {
        const tax = paise(gross - (gross * 100) / (100 + rate));
        // CGST and SGST are equal halves; any odd paisa goes into the taxable value
        const half = sameState ? paise(tax / 2) : 0;
        const igst = sameState ? 0 : tax;
        return { hsn, rate, taxable: paise(gross - 2 * half - igst), cgst: half, sgst: half, igst };
    });
};
