import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import API from "../services/api";
import { logout } from "./authSlice";

const WISHLIST_CACHE_KEY = "extractWishlistCache";

export const wishlistSignature = (items) =>
    (Array.isArray(items) ? items : []).map((i) => String(i._id)).sort().join(",");

const clearCachedWishlist = () => {
    try { localStorage.removeItem(WISHLIST_CACHE_KEY); } catch { /* ignore */ }
};

const loadCachedWishlist = () => {
    try {
        const auth = JSON.parse(localStorage.getItem("extractAuth"));
        if (!auth?.token) {
            clearCachedWishlist();
            return [];
        }
        const raw = JSON.parse(localStorage.getItem(WISHLIST_CACHE_KEY));
        if (!Array.isArray(raw)) return [];
        return raw.filter((i) => i && typeof i._id === "string" && i._id.trim());
    } catch {
        return [];
    }
};

export const saveCachedWishlist = (items) => {
    try {
        if (items.length) localStorage.setItem(WISHLIST_CACHE_KEY, JSON.stringify(items));
        else localStorage.removeItem(WISHLIST_CACHE_KEY);
    } catch {
        /* ignore storage quota/private mode errors */
    }
};

const fromServer = (i) => ({
    _id: String(i.productId?._id || i.productId),
    name: i.name,
    price: i.price,
    imageUrl: i.imageUrl,
    images: i.images || [],
    category: i.category,
    fabric: i.fabric,
    style: i.style,
    discount: i.discount || 0,
    originalPrice: i.originalPrice || 0,
    sizes: i.productId?.sizes || [],
    stock: i.productId?.stock !== undefined ? i.productId.stock : (i.stock !== undefined ? i.stock : 0),
});

// ─── Async thunks for DB sync ───

export const fetchWishlist = createAsyncThunk("wishlist/fetchWishlist", async (_, { getState }) => {
    const { auth } = getState();
    const startUserId = auth.user?.id || auth.user?._id;
    if (!startUserId) return { aborted: true };
    const sameUser = () => {
        const u = getState().auth.user;
        return Boolean(u && (u.id || u._id) === startUserId);
    };
    const { data } = await API.get("/wishlist");
    if (!sameUser()) return { aborted: true };
    return { items: Array.isArray(data) ? data : [] };
});

export const syncWishlistToDB = createAsyncThunk("wishlist/syncToDB", async (_, { getState }) => {
    const { auth, wishlist } = getState();
    const startUserId = auth.user?.id || auth.user?._id;
    if (!startUserId) return null;
    const snapshot = wishlist.items;
    const syncedSignature = wishlistSignature(snapshot);
    const { data } = await API.post("/wishlist/sync", {
        items: snapshot.map((i) => ({
            productId: i._id,
            name: i.name,
            price: i.price,
            imageUrl: i.imageUrl,
            images: i.images || [],
            category: i.category,
            fabric: i.fabric,
            style: i.style,
            discount: i.discount,
            originalPrice: i.originalPrice,
        })),
    });
    const u = getState().auth.user;
    if (!u || (u.id || u._id) !== startUserId) return null;
    return { items: data, syncedSignature };
});

// ─── Slice ───

const initialPending = () => ({ added: [], removed: [], cleared: false });

const wishlistSlice = createSlice({
    name: "wishlist",
    initialState: {
        items: loadCachedWishlist(),
        synced: false,
        serverSignature: null,
        pending: initialPending(),
    },
    reducers: {
        toggleWishlist: (state, action) => {
            const payload = action.payload;
            if (!payload?._id) return;
            const id = String(payload._id);
            const index = state.items.findIndex((i) => String(i._id) === id);
            if (index >= 0) {
                state.items.splice(index, 1);
                if (!state.synced) {
                    state.pending.added = state.pending.added.filter((i) => String(i._id) !== id);
                    if (!state.pending.removed.includes(id)) state.pending.removed.push(id);
                }
            } else {
                const entry = { ...payload, _id: id };
                state.items.push(entry);
                if (!state.synced) {
                    state.pending.removed = state.pending.removed.filter((r) => r !== id);
                    state.pending.added = [...state.pending.added.filter((i) => String(i._id) !== id), entry];
                }
            }
        },
        removeFromWishlist: (state, action) => {
            const id = String(action.payload);
            state.items = state.items.filter((i) => String(i._id) !== id);
            if (!state.synced) {
                state.pending.added = state.pending.added.filter((i) => String(i._id) !== id);
                if (!state.pending.removed.includes(id)) state.pending.removed.push(id);
            }
        },
        clearWishlist: (state) => {
            state.items = [];
            if (!state.synced) {
                state.pending = { added: [], removed: [], cleared: true };
            }
        },
        resetWishlist: (state) => {
            state.items = [];
            state.synced = false;
            state.serverSignature = null;
            state.pending = initialPending();
            clearCachedWishlist();
        },
    },
    extraReducers: (builder) => {
        builder.addCase(logout, (state) => {
            state.items = [];
            state.synced = false;
            state.serverSignature = null;
            state.pending = initialPending();
            clearCachedWishlist();
        });
        builder.addCase(fetchWishlist.fulfilled, (state, action) => {
            const payload = action.payload;
            if (payload?.aborted) return;
            const serverItems = (Array.isArray(payload) ? payload : (payload?.items || [])).map(fromServer);
            state.serverSignature = wishlistSignature(serverItems);

            // Reconcile any offline or mid-flight local toggles on top of the server wishlist
            const removed = new Set(state.pending.removed);
            const base = state.pending.cleared ? [] : serverItems.filter((i) => !removed.has(i._id));
            const seen = new Set(base.map((i) => i._id));
            for (const addedItem of state.pending.added) {
                if (!seen.has(addedItem._id)) {
                    base.push(addedItem);
                    seen.add(addedItem._id);
                }
            }
            state.items = base;
            state.pending = initialPending();
            state.synced = true;
        });
        builder.addCase(syncWishlistToDB.fulfilled, (state, action) => {
            if (action.payload?.syncedSignature !== undefined) {
                state.serverSignature = action.payload.syncedSignature;
            }
        });
    },
});

export const { toggleWishlist, removeFromWishlist, clearWishlist, resetWishlist } = wishlistSlice.actions;
export default wishlistSlice.reducer;
