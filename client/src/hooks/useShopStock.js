import { useCallback, useEffect, useState } from "react";
import API from "../services/api";
import { isOffline } from "../utils/network";

// Whole shop catalogue shared across Home, Navbar, About, and Shipping.
// Persisted lightly in localStorage so offline visits and repeat reloads render immediately.
const STORAGE_KEY = "extractStockSnapshot";
const STORAGE_MAX_AGE = 24 * 60 * 60 * 1000;
const TTL = 5 * 60 * 1000;

function readStoredSnapshot() {
    try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (raw && Array.isArray(raw.products) && raw.products.length > 0 && Date.now() - raw.at < STORAGE_MAX_AGE) {
            return raw;
        }
    } catch { /* ignore private-mode or corrupt storage */ }
    return null;
}

function writeStoredSnapshot(products) {
    try {
        // Store compact fields only so localStorage stays small (<120 KB)
        const slim = products.slice(0, 200).map((p) => ({
            _id: p._id,
            name: p.name,
            category: p.category,
            fabric: p.fabric,
            style: p.style,
            color: p.color,
            price: p.price,
            originalPrice: p.originalPrice,
            discount: p.discount,
            shippingCost: p.shippingCost,
            stock: p.stock,
            imageUrl: p.imageUrl,
            images: p.images?.slice(0, 1) || [],
            createdAt: p.createdAt,
        }));
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ at: Date.now(), products: slim }));
    } catch { /* ignore quota errors */ }
}

let cache = null; // { at, products }
let inflight = null;

/** Called after admin product mutations so Home/Navbar reflect changes immediately on return. */
export function invalidateShopStock() {
    cache = null;
    inflight = null;
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
}

function load(force = false) {
    if (!force && cache && Date.now() - cache.at < TTL) return Promise.resolve(cache.products);
    if (isOffline()) {
        const stored = cache || readStoredSnapshot();
        if (stored) {
            cache = stored;
            return Promise.resolve(stored.products);
        }
        return Promise.reject(new Error("Offline"));
    }
    if (!force && inflight) return inflight;

    const bust = force ? `&_t=${Date.now()}` : "";
    const page = (n) => API.get(`/products?limit=100&sort=newest&page=${n}${bust}`).then(({ data }) => data);
    const promise = page(1)
        .then(async (first) => {
            const extraCount = Math.max(0, (first.pages || 1) - 1);
            const settled = extraCount > 0
                ? await Promise.allSettled(Array.from({ length: extraCount }, (_, i) => page(i + 2)))
                : [];
            const allFulfilled = settled.every((r) => r.status === "fulfilled");
            const rest = settled
                .filter((r) => r.status === "fulfilled")
                .map((r) => r.value);
            const products = [first, ...rest].flatMap((d) => d.products || []);
            if (allFulfilled) {
                cache = { at: Date.now(), products };
                writeStoredSnapshot(products);
            }
            return products;
        })
        .finally(() => {
            if (inflight === promise) inflight = null;
        });
    inflight = promise;
    return promise;
}

/** status: "loading" | "ready" | "error" */
export default function useShopStock() {
    const [state, setState] = useState(() => {
        const initial = cache || readStoredSnapshot();
        return initial
            ? { status: "ready", products: initial.products }
            : { status: "loading", products: [] };
    });

    const run = useCallback((force, isActive = () => true) => {
        // Keep any existing cached products visible during a retry instead of blanking the UI
        if (force) {
            setState((prev) => (prev.products.length ? prev : { status: "loading", products: [] }));
        }
        load(force)
            .then((products) => {
                if (isActive()) setState({ status: "ready", products });
            })
            .catch(() => {
                if (!isActive()) return;
                const fallback = cache || readStoredSnapshot();
                if (fallback) setState({ status: "ready", products: fallback.products });
                else setState({ status: "error", products: [] });
            });
    }, []);

    useEffect(() => {
        let active = true;
        run(false, () => active);
        const onOnline = () => {
            if (active) run(true, () => active);
        };
        window.addEventListener("online", onOnline);
        return () => {
            active = false;
            window.removeEventListener("online", onOnline);
        };
    }, [run]);

    return { ...state, retry: () => run(true) };
}

/** What delivery costs across the stock, worded only from real data. */
export function deliveryLine(products) {
    if (!products?.length) return null;
    const inStock = products.filter((p) => p.stock > 0);
    const list = inStock.length ? inStock : products;
    const charged = list.filter((p) => Number(p.shippingCost) > 0);
    if (charged.length === 0) return { free: true, text: "Free delivery on everything in stock" };
    if (charged.length < list.length) return { free: false, text: "Free delivery on many pieces, charge shown before you pay" };
    return { free: false, text: "Delivery charge shown on each piece, before you pay" };
}
