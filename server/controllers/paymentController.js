import crypto from "crypto";
import mongoose from "mongoose";
import { ipKeyGenerator } from "express-rate-limit";
import { gstForLine } from "../utils/gst.js";
import razorpayInstance from "../config/razorpay.js";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import Coupon from "../models/Coupon.js";
import WebhookEvent from "../models/WebhookEvent.js";
import { reserveItems, releaseItems, availableStock } from "../utils/inventory.js";
import { validateEmail } from "../utils/emailValidator.js";
import { isInvoiceText } from "../utils/pdfGenerator.js";
import { getCodSettings, getStoreProfile } from "../utils/storeProfile.js";
import { HttpError, handleError, httpError, escapeRegex } from "../utils/httpError.js";
import {
    RESERVATION_MINUTES,
    toPaise,
    finishPaidOrder,
    reserveCouponUse,
    markOrderPaid,
    failUnpaidOrder,
    expireStaleOrdersIfDue,
    generateGuestToken,
    hashGuestToken,
    verifyGuestToken,
    notifyRefundFailed,
    awaitOnServerless,
    discountFor,
} from "../services/orderService.js";

const MAX_LINES = 50;
const MAX_QTY_PER_LINE = 20;
// Guests need no account, so cap how much stock they can hold without paying
const MAX_GUEST_PIECES = 10;
const MAX_GUEST_OPEN_ORDERS = 5; // per connection (IP address)

const isHex = (v) => typeof v === "string" && /^[0-9a-f]{64}$/i.test(v);

const validateAddress = (addr) => {
    if (!addr || typeof addr !== "object") throw httpError(400, "Please select a delivery address");
    const fields = ["name", "phone", "street", "city", "state", "pincode"];
    for (const f of fields) {
        if (typeof addr[f] !== "string" || !addr[f].trim()) throw httpError(400, "Delivery address is incomplete");
        if (addr[f].length > 200) throw httpError(400, "Delivery address field is too long");
    }
    if (typeof addr.country === "string" && addr.country.length > 200) throw httpError(400, "Delivery address field is too long");
    if (![addr.name, addr.street, addr.city, addr.state, String(addr.country || "")].every(isInvoiceText)) {
        throw httpError(400, "Please write the delivery name and address in English letters, so they print on your invoice");
    }
    if (!/^[6-9]\d{9}$/.test(addr.phone.trim())) throw httpError(400, "Phone number must be 10 digits and start with 6, 7, 8 or 9");
    if (!/^[1-9]\d{5}$/.test(addr.pincode.trim())) throw httpError(400, "Pincode must be 6 digits and cannot start with 0");
    return {
        name: addr.name.trim(),
        phone: addr.phone.trim(),
        street: addr.street.trim(),
        city: addr.city.trim(),
        state: addr.state.trim(),
        pincode: addr.pincode.trim(),
        country: typeof addr.country === "string" && addr.country.trim() ? addr.country.trim() : "India",
    };
};

