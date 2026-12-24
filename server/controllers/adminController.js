import mongoose from "mongoose";
import Product from "../models/Product.js";
import User from "../models/User.js";
import Cart from "../models/Cart.js";
import Wishlist from "../models/Wishlist.js";
import CategoryOption from "../models/CategoryOption.js";
import Setting from "../models/Setting.js";
import { handleError, httpError } from "../utils/httpError.js";
import { normalizeSizeStock } from "../utils/inventory.js";
import { cacheGet, cacheSet, cacheDel, cacheClearPrefix } from "../utils/cache.js";
import { destroyCloudinaryAsset } from "../middleware/upload.js";
import { DEFAULT_STORE_PROFILE, DEFAULT_COD_SETTINGS } from "../utils/storeProfile.js";
import { notifyRestockAlerts, awaitOnServerless } from "../services/orderService.js";
import Subscriber from "../models/Subscriber.js";
import StockAlert from "../models/StockAlert.js";

const cleanupUploads = (req) =>
    Promise.all((req.uploadedAssets || []).map((a) => destroyCloudinaryAsset(a.public_id, a.resource_type)));

const cleanUnsplashUrl = (url) => {
    if (typeof url !== "string" || !url) return url;
    try {
        const parsed = new globalThis.URL(url);
        if (parsed.hostname.includes("unsplash.com") && parsed.pathname.includes("/photos/")) {
            const segments = parsed.pathname.split("/").filter(Boolean);
            const photoSegment = segments[1];
            if (photoSegment && photoSegment !== "download") {
                const id = photoSegment.split("-").pop();
                return `https://unsplash.com/photos/${id}/download`;
            }
        }
    } catch {
        // Ignore parsing errors
    }
    return url;
};

const isHttpUrl = (url) => typeof url === "string" && /^https?:\/\/\S+$/i.test(url);
const isValidImageSrc = (url) =>
    isHttpUrl(url) || (typeof url === "string" && url.startsWith("/") && !url.startsWith("//") && !url.startsWith("/\\") && url.length <= 500);

const parseJsonArray = (value, label) => {
    if (value === undefined) return undefined;
    if (Array.isArray(value)) return value;
    try {
        const parsed = JSON.parse(value || "[]");
        if (!Array.isArray(parsed)) throw new Error();
        return parsed;
    } catch {
        throw httpError(400, `Invalid format for ${label}`);
    }
};

// "s" and "S" must be one size in the shop filter
const sizeName = (s) => s.trim().toUpperCase();

const parseSizes = (raw) => {
    const sizes = parseJsonArray(raw, "sizes");
    if (!sizes || sizes.length === 0) throw httpError(400, "Sizes must be a non-empty array");
    if (sizes.some((s) => typeof s !== "string" || !s.trim())) throw httpError(400, "Each size must be a non-empty string");
    const trimmed = sizes.map(sizeName);
    if (new Set(trimmed).size !== trimmed.length) throw httpError(400, "Duplicate sizes are not allowed");
    return trimmed;
};

// Numeric field validation shared by create/update. Returns only the fields present.
const parseNumbers = (body) => {
    const out = {};
    const rules = {
        price: { min: 0, int: false },
        originalPrice: { min: 0, int: false },
        discount: { min: 0, max: 100, int: false },
        shippingCost: { min: 0, int: false },
        stock: { min: 0, int: true },
    };
    for (const [field, rule] of Object.entries(rules)) {
        const raw = body[field];
        if (raw === undefined || raw === "") continue;
        if (raw === null || typeof raw === "boolean" || typeof raw === "object" || (typeof raw === "string" && !raw.trim())) {
            throw httpError(400, `${field} must be a number`);
        }
        const n = Number(raw);
        if (!Number.isFinite(n)) throw httpError(400, `${field} must be a number`);
        if (n < rule.min) throw httpError(400, `${field} cannot be negative`);
        if (rule.max !== undefined && n > rule.max) throw httpError(400, `${field} must be between ${rule.min} and ${rule.max}`);
        if (rule.int && !Number.isInteger(n)) throw httpError(400, `${field} must be a whole number`);
        out[field] = n;
    }
    if (out.originalPrice > 0 && out.price !== undefined && out.originalPrice < out.price) {
        throw httpError(400, "Original price (MRP) cannot be lower than the selling price");
    }
    // Discount is always derived from the two prices so the badge can't disagree with them
    if (out.price !== undefined && out.originalPrice !== undefined) {
        out.discount = out.originalPrice > out.price ? Math.round(((out.originalPrice - out.price) / out.originalPrice) * 100) : 0;
    }
    return out;
};

