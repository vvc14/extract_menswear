import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

// Vite loads the real slices: they use import.meta.env and imports without extensions
const vite = await createServer({ configFile: false, logLevel: "error", optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const wishlist = await vite.ssrLoadModule("/src/redux/wishlistSlice.js");
const cart = await vite.ssrLoadModule("/src/redux/cartSlice.js");

const saved = (...ids) => ids.map((id) => ({ productId: id, name: id }));
const run = (slice, ...actions) => actions.reduce(slice.default, undefined);
const loaded = (...ids) => ({ type: wishlist.fetchWishlist.fulfilled.type, payload: { items: saved(...ids) } });
const ids = (state) => state.items.map((i) => i._id);

test("wishlist edits made before the saved list arrives are kept", () => {
    const state = run(wishlist,
        wishlist.toggleWishlist({ _id: "new" }),
        wishlist.removeFromWishlist("unwanted"),
        loaded("kept", "unwanted"));
    assert.deepEqual(ids(state), ["kept", "new"]);
});

test("clearing the wishlist before it arrives stays cleared", () => {
    assert.deepEqual(ids(run(wishlist, wishlist.clearWishlist(), loaded("old"))), []);
});

test("a bag changed while loading is not overwritten, and a stale load is ignored", () => {
    const add = cart.addToCart({ _id: "local", size: "M", qtyToAdd: 1, stock: 5 });
    const arrive = (payload) => ({ type: cart.fetchCart.fulfilled.type, payload });
    const items = [{ productId: "server", size: "M", quantity: 1 }];
    assert.deepEqual(ids(run(cart, add, arrive({ items, syncedVersion: 0 }))), ["local"]);
    assert.deepEqual(ids(run(cart, add, arrive({ aborted: true }))), ["local"]);
});
