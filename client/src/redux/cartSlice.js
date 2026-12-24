import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import API from "../services/api";
import { logout } from "./authSlice";
import { applyLocalEdits } from "../utils/mergeCart";

const GUEST_CART_KEY = "extractGuestCart";
// Matches the server-side per-line limit
export const MAX_QTY_PER_LINE = 20;

// ─── Guest cart persistence (localStorage; storage can be unavailable) ───
const loadGuestCart = () => {
    try {
        const raw = JSON.parse(localStorage.getItem(GUEST_CART_KEY));
        if (!Array.isArray(raw)) return [];
        return raw
            .filter((i) => i && typeof i._id === "string" && i._id.trim())
            .map((i) => {
                const qty = Math.floor(Number(i.quantity));
                if (!Number.isFinite(qty) || qty < 1) return null;
                const price = Number(i.price);
                const shippingCost = Number(i.shippingCost);
                const stock = Number(i.stock);
                return {
                    ...i,
                    _id: i._id.trim(),
                    size: typeof i.size === "string" ? i.size.trim().toUpperCase() : "",
                    price: Number.isFinite(price) && price >= 0 ? price : 0,
                    shippingCost: Number.isFinite(shippingCost) && shippingCost >= 0 ? shippingCost : 0,
                    stock: Number.isFinite(stock) && stock >= 0 ? stock : 0,
                    quantity: Math.min(MAX_QTY_PER_LINE, qty),
                };
            })
            .filter(Boolean);
    } catch {
        return [];
    }
};

export const saveGuestCart = (items) => {
    try {
        if (items.length) localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items));
        else localStorage.removeItem(GUEST_CART_KEY);
    } catch {
        // ignore storage errors (private mode, quota)
    }
};

const clearGuestCart = () => {
    try { localStorage.removeItem(GUEST_CART_KEY); } catch { /* ignore */ }
};

// Server line → client line
const fromServer = (i) => ({
    _id: String(i.productId?._id || i.productId),
    name: i.name,
    price: i.price,
    imageUrl: i.imageUrl,
    images: i.images || [],
    category: i.category,
    fabric: i.fabric,
    style: i.style,
    shippingCost: i.shippingCost || 0,
    quantity: i.quantity,
    size: i.size || "",
    sizes: i.productId?.sizes || [],
    stock: i.stock ?? i.productId?.stock ?? 0,
});

const toServer = (items) => items.map((i) => ({ productId: i._id, size: i.size || "", quantity: i.quantity }));

const lineKey = (i) => `${i._id}::${i.size || ""}`;

// What the server stores for a cart: product, size and quantity per line.
// Price/stock/name refreshes from the server must not trigger another save.
export const cartSignature = (items) =>
    (Array.isArray(items) ? items : []).map((i) => `${i._id}:${i.size || ""}:${i.quantity}`).sort().join(",");

// ─── Async thunks for DB sync ───

// On login: load the saved cart and merge any items added while signed out
export const fetchCart = createAsyncThunk("cart/fetchCart", async (_, { getState }) => {
    const { auth } = getState();
    const startUserId = auth.user?.id || auth.user?._id;
    if (!startUserId) return { aborted: true };
    const sameUser = () => {
        const u = getState().auth.user;
        return Boolean(u && (u.id || u._id) === startUserId);
    };
    const { data: dbItems } = await API.get("/cart");

    // Re-read state after the async fetch so logout or guest additions mid-flight are respected
    if (!sameUser()) return { aborted: true };
    const { cart: latestCart } = getState();

    const guest = latestCart.synced ? [] : latestCart.items;
    if (guest.length === 0) return { items: dbItems, syncedVersion: latestCart.mutationVersion };

    const merged = new Map(toServer(dbItems.map(fromServer)).map((l) => [`${l.productId}::${l.size}`, l]));
    for (const g of toServer(guest)) {
        const key = `${g.productId}::${g.size}`;
        const existing = merged.get(key);
        if (existing) existing.quantity += g.quantity;
        else merged.set(key, g);
    }
    let version = latestCart.mutationVersion;
    let sent = toServer(guest);
    // The server validates, re-prices and clamps each line to available stock
    let { data } = await API.post("/cart/sync", { items: [...merged.values()] });
    // The shopper changed the bag while that was in flight: the local copy lacks the saved items,
    // so replay their changes on the merged cart and save again
    while (sameUser() && getState().cart.mutationVersion !== version) {
        const { cart } = getState();
        version = cart.mutationVersion;
        const now = toServer(cart.items);
        ({ data } = await API.post("/cart/sync", { items: applyLocalEdits(toServer(data.map(fromServer)), sent, now) }));
        sent = now;
    }
    if (!sameUser()) return { aborted: true };
    clearGuestCart();
    return { items: data, syncedVersion: version };
});

export const syncCartToDB = createAsyncThunk("cart/syncToDB", async (_, { getState }) => {
    const { auth, cart } = getState();
    const startUserId = auth.user?.id || auth.user?._id;
    if (!startUserId) return null;
    const { data } = await API.post("/cart/sync", { items: toServer(cart.items) });
    const u = getState().auth.user;
    if (!u || (u.id || u._id) !== startUserId) return null;
    return data;
});

// ─── Slice ───