const text = (value, max = 120) => (typeof value === "string" ? value.trim().slice(0, max) : undefined);
// "navy blue" and "Navy Blue" must land in the same color filter
const colorName = (value) => text(value, 40)?.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export const addProduct = async (req, res) => {
    let committed = false;
    try {
        const name = text(req.body.name, 200);
        const { category } = req.body;
        const existingImages = parseJsonArray(req.body.existingImages, "existing images");
        const rawExisting = (existingImages || [])
            .filter((u) => typeof u === "string" && u.trim())
            .map((u) => cleanUnsplashUrl(u.trim()));
        if (rawExisting.some((u) => !isValidImageSrc(u))) {
            return res.status(400).json({ message: "Image URLs must start with / or https://" });
        }
        const bodyImageUrl = typeof req.body.imageUrl === "string" && req.body.imageUrl.trim()
            ? cleanUnsplashUrl(req.body.imageUrl.trim())
            : "";
        if (bodyImageUrl && !isHttpUrl(bodyImageUrl)) {
            return res.status(400).json({ message: "Image URL must start with http:// or https://" });
        }
        const uploadedImages = [cleanUnsplashUrl(req.imageUrl), ...(req.additionalImages || []).map(cleanUnsplashUrl)].filter(Boolean);
        const images = [...new Set([...rawExisting, ...(bodyImageUrl ? [bodyImageUrl] : []), ...uploadedImages])];
        const imageUrl = images[0] || "";

        if (!name || !category || req.body.price === undefined || req.body.price === "" || !imageUrl) {
            return res.status(400).json({ message: "Name, category, price, and image are required" });
        }
        if (!["shirt", "trouser"].includes(category)) return res.status(400).json({ message: "Category must be shirt or trouser" });
        if (images.length > 10) return res.status(400).json({ message: "A product can have at most 10 images" });

        const numbers = parseNumbers({ ...req.body, originalPrice: req.body.originalPrice || 0 });
        const sizes = parseSizes(req.body.sizes);

        let sizeStock = [];
        let stock = numbers.stock || 0;
        if (req.body.sizeStock !== undefined) {
            try {
                ({ sizeStock, total: stock } = normalizeSizeStock(req.body.sizeStock, sizes));
            } catch (err) {
                throw httpError(400, err.message);
            }
        }

        const product = await Product.create({
            name,
            category,
            brand: text(req.body.brand, 80) || "",
            fabric: text(req.body.fabric),
            style: text(req.body.style),
            fit: text(req.body.fit, 60) || "",
            pattern: text(req.body.pattern, 60) || "",
            collar: text(req.body.collar, 60) || "",
            sleeve: text(req.body.sleeve, 60) || "",
            modelInfo: text(req.body.modelInfo, 160) || "",
            color: colorName(req.body.color),
            price: numbers.price,
            originalPrice: numbers.originalPrice || 0,
            discount: numbers.discount || 0,
            shippingCost: numbers.shippingCost || 0,
            imageUrl,
            images,
            videoUrl: req.videoUrl || (isHttpUrl(req.body.videoUrl) ? req.body.videoUrl : ""),
            sizes,
            sizeStock,
            stock,
        });
        committed = true;
        cacheClearPrefix("facets:");
        res.status(201).json(product);
    } catch (error) {
        handleError(res, error, "Add product");
    } finally {
        if (!committed) await cleanupUploads(req);
    }
};

