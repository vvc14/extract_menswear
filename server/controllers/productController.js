import mongoose from "mongoose";
import Product from "../models/Product.js";
import Order from "../models/Order.js";
import Setting from "../models/Setting.js";
import StockAlert from "../models/StockAlert.js";
import { availableStock } from "../utils/inventory.js";
import { validateEmail } from "../utils/emailValidator.js";
import { handleError, httpError, escapeRegex } from "../utils/httpError.js";
import { cacheGet, cacheSet } from "../utils/cache.js";
import { uploadSingleFile, destroyCloudinaryAsset } from "../middleware/upload.js";

const MAX_PAGE_SIZE = 100;
const MAX_FLAT_LIMIT = 100;
const MAX_SEARCH_LENGTH = 100;
const MAX_SEARCH_WORDS = 10;
// Statuses that prove the customer received the product
const PURCHASED_STATUSES = ["delivered", "return-requested", "return-approved", "exchange-requested", "exchanged"];

const csv = (value) =>
    String(value)
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean)
        .slice(0, 30);

const recomputeRatings = (product) => {
    product.numOfReviews = product.reviews.length;
    product.ratings = product.reviews.length
        ? Number((product.reviews.reduce((sum, r) => sum + r.rating, 0) / product.reviews.length).toFixed(1))
        : 0;
};

// Reviewers' account ids stay private: a shopper only learns which review is their own.
// Admins keep the id, which deleteReview takes as ?userId=.
const productFor = (product, user) => ({
    ...product,
    reviews: (product.reviews || []).map(({ userId, ...review }) => ({
        ...review,
        mine: Boolean(user) && String(userId) === String(user.id),
        ...(user?.role === "admin" ? { userId } : {}),
    })),
});

const getNewArrivalsDays = async () => {
    const cached = cacheGet("setting:newArrivalsDays");
    if (cached !== undefined) return cached;
    const setting = await Setting.findOne({ key: "newArrivalsDays" }).lean();
    const days = Number(setting?.value) > 0 ? Number(setting.value) : 14;
    cacheSet("setting:newArrivalsDays", days, 60_000);
    return days;
};

// Stock a product has in one size (mirrors utils/inventory.js availableStock).
// Products with sizeStock track each size; legacy ones share `stock` across sizes.
const stockInSize = (sizeExpr) => ({
    $cond: [
        { $gt: [{ $size: { $ifNull: ["$sizeStock", []] } }, 0] },
        { $sum: { $map: { input: { $filter: { input: "$sizeStock", cond: { $eq: ["$$this.size", sizeExpr] } } }, in: "$$this.stock" } } },
        { $ifNull: ["$stock", 0] },
    ],
});

const QUERY_KEYS = ["category", "brand", "fabric", "style", "fit", "pattern", "collar", "sleeve", "color", "size", "minPrice", "maxPrice", "search", "sort", "inStock", "onSale", "bands", "newArrivals"];
const assertStrings = (q) => {
    for (const k of QUERY_KEYS) {
        if (q[k] !== undefined && typeof q[k] !== "string") throw httpError(400, `Invalid ${k}`);
    }
};

// One Mongo condition per filter, so a facet count can leave its own filter out.
// Indexable predicates are paired alongside $expr so MongoDB uses indexes instead of full scans.
const filterParts = (q) => {
    const parts = {};
    if (q.brand) parts.brand = { brand: { $in: csv(q.brand) } };
    if (q.fabric) parts.fabric = { fabric: { $in: csv(q.fabric) } };
    if (q.style) parts.style = { style: { $in: csv(q.style) } };
    if (q.fit) parts.fit = { fit: { $in: csv(q.fit) } };
    if (q.pattern) parts.pattern = { pattern: { $in: csv(q.pattern) } };
    if (q.collar) parts.collar = { collar: { $in: csv(q.collar) } };
    if (q.sleeve) parts.sleeve = { sleeve: { $in: csv(q.sleeve) } };
    if (q.color) parts.color = { color: { $in: csv(q.color) } };
    if (q.size) {
        const sizes = csv(q.size).map((s) => s.toUpperCase());
        parts.size = {
            sizes: { $in: sizes },
            stock: { $gt: 0 },
            $expr: {
                $anyElementTrue: [{
                    $map: {
                        input: sizes,
                        as: "s",
                        in: { $and: [{ $in: ["$$s", { $ifNull: ["$sizes", []] }] }, { $gt: [stockInSize("$$s"), 0] }] },
                    },
                }],
            },
        };
    }
    const min = Number(q.minPrice);
    const max = Number(q.maxPrice);
    const price = {};
    if (q.minPrice && Number.isFinite(min)) price.$gte = Math.max(0, min);
    if (q.maxPrice && Number.isFinite(max)) price.$lte = Math.max(0, max);
    if (Object.keys(price).length) parts.price = { price };
    if (q.inStock === "true") parts.inStock = { stock: { $gt: 0 } };
    if (q.onSale === "true") parts.onSale = { originalPrice: { $gt: 0 }, $expr: { $gt: ["$originalPrice", "$price"] } };
    return parts;
};