// Validate the requested lines and price them from the database
const priceItems = async (items) => {
    if (!Array.isArray(items) || items.length === 0) throw httpError(400, "No items in order");
    if (items.length > MAX_LINES) throw httpError(400, "Too many items in one order");

    const requested = items.map((item) => {
        const quantity = Number(item?.quantity);
        const productId = String(item?.productId || "");
        const size = typeof item?.size === "string" ? item.size.trim().toUpperCase() : "";
        if (!mongoose.isValidObjectId(productId)) throw httpError(400, "Invalid product in cart");
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY_PER_LINE) {
            throw httpError(400, `Quantity must be a whole number between 1 and ${MAX_QTY_PER_LINE}`);
        }
        return { productId, size, quantity };
    });

    // Merge duplicate product+size lines, then enforce the per-line quantity cap on the combined total
    const merged = new Map();
    for (const line of requested) {
        const key = `${line.productId}::${line.size}`;
        if (merged.has(key)) merged.get(key).quantity += line.quantity;
        else merged.set(key, { ...line });
    }
    for (const line of merged.values()) {
        if (line.quantity > MAX_QTY_PER_LINE) {
            throw httpError(400, `Quantity must be a whole number between 1 and ${MAX_QTY_PER_LINE}`);
        }
    }

    const ids = [...new Set([...merged.values()].map((l) => l.productId))];
    const products = await Product.find({ _id: { $in: ids } }).select("-reviews").lean();
    const byId = new Map(products.map((p) => [String(p._id), p]));

    let subtotal = 0;
    let shipping = 0;
    const verifiedItems = [];
    for (const line of merged.values()) {
        const product = byId.get(line.productId);
        if (!product) throw httpError(404, "A product in your cart is no longer available. Please remove it and try again.");

        if (product.sizes?.length > 0) {
            if (!line.size || !product.sizes.includes(line.size)) throw httpError(400, `Please select a valid size for ${product.name}`);
        } else if (line.size) {
            throw httpError(400, `${product.name} does not come in sizes`);
        }

        const available = availableStock(product, line.size);
        if (available < line.quantity) {
            throw httpError(409, available > 0
                ? `Only ${available} left of ${product.name}${line.size ? ` (size ${line.size})` : ""}. Please update your cart.`
                : `${product.name}${line.size ? ` (size ${line.size})` : ""} is out of stock. Please update your cart.`);
        }

        subtotal += product.price * line.quantity;
        shipping += (product.shippingCost || 0) * line.quantity;
        verifiedItems.push({
            productId: product._id,
            name: product.name,
            category: product.category,
            price: product.price,
            shippingCost: product.shippingCost || 0,
            quantity: line.quantity,
            size: line.size,
            imageUrl: product.imageUrl,
            images: product.images || [],
        });
    }
    return { verifiedItems, subtotal, shipping };
};

const computeDiscount = (coupon, subtotal, userId) => {
    const now = new Date();
    if (!coupon.isActive) throw httpError(400, "This coupon is no longer active");
    if (coupon.expiryDate && new Date(coupon.expiryDate) < now) throw httpError(400, "This coupon has expired");
    if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) throw httpError(400, "This coupon has reached its usage limit");
    if (coupon.oncePerUser && !userId) throw httpError(400, "Please sign in to use this single-use coupon");
    if (coupon.oncePerUser && (coupon.usedBy || []).some((id) => String(id) === String(userId))) throw httpError(400, "You have already used this coupon");
    if (coupon.minOrderValue && subtotal < coupon.minOrderValue) throw httpError(400, `Minimum order value of ₹${coupon.minOrderValue} required`);

    return discountFor(coupon, subtotal);
};

const resolveBuyer = async (req, address) => {
    if (req.user) {
        return {
            isGuest: false,
            userId: req.user.id,
            userEmail: req.user.email || "",
            userName: req.user.name || address.name || "",
            actor: `user:${req.user.id}`,
        };
    }
    const rawEmail = typeof req.body?.guestEmail === "string" ? req.body.guestEmail.trim().toLowerCase() : "";
    if (!rawEmail) throw httpError(400, "Please enter your email address for order confirmation and invoice");
    const emailCheck = await validateEmail(rawEmail);
    if (!emailCheck.valid) throw httpError(400, emailCheck.message || "Please enter a valid email address");
    return {
        isGuest: true,
        userId: undefined,
        userEmail: rawEmail,
        userName: address.name || "Guest",
        actor: `guest:${rawEmail}`,
    };
};

// shortcut: in-memory, so it only serialises guest checkouts on one server; move to the DB if the API runs on several
const guestCheckoutsInFlight = new Set();