export const updateProduct = async (req, res) => {
    let committed = false;
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Product not found" });
        const current = await Product.findById(req.params.id).select("-reviews").lean();
        if (!current) return res.status(404).json({ message: "Product not found" });

        const updates = {};
        const name = text(req.body.name, 200);
        if (req.body.name !== undefined) {
            if (!name) return res.status(400).json({ message: "Name cannot be empty" });
            updates.name = name;
        }
        if (req.body.category !== undefined) {
            if (!["shirt", "trouser"].includes(req.body.category)) return res.status(400).json({ message: "Category must be shirt or trouser" });
            updates.category = req.body.category;
        }
        if (req.body.brand !== undefined) updates.brand = text(req.body.brand, 80) || "";
        if (req.body.fabric !== undefined) updates.fabric = text(req.body.fabric);
        if (req.body.style !== undefined) updates.style = text(req.body.style);
        if (req.body.fit !== undefined) updates.fit = text(req.body.fit, 60) || "";
        if (req.body.pattern !== undefined) updates.pattern = text(req.body.pattern, 60) || "";
        if (req.body.collar !== undefined) updates.collar = text(req.body.collar, 60) || "";
        if (req.body.sleeve !== undefined) updates.sleeve = text(req.body.sleeve, 60) || "";
        if (req.body.modelInfo !== undefined) updates.modelInfo = text(req.body.modelInfo, 160) || "";
        if (req.body.color !== undefined) updates.color = colorName(req.body.color);

        const rawPrice = req.body.price === undefined || req.body.price === "" ? current.price : req.body.price;
        const rawOriginal =
            req.body.originalPrice === undefined
                ? (current.originalPrice ?? 0)
                : req.body.originalPrice === ""
                    ? 0
                    : req.body.originalPrice;
        const numbers = parseNumbers({
            price: rawPrice,
            originalPrice: rawOriginal,
            shippingCost: req.body.shippingCost,
            stock: req.body.stock,
        });
        Object.assign(updates, { price: numbers.price, originalPrice: numbers.originalPrice, discount: numbers.discount });
        if (numbers.shippingCost !== undefined) updates.shippingCost = numbers.shippingCost;

        const sizes = req.body.sizes !== undefined ? parseSizes(req.body.sizes) : current.sizes;
        if (req.body.sizes !== undefined) updates.sizes = sizes;

        // ─── Stock (optimistic concurrency: reject if orders changed stock since the form was loaded) ───
        const stockTouched = req.body.sizeStock !== undefined || numbers.stock !== undefined;
        if (stockTouched) {
            if (req.body.expectedStock !== undefined && req.body.expectedStock !== "" && Number(req.body.expectedStock) !== current.stock) {
                return res.status(409).json({ message: `Stock changed since you opened this product (now ${current.stock}). Reload and try again.` });
            }
            // The total can stay the same while sizes move (one M sold, one L returned)
            if (req.body.expectedSizeStock && current.sizeStock?.length) {
                const counts = (raw) => JSON.stringify(normalizeSizeStock(raw, current.sizes).sizeStock);
                if (counts(req.body.expectedSizeStock) !== counts(current.sizeStock)) {
                    return res.status(409).json({ message: "Stock of a size changed since you opened this product. Reload and try again." });
                }
            }
            if (req.body.sizeStock !== undefined) {
                try {
                    const { sizeStock, total } = normalizeSizeStock(req.body.sizeStock, sizes);
                    updates.sizeStock = sizeStock;
                    updates.stock = total;
                } catch (err) {
                    return res.status(400).json({ message: err.message });
                }
            } else {
                updates.sizeStock = [];
                updates.stock = numbers.stock;
            }
        } else if (req.body.sizes !== undefined && current.sizeStock?.length) {
            // Sizes changed without new stock numbers: keep counts for sizes that remain
            const { sizeStock, total } = normalizeSizeStock(current.sizeStock, sizes);
            updates.sizeStock = sizeStock;
            updates.stock = total;
        }

        // ─── Media ───
        if (req.videoUrl) updates.videoUrl = req.videoUrl;
        else if (req.body.videoUrl !== undefined) updates.videoUrl = isHttpUrl(req.body.videoUrl) ? req.body.videoUrl : "";

        const existingImages = parseJsonArray(req.body.existingImages, "existing images");
        const rawKept = (existingImages || current.images || []).filter((u) => typeof u === "string" && u).map(cleanUnsplashUrl);
        if (existingImages !== undefined && rawKept.some((u) => !isValidImageSrc(u))) {
            return res.status(400).json({ message: "Existing image URLs must start with / or https://" });
        }
        const bodyImageUrl = req.body.imageUrl ? cleanUnsplashUrl(req.body.imageUrl) : null;
        if (bodyImageUrl && !isHttpUrl(bodyImageUrl)) return res.status(400).json({ message: "Image URL must start with http:// or https://" });
        const newImages = [cleanUnsplashUrl(req.imageUrl), bodyImageUrl, ...(req.additionalImages || []).map(cleanUnsplashUrl)].filter(Boolean);

        if (existingImages !== undefined || newImages.length > 0) {
            const images = [...new Set([...rawKept, ...newImages])];
            if (images.length === 0) return res.status(400).json({ message: "A product needs at least one image" });
            if (images.length > 10) return res.status(400).json({ message: "A product can have at most 10 images" });
            updates.images = images;
            updates.imageUrl = images[0];
        }

        const stockModified = stockTouched || updates.stock !== undefined;
        const filter = { _id: current._id };
        if (stockModified) {
            // lost-update guard
            filter.stock = current.stock;
            if (current.sizeStock?.length) filter.sizeStock = current.sizeStock;
        }
        const product = await Product.findOneAndUpdate(filter, { $set: updates }, { returnDocument: "after", runValidators: true }).select("-reviews").lean();
        if (!product) return res.status(409).json({ message: "Stock changed while saving (an order came in). Reload and try again." });
        committed = true;
        cacheClearPrefix("facets:");

        // Notify waiting shoppers if total stock or any specific size transitioned from 0 to > 0
        const prevSizeMap = new Map((current.sizeStock || []).map((s) => [String(s.size).toUpperCase(), Number(s.stock || 0)]));
        const perSizeRestocked = (product.sizeStock || [])
            .filter((s) => Number(s.stock || 0) > 0 && (prevSizeMap.get(String(s.size).toUpperCase()) ?? (current.stock || 0)) <= 0)
            .map((s) => String(s.size).toUpperCase());
        const wholeProductRestocked = (current.stock || 0) <= 0 && (product.stock || 0) > 0;
        const restockedSizes = wholeProductRestocked && !(product.sizeStock?.length)
            ? (product.sizes || []).map((s) => String(s).toUpperCase())
            : perSizeRestocked;
        if (wholeProductRestocked || restockedSizes.length > 0) {
            await awaitOnServerless(notifyRestockAlerts(product, restockedSizes));
        }
        res.json(product);
    } catch (error) {
        handleError(res, error, "Update product");
    } finally {
        if (!committed) await cleanupUploads(req);
    }
};

