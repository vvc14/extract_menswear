import crypto from "crypto";
import Order from "../models/Order.js";
import Cart from "../models/Cart.js";
import Coupon from "../models/Coupon.js";
import Counter from "../models/Counter.js";
import StockAlert from "../models/StockAlert.js";
import Product from "../models/Product.js";
import razorpayInstance from "../config/razorpay.js";
import { reserveItems, releaseItems, releaseLine, availableStock } from "../utils/inventory.js";
import { sendEmail, isEmailConfigured } from "../utils/emailTransporter.js";
import { buildOrderConfirmationHtml, buildOrderConfirmationText, buildStatusEmailHtml, buildStatusEmailText } from "../utils/emailTemplates.js";
import { generateInvoicePDFBuffer } from "../utils/pdfGenerator.js";
import { getStoreProfile } from "../utils/storeProfile.js";
import { httpError, escapeHtml } from "../utils/httpError.js";

// How long a created (unpaid) order holds its stock and coupon
export const RESERVATION_MINUTES = 30;
export const RETURN_WINDOW_DAYS = 7;

export const toPaise = (rupees) => Math.round(Number(rupees) * 100);
export const orderChargeRupees = (order) => (order.totalAmount || 0) + (order.shipping || 0) + (order.codFee || 0);

// HMAC-SHA256 hash for guest order tokens (raw token is never stored in MongoDB)
export const generateGuestToken = () => crypto.randomBytes(32).toString("hex");
export const hashGuestToken = (token) =>
    crypto.createHmac("sha256", process.env.JWT_SECRET).update(String(token || "")).digest("hex");
export const verifyGuestToken = (order, token) => {
    if (!order?.guestAccessHash || typeof token !== "string" || token.length < 32) return false;
    const expected = Buffer.from(order.guestAccessHash, "utf8");
    const given = Buffer.from(hashGuestToken(token), "utf8");
    return expected.length === given.length && crypto.timingSafeEqual(expected, given);
};

export const adminNotifyEmail = () =>
    process.env.ADMIN_NOTIFY_EMAIL || process.env.EMAIL_REPLY_TO || process.env.EMAIL_FROM || process.env.EMAIL_USER || null;

const log = (event, data) => console.log(JSON.stringify({ ts: new Date().toISOString(), event, ...data }));

// ─── Invoice numbers: atomic, sequential, unique ───
export const nextInvoiceNumber = async () => {
    const counter = await Counter.findOneAndUpdate(
        { _id: "invoice" },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: "after" }
    );
    return `EXT-${new Date().getFullYear()}-${String(counter.seq).padStart(6, "0")}`;
};

// ─── Coupons ───
// Rupees off a subtotal, whole and never more than the subtotal
export const discountFor = (coupon, subtotal) => {
    const raw = coupon.discountType === "percentage"
        ? (subtotal * Math.min(100, Math.max(0, coupon.discountValue))) / 100
        : Math.max(0, coupon.discountValue);
    return Math.min(Math.round(raw), Math.floor(Math.max(0, subtotal)));
};

const LOCK_STALE_MS = 30 * 1000;
const noActivePaymentLock = () => ({
    $or: [
        { paymentLockAt: { $exists: false } },
        { paymentLockAt: null },
        { paymentLockAt: { $lt: new Date(Date.now() - LOCK_STALE_MS) } },
    ],
});