// One guest checkout at a time per connection, so parallel requests can't all pass the open-order count.
// Returns a release callback to invoke in the route's finally block (never on socket close, which an attacker could abort early).
const limitGuest = async (ipHash, items, res) => {
    if (items.reduce((sum, i) => sum + i.quantity, 0) > MAX_GUEST_PIECES) {
        throw httpError(400, `Guest orders are limited to ${MAX_GUEST_PIECES} pieces. Please sign in to order more.`);
    }
    const busy = () => httpError(429, "You have several unfinished orders. Please sign in, or try again later.");
    if (res.closed || guestCheckoutsInFlight.has(ipHash)) throw busy();
    guestCheckoutsInFlight.add(ipHash);
    let released = false;
    const release = () => {
        if (released) return;
        released = true;
        guestCheckoutsInFlight.delete(ipHash);
    };
    try {
        const open = await Order.countDocuments({
            guestIpHash: ipHash,
            $or: [{ status: "created" }, { status: "paid", paymentMethod: "cod" }],
        });
        if (open >= MAX_GUEST_OPEN_ORDERS) throw busy();
        return release;
    } catch (err) {
        release();
        throw err;
    }
};

// Everything both payment methods do before stock is held: check the request, free this
// buyer's earlier unpaid orders, then price the items from the database
const prepareCheckout = async (req, res, supersedeNote, checkBuyer) => {
    const { items, shippingAddress, couponCode } = req.body;
    const address = validateAddress(shippingAddress);
    const buyer = await resolveBuyer(req, address);

    // On serverless runtimes that scale to zero, ensure expired unpaid reservations are freed before checking stock
    if (process.env.NODE_ENV !== "test") {
        await expireStaleOrdersIfDue(60_000);
    }
    if (checkBuyer) await checkBuyer(buyer, address);

    const guestIpHash = buyer.isGuest ? hashGuestToken(ipKeyGenerator(req.ip)) : undefined;
    // A guest's email is not proof of identity, so only the same connection may replace their unpaid order
    const prevFilter = buyer.userId
        ? { userId: buyer.userId, status: "created" }
        : { isGuest: true, userEmail: buyer.userEmail, guestIpHash, status: "created" };
    const previous = await Order.find(prevFilter).select("_id").lean();
    for (const p of previous) await failUnpaidOrder(p._id, supersedeNote, "system");

    const { verifiedItems, subtotal, shipping } = await priceItems(items);
    const releaseGuestLock = buyer.isGuest ? await limitGuest(guestIpHash, verifiedItems, res) : null;

    try {
        let coupon = null;
        let discountAmount = 0;
        if (couponCode) {
            if (typeof couponCode !== "string" || couponCode.length > 50) throw httpError(400, "Invalid coupon code");
            coupon = await Coupon.findOne({ code: couponCode.trim().toUpperCase() }).lean();
            if (!coupon) throw httpError(400, "Invalid coupon code");
            discountAmount = computeDiscount(coupon, subtotal, buyer.userId);
        }

        const totalAmount = subtotal - discountAmount; // excludes shipping
        const profile = await getStoreProfile();
        for (const item of verifiedItems) {
            Object.assign(item, gstForLine(profile, item.category, (item.price * totalAmount) / subtotal));
        }
        return { address, buyer, guestIpHash, releaseGuestLock, items: verifiedItems, subtotal, shipping, coupon, discountAmount, totalAmount };
    } catch (err) {
        releaseGuestLock?.();
        throw err;
    }
};

// Take the stock and the coupon use together. release() gives both back.
const holdStockAndCoupon = async ({ items, coupon, buyer }) => {
    const reservation = await reserveItems(items);
    if (!reservation.ok) {
        const product = items.find((i) => String(i.productId) === String(reservation.failed.productId));
        throw httpError(409, `${product?.name || "An item"}${reservation.failed.size ? ` (size ${reservation.failed.size})` : ""} just sold out or has less stock than requested. Please update your cart.`);
    }
    let reserved = null;
    const release = async () => {
        await releaseItems(items);
        if (!reserved) return;
        const update = { $inc: { usedCount: -1 } };
        if (reserved.oncePerUser && buyer.userId) update.$pull = { usedBy: buyer.userId };
        await Coupon.updateOne({ _id: reserved._id, usedCount: { $gt: 0 } }, update).catch(() => {});
    };
    if (coupon) {
        try {
            reserved = await reserveCouponUse(coupon, buyer.userId);
            if (!reserved) throw httpError(400, "This coupon is no longer available");
        } catch (err) {
            await release();
            throw err;
        }
    }
    return { release, couponReserved: !!reserved };
};

