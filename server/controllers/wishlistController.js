import mongoose from "mongoose";
import Wishlist from "../models/Wishlist.js";
import Product from "../models/Product.js";
import { handleError, httpError } from "../utils/httpError.js";

const MAX_WISHLIST = 100;

// Wishlist entries are snapshots built from the database, never from client-supplied fields
const snapshot = (p) => ({
    productId: p._id,
    name: p.name,
    price: p.price,
    imageUrl: p.imageUrl,
    images: p.images || [],
    category: p.category,
    fabric: p.fabric,
    style: p.style,
    discount: p.discount || 0,
    originalPrice: p.originalPrice || 0,
});

// Present wishlist lines in a single consistent shape across GET, sync, toggle, and remove
const presentWishlist = async (wishlist, prefetchedById = null) => {
    if (!wishlist?.items?.length) return [];
    let byId = prefetchedById;
    if (!byId) {
        const products = await Product.find({ _id: { $in: wishlist.items.map((i) => i.productId) } }).select("-reviews").lean();
        byId = new Map(products.map((p) => [String(p._id), p]));
    }
    return wishlist.items
        .filter((i) => byId.has(String(i.productId)))
        .map((i) => {
            const p = byId.get(String(i.productId));
            return { _id: i._id, ...snapshot(p), productId: { _id: p._id, sizes: p.sizes || [], stock: p.stock || 0 } };
        });
};

const ensureWishlist = async (userId) => {
    try {
        return await Wishlist.findOneAndUpdate(
            { userId },
            { $setOnInsert: { userId, items: [] } },
            { upsert: true, returnDocument: "after" }
        );
    } catch (err) {
        if (err?.code === 11000) return Wishlist.findOne({ userId });
        throw err;
    }
};

// GET /api/wishlist — refreshed with current product data; deleted products dropped
export const getWishlist = async (req, res) => {
    try {
        const wishlist = await Wishlist.findOne({ userId: req.user.id }).lean();
        res.json(await presentWishlist(wishlist));
    } catch (error) {
        handleError(res, error, "Get wishlist");
    }
};

// POST /api/wishlist/sync — replace the wishlist with the given product ids
export const syncWishlist = async (req, res) => {
    try {
        const raw = Array.isArray(req.body.items) ? req.body.items : [];
        const ids = [...new Set(raw.map((i) => String(i?.productId || "")).filter((id) => mongoose.isValidObjectId(id)))].slice(0, MAX_WISHLIST);
        const products = ids.length ? await Product.find({ _id: { $in: ids } }).select("-reviews").lean() : [];
        const byId = new Map(products.map((p) => [String(p._id), p]));
        const items = ids.filter((id) => byId.has(id)).map((id) => snapshot(byId.get(id)));

        let wishlist;
        try {
            wishlist = await Wishlist.findOneAndUpdate(
                { userId: req.user.id },
                { $set: { userId: req.user.id, items } },
                { upsert: true, returnDocument: "after" }
            ).lean();
        } catch (err) {
            if (err?.code !== 11000) throw err;
            wishlist = await Wishlist.findOneAndUpdate(
                { userId: req.user.id },
                { $set: { items } },
                { returnDocument: "after" }
            ).lean();
        }
        res.json(await presentWishlist(wishlist, byId));
    } catch (error) {
        handleError(res, error, "Sync wishlist");
    }
};

// POST /api/wishlist/toggle — add if absent, remove if present
export const toggleWishlistItem = async (req, res) => {
    try {
        const productId = String(req.body.productId || "");
        if (!mongoose.isValidObjectId(productId)) throw httpError(400, "Invalid product");

        for (let attempt = 0; attempt < 3; attempt++) {
            const wishlist = await ensureWishlist(req.user.id);
            const existingIndex = wishlist.items.findIndex((i) => String(i.productId) === productId);

            let added;
            if (existingIndex >= 0) {
                wishlist.items.splice(existingIndex, 1);
                added = false;
            } else {
                const product = await Product.findById(productId).select("-reviews").lean();
                if (!product) throw httpError(404, "Product not found");
                if (wishlist.items.length >= MAX_WISHLIST) throw httpError(400, `Your wishlist can hold up to ${MAX_WISHLIST} items`);
                // Not push(): replacing the array makes save() check the version, so a double tap cannot add it twice
                wishlist.items = [...wishlist.items, snapshot(product)];
                added = true;
            }
            try {
                await wishlist.save();
                return res.json({ items: await presentWishlist(wishlist.toObject()), added });
            } catch (saveErr) {
                if (saveErr?.name === "VersionError" && attempt < 2) continue;
                throw saveErr;
            }
        }
    } catch (error) {
        handleError(res, error, "Toggle wishlist");
    }
};

// DELETE /api/wishlist/item/:productId
export const removeFromWishlist = async (req, res) => {
    try {
        const { productId } = req.params;
        for (let attempt = 0; attempt < 3; attempt++) {
            const wishlist = await Wishlist.findOne({ userId: req.user.id });
            if (!wishlist) return res.status(404).json({ message: "Wishlist not found" });

            wishlist.items = wishlist.items.filter((i) => String(i.productId) !== productId);
            try {
                await wishlist.save();
                return res.json(await presentWishlist(wishlist.toObject()));
            } catch (saveErr) {
                if (saveErr?.name === "VersionError" && attempt < 2) continue;
                throw saveErr;
            }
        }
    } catch (error) {
        handleError(res, error, "Remove from wishlist");
    }
};

// DELETE /api/wishlist/clear
export const clearWishlist = async (req, res) => {
    try {
        await Wishlist.updateOne({ userId: req.user.id }, { $set: { items: [] } });
        res.json({ message: "Wishlist cleared" });
    } catch (error) {
        handleError(res, error, "Clear wishlist");
    }
};
