import mongoose from "mongoose";
import Order from "../models/Order.js";
import { handleError } from "../utils/httpError.js";
import { generateInvoicePDFBuffer } from "../utils/pdfGenerator.js";
import { getStoreProfile, trackingUrlFor } from "../utils/storeProfile.js";
import {
    RETURN_WINDOW_DAYS,
    releaseOrderStock,
    releaseCouponForOrder,
    releaseExchangeReservations,
    issueRefund,
    refundIsStuck,
    failUnpaidOrder,
    notifyCustomer,
    notifyAdmin,
    awaitOnServerless,
    verifyGuestToken,
    orderChargeRupees,
} from "../services/orderService.js";

const HIDDEN_FROM_LISTS = ["created", "failed"];
const CUSTOMER_EXCLUDED_FIELDS = "-statusHistory -refund.error -invoiceLockAt -paymentLockAt";
const REVENUE_STATUSES = ["paid", "shipped", "delivered", "return-requested", "return-approved", "exchange-requested", "exchanged"];
// Cash on Delivery money arrives at the door, so these don't count yet
const COD_UNCOLLECTED = ["paid", "shipped"];

// Allowed admin transitions: from -> [to]
const ADMIN_TRANSITIONS = {
    created: ["failed"],
    paid: ["shipped", "cancelled"],
    // "returned" from shipped = parcel came back to us undelivered (RTO): restock and refund
    shipped: ["delivered", "returned"],
    // The admin records returns for guests, who write in instead of using the Orders page
    delivered: ["return-requested"],
    // Returns: approve the request, mark the parcel received (restock), then refund separately
    "return-requested": ["return-approved", "delivered"],
    "return-approved": ["returned", "delivered"],
    // Exchanges are discontinued; legacy pending requests can still be rejected back to delivered
    "exchange-requested": ["delivered"],
};

const cleanText = (value, max = 500) => (typeof value === "string" ? value.trim().slice(0, max) : "");

// Find an order by Mongo id or Razorpay order id, optionally scoped to a user
const findOrder = async (idOrRzp, userId, { lean = false } = {}) => {
    const filter = mongoose.isValidObjectId(idOrRzp) ? { _id: idOrRzp } : { razorpayOrderId: String(idOrRzp) };
    if (userId) filter.userId = userId;
    const query = Order.findOne(filter);
    return lean ? query.lean() : query;
};

const withinReturnWindow = (order) => {
    const from = order.deliveredAt || order.paidAt || order.createdAt;
    return Date.now() - new Date(from).getTime() <= RETURN_WINDOW_DAYS * 24 * 60 * 60 * 1000;
};

const withTrackingUrl = (order) => ({ ...order, trackingUrl: trackingUrlFor(order.carrierName, order.trackingNumber) });

// GET /api/orders — orders for the logged-in user
export const getUserOrders = async (req, res) => {
    try {
        const orders = await Order.find({ userId: req.user.id, status: { $nin: HIDDEN_FROM_LISTS } })
            .select(CUSTOMER_EXCLUDED_FIELDS)
            .sort({ createdAt: -1 })
            .limit(200)
            .lean();
        res.json(orders.map(withTrackingUrl));
    } catch (error) {
        handleError(res, error, "Get user orders");
    }
};

const readGuestToken = (req) => {
    const h = req.headers["x-guest-token"];
    return typeof h === "string" && h.trim() ? h.trim() : "";
};

const findOrderForAccess = async (req, idOrRzp, { sanitizeForCustomer = false } = {}) => {
    const filter = mongoose.isValidObjectId(idOrRzp) ? { _id: idOrRzp } : { razorpayOrderId: String(idOrRzp) };
    if (req.user) {
        const isAdmin = req.user.role === "admin";
        if (!isAdmin) filter.userId = req.user.id;
        const query = Order.findOne(filter);
        if (sanitizeForCustomer && !isAdmin) query.select(CUSTOMER_EXCLUDED_FIELDS);
        return query.lean();
    }
    const token = readGuestToken(req);
    if (!token) return null;
    const selectFields = sanitizeForCustomer ? `+guestAccessHash ${CUSTOMER_EXCLUDED_FIELDS}` : "+guestAccessHash";
    const order = await Order.findOne({ ...filter, isGuest: true }).select(selectFields).lean();
    if (!order || !verifyGuestToken(order, token)) return null;
    delete order.guestAccessHash;
    return order;
};