// Fields both kinds of order share
const orderFields = (checkout, guestToken, couponReserved) => {
    const { buyer, guestIpHash, items, totalAmount, shipping, address, coupon, discountAmount } = checkout;
    return {
        ...(buyer.userId ? { userId: buyer.userId } : {}),
        isGuest: buyer.isGuest,
        guestIpHash,
        ...(guestToken ? { guestAccessHash: hashGuestToken(guestToken) } : {}),
        userEmail: buyer.userEmail,
        userName: buyer.userName,
        items,
        totalAmount,
        shipping,
        shippingAddress: address,
        couponCode: coupon ? coupon.code : undefined,
        discountAmount,
        couponReserved,
        stockReserved: true,
    };
};

// What the storefront needs to refresh its bag when prices have moved
const pricedLines = (items) => items.map((i) => ({
    productId: i.productId,
    size: i.size,
    price: i.price,
    shippingCost: i.shippingCost || 0,
    quantity: i.quantity,
}));

// POST /api/payment/razorpay/order — validate cart, reserve stock + coupon, create Razorpay order (signed-in or guest)
export const createOrder = async (req, res) => {
    let hold = null;
    let pendingId = null;
    let releaseGuestLock = null;
    try {
        const checkout = await prepareCheckout(req, res, "Superseded by a new checkout");
        releaseGuestLock = checkout.releaseGuestLock;
        const { buyer, items, subtotal, shipping, discountAmount, totalAmount } = checkout;
        const charge = totalAmount + shipping;
        if (charge < 1) throw httpError(400, "Order total must be at least ₹1");

        hold = await holdStockAndCoupon(checkout);

        // Saved before Razorpay is called: if the server dies meanwhile, the expiry job still frees the stock
        // shortcut: a crash in the few milliseconds between the hold and this save still strands stock
        const guestToken = buyer.isGuest ? generateGuestToken() : null;
        const order = await Order.create({
            ...orderFields(checkout, guestToken, hold.couponReserved),
            razorpayOrderId: `pending_${crypto.randomBytes(10).toString("hex")}`,
            paymentMethod: "razorpay",
            codFee: 0,
            status: "created",
            reservedUntil: new Date(Date.now() + RESERVATION_MINUTES * 60 * 1000),
            statusHistory: [{ status: "created", by: buyer.actor }],
        });
        pendingId = order._id;

        const razorpayOrder = await razorpayInstance.orders.create({
            amount: toPaise(charge),
            currency: "INR",
            receipt: `rcpt_${buyer.userId ? buyer.userId.slice(-8) : "guest"}_${Date.now()}`,
            notes: buyer.userId ? { userId: buyer.userId } : { guestEmail: buyer.userEmail },
        });
        const stamped = await Order.updateOne({ _id: order._id, status: "created" }, { $set: { razorpayOrderId: razorpayOrder.id } });
        if (stamped.modifiedCount !== 1) {
            throw httpError(409, "This checkout was replaced by a newer attempt. Please continue from your latest checkout.");
        }
        hold = null;
        pendingId = null;

        console.log(JSON.stringify({ ts: new Date().toISOString(), event: "order.created", orderId: String(order._id), razorpayOrderId: razorpayOrder.id, userId: buyer.userId || "guest", amount: charge }));

        res.json({
            orderId: razorpayOrder.id,
            orderDbId: order._id,
            ...(guestToken ? { guestToken } : {}),
            amount: razorpayOrder.amount,
            currency: razorpayOrder.currency,
            summary: { subtotal, discount: discountAmount, shipping, total: charge },
            items: pricedLines(items),
        });
    } catch (error) {
        // Roll back. A saved order that something else already failed has had its stock freed.
        if (pendingId) {
            const removed = await Order.deleteOne({ _id: pendingId, status: "created", stockReserved: true }).catch(() => null);
            if (!removed?.deletedCount) hold = null;
        }
        if (hold) await hold.release();
        handleError(res, error, "Create order");
    } finally {
        releaseGuestLock?.();
    }
};

