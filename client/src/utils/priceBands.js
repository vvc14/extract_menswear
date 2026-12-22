// Dynamic price-range utilities shared across Home, Navbar, FilterSidebar, and CategoryListing.
// Supports arbitrary URL ranges (?price=600-1499, ?price=1200-, ?price=0-599) plus legacy preset slugs.

const LEGACY_BANDS = {
    "under-500": { min: 0, max: 499 },
    "500-999": { min: 500, max: 999 },
    "1000-up": { min: 1000, max: null },
};

export const inr = (n) => {
    const num = Number(n);
    return `₹${(Number.isFinite(num) ? num : 0).toLocaleString("en-IN")}`;
};

// Parse URL ?price= value into { min, max } (max: null means open upper bound), or null if invalid
export function parsePriceParam(raw) {
    if (!raw || typeof raw !== "string") return null;
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed) return null;
    if (Object.hasOwn(LEGACY_BANDS, trimmed)) return { ...LEGACY_BANDS[trimmed] };

    const match = trimmed.match(/^(\d*)-(\d*)$/);
    if (!match) return null;
    const [, loStr, hiStr] = match;
    if (!loStr && !hiStr) return null;
    const min = loStr ? Math.max(0, parseInt(loStr, 10)) : 0;
    const max = hiStr ? Math.max(0, parseInt(hiStr, 10)) : null;
    if (!Number.isFinite(min) || (max !== null && (!Number.isFinite(max) || max < min))) return null;
    return { min, max };
}

export function formatPriceParam(min, max) {
    const lo = Math.max(0, Math.round(Number(min) || 0));
    if (max == null || !Number.isFinite(Number(max))) return `${lo}-`;
    const hi = Math.max(lo, Math.round(Number(max)));
    return `${lo}-${hi}`;
}

export function formatPriceLabel(min, max) {
    const lo = Math.max(0, Math.round(Number(min) || 0));
    if (max == null || !Number.isFinite(Number(max))) return `${inr(lo)} and up`;
    const hi = Math.max(lo, Math.round(Number(max)));
    if (lo === 0) {
        return (hi + 1) % 50 === 0 ? `Under ${inr(hi + 1)}` : `Up to ${inr(hi)}`;
    }
    return `${inr(lo)} – ${inr(hi)}`;
}

export const inBand = (price, band) =>
    price >= band.min && (band.max == null || price < band.max + 1);

const nicePriceUnit = (span) => {
    if (span <= 300) return 50;
    if (span <= 1200) return 100;
    if (span <= 3500) return 250;
    if (span <= 10000) return 500;
    return 1000;
};

/**
 * Dynamically build 2–3 clean, human-rounded price slabs spanning the actual min..max prices
 * of a product list (mirrors server/controllers/productController.js summarizePrices).
 */
export function buildDynamicPriceBands(products = []) {
    const prices = products
        .map((p) => Number(p?.price))
        .filter((n) => Number.isFinite(n) && n >= 0);
    if (!prices.length) return [];

    const rawMin = Math.min(...prices);
    const rawMax = Math.max(...prices);
    const span = Math.max(0, rawMax - rawMin);
    const unit = nicePriceUnit(span);
    const floorMin = Math.floor(rawMin / unit) * unit;
    const ceilMax = Math.max(floorMin + unit, Math.ceil(rawMax / unit) * unit);
    const rangeSpan = ceilMax - floorMin;

    const cuts = [];
    if (rangeSpan >= unit * 3) {
        const c1 = Math.round((floorMin + rangeSpan / 3) / unit) * unit;
        const c2 = Math.round((floorMin + (2 * rangeSpan) / 3) / unit) * unit;
        if (c1 > floorMin && c1 < ceilMax) cuts.push(c1);
        if (c2 > c1 && c2 < ceilMax) cuts.push(c2);
    } else if (rangeSpan >= unit * 2) {
        const mid = Math.round((floorMin + rangeSpan / 2) / unit) * unit;
        if (mid > floorMin && mid < ceilMax) cuts.push(mid);
    }

    const edges = [floorMin, ...cuts, ceilMax];
    const bands = [];
    for (let i = 0; i < edges.length - 1; i++) {
        const isFirst = i === 0;
        const isLast = i === edges.length - 2;
        const lo = edges[i];
        const hi = isLast ? edges[i + 1] : edges[i + 1] - 1;
        const min = isFirst && lo === 0 ? 0 : lo;
        const max = isLast ? ceilMax : hi;
        bands.push({
            id: formatPriceParam(min, max),
            label: formatPriceLabel(min, max),
            min,
            max,
        });
    }
    return bands;
}