export const updateBulkShipping = async (req, res) => {
    try {
        const { productIds, shippingCost } = req.body;
        if (!Array.isArray(productIds) || productIds.length === 0) {
            return res.status(400).json({ message: "No products selected" });
        }
        if (!productIds.every((id) => mongoose.isValidObjectId(id))) return res.status(400).json({ message: "Invalid product id" });
        if (
            shippingCost === undefined ||
            shippingCost === null ||
            typeof shippingCost === "boolean" ||
            typeof shippingCost === "object" ||
            (typeof shippingCost === "string" && !shippingCost.trim())
        ) {
            return res.status(400).json({ message: "Shipping cost must be a valid number of 0 or more" });
        }
        const numShipping = Number(shippingCost);
        if (!Number.isFinite(numShipping) || numShipping < 0) return res.status(400).json({ message: "Shipping cost cannot be negative" });

        await Product.updateMany({ _id: { $in: productIds } }, { $set: { shippingCost: numShipping } });
        cacheClearPrefix("facets:");
        res.json({ message: "Shipping updated successfully" });
    } catch (error) {
        handleError(res, error, "Bulk shipping");
    }
};

export const deleteProduct = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Product not found" });
        const product = await Product.findByIdAndDelete(req.params.id).select("_id").lean();
        if (!product) return res.status(404).json({ message: "Product not found" });
        // Remove the product from every cart, wishlist, and pending back-in-stock alert (order history keeps its snapshot)
        await Promise.all([
            Cart.updateMany({ "items.productId": product._id }, { $pull: { items: { productId: product._id } } }),
            Wishlist.updateMany({ "items.productId": product._id }, { $pull: { items: { productId: product._id } } }),
            StockAlert.deleteMany({ productId: product._id }),
        ]);
        cacheClearPrefix("facets:");
        res.json({ message: "Product deleted" });
    } catch (error) {
        handleError(res, error, "Delete product");
    }
};