// GET /api/orders/:id — owner, admin, or guest holding the order's guestToken
export const getOrderById = async (req, res) => {
    try {
        const order = await findOrderForAccess(req, req.params.id, { sanitizeForCustomer: true });
        if (!order) return res.status(req.user ? 404 : 401).json({ message: req.user ? "Order not found" : "Please sign in to view this order" });
        res.json(withTrackingUrl(order));
    } catch (error) {
        handleError(res, error, "Get order");
    }
};

// GET /api/orders/:id/invoice — the same PDF that is emailed; owner, admin, or guest with token
export const downloadInvoice = async (req, res) => {
    try {
        const order = await findOrderForAccess(req, req.params.id);
        if (!order?.invoiceNumber) return res.status(req.user ? 404 : 401).json({ message: req.user ? "Invoice not found" : "Please sign in to download this invoice" });
        const safeInv = String(order.invoiceNumber).replace(/[^A-Za-z0-9_-]/g, "") || "order";
        const storeProfile = await getStoreProfile();
        const pdf = await generateInvoicePDFBuffer(order, storeProfile);
        res.set({
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="Invoice_${safeInv}.pdf"`,
        }).send(pdf);
    } catch (error) {
        handleError(res, error, "Download invoice");
    }
};

// POST /api/orders/track — guest & customer quick order lookup by invoice number + email (no street/phone PII exposed)
export const trackGuestOrder = async (req, res) => {
    try {
        const inv = cleanText(req.body?.invoiceNumber, 40).toUpperCase();
        const email = cleanText(req.body?.email, 160).toLowerCase();
        if (!inv || !email) {
            return res.status(400).json({ message: "Please enter both your invoice number and email address." });
        }
        const order = await Order.findOne({
            invoiceNumber: inv,
            userEmail: email,
            status: { $nin: HIDDEN_FROM_LISTS },
        }).select("invoiceNumber status paymentMethod totalAmount shipping codFee discountAmount couponCode items carrierName trackingNumber createdAt paidAt shippedAt deliveredAt cancelledAt shippingAddress.city shippingAddress.state shippingAddress.pincode").lean();
        if (!order) {
            return res.status(404).json({ message: "No order matched that invoice number and email." });
        }
        const { shippingAddress, ...rest } = order;
        res.json({
            ...rest,
            shippingSummary: shippingAddress
                ? {
                    city: shippingAddress.city || "",
                    state: shippingAddress.state || "",
                    pincode: shippingAddress.pincode || "",
                }
                : null,
            trackingUrl: trackingUrlFor(order.carrierName, order.trackingNumber),
        });
    } catch (error) {
        handleError(res, error, "Track order");
    }
};

// POST /api/orders/:id/cancel — customer cancels a paid/confirmed order before it ships
export const cancelOrder = async (req, res) => {
    try {
        const reason = cleanText(req.body.reason) || "Customer request";
        const existing = await findOrder(req.params.id, req.user.id, { lean: true });
        if (!existing) return res.status(404).json({ message: "Order not found" });

        const order = await Order.findOneAndUpdate(
            { _id: existing._id, userId: req.user.id, status: "paid" },
            {
                $set: { status: "cancelled", cancelReason: reason, cancelledAt: new Date() },
                $push: { statusHistory: { status: "cancelled", by: `user:${req.user.id}`, note: reason } },
            },
            { returnDocument: "after" }
        );
        if (!order) {
            return res.status(400).json({ message: "Only paid orders that have not shipped can be cancelled. Shipped orders can be returned after delivery." });
        }

        await releaseOrderStock(order._id);
        await releaseCouponForOrder(order._id);
        const refund = order.paymentMethod === "cod"
            ? { skipped: "cod" }
            : await issueRefund(order._id, `Cancelled by customer: ${reason}`, `user:${req.user.id}`);
        await awaitOnServerless(notifyCustomer(order, "cancelled", { refundAmount: refund.amount }));

        res.json({
            message: order.paymentMethod === "cod"
                ? "Cash on Delivery order cancelled successfully."
                : refund.failed
                    ? "Order cancelled. We couldn't start your refund automatically; our team will process it shortly."
                    : "Order cancelled successfully. Your refund has been initiated.",
        });
    } catch (error) {
        handleError(res, error, "Cancel order");
    }
};

// POST /api/orders/:id/return — request a return (delivered orders, within the window)
export const requestReturn = async (req, res) => {
    try {
        const reason = cleanText(req.body.reason) || "No reason provided";
        const existing = await findOrder(req.params.id, req.user.id, { lean: true });
        if (!existing) return res.status(404).json({ message: "Order not found" });
        if (existing.status !== "delivered") return res.status(400).json({ message: "Returns are available once your order is delivered" });
        if (existing.returnRejected) return res.status(400).json({ message: "A return for this order was already reviewed. Please contact support." });
        if (!withinReturnWindow(existing)) return res.status(400).json({ message: `Return window (${RETURN_WINDOW_DAYS} days from delivery) has expired` });

        const order = await Order.findOneAndUpdate(
            { _id: existing._id, userId: req.user.id, status: "delivered" },
            {
                $set: { status: "return-requested", returnReason: reason },
                $push: { statusHistory: { status: "return-requested", by: `user:${req.user.id}`, note: reason } },
            },
            { returnDocument: "after" }
        );
        if (!order) return res.status(409).json({ message: "Order status changed. Please refresh and try again." });

        await awaitOnServerless(notifyAdmin(
            `Return Request — ${order.invoiceNumber}`,
            `Return request from ${order.userName} (${order.userEmail})\n\nInvoice: ${order.invoiceNumber}\nReason: ${reason}\nOrder Total: Rs.${order.totalAmount + (order.shipping || 0) + (order.codFee || 0)}\n\nItems:\n${order.items.map((i) => `- ${i.name}${i.size ? ` (${i.size})` : ""} x${i.quantity} @ Rs.${i.price}`).join("\n")}`,
            order.userEmail
        ));
        res.json({ message: "Return request submitted successfully" });
    } catch (error) {
        handleError(res, error, "Request return");
    }
};

// ─── Admin-only endpoints ───

// GET /api/orders/admin — all orders (paid and later). ?includeUnpaid=true shows created/failed too.
// Optional pagination: ?page=1&limit=50 returns { orders, total, page, pages }.
export const getAllOrders = async (req, res) => {
    try {
        const filter = req.query.includeUnpaid === "true" ? {} : { status: { $nin: HIDDEN_FROM_LISTS } };
        const page = parseInt(req.query.page, 10) || 0;
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);

        const base = () => Order.find(filter).populate("userId", "addresses name email").sort({ createdAt: -1, _id: -1 });

        const withAddress = (order) => {
            // Fallback for older orders without a snapshotted shippingAddress, then strip full addresses[] from payload
            const orderUser = order.userId;
            if ((!order.shippingAddress || !order.shippingAddress.street) && orderUser && Array.isArray(orderUser.addresses) && orderUser.addresses.length > 0) {
                const a = orderUser.addresses.find((x) => x.isDefault) || orderUser.addresses[0];
                order.shippingAddress = {
                    name: a.name || orderUser.name || order.userName || "",
                    phone: a.phone || "",
                    street: a.street || "",
                    city: a.city || "",
                    state: a.state || "",
                    pincode: a.pincode || "",
                    country: a.country || "India",
                };
            }
            if (orderUser && typeof orderUser === "object" && "addresses" in orderUser) {
                const safeUser = { ...orderUser };
                delete safeUser.addresses;
                order.userId = safeUser;
            }
            return order;
        };

        if (page >= 1) {
            const [orders, total] = await Promise.all([
                base().skip((page - 1) * limit).limit(limit).lean(),
                Order.countDocuments(filter),
            ]);
            return res.json({ orders: orders.map(withAddress).map(withTrackingUrl), total, page, pages: Math.ceil(total / limit) });
        }

        const orders = await base().limit(2000).lean();
        res.json(orders.map(withAddress).map(withTrackingUrl));
    } catch (error) {
        handleError(res, error, "Get all orders");
    }
};

// GET /api/orders/admin/stats — revenue and counts computed from raw orders
export const getOrderStats = async (req, res) => {
    try {
        const byStatus = await Order.aggregate([
            { $match: { status: { $nin: HIDDEN_FROM_LISTS } } },
            { $group: { _id: { status: "$status", cod: { $eq: ["$paymentMethod", "cod"] } }, count: { $sum: 1 }, amount: { $sum: { $add: ["$totalAmount", { $ifNull: ["$shipping", 0] }, { $ifNull: ["$codFee", 0] }] } } } },
        ]);
        const stats = { totalOrders: 0, revenue: 0, pendingReturns: 0, pendingExchanges: 0, byStatus: {} };
        for (const row of byStatus) {
            const { status, cod } = row._id;
            const total = (stats.byStatus[status] ||= { count: 0, amount: 0 });
            total.count += row.count;
            total.amount += row.amount;
            stats.totalOrders += row.count;
            if (REVENUE_STATUSES.includes(status) && !(cod && COD_UNCOLLECTED.includes(status))) stats.revenue += row.amount;
        }
        stats.pendingReturns = stats.byStatus["return-requested"]?.count || 0;
        stats.pendingExchanges = stats.byStatus["exchange-requested"]?.count || 0;
        stats.revenueDefinition = "Amount charged (items after discount + shipping) for orders that are paid, shipped, delivered, exchanged or have a pending return/exchange. Excludes cancelled, returned, failed and unpaid orders. Cash on Delivery counts only once delivered.";
        res.json(stats);
    } catch (error) {
        handleError(res, error, "Order stats");
    }
};

// PUT /api/orders/:id/status — admin moves an order along the allowed lifecycle
export const updateOrderStatus = async (req, res) => {
    try {
        const status = typeof req.body.status === "string" ? req.body.status.trim() : "";
        if (!status) return res.status(400).json({ message: "Order status is required" });
        const trackingNumber = cleanText(req.body.trackingNumber, 100);
        const carrierName = cleanText(req.body.carrierName, 100);
        const note = cleanText(req.body.note);
        const actor = `admin:${req.admin.id}`;

        const existing = await findOrder(req.params.id, null, { lean: true });
        if (!existing) return res.status(404).json({ message: "Order not found" });

        const from = existing.status;
        const allowed = ADMIN_TRANSITIONS[from] || [];
        if (!allowed.includes(status)) {
            return res.status(409).json({ message: `Cannot change an order from "${from}" to "${status}".${allowed.length ? ` Allowed: ${allowed.join(", ")}` : ""}` });
        }

        // Unpaid order: mark failed and free its reservation
        if (from === "created" && status === "failed") {
            await failUnpaidOrder(existing._id, note || "Marked failed by admin", actor);
            return res.json({ message: 'Order status updated to "failed"' });
        }

        const set = { status };
        const now = new Date();
        let emailKey = status;
        if (status === "shipped") {
            set.shippedAt = now;
            if (trackingNumber) set.trackingNumber = trackingNumber;
            if (carrierName) set.carrierName = carrierName;
        }
        if (status === "delivered" && from === "shipped") set.deliveredAt = now;
        if (status === "delivered" && from === "return-requested") { set.returnRejected = true; emailKey = "return-rejected"; }
        if (status === "delivered" && from === "return-approved") { set.returnRejected = true; emailKey = "return-closed"; }
        if (status === "delivered" && from === "exchange-requested") { set.exchangeRejected = true; emailKey = "exchange-rejected"; }
        if (status === "cancelled") { set.cancelledAt = now; set.cancelReason = note || "Cancelled by store"; }
        if (status === "returned" && from === "return-approved") emailKey = "return-received";

        const order = await Order.findOneAndUpdate(
            { _id: existing._id, status: from },
            { $set: set, $push: { statusHistory: { status, by: actor, note } } },
            { returnDocument: "after" }
        );
        if (!order) return res.status(409).json({ message: "Order status changed meanwhile. Please refresh and try again." });

        // Side effects for the transition that actually happened
        let refund = null;
        if (status === "cancelled") {
            await releaseOrderStock(order._id);
            await releaseCouponForOrder(order._id);
            refund = await issueRefund(order._id, `Cancelled by store${note ? `: ${note}` : ""}`, actor);
        } else if (status === "returned") {
            await releaseOrderStock(order._id);
            // A customer return is refunded later, by hand, once the parcel has been checked
            if (from === "shipped") refund = await issueRefund(order._id, `Returned to origin${note ? `: ${note}` : ""}`, actor);
        } else if (status === "delivered" && from === "exchange-requested") {
            await releaseExchangeReservations(order);
        }

        await awaitOnServerless(notifyCustomer(order, emailKey, { refundAmount: refund?.amount }));

        let message = `Order status updated to "${status}"`;
        if (refund?.failed) message += `. Automatic refund failed: ${refund.error}. Use "Retry refund".`;
        else if (refund?.refundId) message += `. Refund ${refund.refundId} initiated.`;
        res.json({ message, refund });
    } catch (error) {
        handleError(res, error, "Update order status");
    }
};

// Cash on Delivery money is refunded outside the site (UPI or bank), so the admin records it here
const recordCodRefund = async (req, res, order) => {
    // A parcel that came back undelivered was never paid for
    if (order.status !== "returned" || !(order.deliveredAt || order.returnReason)) {
        return res.status(400).json({ message: "Only a returned, delivered Cash on Delivery order can be refunded" });
    }
    const reference = cleanText(req.body?.reference, 100);
    if (!reference) return res.status(400).json({ message: "Enter the UPI or bank reference of the refund you sent" });
    const amount = orderChargeRupees(order);
    const updated = await Order.findOneAndUpdate(
        { _id: order._id, "refund.status": { $ne: "processed" } },
        {
            $set: { refund: { status: "processed", amount, reference, reason: "Refunded by hand", requestedAt: new Date(), processedAt: new Date() } },
            $push: { statusHistory: { status: "refund-processed", by: `admin:${req.admin.id}`, note: `Paid by hand, reference ${reference}` } },
        },
        { returnDocument: "after" }
    );
    if (!updated) return res.status(409).json({ message: "This refund is already recorded" });
    await awaitOnServerless(notifyCustomer(updated, "cod-refund", { refundAmount: amount, reference }));
    res.json({ message: "Refund recorded" });
};

// POST /api/orders/:id/refund — admin retries a failed or missing refund, or records a COD one
export const retryRefund = async (req, res) => {
    try {
        const order = await findOrder(req.params.id, null, { lean: true });
        if (!order) return res.status(404).json({ message: "Order not found" });
        if (order.paymentMethod === "cod") return await recordCodRefund(req, res, order);
        if (!["cancelled", "returned"].includes(order.status)) {
            return res.status(400).json({ message: "Refunds apply to cancelled or returned orders only" });
        }
        if (order.refund?.status === "processed" || (order.refund?.status === "pending" && !refundIsStuck(order.refund))) {
            return res.status(400).json({ message: `Refund already ${order.refund.status}` });
        }
        const refund = await issueRefund(order._id, order.refund?.reason || `Refund for ${order.status} order`, `admin:${req.admin.id}`);
        if (refund.failed) return res.status(502).json({ message: `Refund failed: ${refund.error}`, refund });
        if (refund.skipped === "no-payment") return res.status(400).json({ message: "This order has no captured payment to refund" });
        if (refund.skipped === "already-refunded") return res.status(409).json({ message: "Refund is already in progress or completed", refund: refund.refund });
        await awaitOnServerless(notifyCustomer(order, "refund", { refundAmount: refund.amount }));
        res.json({ message: "Refund initiated", refund });
    } catch (error) {
        handleError(res, error, "Retry refund");
    }
};