// Category, newArrivals cutoff, and free-text search apply to every listing and every facet
const buildBaseFilter = async (q) => {
    const filter = {};
    if (q.category) filter.category = q.category;
    if (q.newArrivals === "true") {
        const days = await getNewArrivalsDays();
        const cutOffDate = new Date();
        cutOffDate.setDate(cutOffDate.getDate() - days);
        filter.createdAt = { $gte: cutOffDate };
    }
    if (q.search && q.search.trim()) {
        // Every word must match some field; a plural also finds its singular ("shirts" -> "shirt")
        const words = q.search.trim().slice(0, MAX_SEARCH_LENGTH).split(/\s+/).slice(0, MAX_SEARCH_WORDS);
        filter.$and = words.map((word) => {
            const pattern = escapeRegex(word.length > 3 ? word.replace(/s$/i, "") : word);
            return { $or: ["name", "brand", "fabric", "style", "fit", "pattern", "color", "category"].map((field) => ({ [field]: { $regex: pattern, $options: "i" } })) };
        });
    }
    return filter;
};

const combine = (base, parts, except) => {
    const list = Object.entries(parts).filter(([k]) => k !== except).map(([, v]) => v);
    return list.length ? { $and: [base, ...list] } : base;
};

// Choose a clean human-friendly rounding unit (always a multiple of 50 so ₹50 buckets divide slabs cleanly)
const nicePriceUnit = (span) => {
    if (span <= 300) return 50;
    if (span <= 1200) return 100;
    if (span <= 3500) return 250;
    if (span <= 10000) return 500;
    return 1000;
};

// Build live price bounds, 3 dynamic human-rounded slabs with exact counts, and a 12-bar distribution histogram
// from MongoDB's ₹50 price buckets (single pass, zero extra DB queries).
function summarizePrices(buckets = []) {
    if (!buckets.length) return { priceRange: null, priceSlabs: [], priceHistogram: [] };
    let rawMin = Infinity;
    let rawMax = -Infinity;
    for (const b of buckets) {
        if (b.min < rawMin) rawMin = b.min;
        if (b.max > rawMax) rawMax = b.max;
    }
    if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
        return { priceRange: null, priceSlabs: [], priceHistogram: [] };
    }
    const span = Math.max(0, rawMax - rawMin);
    const unit = nicePriceUnit(span);
    const floorMin = Math.floor(rawMin / unit) * unit;
    const ceilMax = Math.max(floorMin + unit, Math.ceil(rawMax / unit) * unit);
    const rangeSpan = ceilMax - floorMin;

    // 12-bar histogram across [floorMin, ceilMax]
    const BIN_COUNT = 12;
    const bins = Array(BIN_COUNT).fill(0);
    for (const b of buckets) {
        const mid = (b.min + b.max) / 2;
        const idx = Math.min(BIN_COUNT - 1, Math.max(0, Math.floor(((mid - floorMin) / rangeSpan) * BIN_COUNT)));
        bins[idx] += b.count;
    }
    const maxBin = Math.max(1, ...bins);
    const priceHistogram = bins.map((count) => ({ count, ratio: Number((count / maxBin).toFixed(3)) }));

    // 2 or 3 clean dynamic slabs covering [floorMin, ceilMax]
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
    const priceSlabs = [];
    for (let i = 0; i < edges.length - 1; i++) {
        const isFirst = i === 0;
        const isLast = i === edges.length - 2;
        const lo = edges[i];
        const hi = isLast ? edges[i + 1] : edges[i + 1] - 1;
        let count = 0;
        for (const b of buckets) {
            // Every slab edge is an exact multiple of 50, matching the ₹50 bucket floor
            if (b._id >= lo && (isLast ? b._id <= ceilMax : b._id < edges[i + 1])) {
                count += b.count;
            }
        }
        priceSlabs.push({
            id: isFirst && lo === 0 ? `0-${hi}` : isLast ? `${lo}-${ceilMax}` : `${lo}-${hi}`,
            min: lo,
            max: hi,
            isFirst,
            isLast,
            count,
        });
    }

    return {
        priceRange: { min: Math.floor(rawMin), max: Math.ceil(rawMax), floor: floorMin, ceil: ceilMax, step: unit >= 500 ? 100 : 50 },
        priceSlabs,
        priceHistogram,
    };
}