// ─── User Management ───

export const getUsers = async (req, res) => {
    try {
        const users = await User.find().select("-password -tokenVersion -addresses").sort({ createdAt: -1 }).limit(5000).lean();
        res.json(users);
    } catch (error) {
        handleError(res, error, "Get users");
    }
};

export const updateUserRole = async (req, res) => {
    try {
        const { role } = req.body;
        if (!["user", "admin"].includes(role)) {
            return res.status(400).json({ message: "Role must be 'user' or 'admin'" });
        }
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "User not found" });
        if (req.params.id.toLowerCase() === String(req.admin.id).toLowerCase() && role !== "admin") {
            return res.status(400).json({ message: "You cannot remove your own admin role" });
        }

        // Bump tokenVersion so the change applies to existing sessions immediately
        const user = await User.findByIdAndUpdate(
            req.params.id,
            { $set: { role }, $inc: { tokenVersion: 1 } },
            { returnDocument: "after" }
        ).select("-password -tokenVersion");

        if (!user) return res.status(404).json({ message: "User not found" });
        res.json(user);
    } catch (error) {
        handleError(res, error, "Update user role");
    }
};

export const deleteUser = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "User not found" });
        if (req.params.id.toLowerCase() === String(req.admin.id).toLowerCase()) {
            return res.status(400).json({ message: "You cannot delete your own account" });
        }
        const user = await User.findByIdAndDelete(req.params.id).select("_id").lean();
        if (!user) return res.status(404).json({ message: "User not found" });

        await Promise.all([
            Cart.deleteMany({ userId: user._id }),
            Wishlist.deleteMany({ userId: user._id }),
        ]);
        res.json({ message: "User deleted successfully" });
    } catch (error) {
        handleError(res, error, "Delete user");
    }
};

// ─── Category Options Management ───

const DEFAULTS = {
    shirt: { fabrics: ["Linen", "Oxford", "Twill", "Satin"], styles: ["Plain", "Checks", "Print"], sizes: ["S", "M", "L", "XL", "XXL"] },
    trouser: { fabrics: ["Cotton", "Polyester", "Denim", "Wool"], styles: ["Formal", "Casual"], sizes: ["28", "30", "32", "34", "36", "38", "40"] },
};

export const getCategoryOptions = async (req, res) => {
    try {
        let options = await CategoryOption.find().lean();
        const existingKeys = new Set(options.map((o) => o.category));
        const missing = Object.entries(DEFAULTS).filter(([category]) => !existingKeys.has(category));
        if (missing.length > 0) {
            // Seed any missing category defaults; upsert avoids duplicate-key races on concurrent first loads
            await Promise.all(
                missing.map(([category, values]) =>
                    CategoryOption.updateOne({ category }, { $setOnInsert: { category, ...values } }, { upsert: true })
                )
            );
            options = await CategoryOption.find().lean();
        }

        const result = {};
        options.forEach((o) => {
            result[o.category] = {
                fabrics: o.fabrics,
                styles: o.styles,
                sizes: [...new Set((o.sizes || []).map(sizeName))],
            };
        });
        res.json(result);
    } catch (error) {
        handleError(res, error, "Get category options");
    }
};

export const updateCategoryOptions = async (req, res) => {
    try {
        const { category, fabrics, styles, sizes } = req.body;
        if (!["shirt", "trouser"].includes(category)) {
            return res.status(400).json({ message: "Category must be 'shirt' or 'trouser'" });
        }
        const clean = (arr, label) => {
            if (!Array.isArray(arr)) throw httpError(400, `${label} must be an array`);
            return [...new Set(arr.filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim().slice(0, 50)))];
        };
        const update = {};
        if (fabrics !== undefined) update.fabrics = clean(fabrics, "Fabrics");
        if (styles !== undefined) update.styles = clean(styles, "Styles");
        if (sizes !== undefined) update.sizes = [...new Set(clean(sizes, "Sizes").map(sizeName))];

        const option = await CategoryOption.findOneAndUpdate({ category }, { $set: update }, { returnDocument: "after", upsert: true });
        res.json(option);
    } catch (error) {
        handleError(res, error, "Update category options");
    }
};