// POST /api/payment/cod/order — Cash on Delivery checkout (signed-in or guest)
export const createCodOrder = async (req, res) => {
    let hold = null;
    let releaseGuestLock = null;
    try {
        const codSettings = await getCodSettings();
        if (!codSettings.enabled) {
            throw httpError(400, "Cash on Delivery is currently unavailable. Please pay online via UPI or card.");
        }

        const checkout = await prepareCheckout(req, res, "Superseded by a Cash on Delivery order", async (buyer, address) => {
            // Cap concurrent unshipped COD orders for unauthenticated guests to deter automated stock/invoice abuse
            if (!buyer.isGuest) return;
            const active = await Order.countDocuments({
                paymentMethod: "cod",
                status: "paid",
                $or: [{ userEmail: buyer.userEmail }, { "shippingAddress.phone": address.phone }],
            });
            if (active >= 2) {
                throw httpError(429, "You already have pending Cash on Delivery orders awaiting dispatch. Please pay online or wait for dispatch.");
            }
        });
        releaseGuestLock = checkout.releaseGuestLock;
        const { buyer, items, subtotal, shipping, discountAmount, totalAmount } = checkout;
        if (codSettings.maxOrderAmount > 0 && totalAmount + shipping > codSettings.maxOrderAmount) {
            throw httpError(400, `Cash on Delivery is available on orders up to ₹${codSettings.maxOrderAmount.toLocaleString("en-IN")}. Please use UPI or card for this order.`);
        }

        const codFee = Math.max(0, Number(codSettings.fee || 0));
        const grandTotal = totalAmount + shipping + codFee;
        if (grandTotal < 1) throw httpError(400, "Order total must be at least ₹1");
        const summary = { subtotal, discount: discountAmount, shipping, codFee, total: grandTotal };

        // Never place an order at a total the shopper hasn't seen
        const expected = req.body.expectedTotal;
        if (expected !== undefined && Math.round(Number(expected)) !== Math.round(grandTotal)) {
            return res.status(409).json({
                code: "PRICE_CHANGED",
                message: `Prices were updated. Your new total is ₹${grandTotal.toLocaleString("en-IN")}.`,
                summary,
                items: pricedLines(items),
            });
        }

        hold = await holdStockAndCoupon(checkout);

        const guestToken = buyer.isGuest ? generateGuestToken() : null;
        const created = await Order.create({
            ...orderFields(checkout, guestToken, hold.couponReserved),
            razorpayOrderId: `cod_${crypto.randomBytes(10).toString("hex")}`,
            paymentMethod: "cod",
            codFee,
            status: "paid",
            paidAt: new Date(),
            statusHistory: [{ status: "paid", by: buyer.actor, note: "Cash on Delivery confirmed" }],
        });
        hold = null;

        // Invoice number (taken only now the order is saved), cart and email, as for online payments.
        // The order exists, so a failure here must not fail the request: the sweep finishes it.
        const order = await finishPaidOrder(created, created.razorpayOrderId, undefined, "cod").catch((err) => {
            console.error(`Could not finish COD order ${created._id}:`, err.message);
            return created;
        });

        console.log(JSON.stringify({ ts: new Date().toISOString(), event: "order.cod_created", orderId: String(order._id), invoiceNumber: order.invoiceNumber, userId: buyer.userId || "guest", amount: grandTotal }));

        res.status(201).json({
            message: "Cash on Delivery order confirmed",
            orderId: order._id,
            invoiceNumber: order.invoiceNumber,
            paymentMethod: "cod",
            ...(guestToken ? { guestToken } : {}),
            summary,
        });
    } catch (error) {
        if (hold) await hold.release();
        handleError(res, error, "Create COD order");
    } finally {
        releaseGuestLock?.();
    }
};