// Apply short public Cache-Control only for anonymous storefront reads (authenticated admin calls stay no-store)
const setPublicCache = (req, res, maxAge = 30, swr = 120) => {
    if (!req.headers.authorization && process.env.NODE_ENV !== "test") {
        res.set("Cache-Control", `public, max-age=${maxAge}, stale-while-revalidate=${swr}`);
    }
};

export const getProducts = async (req, res) => {
    try {
        assertStrings(req.query);
        const base = await buildBaseFilter(req.query);
        const filter = combine(base, filterParts(req.query));

        const sortMap = {
            newest: { createdAt: -1 },
            oldest: { createdAt: 1 },
            "price-low": { price: 1 },
            "price-high": { price: -1 },
            "name-az": { name: 1 },
            "name-za": { name: -1 },
            discount: { discount: -1, price: 1 },
        };
        // _id settles ties, so pages never repeat or skip products
        const sortOrder = { ...(Object.hasOwn(sortMap, req.query.sort) ? sortMap[req.query.sort] : sortMap.newest), _id: 1 };

        const rawPage = parseInt(req.query.page, 10) || 0;
        const page = rawPage >= 1 ? Math.min(rawPage, 10_000) : 0;
        const limit = Math.min(parseInt(req.query.limit, 10) || 0, MAX_PAGE_SIZE);

        setPublicCache(req, res, 30, 120);

        // Paginated mode: when page >= 1
        if (page >= 1) {
            const perPage = limit > 0 ? limit : 12;
            const skip = (page - 1) * perPage;
            const [products, total] = await Promise.all([
                Product.find(filter).select("-reviews -__v").sort(sortOrder).skip(skip).limit(perPage).lean(),
                Product.countDocuments(filter),
            ]);
            const pages = Math.ceil(total / perPage);
            return res.json({ products, total, page, pages, hasMore: page < pages });
        }

        // Flat-array mode (Home page, search, etc.) — bounded to protect memory/bandwidth
        const effectiveLimit = limit > 0 ? limit : MAX_FLAT_LIMIT;
        const products = await Product.find(filter).select("-reviews -__v").sort(sortOrder).limit(effectiveLimit).lean();
        res.json(products);
    } catch (error) {
        handleError(res, error, "Get products");
    }
};

