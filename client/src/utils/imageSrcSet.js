import { isLowBandwidth } from "./network";

const CLOUDINARY_RE = /^https:\/\/res\.cloudinary\.com\/.+\/image\/upload\//;
const LOCAL_CATALOG_RE = /^\/images\/(shirts|trousers)\/[^/]+\.jpg$/;

// Optimize both local catalog images (serving lightweight -480.webp thumbnails) and
// Cloudinary uploads (f_auto, q_auto:good|eco, c_limit) so 2G/3G phones never download raw files.
export function optimizeImageUrl(url, width = 800) {
    if (!url || typeof url !== "string") return url;
    if (LOCAL_CATALOG_RE.test(url)) {
        return isLowBandwidth() || width <= 480 ? url.replace(/\.jpg$/, "-480.webp") : url;
    }
    if (!CLOUDINARY_RE.test(url)) return url;
    const quality = isLowBandwidth() ? "q_auto:eco" : "q_auto:good";
    const safeWidth = isLowBandwidth() ? Math.min(width, 640) : width;
    // Avoid double-injecting if a transform segment already starts with f_auto or q_auto
    if (/\/image\/upload\/[^/]*(f_auto|q_auto)/.test(url)) return url;
    return url.replace("/image/upload/", `/image/upload/f_auto,${quality},c_limit,w_${safeWidth}/`);
}

// Responsive srcset for cards, thumbnails, and PDP galleries so phones download appropriately sized WebP/AVIF copies.
export function srcSetFor(url) {
    if (!url || typeof url !== "string") return undefined;
    if (LOCAL_CATALOG_RE.test(url)) {
        const small = url.replace(/\.jpg$/, "-480.webp");
        return isLowBandwidth() ? `${small} 480w` : `${small} 480w, ${url} 1000w`;
    }
    if (CLOUDINARY_RE.test(url)) {
        if (isLowBandwidth()) {
            return `${optimizeImageUrl(url, 320)} 320w, ${optimizeImageUrl(url, 540)} 540w`;
        }
        return `${optimizeImageUrl(url, 360)} 360w, ${optimizeImageUrl(url, 640)} 640w, ${optimizeImageUrl(url, 960)} 960w`;
    }
    return undefined;
}