const cartSlice = createSlice({
    name: "cart",
    initialState: { items: loadGuestCart(), synced: false, mutationVersion: 0, serverSignature: null },
    reducers: {
        // payload: product fields + size + qtyToAdd + stock (available units for that size)
        addToCart: (state, action) => {
            const { _id, size, stock, qtyToAdd } = action.payload || {};
            if (!_id) return;
            const normalizedSize = typeof size === "string" ? size.trim().toUpperCase() : "";
            const existing = state.items.find((i) => i._id === _id && (i.size || "") === normalizedSize);
            const maxStock = Math.min(Number.isFinite(Number(stock)) ? Math.floor(Number(stock)) : 0, MAX_QTY_PER_LINE);
            const amountToAdd = Math.floor(Number(qtyToAdd ?? 1));
            if (maxStock <= 0 || !Number.isFinite(amountToAdd) || amountToAdd < 1) return;
            state.mutationVersion += 1;
            if (existing) {
                existing.stock = maxStock;
                existing.quantity = Math.min(maxStock, existing.quantity + amountToAdd);
            } else {
                state.items.push({
                    _id,
                    name: action.payload.name,
                    price: action.payload.price,
                    imageUrl: action.payload.imageUrl,
                    images: action.payload.images || [],
                    category: action.payload.category,
                    fabric: action.payload.fabric,
                    style: action.payload.style,
                    shippingCost: action.payload.shippingCost || 0,
                    sizes: action.payload.sizes || [],
                    stock: maxStock,
                    quantity: Math.min(maxStock, amountToAdd),
                    size: normalizedSize,
                });
            }
        },
        removeFromCart: (state, action) => {
            const { id, size } = action.payload;
            state.mutationVersion += 1;
            state.items = state.items.filter((i) => !(i._id === id && (i.size || "") === (size || "")));
        },
        updateQuantity: (state, action) => {
            const { id, size, quantity } = action.payload;
            const qty = Math.floor(Number(quantity));
            if (!Number.isFinite(qty) || qty < 1) return;
            const item = state.items.find((i) => i._id === id && (i.size || "") === (size || ""));
            if (item) {
                state.mutationVersion += 1;
                const maxStock = Math.min(Number.isFinite(item.stock) ? item.stock : 1, MAX_QTY_PER_LINE);
                item.quantity = Math.max(1, Math.min(maxStock || 1, qty));
            }
        },
        clearCart: (state) => {
            state.mutationVersion += 1;
            state.items = [];
        },
        resetCart: (state) => {
            state.items = [];
            state.synced = false;
            state.mutationVersion = 0;
            state.serverSignature = null;
        },
        // payload: array of { id, size, stock, price, shippingCost, name, sizes } from fresh product data
        updateCartStocks: (state, action) => {
            action.payload.forEach((u) => {
                state.items.forEach((item) => {
                    if (item._id !== u.id || (item.size || "") !== (u.size || "")) return;
                    item.stock = u.stock;
                    if (u.price !== undefined) item.price = u.price;
                    if (u.shippingCost !== undefined) item.shippingCost = u.shippingCost;
                    if (u.name) item.name = u.name;
                    if (u.sizes) item.sizes = u.sizes;
                });
            });
            // Drop lines whose product no longer exists
            const removed = new Set(action.payload.filter((u) => u.deleted).map((u) => u.id));
            if (removed.size) state.items = state.items.filter((i) => !removed.has(i._id));
        },
    },
    extraReducers: (builder) => {
        builder.addCase(logout, (state) => {
            state.items = [];
            state.synced = false;
            state.mutationVersion = 0;
            state.serverSignature = null;
            clearGuestCart();
        });
        builder.addCase(fetchCart.fulfilled, (state, action) => {
            const payload = action.payload;
            if (payload?.aborted) return;
            const serverItems = (Array.isArray(payload) ? payload : (payload?.items || [])).map(fromServer);
            const syncedVersion = Array.isArray(payload) ? state.mutationVersion : payload?.syncedVersion;
            state.serverSignature = cartSignature(serverItems);
            // Only replace local items if the user didn't mutate the cart mid-flight;
            // otherwise keep the newer local items so useCartSync flushes them to DB.
            if (state.mutationVersion === syncedVersion) {
                state.items = serverItems;
            }
            state.synced = true;
        });
        // On fetchCart failure we stay unsynced on purpose: syncing now could overwrite
        // the saved cart with only the local items. The next login retries the fetch.
        builder.addCase(syncCartToDB.fulfilled, (state, action) => {
            if (!Array.isArray(action.payload)) return;
            const mapped = action.payload.map(fromServer);
            state.serverSignature = cartSignature(mapped);
            // Refresh server-owned fields (price, stock, name) without touching quantities
            // the user may have changed while the request was in flight
            // Only assign values that actually changed: assigning a new (even identical) array
            // would create a new state object, re-trigger the sync effect and loop forever.
            const fresh = new Map(mapped.map((l) => [lineKey(l), l]));
            state.items.forEach((item) => {
                const f = fresh.get(lineKey(item));
                if (!f) return;
                if (item.price !== f.price) item.price = f.price;
                if (item.stock !== f.stock) item.stock = f.stock;
                if (item.name !== f.name) item.name = f.name;
                if (item.shippingCost !== f.shippingCost) item.shippingCost = f.shippingCost;
                if ((item.sizes || []).join("|") !== (f.sizes || []).join("|")) item.sizes = f.sizes;
            });
        });
    },
});

export const { addToCart, removeFromCart, updateQuantity, clearCart, resetCart, updateCartStocks } = cartSlice.actions;
export default cartSlice.reducer;