// GET /api/products/facets?category=shirt&size=M&... : what the filter panel can offer.
// Each group is counted with every other active filter applied but not its own, so a shopper
// sees how many products each choice would show and never gets a choice that leads to nothing.
export const getFacets = async (req, res) => {
    try {
        assertStrings(req.query);
        const parts = filterParts(req.query);
        // Price band lower edges come from the client (utils/priceBands.js), e.g. bands=0,500,1000
        const edges = csv(req.query.bands || "").map(Number);
        if (edges.length > 10 || edges.some((n, i) => !Number.isFinite(n) || n < 0 || (i && n <= edges[i - 1]))) throw httpError(400, "Invalid bands");

        const cacheKey = `facets:${JSON.stringify(QUERY_KEYS.filter((k) => req.query[k] !== undefined).map((k) => [k, req.query[k]]))}`;
        if (process.env.NODE_ENV !== "test") {
            const cached = cacheGet(cacheKey);
            if (cached) {
                setPublicCache(req, res, 60, 300);
                return res.json(cached);
            }
        }

        const base = await buildBaseFilter(req.query);
        const without = (key) => ({ $match: combine({}, parts, key) });
        const valueCounts = (field) => [
            without(field),
            { $match: { [field]: { $nin: [null, ""] } } },
            { $group: { _id: `$${field}`, count: { $sum: 1 } } },
            { $sort: { _id: 1 } },
        ];
        const [result] = await Product.aggregate([
            { $match: base },
            // Project only the tiny fields needed for facets so reviews[], images[], etc. are never duplicated across branches
            { $project: { brand: 1, fabric: 1, style: 1, fit: 1, pattern: 1, collar: 1, sleeve: 1, color: 1, sizes: 1, sizeStock: 1, stock: 1, price: 1, originalPrice: 1 } },
            {
                $facet: {
                    brand: valueCounts("brand"),
                    fabric: valueCounts("fabric"),
                    style: valueCounts("style"),
                    fit: valueCounts("fit"),
                    pattern: valueCounts("pattern"),
                    collar: valueCounts("collar"),
                    sleeve: valueCounts("sleeve"),
                    color: valueCounts("color"),
                    size: [
                        without("size"),
                        { $match: { stock: { $gt: 0 } } },
                        { $unwind: "$sizes" },
                        { $match: { $expr: { $gt: [stockInSize("$sizes"), 0] } } },
                        { $group: { _id: "$sizes", count: { $sum: 1 } } },
                    ],
                    ...(edges.length && { bands: [without("price"), { $bucket: { groupBy: "$price", boundaries: [...edges, Infinity], default: "below" } }] }),
                    priceStats: [
                        without("price"),
                        { $match: { price: { $gte: 0 } } },
                        {
                            $group: {
                                _id: { $multiply: [{ $floor: { $divide: ["$price", 50] } }, 50] },
                                count: { $sum: 1 },
                                min: { $min: "$price" },
                                max: { $max: "$price" },
                            },
                        },
                        { $sort: { _id: 1 } },
                    ],
                    inStock: [without("inStock"), { $match: { stock: { $gt: 0 } } }, { $count: "n" }],
                    onSale: [without("onSale"), { $match: { originalPrice: { $gt: 0 }, $expr: { $gt: ["$originalPrice", "$price"] } } }, { $count: "n" }],
                    total: [without(), { $count: "n" }],
                },
            },
        ]);
        const list = (rows) => rows.map((r) => ({ value: r._id, count: r.count }));
        const { priceRange, priceSlabs, priceHistogram } = summarizePrices(result.priceStats || []);
        const payload = {
            brand: list(result.brand),
            fabric: list(result.fabric),
            style: list(result.style),
            fit: list(result.fit),
            pattern: list(result.pattern),
            collar: list(result.collar),
            sleeve: list(result.sleeve),
            color: list(result.color),
            size: list(result.size),
            bands: Object.fromEntries((result.bands || []).filter((b) => b._id !== "below").map((b) => [b._id, b.count])),
            priceRange,
            priceSlabs,
            priceHistogram,
            inStock: result.inStock[0]?.n || 0,
            onSale: result.onSale[0]?.n || 0,
            total: result.total[0]?.n || 0,
        };
        if (process.env.NODE_ENV !== "test") cacheSet(cacheKey, payload, 30_000);
        setPublicCache(req, res, 60, 300);
        res.json(payload);
    } catch (error) {
        handleError(res, error, "Get facets");
    }
};

export const getProductById = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Product not found" });
        const product = await Product.findById(req.params.id).select("-__v").lean();
        if (!product) return res.status(404).json({ message: "Product not found" });
        setPublicCache(req, res, 15, 60);
        res.json(productFor(product, req.user));
    } catch (error) {
        handleError(res, error, "Get product");
    }
};