// On Cloud Run (K_SERVICE) with request-based CPU, await fire-and-forget emails briefly
// before sending the HTTP response so CPU throttling does not drop notifications mid-send.
export const awaitOnServerless = async (promise, ms = 3500) => {
    if (!process.env.K_SERVICE || !promise) return;
    let timer;
    try {
        await Promise.race([
            Promise.resolve(promise).catch(() => {}),
            new Promise((resolve) => {
                timer = setTimeout(resolve, ms);
                timer.unref?.();
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
};

// Atomically claim one use of a coupon for this user. Returns the coupon or null.
export const reserveCouponUse = async (coupon, userId) => {
    const now = new Date();
    const filter = {
        _id: coupon._id,
        isActive: true,
        $and: [
            { $or: [{ expiryDate: null }, { expiryDate: { $exists: false } }, { expiryDate: { $gt: now } }] },
            { $or: [{ usageLimit: null }, { usageLimit: { $exists: false } }, { usageLimit: { $lte: 0 } }, { $expr: { $lt: ["$usedCount", "$usageLimit"] } }] },
        ],
    };
    const update = { $inc: { usedCount: 1 } };
    if (coupon.oncePerUser) {
        if (!userId) return null;
        filter.usedBy = { $ne: userId };
        update.$addToSet = { usedBy: userId };
    }
    return Coupon.findOneAndUpdate(filter, update, { returnDocument: "after" });
};

// Give back the coupon use held by an order (idempotent & status-guarded so a paid order never loses its coupon)
export const releaseCouponForOrder = async (orderId) => {
    const order = await Order.findOneAndUpdate(
        { _id: orderId, couponReserved: true, status: { $in: ["failed", "cancelled"] }, ...noActivePaymentLock() },
        { $set: { couponReserved: false } },
        { returnDocument: "after" }
    ).lean();
    if (!order || !order.couponCode) return;
    const coupon = await Coupon.findOne({ code: order.couponCode }).select("_id").lean();
    if (!coupon) return;
    const update = { $inc: { usedCount: -1 } };
    if (order.userId) update.$pull = { usedBy: order.userId };
    await Coupon.updateOne({ _id: coupon._id, usedCount: { $gt: 0 } }, update);
};

// ─── Stock ───
// Tell anyone waiting that these sizes are available again. Never fails the release itself.
const alertRestocked = async (lines) => {
    if (!isEmailConfigured()) return;
    try {
        const tasks = [];
        for (const line of lines) {
            const product = await Product.findById(line.productId).select("name").lean();
            if (product) tasks.push(notifyRestockAlerts(product, line.size ? [line.size] : []));
        }
        if (tasks.length) await awaitOnServerless(Promise.all(tasks));
    } catch (err) {
        console.error("Restock alert lookup error:", err.message);
    }
};

// Return an order's items to inventory (idempotent & status-guarded so a paid order never releases sold stock)
export const releaseOrderStock = async (orderId) => {
    const order = await Order.findOneAndUpdate(
        { _id: orderId, stockReserved: true, status: { $in: ["failed", "cancelled", "returned"] }, ...noActivePaymentLock() },
        { $set: { stockReserved: false } },
        { returnDocument: "after" }
    ).lean();
    if (!order) return false;
    await releaseItems(order.items.map((i) => ({ productId: i.productId, size: i.size, quantity: i.quantity })));
    log("stock.released", { orderId: String(orderId) });
    await alertRestocked(order.items);
    return true;
};

// Release replacement stock held by a pending exchange request
export const releaseExchangeReservations = async (order) => {
    for (const ex of order.exchangeItems || []) {
        if (!ex.reserved) continue;
        const res = await Order.updateOne(
            { _id: order._id, exchangeItems: { $elemMatch: { _id: ex._id, reserved: true } } },
            { $set: { "exchangeItems.$.reserved": false } }
        );
        if (res.modifiedCount === 1) {
            await releaseLine(ex.productId, ex.toSize, ex.quantity);
            await alertRestocked([{ productId: ex.productId, size: ex.toSize }]);
        }
    }
};

// ─── Refunds (Razorpay) ───
// Issues a full refund of the amount charged. Safe to call repeatedly: only one refund
// can be pending/processed per order, and a failed one can be retried.
const STUCK_REFUND_MS = 10 * 60 * 1000;

// "pending" with no gateway id for 10+ minutes: the process died after claiming the refund and
// before Razorpay was called (or before we saved its answer). It is safe to try again.
export const refundIsStuck = (refund) =>
    refund?.status === "pending" && !refund.razorpayRefundId && Date.now() - new Date(refund.requestedAt).getTime() > STUCK_REFUND_MS;

export const issueRefund = async (orderId, reason, actor = "system") => {
    const current = await Order.findById(orderId);
    if (!current) throw httpError(404, "Order not found");
    if (current.paymentMethod === "cod" || !current.razorpayPaymentId) return { skipped: "no-payment" };

    const amount = orderChargeRupees(current);
    const claimed = await Order.findOneAndUpdate(
        {
            _id: orderId,
            razorpayPaymentId: { $exists: true, $ne: null },
            $or: [
                { "refund.status": { $exists: false } },
                { "refund.status": null },
                { "refund.status": "failed" },
                { "refund.status": "pending", "refund.razorpayRefundId": { $in: [null, ""] }, "refund.requestedAt": { $lt: new Date(Date.now() - STUCK_REFUND_MS) } },
            ],
        },
        { $set: { refund: { status: "pending", amount, reason, requestedAt: new Date() } } },
        { returnDocument: "after" }
    );
    if (!claimed) return { skipped: "already-refunded", refund: current.refund };

    // A previous attempt may have timed out after Razorpay actually created the refund:
    // reconcile with the gateway before creating another one.
    if (current.refund?.status === "failed" || refundIsStuck(current.refund)) {
        try {
            const existing = await razorpayInstance.payments.fetchMultipleRefund(claimed.razorpayPaymentId, { count: 10 });
            const found = (existing?.items || []).find((r) => r.status !== "failed");
            if (found) {
                const status = found.status === "processed" ? "processed" : "pending";
                await Order.updateOne(
                    { _id: orderId, ...(status !== "processed" ? { "refund.status": { $ne: "processed" } } : {}) },
                    {
                        $set: {
                            "refund.razorpayRefundId": found.id,
                            "refund.status": status,
                            "refund.error": null,
                            ...(status === "processed" ? { "refund.processedAt": new Date() } : {}),
                        },
                        $push: { statusHistory: { status: `refund-${status}`, by: actor, note: `Found existing refund ${found.id}` } },
                    }
                );
                return { refundId: found.id, status, amount };
            }
        } catch (err) {
            console.error(`Could not check existing refunds for order ${orderId}:`, err?.error?.description || err.message);
        }
    }

    try {
        const refund = await razorpayInstance.payments.refund(claimed.razorpayPaymentId, {
            amount: toPaise(amount),
            speed: "normal",
            // Unique per order: Razorpay uses the receipt to recognise repeated refund requests
            receipt: `rf_${claimed._id}`,
            notes: { orderId: String(claimed._id), invoice: claimed.invoiceNumber || "", reason: String(reason || "").slice(0, 200) },
        });
        const status = refund.status === "processed" ? "processed" : "pending";
        await Order.updateOne(
            { _id: orderId, ...(status !== "processed" ? { "refund.status": { $ne: "processed" } } : {}) },
            {
                $set: {
                    "refund.razorpayRefundId": refund.id,
                    "refund.status": status,
                    "refund.error": null,
                    ...(status === "processed" ? { "refund.processedAt": new Date() } : {}),
                },
                $push: { statusHistory: { status: `refund-${status}`, by: actor, note: `Refund ${refund.id} for ₹${amount}` } },
            }
        );
        log("refund.created", { orderId: String(orderId), refundId: refund.id, amount, status, actor });
        return { refundId: refund.id, status, amount };
    } catch (err) {
        const message = err?.error?.description || err?.message || "Refund failed";
        await Order.updateOne(
            { _id: orderId, "refund.status": { $ne: "processed" } },
            {
                $set: { "refund.status": "failed", "refund.error": message },
                $push: { statusHistory: { status: "refund-failed", by: actor, note: message } },
            }
        );
        console.error(`Refund failed for order ${orderId}:`, message);
        await awaitOnServerless(notifyRefundFailed(claimed, message));
        return { failed: true, error: message };
    }
};

// ─── Notifications (never throw) ───
export const safeSend = (options, label) => {
    if (!isEmailConfigured() || !options.to) return null;
    return sendEmail(options).catch((err) => console.error(`${label} email error:`, err.message));
};

export const sendOrderConfirmation = (order) => {
    if (!order.userEmail || !isEmailConfigured()) return null;
    return (async () => {
        try {
            const storeProfile = await getStoreProfile();
            const pdfBuffer = await generateInvoicePDFBuffer(order, storeProfile);
            await sendEmail({
                to: order.userEmail,
                subject: `Order Confirmed — ${order.invoiceNumber}`,
                html: buildOrderConfirmationHtml(order, storeProfile),
                text: buildOrderConfirmationText(order, storeProfile),
                attachments: [{ filename: `Invoice_${order.invoiceNumber}.pdf`, content: pdfBuffer, contentType: "application/pdf" }],
            });
        } catch (err) {
            console.error("Order confirmation email error:", err.message);
        }
    })();
};

export const notifyCustomer = (order, status, extra = {}) => {
    if (!order.userEmail || !isEmailConfigured()) return;
    const name = order.userName || "Customer";
    const inv = order.invoiceNumber || "";
    const refundLine = extra.refundAmount
        ? `A refund of ₹${Number(extra.refundAmount).toLocaleString("en-IN")} has been initiated to your original payment method. It usually reaches you within 5-7 business days.`
        : null;
    const siteBase = (process.env.CLIENT_URL || "https://www.extractmenswear.com").trim().replace(/\/+$/, "");
    const firstItemId = order.items?.[0]?.productId ? String(order.items[0].productId) : "";

    const templates = {
        shipped: [`Shipping Update for Order ${inv}`, "Order Shipped!", [
            `Hi ${name}, great news! Your order (${inv}) has been shipped and is on its way to you.`,
            `Carrier: ${order.carrierName || "Standard Shipping"}\nTracking Number: ${order.trackingNumber || "N/A"}`,
            "Estimated delivery: 2-5 business days depending on your PIN code.",
        ], {}],
        delivered: [`Delivery Confirmation: Order ${inv}`, "Order Delivered!", [
            `Hi ${name}, your order (${inv}) has been marked as delivered. We hope you love your new menswear.`,
            order.isGuest ? null : "How did it fit? Share a quick fit rating and review to help other shoppers pick their size.",
            order.isGuest
                ? `If you have any issues, reply to this email with your invoice number within ${RETURN_WINDOW_DAYS} days to request a return.`
                : `If you have any issues, you can request a return within ${RETURN_WINDOW_DAYS} days from your Orders page.`,
        ], firstItemId && !order.isGuest ? { ctaUrl: `${siteBase}/product/${firstItemId}#reviews-section`, ctaLabel: "Rate fit & leave a review" } : {}],
        "return-approved": [`Return Update: Order ${inv}`, "Return Approved", [
            `Hi ${name}, your return request for order ${inv} has been approved.`,
            "Our courier partner will arrange a pickup from your door, usually within 3 to 5 working days. Once the items reach us and are checked, your refund will be started.",
        ], {}],
        "return-closed": [`Return Update: Order ${inv}`, "Return Request Closed", [
            `Hi ${name}, your return request for order ${inv} has been closed as the items were not returned. Please contact us if you still need help.`,
        ], {}],
        "return-received": [`Return Update: Order ${inv}`, "Return Received", [
            order.paymentMethod === "cod"
                ? `Hi ${name}, the items from order ${inv} have reached us. You paid in cash, so please reply to this email with your UPI ID and we will send your refund there.`
                : `Hi ${name}, the items from order ${inv} have reached us. Your refund will be started shortly.`,
        ], {}],
        "cod-refund": [`Refund Sent: Order ${inv}`, "Refund Sent", [
            `Hi ${name}, we have sent your refund of ₹${Number(extra.refundAmount || 0).toLocaleString("en-IN")} for order ${inv}.`,
            `Payment reference: ${extra.reference}`,
        ], {}],
        returned: [`Return Update: Order ${inv}`, "Order Returned", [
            `Hi ${name}, order ${inv} came back to us undelivered.`,
            refundLine,
        ], {}],
        refund: [`Refund Update: Order ${inv}`, "Refund Initiated", [
            `Hi ${name}, here is an update on order ${inv}.`,
            refundLine,
        ], {}],
        "return-rejected": [`Return Update: Order ${inv}`, "Return Request Declined", [
            `Hi ${name}, we were unable to approve the return request for order ${inv}. Please contact us if you have questions.`,
        ], {}],
        exchanged: [`Exchange Update: Order ${inv}`, "Exchange Approved", [
            `Hi ${name}, your exchange request for order ${inv} has been approved.`,
            "We will arrange the replacement and notify you once it ships.",
        ], {}],
        "exchange-rejected": [`Exchange Update: Order ${inv}`, "Exchange Request Declined", [
            `Hi ${name}, we were unable to approve the exchange request for order ${inv}. Please contact us if you have questions.`,
        ], {}],
        cancelled: [`Order Cancelled: ${inv}`, "Order Cancelled", [
            `Hi ${name}, your order (${inv}) has been cancelled.`,
            order.cancelReason ? `Reason: ${order.cancelReason}` : null,
            refundLine,
        ], {}],
    };
    const tpl = templates[status];
    if (!tpl) return null;
    const [subject, title, paragraphs, tplExtra] = tpl;
    return (async () => {
        try {
            const storeProfile = await getStoreProfile();
            await sendEmail({
                to: order.userEmail,
                subject,
                html: buildStatusEmailHtml(order, title, paragraphs, storeProfile, tplExtra),
                text: buildStatusEmailText(order, title, paragraphs, storeProfile, tplExtra),
            });
        } catch (err) {
            console.error(`Status (${status}) email error:`, err.message);
        }
    })();
};

// Fire-and-forget back-in-stock notifications when admin restocks a product or specific sizes
const MAX_ALERT_ATTEMPTS = 5; // so an address that always fails is not retried for ever
const ALERT_RETRY_MS = 60 * 60 * 1000; // apart, so a short email outage doesn't use up every try
const ALERT_CLAIM_MS = 60 * 1000; // short lease while SMTP send is in flight so a mid-send crash never loses subscribers

// Send alerts that are still waiting although their piece is in stock (a failed or interrupted send)
let restockRetryInFlight = null;
export const retryRestockAlerts = async () => {
    if (!isEmailConfigured()) return;
    if (restockRetryInFlight) return restockRetryInFlight;
    const run = (async () => {
        const now = new Date();
        const ids = await StockAlert.distinct("productId", {
            notified: false,
            attempts: { $not: { $gte: MAX_ALERT_ATTEMPTS } },
            lastFailedAt: { $not: { $gte: new Date(now - ALERT_RETRY_MS) } },
            $or: [{ claimedUntil: null }, { claimedUntil: { $exists: false } }, { claimedUntil: { $lt: now } }],
        });
        for (const product of await Product.find({ _id: { $in: ids }, stock: { $gt: 0 } }).select("name sizes sizeStock stock").lean()) {
            await notifyRestockAlerts(product, (product.sizes || []).filter((size) => availableStock(product, size) > 0));
        }
    })().finally(() => {
        if (restockRetryInFlight === run) restockRetryInFlight = null;
    });
    restockRetryInFlight = run;
    return run;
};

export const notifyRestockAlerts = (product, restockedSizes = []) => {
    if (!product?._id || !isEmailConfigured()) return null;
    return (async () => {
        try {
            const sizeFilter = restockedSizes.length > 0 ? ["", ...restockedSizes] : [""];
            const siteBase = (process.env.CLIENT_URL || "https://www.extractmenswear.com").trim().replace(/\/+$/, "");
            const productUrl = `${siteBase}/product/${product._id}`;
            // 100 at a time until nobody is left: each row is leased while sending and only marked notified on success
            let waiting;
            let after = null; // move past failed sends instead of taking them again
            do {
                const now = new Date();
                waiting = await StockAlert.find({
                    productId: product._id,
                    notified: false,
                    attempts: { $not: { $gte: MAX_ALERT_ATTEMPTS } },
                    lastFailedAt: { $not: { $gte: new Date(now - ALERT_RETRY_MS) } },
                    size: { $in: sizeFilter },
                    $or: [{ claimedUntil: null }, { claimedUntil: { $exists: false } }, { claimedUntil: { $lt: now } }],
                    ...(after ? { _id: { $gt: after } } : {}),
                })
                    .sort({ _id: 1 }).limit(100).lean();
                after = waiting.at(-1)?._id;
                for (const alert of waiting) {
                    const claimNow = new Date();
                    const claimUntil = new Date(claimNow.getTime() + ALERT_CLAIM_MS);
                    const claimed = await StockAlert.updateOne(
                        {
                            _id: alert._id,
                            notified: false,
                            $or: [{ claimedUntil: null }, { claimedUntil: { $exists: false } }, { claimedUntil: { $lt: claimNow } }],
                        },
                        { $set: { claimedUntil: claimUntil } }
                    );
                    if (claimed.modifiedCount !== 1) continue;
                    const sizeText = alert.size ? ` (Size ${alert.size})` : "";
                    const safeSubject = `Back in stock: ${String(product.name || "").replace(/[\r\n]+/g, " ")}${sizeText.replace(/[\r\n]+/g, " ")}`;
                    try {
                        await sendEmail({
                            to: alert.email,
                            subject: safeSubject,
                            html: `<div style="font-family:Helvetica,Arial,sans-serif;color:#1c1a17;max-width:540px;margin:0 auto;padding:24px;border:1px solid #e6e1d7"><p style="font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#787268;margin:0 0 8px">Back on the rack</p><h2 style="font-family:Georgia,serif;font-weight:400;margin:0 0 12px">${escapeHtml(product.name)}${escapeHtml(sizeText)} is back in stock</h2><p style="font-size:14px;line-height:1.6;color:#4d4943;margin:0 0 20px">You asked us to let you know when this piece returned. Grab it before it sells out again.</p><a href="${escapeHtml(productUrl)}" style="display:inline-block;background:#1c1a17;color:#f7f5f0;text-decoration:none;padding:12px 24px;font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase">View piece</a></div>`,
                            text: `${product.name}${sizeText} is back in stock at EXTRACT Premium Wear.\n\nShop now: ${productUrl}`,
                        });
                        await StockAlert.updateOne({ _id: alert._id }, { $set: { notified: true }, $unset: { claimedUntil: 1 } });
                    } catch (err) {
                        console.error("Restock alert email error:", err.message);
                        await StockAlert.updateOne({ _id: alert._id }, { $set: { lastFailedAt: new Date() }, $unset: { claimedUntil: 1 }, $inc: { attempts: 1 } });
                    }
                }
            } while (waiting.length === 100);
        } catch (err) {
            console.error("Restock alert batch error:", err.message);
        }
    })();
};

export const notifyAdmin = (subject, text, replyTo) => {
    const to = adminNotifyEmail();
    if (!to) return null;
    return safeSend({ to, subject, text, replyTo }, "Admin notification");
};

const notifyNewOrder = (order) => {
    const isCod = order.paymentMethod === "cod";
    const total = `Rs.${orderChargeRupees(order)}`;
    const a = order.shippingAddress || {};
    return notifyAdmin(
        `New ${isCod ? "COD order" : "order"} — ${order.invoiceNumber} — ${total}`,
        [
            isCod ? `Cash on delivery: collect ${total}` : `Paid online: ${total}`,
            `Invoice: ${order.invoiceNumber}`,
            "",
            ...order.items.map((i) => `- ${i.name}${i.size ? ` (Size ${i.size})` : ""} x${i.quantity}`),
            "",
            `Customer: ${order.userName || a.name || "-"}${order.isGuest ? " (guest)" : ""}, ${order.userEmail || "-"}`,
            `Deliver to: ${[a.name, a.street, a.city, a.state, a.pincode].filter(Boolean).join(", ")}`,
            `Phone: ${a.phone || "-"}`,
            "",
            "Open Orders in the admin panel to ship it.",
        ].join("\n"),
        order.userEmail
    );
};

export const notifyRefundFailed = (order, reason) =>
    notifyAdmin(
        `Refund failed — ${order.invoiceNumber || order.razorpayOrderId}`,
        `The customer has not been refunded.\n\nInvoice: ${order.invoiceNumber || "-"}\nCustomer: ${order.userName} (${order.userEmail})\nAmount: Rs.${orderChargeRupees(order)}\nReason: ${reason}\n\nOpen the order in the admin panel and use "Retry refund".`
    );

// ─── Payment confirmation (shared by /verify and the webhook) ───
// Confirms with Razorpay that the payment belongs to this order and covers the full amount,
// captures it if only authorized, then marks the order paid exactly once.
const confirmPaymentWithGateway = async (order, razorpayPaymentId) => {
    const payment = await razorpayInstance.payments.fetch(razorpayPaymentId);
    const expected = toPaise(orderChargeRupees(order));
    if (payment.order_id !== order.razorpayOrderId) throw httpError(400, "Payment does not belong to this order");
    if (Number(payment.amount) !== expected || payment.currency !== "INR") throw httpError(400, "Payment amount mismatch");
    if (payment.status === "authorized") {
        try {
            await razorpayInstance.payments.capture(razorpayPaymentId, expected, "INR");
        } catch (err) {
            // A concurrent confirmation (verify vs webhook) may have captured it first
            const again = await razorpayInstance.payments.fetch(razorpayPaymentId);
            if (again.status !== "captured") throw err;
        }
    } else if (payment.status !== "captured") {
        throw httpError(400, `Payment is ${payment.status}`);
    }
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const markOrderPaid = async ({ razorpayOrderId, razorpayPaymentId, source }, attempt = 1) => {
    const order = await Order.findOne({ razorpayOrderId });
    if (!order) throw httpError(404, "Order not found");

    // Idempotent: anything past created/failed has already been processed
    if (!["created", "failed"].includes(order.status)) {
        // A paid order the first attempt never finished (the database failed mid-way): finish it now
        if (order.status === "paid" && !order.invoiceNumber) return { order: await finishPaidOrder(order, razorpayOrderId, razorpayPaymentId, source), alreadyProcessed: true };
        return { order, alreadyProcessed: true };
    }

    await confirmPaymentWithGateway(order, razorpayPaymentId);

    // Serialize payment finalization per order so concurrent verify + webhook on a failed/expired
    // order cannot race on stock re-reservation and trigger a false out-of-stock cancellation.
    const lockTime = new Date();
    const staleLock = new Date(lockTime.getTime() - LOCK_STALE_MS);
    const locked = await Order.findOneAndUpdate(
        {
            _id: order._id,
            status: { $in: ["created", "failed"] },
            $or: [{ paymentLockAt: { $exists: false } }, { paymentLockAt: null }, { paymentLockAt: { $lt: staleLock } }],
        },
        { $set: { paymentLockAt: lockTime } },
        { returnDocument: "after" }
    );

    if (!locked) {
        for (let i = 0; i < 12; i++) {
            const latest = await Order.findById(order._id);
            if (!latest) throw httpError(404, "Order not found");
            if (!["created", "failed"].includes(latest.status)) {
                if (latest.status === "paid" && !latest.invoiceNumber) {
                    return { order: await finishPaidOrder(latest, razorpayOrderId, razorpayPaymentId, source), alreadyProcessed: true };
                }
                return { order: latest, alreadyProcessed: true };
            }
            if (!latest.paymentLockAt || latest.paymentLockAt < new Date(Date.now() - LOCK_STALE_MS)) break;
            await sleep(150);
        }
        if (attempt < 3) return markOrderPaid({ razorpayOrderId, razorpayPaymentId, source }, attempt + 1);
        throw httpError(503, "Order confirmation in progress, please retry");
    }

    let reservedNow = false;
    let couponReservedNow = false;
    let reservedCouponId = null;
    let reservedCouponOncePerUser = false;
    let lockReleased = false;
    try {
        // An expired/failed order no longer holds stock: take it again now
        if (locked.stockReserved !== true) {
            const reservation = await reserveItems(locked.items.map((i) => ({ productId: i.productId, size: i.size, quantity: i.quantity })));
            if (!reservation.ok) {
                // Paid but the stock is gone: record the payment, cancel and refund in full
                const cancelled = await Order.findOneAndUpdate(
                    { _id: locked._id, status: { $in: ["created", "failed"] }, paymentLockAt: lockTime },
                    {
                        $set: {
                            status: "cancelled",
                            razorpayPaymentId,
                            paidAt: new Date(),
                            cancelledAt: new Date(),
                            cancelReason: "Item went out of stock before payment completed",
                            stockReserved: false,
                        },
                        $unset: { paymentLockAt: 1 },
                        $push: { statusHistory: { status: "cancelled", by: source, note: "Out of stock at payment confirmation" } },
                    },
                    { returnDocument: "after" }
                );
                if (!cancelled) {
                    await Order.updateOne({ _id: locked._id, paymentLockAt: lockTime }, { $unset: { paymentLockAt: 1 } }).catch(() => {});
                    lockReleased = true;
                    const latest = await Order.findById(locked._id);
                    if (latest && !["created", "failed"].includes(latest.status)) {
                        if (latest.status === "paid" && !latest.invoiceNumber) {
                            return { order: await finishPaidOrder(latest, razorpayOrderId, razorpayPaymentId, source), alreadyProcessed: true };
                        }
                        return { order: latest, alreadyProcessed: true };
                    }
                    if (latest && ["created", "failed"].includes(latest.status) && attempt < 3) {
                        return markOrderPaid({ razorpayOrderId, razorpayPaymentId, source }, attempt + 1);
                    }
                    throw httpError(503, "Order state changed during confirmation, please retry");
                }
                lockReleased = true;
                await releaseCouponForOrder(locked._id);
                const refund = await issueRefund(locked._id, "Out of stock at payment confirmation", source);
                const fresh = await Order.findById(locked._id);
                await awaitOnServerless(notifyCustomer(fresh, "cancelled", { refundAmount: refund.amount }));
                log("order.paid_out_of_stock", { orderId: String(locked._id), source });
                return { order: fresh, alreadyProcessed: false, cancelled: true };
            }
            reservedNow = true;
        }

        // An expired/failed order with a coupon also released its coupon claim: re-validate and atomically
        // re-reserve it before marking paid so superseded/cancelled orders can never bypass usageLimit or oncePerUser.
        if (locked.couponCode && locked.couponReserved !== true) {
            const coupon = await Coupon.findOne({ code: locked.couponCode }).lean();
            const claimed = coupon ? await reserveCouponUse(coupon, locked.userId) : null;
            if (!claimed) {
                if (reservedNow) {
                    await releaseItems(locked.items.map((i) => ({ productId: i.productId, size: i.size, quantity: i.quantity })));
                    reservedNow = false;
                }
                const cancelled = await Order.findOneAndUpdate(
                    { _id: locked._id, status: { $in: ["created", "failed"] }, paymentLockAt: lockTime },
                    {
                        $set: {
                            status: "cancelled",
                            razorpayPaymentId,
                            paidAt: new Date(),
                            cancelledAt: new Date(),
                            cancelReason: "Coupon was no longer available before payment completed",
                            couponReserved: false,
                        },
                        $unset: { paymentLockAt: 1 },
                        $push: { statusHistory: { status: "cancelled", by: source, note: "Coupon unavailable at payment confirmation" } },
                    },
                    { returnDocument: "after" }
                );
                if (!cancelled) {
                    await Order.updateOne({ _id: locked._id, paymentLockAt: lockTime }, { $unset: { paymentLockAt: 1 } }).catch(() => {});
                    lockReleased = true;
                    const latest = await Order.findById(locked._id);
                    if (latest && !["created", "failed"].includes(latest.status)) {
                        if (latest.status === "paid" && !latest.invoiceNumber) {
                            return { order: await finishPaidOrder(latest, razorpayOrderId, razorpayPaymentId, source), alreadyProcessed: true };
                        }
                        return { order: latest, alreadyProcessed: true };
                    }
                    if (latest && ["created", "failed"].includes(latest.status) && attempt < 3) {
                        return markOrderPaid({ razorpayOrderId, razorpayPaymentId, source }, attempt + 1);
                    }
                    throw httpError(503, "Order state changed during confirmation, please retry");
                }
                lockReleased = true;
                await releaseOrderStock(locked._id);
                const refund = await issueRefund(locked._id, "Coupon unavailable at payment confirmation", source);
                const fresh = await Order.findById(locked._id);
                await awaitOnServerless(notifyCustomer(fresh, "cancelled", { refundAmount: refund.amount }));
                log("order.paid_coupon_unavailable", { orderId: String(locked._id), couponCode: locked.couponCode, source });
                return { order: fresh, alreadyProcessed: false, cancelled: true };
            }
            couponReservedNow = true;
            reservedCouponId = claimed._id;
            reservedCouponOncePerUser = Boolean(claimed.oncePerUser);
        }

        const paidFilter = {
            _id: locked._id,
            status: locked.status,
            paymentLockAt: lockTime,
            stockReserved: reservedNow ? { $ne: true } : true,
            ...(locked.couponCode ? { couponReserved: couponReservedNow ? { $ne: true } : true } : {}),
        };
        const paid = await Order.findOneAndUpdate(
            paidFilter,
            {
                $set: {
                    status: "paid",
                    razorpayPaymentId,
                    paidAt: new Date(),
                    stockReserved: true,
                    ...(couponReservedNow ? { couponReserved: true } : {}),
                },
                $unset: { reservedUntil: 1, paymentLockAt: 1 },
                $push: { statusHistory: { status: "paid", by: source } },
            },
            { returnDocument: "after" }
        );

        if (!paid) {
            // The status or reservation state changed under us: undo our reservations, release lock, then inspect.
            if (reservedNow) {
                await releaseItems(locked.items.map((i) => ({ productId: i.productId, size: i.size, quantity: i.quantity })));
                reservedNow = false;
            }
            if (couponReservedNow && reservedCouponId) {
                const undo = { $inc: { usedCount: -1 } };
                if (reservedCouponOncePerUser && locked.userId) undo.$pull = { usedBy: locked.userId };
                await Coupon.updateOne({ _id: reservedCouponId, usedCount: { $gt: 0 } }, undo).catch(() => {});
                couponReservedNow = false;
            }
            await Order.updateOne({ _id: locked._id, paymentLockAt: lockTime }, { $unset: { paymentLockAt: 1 } }).catch(() => {});
            lockReleased = true;
            const latest = await Order.findById(locked._id);
            if (latest && !["created", "failed"].includes(latest.status)) {
                if (latest.status === "paid" && !latest.invoiceNumber) {
                    return { order: await finishPaidOrder(latest, razorpayOrderId, razorpayPaymentId, source), alreadyProcessed: true };
                }
                return { order: latest, alreadyProcessed: true };
            }
            // The expiry job or a closed checkout failed the order at the same moment it was paid:
            // the money is captured, so process it again as a late payment (re-reserves stock & coupon).
            if (latest && ["created", "failed"].includes(latest.status) && attempt < 3) {
                return markOrderPaid({ razorpayOrderId, razorpayPaymentId, source }, attempt + 1);
            }
            throw httpError(503, "Order state changed during confirmation, please retry");
        }

        reservedNow = false;
        couponReservedNow = false;
        lockReleased = true;
        return { order: await finishPaidOrder(paid, razorpayOrderId, razorpayPaymentId, source), alreadyProcessed: false };
    } finally {
        if (reservedNow) {
            await releaseItems(locked.items.map((i) => ({ productId: i.productId, size: i.size, quantity: i.quantity }))).catch(() => {});
        }
        if (couponReservedNow && reservedCouponId) {
            const undo = { $inc: { usedCount: -1 } };
            if (reservedCouponOncePerUser && locked.userId) undo.$pull = { usedBy: locked.userId };
            await Coupon.updateOne({ _id: reservedCouponId, usedCount: { $gt: 0 } }, undo).catch(() => {});
        }
        if (!lockReleased) {
            await Order.updateOne({ _id: locked._id, paymentLockAt: lockTime }, { $unset: { paymentLockAt: 1 } }).catch(() => {});
        }
    }
};

// Everything that follows "paid": coupon use, invoice number, cart, confirmation email.
// Safe to run again: markOrderPaid calls it for a paid order that never got its invoice number.
export const finishPaidOrder = async (paid, razorpayOrderId, razorpayPaymentId, source) => {
    // Atomically claim coupon booking before incrementing usedCount so parallel verify + webhook never double-count
    if (paid.couponCode && !paid.couponReserved) {
        const claimedCoupon = await Order.updateOne(
            { _id: paid._id, couponReserved: { $ne: true } },
            { $set: { couponReserved: true } }
        );
        if (claimedCoupon.modifiedCount === 1) {
            const coupon = await Coupon.findOne({ code: paid.couponCode }).select("_id oncePerUser").lean();
            if (coupon) {
                const update = { $inc: { usedCount: 1 } };
                if (coupon.oncePerUser && paid.userId) update.$addToSet = { usedBy: paid.userId };
                await Coupon.updateOne({ _id: coupon._id }, update);
            }
        }
    }

    // Claim invoiceLockAt BEFORE consuming a sequence number from Counter, so concurrent verify + webhook
    // calls never burn sequential GST invoice numbers and never expose placeholder values in invoiceNumber.
    // Guard status so an order cancelled right before invoicing never burns a sequence number or sends "Order Confirmed".
    const lockTime = new Date();
    const staleLock = new Date(lockTime.getTime() - LOCK_STALE_MS);
    const claimedInvoice = await Order.findOneAndUpdate(
        {
            _id: paid._id,
            status: { $nin: ["created", "failed", "cancelled"] },
            $and: [
                { $or: [{ invoiceNumber: { $exists: false } }, { invoiceNumber: null }] },
                { $or: [{ invoiceLockAt: { $exists: false } }, { invoiceLockAt: null }, { invoiceLockAt: { $lt: staleLock } }] },
            ],
        },
        { $set: { invoiceLockAt: lockTime } },
        { returnDocument: "after" }
    );
    if (!claimedInvoice) {
        for (let i = 0; i < 12; i++) {
            const current = await Order.findById(paid._id);
            if (!current || current.invoiceNumber || ["created", "failed", "cancelled"].includes(current.status)) {
                return current || paid;
            }
            await sleep(150);
        }
        const current = await Order.findById(paid._id);
        if (!current || current.invoiceNumber || ["created", "failed", "cancelled"].includes(current.status)) {
            return current || paid;
        }
        throw httpError(503, "Invoice generation in progress, please retry");
    }

    let invoiceNumber;
    try {
        invoiceNumber = await nextInvoiceNumber();
    } catch (err) {
        await Order.updateOne({ _id: paid._id, invoiceLockAt: lockTime }, { $unset: { invoiceLockAt: 1 } }).catch(() => {});
        throw err;
    }

    const assigned = await Order.findOneAndUpdate(
        { _id: paid._id, invoiceLockAt: lockTime },
        { $set: { invoiceNumber }, $unset: { invoiceLockAt: 1 } },
        { returnDocument: "after" }
    );
    if (!assigned) {
        await Order.updateOne({ _id: paid._id, invoiceLockAt: lockTime }, { $unset: { invoiceLockAt: 1 } }).catch(() => {});
        return Order.findById(paid._id);
    }
    if (assigned.status === "cancelled") return assigned;

    // The sweep runs later, when the cart may already hold the shopper's next order
    if (assigned.userId && source !== "sweep") {
        await Cart.updateOne({ userId: assigned.userId }, { $set: { items: [] } })
            .catch((err) => console.error(`Could not empty the cart after order ${assigned._id}:`, err.message));
    }

    log("order.paid", { orderId: String(assigned._id), razorpayOrderId, razorpayPaymentId, amount: orderChargeRupees(assigned), source });
    await awaitOnServerless(Promise.all([sendOrderConfirmation(assigned), notifyNewOrder(assigned)]));
    return assigned;
};

// Mark an unpaid order failed and give back its stock and coupon
export const failUnpaidOrder = async (orderId, reason, by) => {
    const failed = await Order.findOneAndUpdate(
        { _id: orderId, status: "created", ...noActivePaymentLock() },
        { $set: { status: "failed" }, $unset: { reservedUntil: 1 }, $push: { statusHistory: { status: "failed", by, note: reason } } },
        { returnDocument: "after" }
    );
    if (!failed) return false;
    await releaseOrderStock(orderId);
    await releaseCouponForOrder(orderId);
    return true;
};

// Periodic job: expire unpaid orders whose reservation window passed, and reclaim any leaked reservations.
// Single-flight coalesced across startup sweeps, cron calls, and on-demand checkout sweeps so concurrent
// callers await the active sweep instead of racing on un-released stock.
let lastExpiryRunAt = 0;
let expiryInFlight = null;

const runExpirySweep = async ({ awaitAlerts = false } = {}) => {
    const stale = await Order.find({ status: "created", reservedUntil: { $lt: new Date() } }).select("_id").limit(200).lean();
    for (const { _id } of stale) {
        try {
            await failUnpaidOrder(_id, "Payment window expired", "system");
        } catch (err) {
            console.error(`Failed to expire order ${_id}:`, err.message);
        }
    }
    if (stale.length) log("orders.expired", { count: stale.length });

    // Sweep crashed orders whose status transitioned to failed/cancelled/returned before reservations were released
    const leakedStock = await Order.find({
        status: { $in: ["failed", "cancelled", "returned"] },
        stockReserved: true,
    }).select("_id").limit(100).lean();
    for (const { _id } of leakedStock) {
        try {
            await releaseOrderStock(_id);
        } catch (err) {
            console.error(`Failed to release leaked stock for order ${_id}:`, err.message);
        }
    }

    const leakedCoupons = await Order.find({
        status: { $in: ["failed", "cancelled"] },
        couponReserved: true,
    }).select("_id").limit(100).lean();
    for (const { _id } of leakedCoupons) {
        try {
            await releaseCouponForOrder(_id);
        } catch (err) {
            console.error(`Failed to release leaked coupon for order ${_id}:`, err.message);
        }
    }

    // Finish paid orders (COD or online) whose invoice step failed after payment/confirmation was saved
    const unfinished = await Order.find({ status: { $nin: ["created", "failed", "cancelled"] }, invoiceNumber: null, createdAt: { $lt: new Date(Date.now() - LOCK_STALE_MS) } }).limit(100);
    for (const order of unfinished) {
        try {
            await finishPaidOrder(order, order.razorpayOrderId, order.razorpayPaymentId || undefined, "sweep");
        } catch (err) {
            console.error(`Failed to finish order ${order._id}:`, err.message);
        }
    }

    // Cron invocations pass awaitAlerts: true so serverless instances finish sending before replying;
    // checkout's on-demand sweep keeps it non-blocking.
    const alertTask = retryRestockAlerts().catch((err) => console.error("Restock alert retry error:", err.message));
    if (awaitAlerts) await alertTask;

    lastExpiryRunAt = Date.now();
};

export const expireStaleOrders = async ({ awaitAlerts = false } = {}) => {
    if (expiryInFlight) {
        await expiryInFlight;
        if (awaitAlerts) await retryRestockAlerts().catch((err) => console.error("Restock alert retry error:", err.message));
        return;
    }
    const p = runExpirySweep({ awaitAlerts }).finally(() => {
        if (expiryInFlight === p) expiryInFlight = null;
    });
    expiryInFlight = p;
    return p;
};

// Throttled sweep for serverless cold starts (e.g. Cloud Run min-instances=0) so expired checkout
// reservations are reclaimed automatically before new buyers check stock.
export const expireStaleOrdersIfDue = async (minIntervalMs = 60_000) => {
    if (expiryInFlight) return expiryInFlight.catch(() => {});
    if (Date.now() - lastExpiryRunAt < minIntervalMs) return;
    return expireStaleOrders().catch((err) => console.error("On-demand order expiry error:", err.message));
};
