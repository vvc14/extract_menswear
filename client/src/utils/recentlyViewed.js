const RECENT_KEY = "extractRecentlyViewed";
const MAX_RECENT = 6;

const compactItem = (p) => ({
    _id: p._id,
    name: p.name,
    price: p.price,
    originalPrice: p.originalPrice || 0,
    discount: p.discount || 0,
    imageUrl: p.imageUrl,
    images: Array.isArray(p.images) ? p.images.slice(0, 2) : [],
    category: p.category,
    fabric: p.fabric || "",
    style: p.style || "",
    color: p.color || "",
    sizes: Array.isArray(p.sizes) ? p.sizes : [],
    sizeStock: Array.isArray(p.sizeStock) ? p.sizeStock : [],
    stock: Number(p.stock) || 0,
});

export function getRecentlyViewed(excludeId = "") {
    try {
        const raw = JSON.parse(localStorage.getItem(RECENT_KEY));
        if (!Array.isArray(raw)) return [];
        return raw.filter((item) => item && typeof item._id === "string" && item._id !== excludeId);
    } catch {
        return [];
    }
}

export function recordRecentlyViewed(product) {
    if (!product?._id) return;
    try {
        const existing = getRecentlyViewed(product._id);
        const next = [compactItem(product), ...existing].slice(0, MAX_RECENT);
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
        /* ignore storage quota / private-mode errors */
    }
}
