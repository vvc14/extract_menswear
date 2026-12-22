import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import API from "../services/api";
import { logout } from "./authSlice";

const WISHLIST_CACHE_KEY = "extractWishlistCache";

const loadCachedWishlist = () => {
    try {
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

const clearCachedWishlist = () => {
    try { localStorage.removeItem(WISHLIST_CACHE_KEY); } catch { /* ignore */ }
};

// ─── Async thunks for DB sync ───

export const fetchWishlist = createAsyncThunk("wishlist/fetchWishlist", async (_, { getState }) => {
    const { auth, wishlist } = getState();
    const startVersion = wishlist.mutationVersion;
    if (!auth.user) return { items: [], syncedVersion: startVersion };
    const { data } = await API.get("/wishlist");
    return { items: data, syncedVersion: startVersion };
});

export const syncWishlistToDB = createAsyncThunk("wishlist/syncToDB", async (_, { getState }) => {
    const { auth, wishlist } = getState();
    if (!auth.user) return wishlist.items;
    const { data } = await API.post("/wishlist/sync", {
        items: wishlist.items.map((i) => ({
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
    return data;
});

// ─── Slice ───

const wishlistSlice = createSlice({
    name: "wishlist",
    initialState: { items: loadCachedWishlist(), synced: false, mutationVersion: 0 },
    reducers: {
        toggleWishlist: (state, action) => {
            state.mutationVersion += 1;
            const index = state.items.findIndex((i) => i._id === action.payload._id);
            if (index >= 0) {
                state.items.splice(index, 1);
            } else {
                state.items.push({ ...action.payload });
            }
        },
        removeFromWishlist: (state, action) => {
            state.mutationVersion += 1;
            state.items = state.items.filter((i) => i._id !== action.payload);
        },
        clearWishlist: (state) => {
            state.mutationVersion += 1;
            state.items = [];
        },
        resetWishlist: (state) => {
            state.items = [];
            state.synced = false;
            state.mutationVersion = 0;
            clearCachedWishlist();
        },
    },
    extraReducers: (builder) => {
        builder.addCase(logout, (state) => {
            state.items = [];
            state.synced = false;
            state.mutationVersion = 0;
            clearCachedWishlist();
        });
        builder.addCase(fetchWishlist.fulfilled, (state, action) => {
            const payload = action.payload;
            const serverItems = Array.isArray(payload) ? payload : (payload?.items || []);
            const syncedVersion = Array.isArray(payload) ? state.mutationVersion : payload?.syncedVersion;
            if (state.mutationVersion === syncedVersion) {
                state.items = serverItems.map((i) => ({
                    _id: i.productId?._id || i.productId,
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
                }));
            }
            state.synced = true;
        });
    },
});

export const { toggleWishlist, removeFromWishlist, clearWishlist, resetWishlist } = wishlistSlice.actions;
export default wishlistSlice.reducer;