// POST /api/payment/razorpay/verify — browser callback after Razorpay Checkout success
export const verifyPayment = async (req, res) => {
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
        if (typeof razorpay_order_id !== "string" || typeof razorpay_payment_id !== "string" || !isHex(razorpay_signature)) {
            throw httpError(400, "Payment verification failed");
        }

        const expected = Buffer.from(
            crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update(`${razorpay_order_id}|${razorpay_payment_id}`).digest("hex"),
            "hex"
        );
        const given = Buffer.from(razorpay_signature, "hex");
        if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
            throw httpError(400, "Payment verification failed");
        }

        const { order, cancelled } = await markOrderPaid({
            razorpayOrderId: razorpay_order_id,
            razorpayPaymentId: razorpay_payment_id,
            source: "verify",
        });

        if (cancelled || order.status === "cancelled") {
            const isCouponIssue = /coupon/i.test(order.cancelReason || "");
            return res.status(409).json({
                message: isCouponIssue
                    ? "This coupon was no longer available before payment completed. Your order was cancelled and a full refund has been initiated."
                    : "Sorry, an item sold out while you were paying. Your order was cancelled and a full refund has been initiated.",
                orderId: order._id,
            });
        }
        if (["created", "failed"].includes(order.status)) {
            throw httpError(503, "Order confirmation in progress, please retry");
        }

        res.json({ message: "Payment verified successfully", orderId: order._id, invoiceNumber: order.invoiceNumber, status: order.status });
    } catch (error) {
        handleError(res, error, "Verify payment");
    }
};

// Where to send the shopper after a redirect-mode payment. Only our own storefront origins are
// accepted (never an arbitrary URL from the query string).
const safeReturnOrigin = (raw) => {
    const fallback = (process.env.CLIENT_URL || "").replace(/\/+$/, "");
    if (typeof raw !== "string" || !raw) return fallback;
    let origin;
    try {
        origin = new URL(raw).origin;
    } catch {
        return fallback;
    }
    const allowed = [process.env.CLIENT_URL, ...(process.env.CORS_ORIGINS || "").split(",")]
        .map((o) => (o || "").trim().replace(/\/+$/, ""))
        .filter(Boolean);
    if (allowed.includes(origin)) return origin;
    // Local development / phone testing through a tunnel
    if (process.env.NODE_ENV !== "production" && /^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?|https:\/\/[a-z0-9-]+\.ngrok(-free)?\.(app|dev))$/i.test(origin)) {
        return origin;
    }
    return fallback;
};

