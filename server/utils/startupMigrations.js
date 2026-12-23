import Order from "../models/Order.js";
import Cart from "../models/Cart.js";
import Wishlist from "../models/Wishlist.js";
import Product from "../models/Product.js";
import Coupon from "../models/Coupon.js";
import User from "../models/User.js";
import Otp from "../models/Otp.js";
import Counter from "../models/Counter.js";
import Setting from "../models/Setting.js";
import WebhookEvent from "../models/WebhookEvent.js";
import StockAlert from "../models/StockAlert.js";
import Subscriber from "../models/Subscriber.js";

const MIGRATION_KEY = "_startupMigrationVersion";
const CURRENT_MIGRATION_VERSION = 2;

const KNOWN_BRANDS = [
    "Louis Philippe",
    "Peter England",
    "Van Heusen",
    "Allen Solly",
    "Park Avenue",
    "U.S. Polo Assn.",
    "Indian Terrain",
    "John Players",
    "Rare Rabbit",
    "Blackberrys",
    "Raymond",
    "Arrow",
    "Mufti",
    "Snitch",
    "Levi's",
];

// One-time legacy data backfills run once per database (versioned in Setting) so cold starts
// do not re-scan every collection on every deploy; index syncs always run to keep schemas aligned.
export const runStartupMigrations = async () => {
    const marker = process.env.NODE_ENV === "test" ? null : await Setting.findOne({ key: MIGRATION_KEY }).lean();
    const alreadyRan = Number(marker?.value || 0) >= CURRENT_MIGRATION_VERSION;

    if (!alreadyRan) {
        // 1. Orders created before stock reservations existed: stock was deducted at payment,
        //    so paid-and-later orders hold stock; everything else does not.
        const held = await Order.updateMany(
            { stockReserved: { $exists: false }, status: { $in: ["paid", "shipped", "delivered", "return-requested", "return-approved", "exchange-requested"] } },
            { $set: { stockReserved: true } }
        );
        const notHeld = await Order.updateMany({ stockReserved: { $exists: false } }, { $set: { stockReserved: false } });

        // 2. Legacy orders counted their coupon use at payment time
        await Order.updateMany(
            { couponReserved: { $exists: false }, couponCode: { $nin: [null, ""] }, status: { $nin: ["created", "failed"] } },
            { $set: { couponReserved: true } }
        );

        // 3. Oversold products may have negative stock, which the schema now rejects
        const negative = await Product.updateMany({ stock: { $lt: 0 } }, { $set: { stock: 0 } });

        // 4. Products still showing the old fake 4.0 default rating with no reviews
        await Product.updateMany({ numOfReviews: 0, ratings: { $ne: 0 } }, { $set: { ratings: 0 } });

        // 5. Replace the old non-unique razorpayOrderId index with the unique one
        try {
            const indexes = await Order.collection.indexes();
            const old = indexes.find((i) => i.name === "razorpayOrderId_1" && !i.unique);
            if (old) await Order.collection.dropIndex("razorpayOrderId_1");
        } catch (err) {
            if (err.codeName !== "NamespaceNotFound") console.warn("Index migration warning:", err.message);
        }

        // 6. Start invoice numbering after the highest existing invoice suffix (prevents collisions if gaps exist)
        const existingCounter = await Counter.findById("invoice").lean();
        if (!existingCounter) {
            const existingInvoices = await Order.find({ invoiceNumber: { $exists: true, $nin: [null, ""] } })
                .select("invoiceNumber")
                .lean();
            let maxSeq = existingInvoices.length;
            for (const row of existingInvoices) {
                const match = String(row.invoiceNumber || "").match(/(\d+)$/);
                if (match) maxSeq = Math.max(maxSeq, Number(match[1]));
            }
            await Counter.updateOne({ _id: "invoice" }, { $setOnInsert: { seq: maxSeq } }, { upsert: true });
        }

        // 7. Unpaid orders from before reservation deadlines never expired: give them a past one for the expiry job
        await Order.updateMany({ status: "created", reservedUntil: null }, { $set: { reservedUntil: new Date(0) } });

        // 8. Sizes are saved in capitals; an older "s" would miss "S" when stock is reserved or returned
        const up = (v) => ({ $toUpper: { $ifNull: [v, ""] } });
        const upLines = (field, keys) => ({
            $map: { input: { $ifNull: [`$${field}`, []] }, in: { $mergeObjects: ["$$this", Object.fromEntries(keys.map((k) => [k, up(`$$this.${k}`)]))] } },
        });
        const lower = /[a-z]/;
        const pipeline = { updatePipeline: true }; // Mongoose 9 asks for this flag on aggregation-pipeline updates
        await Product.updateMany({ $or: [{ sizes: lower }, { "sizeStock.size": lower }] }, [
            { $set: { sizes: { $map: { input: { $ifNull: ["$sizes", []] }, in: up("$$this") } }, sizeStock: upLines("sizeStock", ["size"]) } },
        ], pipeline);
        await Cart.updateMany({ "items.size": lower }, [{ $set: { items: upLines("items", ["size"]) } }], pipeline);
        await Order.updateMany({ $or: [{ "items.size": lower }, { "exchangeItems.fromSize": lower }, { "exchangeItems.toSize": lower }] }, [
            { $set: { items: upLines("items", ["size"]), exchangeItems: upLines("exchangeItems", ["fromSize", "toSize"]) } },
        ], pipeline);

        // 9. Backfill `brand` from known menswear brand prefixes in product names when brand is not yet set
        const unbranded = await Product.find({ $or: [{ brand: { $exists: false } }, { brand: "" }] }).select("_id name").lean();
        for (const p of unbranded) {
            const lowerName = String(p.name || "").toLowerCase();
            const hit = KNOWN_BRANDS.find((b) => lowerName.startsWith(b.toLowerCase()));
            if (hit) {
                await Product.updateOne({ _id: p._id, $or: [{ brand: { $exists: false } }, { brand: "" }] }, { $set: { brand: hit } });
            }
        }

        await Setting.updateOne(
            { key: MIGRATION_KEY },
            { $set: { value: CURRENT_MIGRATION_VERSION, updatedAt: new Date() } },
            { upsert: true }
        );

        if (held.modifiedCount || notHeld.modifiedCount || negative.modifiedCount) {
            console.log(`Startup migrations: ${held.modifiedCount} orders marked holding stock, ${notHeld.modifiedCount} not holding, ${negative.modifiedCount} negative stocks reset to 0`);
        }
    }

    try {
        await Promise.all([
            Order.syncIndexes(),
            Otp.syncIndexes(),
            WebhookEvent.syncIndexes(),
            Product.createIndexes(),
            Cart.createIndexes(),
            Wishlist.createIndexes(),
            Coupon.createIndexes(),
            User.createIndexes(),
            StockAlert.createIndexes(),
            Subscriber.createIndexes(),
        ]);
    } catch (err) {
        // e.g. duplicate razorpayOrderId values in old data block the unique index
        console.error("⚠️  Index sync failed — fix the data and restart:", err.message);
    }
};
