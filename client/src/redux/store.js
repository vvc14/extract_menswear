import { configureStore } from "@reduxjs/toolkit";
import cartReducer, { resetCart, saveGuestCart } from "./cartSlice";
import authReducer, { logout } from "./authSlice";
import wishlistReducer, { resetWishlist, saveCachedWishlist } from "./wishlistSlice";
import alertReducer from "./alertSlice";
import { setUnauthorizedHandler, setTokenGetter } from "../services/api";

const store = configureStore({
    reducer: {
        cart: cartReducer,
        auth: authReducer,
        wishlist: wishlistReducer,
        alert: alertReducer,
    },
});

// Persist the guest cart so it survives refreshes and merges on login,
// and cache signed-in wishlist items so the Saved page still renders offline.
let lastSavedCartItems = store.getState().cart.items;
let lastSavedWishlistItems = store.getState().wishlist.items;
store.subscribe(() => {
    const { auth, cart, wishlist } = store.getState();
    if (!auth.user && cart.items !== lastSavedCartItems) {
        lastSavedCartItems = cart.items;
        saveGuestCart(cart.items);
    }
    if (auth.user && wishlist.items !== lastSavedWishlistItems) {
        lastSavedWishlistItems = wishlist.items;
        saveCachedWishlist(wishlist.items);
    }
});

setTokenGetter(() => store.getState().auth.token);

setUnauthorizedHandler(() => {
    if (!store.getState().auth.token) return;
    store.dispatch(logout());
    store.dispatch(resetCart());
    store.dispatch(resetWishlist());
});

export default store;