// POST /api/payment/razorpay/callback?return=<storefront origin>
// Redirect-mode Checkout (used on phones): instead of opening a pop-up for net banking/wallets
// — which iOS browsers such as Brave and Safari block — the whole page goes to the bank and
// Razorpay then POSTs the result here as a form. We verify it and send the shopper back.
export const razorpayCallback = async (req, res) => {
    const returnTo = safeReturnOrigin(req.query.return);
    const back = (path) => res.redirect(303, `${returnTo}${path}`);
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};

        // Payment failed or was cancelled at the bank.
        // Verify with Razorpay API when available so forged unauthenticated POSTs cannot cancel another shopper's active checkout.
        if (!razorpay_payment_id) {
            const reason = typeof req.body?.error?.description === "string" ? req.body.error.description.slice(0, 200) : "Payment was not completed";
            let failedOrderId = null;
            try {
                failedOrderId = JSON.parse(req.body?.error?.metadata || "{}").order_id || null;
            } catch { /* metadata is optional */ }
            if (failedOrderId) {
                const order = await Order.findOne({ razorpayOrderId: String(failedOrderId) }).select("_id status").lean();
                if (order?.status === "created") {
                    let confirmedFailed = false;
                    if (typeof razorpayInstance.orders?.fetchPayments === "function") {
                        try {
                            const payments = await razorpayInstance.orders.fetchPayments(String(failedOrderId));
                            const items = payments?.items || [];
                            const hasLivePayment = items.some((p) => ["created", "authorized", "captured"].includes(p.status));
                            const hasFailedPayment = items.some((p) => p.status === "failed");
                            confirmedFailed = !hasLivePayment && hasFailedPayment;
                        } catch {
                            confirmedFailed = false;
                        }
                    }
                    if (confirmedFailed) {
                        await failUnpaidOrder(order._id, `Payment failed: ${reason}`, "razorpay-callback");
                    }
                }
            }
            return back(`/cart?payment=failed&reason=${encodeURIComponent(reason)}`);
        }

        if (typeof razorpay_order_id !== "string" || typeof razorpay_payment_id !== "string" || !isHex(razorpay_signature)) {
            throw httpError(400, "Payment verification failed");
        }
        const expected = Buffer.from(
            crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update(`${razorpay_order_id}|${razorpay_payment_id}`).digest("hex"),
            "hex"
        );
        const given = Buffer.from(razorpay_signature, "hex");
        if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) throw httpError(400, "Payment verification failed");

        const { order, cancelled } = await markOrderPaid({ razorpayOrderId: razorpay_order_id, razorpayPaymentId: razorpay_payment_id, source: "callback" });
        if (cancelled || order.status === "cancelled") return back("/orders?payment=refunded");
        if (["created", "failed"].includes(order.status)) return back("/orders?payment=pending");
        return back(`/payment-success?orderId=${encodeURIComponent(String(order._id))}&invoice=${encodeURIComponent(order.invoiceNumber || "")}`);
    } catch (error) {
        console.error("Payment callback error:", error.message);
        // The webhook still confirms genuine payments; tell the shopper not to pay twice
        return back("/orders?payment=pending");
    }
};

// POST /api/payment/razorpay/cancel — customer (signed-in or guest with token) closed Checkout without paying
export const cancelPendingOrder = async (req, res) => {
    try {
        const { razorpayOrderId, guestToken } = req.body;
        if (typeof razorpayOrderId !== "string" || !razorpayOrderId) throw httpError(400, "Order id is required");
        if (req.user) {
            const order = await Order.findOne({ razorpayOrderId, userId: req.user.id }).select("_id status").lean();
            if (!order) throw httpError(404, "Order not found");
            if (order.status === "created") await failUnpaidOrder(order._id, "Checkout closed by customer", `user:${req.user.id}`);
            return res.json({ message: "Checkout cancelled" });
        }
        const order = await Order.findOne({ razorpayOrderId, isGuest: true }).select("_id status guestAccessHash").lean();
        if (!order || !verifyGuestToken(order, guestToken)) throw httpError(404, "Order not found");
        if (order.status === "created") await failUnpaidOrder(order._id, "Checkout closed by guest", "guest");
        res.json({ message: "Checkout cancelled" });
    } catch (error) {
        handleError(res, error, "Cancel pending order");
    }
};