// ─── Store Settings ───
const DEFAULT_ANNOUNCEMENT_BAR = {
    enabled: true,
    includeDeliveryLine: true,
    items: ["7-day returns", "Wholesale and retail", "Pay by UPI, cards or wallets"],
    link: "",
};

const DEFAULT_OFFER_POPUP = {
    enabled: false,
    style: "center", // "center" (AvaraUI Dialog modal) | "top" (AvaraUI upward floating toast/banner)
    theme: "light",  // "light" | "dark"
    badge: "LIMITED OFFER",
    title: "",
    message: "",
    couponCode: "",
    imageUrl: "",
    ctaLabel: "Shop the offer",
    ctaLink: "/shirts?sale=1",
    frequency: "session", // "session" | "once" | "always"
    delaySeconds: 1.5,
    version: 0,
};

const safeLink = (raw, fieldName) => {
    const s = String(raw ?? "").trim().slice(0, 300);
    if (!s) return "";
    if (s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\")) return s;
    if (/^https?:\/\//i.test(s)) return s;
    throw httpError(400, `${fieldName} must start with / or https://`);
};

const safeImageUrl = (raw) => {
    const s = String(raw ?? "").trim().slice(0, 500);
    if (!s) return "";
    if (s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\")) return s;
    if (/^https?:\/\//i.test(s)) return s;
    throw httpError(400, "Image URL must start with / or https://");
};

const safeSocialUrl = (raw, fieldName) => {
    const s = String(raw ?? "").trim().slice(0, 300);
    if (!s) return "";
    if (/^https:\/\//i.test(s)) {
        try {
            const u = new URL(s);
            if (u.protocol === "https:") return s;
        } catch { /* fall through */ }
    }
    throw httpError(400, `${fieldName} must be a valid https:// URL`);
};

const GSTIN_FORMAT_RE = /^[0-9]{2}[A-Z0-9]{10}[1-9A-Z]Z[0-9A-Z]$/;

const SETTING_RULES = {
    newArrivalsDays: (v) => {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 1 || n > 365) throw httpError(400, "New arrivals days must be a whole number from 1 to 365");
        return n;
    },
    storeProfile: (v) => {
        if (!v || typeof v !== "object" || Array.isArray(v)) throw httpError(400, "Invalid store profile settings");
        const gstin = String(v.gstin ?? "").trim().toUpperCase();
        if (gstin && !GSTIN_FORMAT_RE.test(gstin)) {
            throw httpError(400, "GSTIN must be 15 characters (e.g. 36ANOPH4936K1ZI)");
        }
        const whatsappDigits = String(v.whatsappNumber ?? "").replace(/\D/g, "").slice(0, 15);
        if (whatsappDigits && whatsappDigits.length < 10) {
            throw httpError(400, "WhatsApp number must have at least 10 digits (include country code, e.g. 916303087021)");
        }
        const grievanceOfficerEmail = String(v.grievanceOfficerEmail ?? "").trim().slice(0, 120);
        if (grievanceOfficerEmail && !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/.test(grievanceOfficerEmail)) {
            throw httpError(400, "Grievance officer email does not look valid");
        }
        const number = (field, label, max) => {
            const raw = String(v[field] ?? "").trim();
            if (!raw) return "";
            const n = Number(raw);
            if (!(n > 0 && n <= max)) throw httpError(400, `${label} must be a number between 0 and ${max}`);
            return n;
        };
        const hsn = (field) => {
            const code = String(v[field] ?? "").trim();
            if (code && !/^\d{4,8}$/.test(code)) throw httpError(400, "HSN codes are 4 to 8 digits");
            return code;
        };
        return {
            gstRate: number("gstRate", "GST rate", 40),
            gstRateHigh: number("gstRateHigh", "Higher GST rate", 40),
            gstRateThreshold: number("gstRateThreshold", "GST price limit", 10_000_000),
            hsnShirts: hsn("hsnShirts"),
            hsnTrousers: hsn("hsnTrousers"),
            legalName: String(v.legalName ?? "").trim().slice(0, 120) || DEFAULT_STORE_PROFILE.legalName,
            gstin: gstin || DEFAULT_STORE_PROFILE.gstin,
            officeAddress: String(v.officeAddress ?? "").trim().slice(0, 260) || DEFAULT_STORE_PROFILE.officeAddress,
            grievanceOfficerName: String(v.grievanceOfficerName ?? "").trim().slice(0, 100),
            grievanceOfficerEmail: grievanceOfficerEmail || DEFAULT_STORE_PROFILE.grievanceOfficerEmail,
            grievanceOfficerPhone: String(v.grievanceOfficerPhone ?? "").trim().slice(0, 40) || DEFAULT_STORE_PROFILE.grievanceOfficerPhone,
            countryOfOrigin: String(v.countryOfOrigin ?? "").trim().slice(0, 80) || "India",
            manufacturer: String(v.manufacturer ?? "").trim().slice(0, 200) || DEFAULT_STORE_PROFILE.manufacturer,
            whatsappNumber: whatsappDigits,
            instagramUrl: safeSocialUrl(v.instagramUrl, "Instagram URL"),
            facebookUrl: safeSocialUrl(v.facebookUrl, "Facebook URL"),
            youtubeUrl: safeSocialUrl(v.youtubeUrl, "YouTube URL"),
        };
    },
    cod: (v) => {
        if (!v || typeof v !== "object" || Array.isArray(v)) throw httpError(400, "Invalid COD settings");
        const parseCodInt = (raw, fallback, label, max) => {
            if (raw === undefined) return fallback;
            if (raw === null || typeof raw === "boolean" || typeof raw === "object" || (typeof raw === "string" && !raw.trim())) {
                throw httpError(400, `${label} must be a whole number between ₹0 and ₹${max.toLocaleString("en-IN")}`);
            }
            const n = Number(raw);
            if (!Number.isInteger(n) || n < 0 || n > max) {
                throw httpError(400, `${label} must be a whole number between ₹0 and ₹${max.toLocaleString("en-IN")}`);
            }
            return n;
        };
        const fee = parseCodInt(v.fee, DEFAULT_COD_SETTINGS.fee, "COD fee", 500);
        const maxOrderAmount = parseCodInt(v.maxOrderAmount, DEFAULT_COD_SETTINGS.maxOrderAmount, "COD order limit", 50000);
        return {
            enabled: Boolean(v.enabled),
            fee,
            maxOrderAmount,
        };
    },
    announcementBar: (v) => {
        if (!v || typeof v !== "object" || Array.isArray(v)) throw httpError(400, "Invalid announcement bar settings");
        const items = Array.isArray(v.items)
            ? v.items.map((x) => String(x ?? "").trim().slice(0, 120)).filter(Boolean).slice(0, 8)
            : DEFAULT_ANNOUNCEMENT_BAR.items;
        return {
            enabled: Boolean(v.enabled),
            includeDeliveryLine: v.includeDeliveryLine !== false,
            items,
            link: safeLink(v.link, "Announcement link"),
        };
    },
    offerPopup: (v) => {
        if (!v || typeof v !== "object" || Array.isArray(v)) throw httpError(400, "Invalid offer pop-up settings");
        const style = ["center", "top"].includes(v.style) ? v.style : "center";
        const theme = ["light", "dark"].includes(v.theme) ? v.theme : "light";
        const frequency = ["session", "once", "always"].includes(v.frequency) ? v.frequency : "session";
        const rawDelay = v.delaySeconds === "" || v.delaySeconds === null || v.delaySeconds === undefined ? 1.5 : Number(v.delaySeconds);
        const delaySeconds = Number.isFinite(rawDelay) ? Math.max(0, Math.min(30, Number(rawDelay.toFixed(1)))) : 1.5;
        const title = String(v.title ?? "").trim().slice(0, 100);
        const enabled = Boolean(v.enabled);
        if (enabled && !title) throw httpError(400, "Please enter a headline before enabling the offer pop-up");
        return {
            enabled,
            style,
            theme,
            badge: String(v.badge ?? "").trim().slice(0, 40),
            title,
            message: String(v.message ?? "").trim().slice(0, 320),
            couponCode: String(v.couponCode ?? "").trim().toUpperCase().slice(0, 32),
            imageUrl: safeImageUrl(v.imageUrl),
            ctaLabel: String(v.ctaLabel ?? "").trim().slice(0, 40) || "Shop now",
            ctaLink: safeLink(v.ctaLink, "Button link") || "/shirts?sale=1",
            frequency,
            delaySeconds,
            version: Date.now(),
        };
    },
};

const mergeStorefrontSettings = (rows) => {
    const mapped = {
        newArrivalsDays: 14,
        announcementBar: { ...DEFAULT_ANNOUNCEMENT_BAR },
        offerPopup: { ...DEFAULT_OFFER_POPUP },
        storeProfile: { ...DEFAULT_STORE_PROFILE },
        cod: { ...DEFAULT_COD_SETTINGS },
    };
    rows.forEach((s) => {
        if (s.key === "announcementBar" && s.value && typeof s.value === "object") {
            mapped.announcementBar = { ...DEFAULT_ANNOUNCEMENT_BAR, ...s.value };
        } else if (s.key === "offerPopup" && s.value && typeof s.value === "object") {
            mapped.offerPopup = { ...DEFAULT_OFFER_POPUP, ...s.value };
        } else if (s.key === "storeProfile" && s.value && typeof s.value === "object") {
            mapped.storeProfile = { ...DEFAULT_STORE_PROFILE, ...s.value };
        } else if (s.key === "cod" && s.value && typeof s.value === "object") {
            mapped.cod = { ...DEFAULT_COD_SETTINGS, ...s.value };
        } else {
            mapped[s.key] = s.value;
        }
    });
    return mapped;
};

export const getPublicSettings = async (req, res) => {
    try {
        // Always revalidate in the browser so newly published offer pop-ups appear immediately;
        // the server's in-memory cache (invalidated on every admin update) still keeps DB load tiny.
        res.set("Cache-Control", "no-cache");
        const cached = process.env.NODE_ENV !== "test" ? cacheGet("setting:storefront") : undefined;
        if (cached) {
            return res.json(cached);
        }
        const rows = await Setting.find({ key: { $in: ["announcementBar", "offerPopup", "storeProfile", "cod"] } }).lean();
        const { announcementBar, offerPopup, storeProfile, cod } = mergeStorefrontSettings(rows);
        const payload = { announcementBar, offerPopup, storeProfile, cod };
        if (process.env.NODE_ENV !== "test") cacheSet("setting:storefront", payload, 60_000);
        res.json(payload);
    } catch (error) {
        handleError(res, error, "Get storefront settings");
    }
};

export const getSettings = async (req, res) => {
    try {
        await Setting.updateOne(
            { key: "newArrivalsDays" },
            { $setOnInsert: { key: "newArrivalsDays", value: 14, description: "Number of days a product is considered a new arrival after being added" } },
            { upsert: true }
        );
        const settings = await Setting.find().lean();
        res.json(mergeStorefrontSettings(settings));
    } catch (error) {
        handleError(res, error, "Get settings");
    }
};

export const updateSetting = async (req, res) => {
    try {
        const { key, value } = req.body;
        if (typeof key !== "string" || !Object.hasOwn(SETTING_RULES, key)) {
            return res.status(400).json({ message: "Unknown setting" });
        }
        const rule = SETTING_RULES[key];
        const setting = await Setting.findOneAndUpdate(
            { key },
            { $set: { value: rule(value), updatedAt: Date.now() } },
            { returnDocument: "after", upsert: true }
        ).lean();
        cacheDel("setting:storefront");
        cacheDel("setting:storeProfile");
        cacheDel("setting:cod");
        cacheDel("setting:newArrivalsDays");
        cacheClearPrefix("facets:");
        res.json(setting);
    } catch (error) {
        handleError(res, error, "Update setting");
    }
};

// GET /api/admin/subscribers — newsletter signups, newest first
export const getSubscribers = async (req, res) => {
    try {
        res.json(await Subscriber.find().select("email source subscribedAt -_id").sort({ subscribedAt: -1 }).limit(50000).lean());
    } catch (error) {
        handleError(res, error, "Get subscribers");
    }
};