// POST /api/products/:id/reviews — verified purchasers only; re-posting edits the review.
// Image upload to Cloudinary happens ONLY after validating fields, product existence, and purchase.
export const addReview = async (req, res) => {
    let uploaded = null;
    try {
        const rating = Number(req.body.rating);
        const comment = typeof req.body.comment === "string" ? req.body.comment.trim() : "";
        const rawFit = typeof req.body.fitRating === "string" ? req.body.fitRating.trim().toLowerCase() : "";
        const fitRating = ["small", "true", "large"].includes(rawFit) ? rawFit : "";
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw httpError(400, "Rating must be a whole number from 1 to 5");
        if (!comment) throw httpError(400, "Please write a comment");
        if (comment.length > 1000) throw httpError(400, "Comment must be 1000 characters or fewer");

        if (!mongoose.isValidObjectId(req.params.id)) throw httpError(404, "Product not found");
        const exists = await Product.exists({ _id: req.params.id });
        if (!exists) throw httpError(404, "Product not found");

        const userId = req.user.id;
        const purchased = await Order.exists({ userId, status: { $in: PURCHASED_STATUSES }, "items.productId": req.params.id });
        if (!purchased) throw httpError(403, "Only customers who received this product can review it");

        if (req.file) {
            uploaded = await uploadSingleFile(req.file);
        }
        const userName = req.user.name || "Customer";
        const imageUrl = uploaded?.secure_url || "";

        // Retry boundedly on Mongoose VersionError if two reviews land concurrently on the same product
        for (let attempt = 0; attempt < 3; attempt++) {
            const product = await Product.findById(req.params.id);
            if (!product) throw httpError(404, "Product not found");

            const existing = product.reviews.find((r) => String(r.userId) === String(userId));
            if (existing) {
                existing.rating = rating;
                existing.comment = comment;
                existing.fitRating = fitRating;
                if (imageUrl) existing.imageUrl = imageUrl;
                existing.verifiedPurchase = true;
                existing.createdAt = Date.now();
            } else {
                product.reviews.push({ userId, userName, rating, comment, fitRating, imageUrl, verifiedPurchase: true });
            }

            recomputeRatings(product);
            try {
                await product.save();
                uploaded = null; // committed; keep asset
                return res.status(existing ? 200 : 201).json(productFor(product.toObject(), req.user));
            } catch (saveErr) {
                if (saveErr?.name === "VersionError" && attempt < 2) continue;
                throw saveErr;
            }
        }
    } catch (error) {
        if (uploaded?.public_id) await destroyCloudinaryAsset(uploaded.public_id, uploaded.resource_type);
        handleError(res, error, "Add review");
    }
};

// DELETE /api/products/:id/reviews — remove your own review (admins may pass ?userId=)
export const deleteReview = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) throw httpError(404, "Product not found");
        const targetUserId = req.user.role === "admin" && req.query.userId ? String(req.query.userId) : String(req.user.id);

        for (let attempt = 0; attempt < 3; attempt++) {
            const product = await Product.findById(req.params.id);
            if (!product) throw httpError(404, "Product not found");

            const before = product.reviews.length;
            product.reviews = product.reviews.filter((r) => String(r.userId) !== targetUserId);
            if (product.reviews.length === before) throw httpError(404, "Review not found");

            recomputeRatings(product);
            try {
                await product.save();
                return res.json(productFor(product.toObject(), req.user));
            } catch (saveErr) {
                if (saveErr?.name === "VersionError" && attempt < 2) continue;
                throw saveErr;
            }
        }
    } catch (error) {
        handleError(res, error, "Delete review");
    }
};

// POST /api/products/:id/stock-alert — subscribe an email to be notified when an out-of-stock item or size returns
export const subscribeStockAlert = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Product not found" });
        const rawEmail = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
        const emailCheck = await validateEmail(rawEmail);
        if (!emailCheck.valid) return res.status(400).json({ message: emailCheck.message || "Please enter a valid email address" });
        const size = typeof req.body?.size === "string" ? req.body.size.trim().toUpperCase().slice(0, 16) : "";

        const product = await Product.findById(req.params.id).select("_id name sizes stock sizeStock").lean();
        if (!product) return res.status(404).json({ message: "Product not found" });
        if (size) {
            if (!product.sizes?.length || !product.sizes.includes(size)) {
                return res.status(400).json({ message: "Invalid size for this product" });
            }
        }
        const currentAvail = size ? availableStock(product, size) : (product.stock || 0);
        if (currentAvail > 0) {
            return res.status(400).json({ message: "This item is already in stock." });
        }

        await StockAlert.findOneAndUpdate(
            { productId: product._id, size, email: rawEmail },
            { $set: { notified: false, attempts: 0, createdAt: new Date() }, $unset: { lastFailedAt: 1 } },
            { upsert: true, returnDocument: "after" }
        );
        res.status(200).json({
            ok: true,
            message: `We'll email ${rawEmail} as soon as ${product.name}${size ? ` (Size ${size})` : ""} is back in stock.`,
        });
    } catch (error) {
        handleError(res, error, "Subscribe stock alert");
    }
};