// POST /api/payment/razorpay/webhook — server-to-server confirmation from Razorpay.
// Mounted with express.raw() so the signature is checked against the exact bytes sent.
export const razorpayWebhook = async (req, res) => {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) {
        console.error("Webhook received but RAZORPAY_WEBHOOK_SECRET is not set");
        return res.status(503).json({ message: "Webhook not configured" });
    }

    const signature = req.headers["x-razorpay-signature"];
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
    const expected = Buffer.from(crypto.createHmac("sha256", secret).update(raw).digest("hex"), "hex");
    const given = isHex(signature) ? Buffer.from(signature, "hex") : Buffer.alloc(0);
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
        return res.status(400).json({ message: "Invalid signature" });
    }

    let event;
    try {
        event = JSON.parse(raw.toString("utf8"));
    } catch {
        return res.status(400).json({ message: "Invalid payload" });
    }

    // Razorpay can deliver the same event more than once (x-razorpay-event-id is unique per event)
    const eventId = typeof req.headers["x-razorpay-event-id"] === "string" ? req.headers["x-razorpay-event-id"] : null;

    // Everything async stays inside this try: Express 4 ignores a rejected async handler, and an
    // unhandled rejection restarts the server in production.
    try {
        if (eventId && (await WebhookEvent.exists({ _id: eventId }))) return res.json({ received: true, duplicate: true });

        const payment = event?.payload?.payment?.entity;
        const refund = event?.payload?.refund?.entity;

        switch (event.event) {
            case "payment.captured":
            case "order.paid":
                if (payment?.order_id && payment?.id) {
                    try {
                        await markOrderPaid({ razorpayOrderId: payment.order_id, razorpayPaymentId: payment.id, source: "webhook" });
                    } catch (err) {
                        // Only acknowledge application-level 4xx rejections (unknown order, amount/order mismatch, non-captured).
                        // Razorpay SDK throws plain { statusCode, error } objects on 429/408/401 — those must 500 so Razorpay retries.
                        if (err instanceof HttpError && err.statusCode < 500) {
                            console.error(`Webhook ${event.event} for ${payment.order_id}: ${err.message}`);
                        } else {
                            throw err;
                        }
                    }
                }
                break;
            case "payment.failed":
                console.log(JSON.stringify({ ts: new Date().toISOString(), event: "payment.failed", razorpayOrderId: payment?.order_id, reason: payment?.error_description }));
                break;
            case "refund.processed":
            case "refund.failed":
                if (refund?.payment_id) {
                    const status = event.event === "refund.processed" ? "processed" : "failed";
                    const refundRupees = Number.isFinite(Number(refund.amount)) && Number(refund.amount) > 0
                        ? Math.round(Number(refund.amount)) / 100
                        : null;
                    // Events can arrive out of order or concurrently: never regress processed -> failed,
                    // never let a delayed failure for a superseded older refund overwrite an active retry,
                    // and never duplicate identical transitions.
                    const refundGuard = status === "failed"
                        ? {
                            "refund.status": { $nin: ["processed", "failed"] },
                            ...(refund.id ? {
                                $nor: [{
                                    "refund.razorpayRefundId": { $nin: [null, "", refund.id] },
                                    "statusHistory.note": { $regex: new RegExp(`\\b${escapeRegex(refund.id)}\\b`) },
                                }],
                            } : {}),
                        }
                        : { "refund.status": { $ne: "processed" } };
                    const updated = await Order.findOneAndUpdate(
                        { razorpayPaymentId: refund.payment_id, ...refundGuard },
                        {
                            $set: {
                                "refund.status": status,
                                "refund.razorpayRefundId": refund.id,
                                ...(refundRupees !== null ? { "refund.amount": refundRupees } : {}),
                                ...(status === "processed" ? { "refund.processedAt": new Date(), "refund.error": null } : { "refund.error": "Refund failed at gateway" }),
                            },
                            $push: { statusHistory: { status: `refund-${status}`, by: "webhook", note: refund.id } },
                        }
                    );
                    if (updated && status === "failed") await awaitOnServerless(notifyRefundFailed(updated, "Refund failed at gateway"));
                }
                break;
            default:
                break;
        }
        // Remember the event only now: if the server dies mid-way, Razorpay's retry must be processed.
        // The work above is safe to repeat.
        if (eventId) {
            await WebhookEvent.create({ _id: eventId, event: event.event }).catch((err) => {
                if (err?.code !== 11000) throw err;
            });
        }
        res.json({ received: true });
    } catch (error) {
        // 5xx makes Razorpay retry the delivery
        console.error("Webhook processing error:", error);
        res.status(500).json({ message: "Webhook processing failed" });
    }
};
