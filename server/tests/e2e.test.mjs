// End-to-end business-logic tests: checkout, payments, inventory, coupons, order lifecycle, auth.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import { connectTestDb } from "./db.mjs";

// Run with `npm test`. Uses an in-memory MongoDB (or a throwaway cloud database, see db.mjs) and a mocked Razorpay client.
const imp = (rel) => import(new URL(`../${rel}`, import.meta.url).href);

process.env.JWT_SECRET = "test_secret_" + "x".repeat(40);
process.env.RAZORPAY_KEY_ID = "rzp_test_key";
process.env.RAZORPAY_KEY_SECRET = "rzp_test_secret";
process.env.RAZORPAY_WEBHOOK_SECRET = "whsec_test";
process.env.NODE_ENV = "test";
delete process.env.EMAIL_USER;
delete process.env.MAILJET_API_KEY;

const closeTestDb = await connectTestDb();

const { default: app, markStarting, markReady } = await imp("app.js");
const { createApiGuard, CLIENT_HEADER_VALUE } = await imp("middleware/apiGuard.js");
const { runStartupMigrations } = await imp("utils/startupMigrations.js");
const { expireStaleOrders, failUnpaidOrder, finishPaidOrder, discountFor } = await imp("services/orderService.js");
const { signUserToken, signOtpToken } = await imp("utils/tokens.js");
const { default: razorpay } = await imp("config/razorpay.js");
const { default: User } = await imp("models/User.js");
const { default: Product } = await imp("models/Product.js");
const { default: Order } = await imp("models/Order.js");
const { default: Coupon } = await imp("models/Coupon.js");
const { default: Cart } = await imp("models/Cart.js");
const { default: WebhookEvent } = await imp("models/WebhookEvent.js");

await runStartupMigrations();

// ─── Razorpay mock ───
let rzpSeq = 0;
const rzpOrders = new Map();
const refunds = [];
let refundShouldFail = false;
razorpay.orders.create = async ({ amount, currency }) => {
    const id = `order_T${++rzpSeq}`;
    rzpOrders.set(id, { id, amount, currency });
    return { id, amount, currency };
};
const payments = new Map(); // paymentId -> { order_id, amount, currency, status }
razorpay.payments.fetch = async (id) => {
    const p = payments.get(id);
    if (!p) throw new Error("payment not found");
    return { id, ...p };
};
razorpay.payments.capture = async (id) => { payments.get(id).status = "captured"; return {}; };
razorpay.orders.fetchPayments = async () => ({ items: [{ status: "failed" }] });
let refundTimesOutAfterCreating = false;
razorpay.payments.fetchMultipleRefund = async (paymentId) => ({ items: refunds.filter((r) => r.payment_id === paymentId) });
razorpay.payments.refund = async (paymentId, { amount }) => {
    if (refundShouldFail) throw { error: { description: "Gateway down" } };
    if (refundTimesOutAfterCreating) {
        refunds.push({ id: `rfnd_${refunds.length + 1}`, payment_id: paymentId, amount, status: "processed" });
        throw new Error("ETIMEDOUT");
    }
    const r = { id: `rfnd_${refunds.length + 1}`, payment_id: paymentId, amount, status: "processed" };
    refunds.push(r);
    return r;
};

const pay = (orderId, { amount } = {}) => {
    const paymentId = `pay_${crypto.randomBytes(6).toString("hex")}`;
    payments.set(paymentId, { order_id: orderId, amount: amount ?? rzpOrders.get(orderId).amount, currency: "INR", status: "captured" });
    const signature = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest("hex");
    return { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature };
};

const webhook = (body, eventId) => {
    const raw = JSON.stringify(body);
    const sig = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest("hex");
    const req = request(app).post("/api/payment/razorpay/webhook").set("Content-Type", "application/json").set("X-Razorpay-Signature", sig);
    if (eventId) req.set("X-Razorpay-Event-Id", eventId);
    return req.send(raw);
};

// ─── Fixtures ───
let userSeq = 0;
const makeUser = async (extra = {}) => {
    const user = await User.create({ name: `User ${++userSeq}`, email: `u${userSeq}@test.dev`, password: "password123", ...extra });
    return { user, token: signUserToken(user), auth: { Authorization: `Bearer ${signUserToken(user)}` } };
};
const address = { name: "A", phone: "9876543210", street: "1 Road", city: "Pune", state: "MH", pincode: "411001" };
const makeProduct = (over = {}) => Product.create({
    name: "Shirt", category: "shirt", price: 1000, shippingCost: 50, imageUrl: "https://x/y.jpg",
    sizes: ["S", "M"], sizeStock: [{ size: "S", stock: 2 }, { size: "M", stock: 5 }], stock: 7, ...over,
});
const checkout = (auth, items, extra = {}) =>
    request(app).post("/api/payment/razorpay/order").set(auth).send({ items, shippingAddress: address, ...extra });
const stockOf = async (id, size) => {
    const p = await Product.findById(id).lean();
    return size && p.sizeStock.length ? p.sizeStock.find((s) => s.size === size).stock : p.stock;
};

const adminAuth = (await makeUser({ role: "admin" })).auth;

let passed = 0;
const failures = [];
const test = async (name, fn) => {
    try {
        await fn();
        passed++;
        console.log(`  ✓ ${name}`);
    } catch (err) {
        failures.push(name);
        console.log(`  ✗ ${name}\n      ${err.stack?.split("\n").slice(0, 3).join("\n      ")}`);
    }
};

// Pay for an order fully and return it
const placePaidOrder = async (u, items, extra) => {
    const res = await checkout(u.auth, items, extra);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const v = await request(app).post("/api/payment/razorpay/verify").send(pay(res.body.orderId));
    assert.equal(v.status, 200, JSON.stringify(v.body));
    return Order.findOne({ razorpayOrderId: res.body.orderId });
};

console.log("\nAuthorization");
await test("customer token cannot list or change all orders", async () => {
    const u = await makeUser();
    assert.equal((await request(app).get("/api/orders/admin").set(u.auth)).status, 403);
    assert.equal((await request(app).put("/api/orders/abc/status").set(u.auth).send({ status: "delivered" })).status, 403);
});
await test("OTP proof token is not a session", async () => {
    const t = signOtpToken("new@person.dev", "signup");
    assert.equal((await request(app).get("/api/orders/admin").set({ Authorization: `Bearer ${t}` })).status, 401);
    assert.equal((await request(app).get("/api/cart").set({ Authorization: `Bearer ${t}` })).status, 401);
});
await test("admin token can list orders and stats", async () => {
    assert.equal((await request(app).get("/api/orders/admin").set(adminAuth)).status, 200);
    assert.equal((await request(app).get("/api/orders/admin/stats").set(adminAuth)).status, 200);
});
await test("demoted admin loses access immediately", async () => {
    const u = await makeUser({ role: "admin" });
    const tok = u.auth;
    assert.equal((await request(app).get("/api/orders/admin").set(tok)).status, 200);
    assert.equal((await request(app).put(`/api/admin/users/${u.user._id}/role`).set(adminAuth).send({ role: "user" })).status, 200);
    assert.equal((await request(app).get("/api/orders/admin").set(tok)).status, 401);
});
await test("password change needs current password and revokes old token", async () => {
    const u = await makeUser();
    assert.equal((await request(app).put("/api/auth/profile").set(u.auth).send({ password: "newpass123" })).status, 400);
    const ok = await request(app).put("/api/auth/profile").set(u.auth).send({ password: "newpass123", currentPassword: "password123" });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.token);
    assert.equal((await request(app).get("/api/auth/profile").set(u.auth)).status, 401);
    assert.equal((await request(app).get("/api/auth/profile").set({ Authorization: `Bearer ${ok.body.token}` })).status, 200);
});

await test("failed logins are limited per account, not just per IP", async () => {
    const u = await makeUser();
    const statuses = [];
    for (let i = 0; i < 11; i++) {
        const r = await request(app).post("/api/auth/login").set("X-Forwarded-For", `10.0.0.${i + 1}`).send({ email: u.user.email, password: "wrong-password" });
        statuses.push(r.status);
    }
    assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
    assert.equal(statuses[10], 429);
});
await test("health check reports database readiness", async () => {
    const r = await request(app).get("/api/health");
    assert.equal(r.status, 200);
    assert.equal(r.body.db, "connected");
});

await test("requests during startup wait for the database instead of failing", async () => {
    markStarting();
    const pending = request(app).get("/api/products").query({ limit: 1 });
    const health = await request(app).get("/api/health");
    assert.equal(health.status, 503);
    assert.equal(health.body.status, "starting");
    setTimeout(markReady, 300);
    const res = await pending;
    assert.equal(res.status, 200);
    assert.equal((await request(app).get("/api/health")).status, 200);
});

console.log("\nCheckout validation");
await test("negative, fractional and oversized quantities are rejected", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    for (const quantity of [-9, 0.5, 0, 21, "abc", null, "1e3", {}]) {
        const res = await checkout(u.auth, [{ productId: p._id, size: "S", quantity }]);
        assert.equal(res.status, 400, `qty ${quantity} → ${res.status}`);
    }
    assert.equal(await stockOf(p._id, "S"), 2);
});
await test("price comes from DB and identity from token, not body", async () => {
    const u = await makeUser();
    const other = await makeUser();
    const p = await makeProduct();
    const res = await checkout(u.auth, [{ productId: p._id, size: "M", quantity: 2, price: 1 }], { userId: other.user._id, userEmail: "evil@x.dev" });
    assert.equal(res.status, 200);
    assert.equal(res.body.amount, (2 * 1000 + 2 * 50) * 100);
    const order = await Order.findOne({ razorpayOrderId: res.body.orderId });
    assert.equal(String(order.userId), String(u.user._id));
    assert.equal(order.userEmail, u.user.email);
});
await test("invalid size and missing address are rejected", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    assert.equal((await checkout(u.auth, [{ productId: p._id, size: "XXL", quantity: 1 }])).status, 400);
    const r = await request(app).post("/api/payment/razorpay/order").set(u.auth).send({ items: [{ productId: p._id, size: "S", quantity: 1 }] });
    assert.equal(r.status, 400);
});

await test("checkout refuses impossible phone numbers and pincodes, but older saved addresses stay editable", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const items = [{ productId: p._id, size: "M", quantity: 1 }];
    for (const bad of [{ phone: "0000000000" }, { phone: "1234567890" }, { pincode: "000000" }, { pincode: "012345" }]) {
        assert.equal((await checkout(u.auth, items, { shippingAddress: { ...address, ...bad } })).status, 400, JSON.stringify(bad));
    }
    assert.equal(await stockOf(p._id, "M"), 5);
    const old = { ...address, phone: "0401234567" };
    assert.equal((await request(app).put("/api/auth/profile").set(u.auth).send({ addresses: [old, address] })).status, 200);
});

console.log("\nInventory");
await test("per-size stock is reserved at checkout and enforced", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const p = await makeProduct({ sizeStock: [{ size: "S", stock: 1 }, { size: "M", stock: 5 }], stock: 6 });
    assert.equal((await checkout(a.auth, [{ productId: p._id, size: "S", quantity: 1 }])).status, 200);
    assert.equal(await stockOf(p._id, "S"), 0);
    assert.equal(await stockOf(p._id), 5);
    assert.equal((await checkout(b.auth, [{ productId: p._id, size: "S", quantity: 1 }])).status, 409);
    assert.equal((await checkout(b.auth, [{ productId: p._id, size: "M", quantity: 1 }])).status, 200);
});
await test("duplicate lines are merged before the stock check", async () => {
    const u = await makeUser();
    const p = await makeProduct({ sizeStock: [{ size: "S", stock: 1 }, { size: "M", stock: 0 }], stock: 1 });
    const res = await checkout(u.auth, [{ productId: p._id, size: "S", quantity: 1 }, { productId: p._id, size: "S", quantity: 1 }]);
    assert.equal(res.status, 409);
    assert.equal(await stockOf(p._id, "S"), 1);
});
await test("10 concurrent buyers of the last unit: exactly one wins", async () => {
    const p = await makeProduct({ sizes: ["M"], sizeStock: [], stock: 1 });
    const users = await Promise.all(Array.from({ length: 10 }, () => makeUser()));
    const results = await Promise.all(users.map((u) => checkout(u.auth, [{ productId: p._id, size: "M", quantity: 1 }])));
    assert.equal(results.filter((r) => r.status === 200).length, 1, results.map((r) => r.status).join(","));
    assert.equal(await stockOf(p._id), 0);
});

console.log("\nPayment confirmation");
await test("verify marks paid once; replay changes nothing", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    await Cart.create({ userId: u.user._id, items: [{ productId: p._id, name: "x", price: 1, quantity: 1, size: "S" }] });
    const res = await checkout(u.auth, [{ productId: p._id, size: "S", quantity: 1 }]);
    const body = pay(res.body.orderId);
    const v1 = await request(app).post("/api/payment/razorpay/verify").send(body);
    assert.equal(v1.status, 200);
    const stockAfter = await stockOf(p._id, "S");
    const v2 = await request(app).post("/api/payment/razorpay/verify").send(body);
    assert.equal(v2.status, 200);
    assert.equal(v2.body.invoiceNumber, v1.body.invoiceNumber);
    assert.equal(await stockOf(p._id, "S"), stockAfter);
    const order = await Order.findOne({ razorpayOrderId: res.body.orderId });
    assert.equal(order.status, "paid");
    assert.match(order.invoiceNumber, /^EXT-\d{4}-\d{6}$/);
    assert.equal((await Cart.findOne({ userId: u.user._id })).items.length, 0);
});
await test("bad signature and amount mismatch are rejected", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const res = await checkout(u.auth, [{ productId: p._id, size: "M", quantity: 1 }]);
    const good = pay(res.body.orderId);
    assert.equal((await request(app).post("/api/payment/razorpay/verify").send({ ...good, razorpay_signature: "00".repeat(32) })).status, 400);
    assert.equal((await request(app).post("/api/payment/razorpay/verify").send({ ...good, razorpay_signature: undefined })).status, 400);
    const cheap = pay(res.body.orderId, { amount: 100 });
    assert.equal((await request(app).post("/api/payment/razorpay/verify").send(cheap)).status, 400);
    assert.equal((await Order.findOne({ razorpayOrderId: res.body.orderId })).status, "created");
});
await test("webhook confirms payment when the browser never returns; replay is idempotent", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const res = await checkout(u.auth, [{ productId: p._id, size: "M", quantity: 2 }]);
    const { razorpay_payment_id } = pay(res.body.orderId);
    const evt = { event: "payment.captured", payload: { payment: { entity: { id: razorpay_payment_id, order_id: res.body.orderId } } } };
    assert.equal((await request(app).post("/api/payment/razorpay/webhook").set("Content-Type", "application/json").set("X-Razorpay-Signature", "bad").send(JSON.stringify(evt))).status, 400);
    assert.equal((await webhook(evt)).status, 200);
    const s1 = await stockOf(p._id, "M");
    assert.equal((await webhook(evt)).status, 200);
    assert.equal(await stockOf(p._id, "M"), s1);
    assert.equal((await Order.findOne({ razorpayOrderId: res.body.orderId })).status, "paid");
});
await test("closing checkout releases stock; others cannot cancel it", async () => {
    const u = await makeUser();
    const other = await makeUser();
    const p = await makeProduct();
    const res = await checkout(u.auth, [{ productId: p._id, size: "S", quantity: 2 }]);
    assert.equal(await stockOf(p._id, "S"), 0);
    assert.equal((await request(app).post("/api/payment/razorpay/cancel").set(other.auth).send({ razorpayOrderId: res.body.orderId })).status, 404);
    assert.equal((await request(app).post("/api/payment/razorpay/cancel").set(u.auth).send({ razorpayOrderId: res.body.orderId })).status, 200);
    assert.equal(await stockOf(p._id, "S"), 2);
    assert.equal((await Order.findOne({ razorpayOrderId: res.body.orderId })).status, "failed");
});
await test("expired reservation is released; late payment re-reserves", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const res = await checkout(u.auth, [{ productId: p._id, size: "S", quantity: 1 }]);
    await Order.updateOne({ razorpayOrderId: res.body.orderId }, { reservedUntil: new Date(Date.now() - 1000) });
    await expireStaleOrders();
    assert.equal((await Order.findOne({ razorpayOrderId: res.body.orderId })).status, "failed");
    assert.equal(await stockOf(p._id, "S"), 2);
    const v = await request(app).post("/api/payment/razorpay/verify").send(pay(res.body.orderId));
    assert.equal(v.status, 200);
    assert.equal(await stockOf(p._id, "S"), 1);
});
await test("late payment after sell-out is cancelled and refunded in full", async () => {
    const u = await makeUser();
    const other = await makeUser();
    const p = await makeProduct({ sizeStock: [{ size: "S", stock: 1 }, { size: "M", stock: 0 }], stock: 1 });
    const res = await checkout(u.auth, [{ productId: p._id, size: "S", quantity: 1 }]);
    await Order.updateOne({ razorpayOrderId: res.body.orderId }, { reservedUntil: new Date(Date.now() - 1000) });
    await expireStaleOrders();
    assert.equal((await checkout(other.auth, [{ productId: p._id, size: "S", quantity: 1 }])).status, 200);
    const before = refunds.length;
    const v = await request(app).post("/api/payment/razorpay/verify").send(pay(res.body.orderId));
    assert.equal(v.status, 409);
    const order = await Order.findOne({ razorpayOrderId: res.body.orderId });
    assert.equal(order.status, "cancelled");
    assert.equal(order.refund.status, "processed");
    assert.equal(refunds.length, before + 1);
    assert.equal(refunds.at(-1).amount, (1000 + 50) * 100);
    assert.equal(await stockOf(p._id, "S"), 0);
});

await test("order expiring at the same moment it is paid still ends up paid", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const res = await checkout(u.auth, [{ productId: p._id, size: "S", quantity: 1 }]);
    const order = await Order.findOne({ razorpayOrderId: res.body.orderId });
    const body = pay(res.body.orderId);
    // While the server is talking to Razorpay, the expiry job fails the order and frees its stock
    const realFetch = razorpay.payments.fetch;
    let raced = false;
    razorpay.payments.fetch = async (id) => {
        if (!raced) { raced = true; await failUnpaidOrder(order._id, "expired", "test"); }
        return realFetch(id);
    };
    const v = await request(app).post("/api/payment/razorpay/verify").send(body);
    razorpay.payments.fetch = realFetch;
    assert.equal(v.status, 200, JSON.stringify(v.body));
    assert.equal(v.body.status, "paid");
    assert.equal((await Order.findById(order._id)).status, "paid");
    assert.equal(await stockOf(p._id, "S"), 1, "stock taken exactly once");
});

await test("phone redirect payment: success redirects to the order, signature checked", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const res = await checkout(u.auth, [{ productId: p._id, size: "M", quantity: 1 }]);
    const body = pay(res.body.orderId);
    const cb = (form, ret = "http://localhost:5173") =>
        request(app).post(`/api/payment/razorpay/callback?return=${encodeURIComponent(ret)}`).type("form").send(form);
    const bad = await cb({ ...body, razorpay_signature: "00".repeat(32) });
    assert.equal(bad.status, 303);
    assert.match(bad.headers.location, /\/orders\?payment=pending$/);
    assert.equal((await Order.findOne({ razorpayOrderId: res.body.orderId })).status, "created");
    const ok = await cb(body);
    assert.equal(ok.status, 303);
    const order = await Order.findOne({ razorpayOrderId: res.body.orderId });
    assert.equal(order.status, "paid");
    assert.equal(ok.headers.location, `http://localhost:5173/payment-success?orderId=${order._id}&invoice=${encodeURIComponent(order.invoiceNumber)}`);
    // Never redirect to a foreign site
    const evil = await cb(body, "https://evil.example");
    assert.ok(!evil.headers.location.startsWith("https://evil.example"));
});
await test("phone redirect payment: failure releases stock and returns to the cart", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const res = await checkout(u.auth, [{ productId: p._id, size: "S", quantity: 2 }]);
    assert.equal(await stockOf(p._id, "S"), 0);
    const r = await request(app).post(`/api/payment/razorpay/callback?return=${encodeURIComponent("http://localhost:5173")}`).type("form")
        .send({ "error[code]": "BAD_REQUEST_ERROR", "error[description]": "Payment failed at bank", "error[metadata]": JSON.stringify({ order_id: res.body.orderId }) });
    assert.equal(r.status, 303);
    assert.equal(r.headers.location, "http://localhost:5173/cart?payment=failed&reason=Payment%20failed%20at%20bank");
    assert.equal((await Order.findOne({ razorpayOrderId: res.body.orderId })).status, "failed");
    assert.equal(await stockOf(p._id, "S"), 2);
});

console.log("\nCoupons");
await test("usage limit holds under concurrency; failure releases the use", async () => {
    await Coupon.create({ code: "ONE", discountType: "fixed", discountValue: 100, usageLimit: 1 });
    const p = await makeProduct({ sizeStock: [{ size: "S", stock: 10 }, { size: "M", stock: 10 }], stock: 20 });
    const [a, b] = await Promise.all([makeUser(), makeUser()]);
    const results = await Promise.all([a, b].map((u) => checkout(u.auth, [{ productId: p._id, size: "S", quantity: 1 }], { couponCode: "one" })));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
    assert.equal((await Coupon.findOne({ code: "ONE" })).usedCount, 1);
    const winner = results.find((r) => r.status === 200);
    assert.equal(winner.body.summary.discount, 100);
    const winnerUser = results[0].status === 200 ? a : b;
    await request(app).post("/api/payment/razorpay/cancel").set(winnerUser.auth).send({ razorpayOrderId: winner.body.orderId });
    assert.equal((await Coupon.findOne({ code: "ONE" })).usedCount, 0);
});
await test("once-per-user coupon cannot be reused", async () => {
    await Coupon.create({ code: "WELCOME", discountType: "percentage", discountValue: 10, oncePerUser: true });
    const u = await makeUser();
    const p = await makeProduct({ sizeStock: [{ size: "S", stock: 10 }, { size: "M", stock: 10 }], stock: 20 });
    await placePaidOrder(u, [{ productId: p._id, size: "S", quantity: 1 }], { couponCode: "WELCOME" });
    assert.equal((await checkout(u.auth, [{ productId: p._id, size: "S", quantity: 1 }], { couponCode: "WELCOME" })).status, 400);
});
await test("coupon validation rejects bad admin input", async () => {
    assert.equal((await request(app).post("/api/admin/coupons").set(adminAuth).send({ code: "NEG", discountType: "fixed", discountValue: -50 })).status, 400);
    assert.equal((await request(app).post("/api/admin/coupons").set(adminAuth).send({ code: "BIG", discountType: "percentage", discountValue: 150 })).status, 400);
    assert.equal((await request(app).post("/api/admin/coupons").set(adminAuth).send({ discountType: "fixed", discountValue: 5 })).status, 400);
});

console.log("\nOrder lifecycle, cancellation, refunds");
await test("customer cancel restores stock once and refunds in full", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const order = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 3 }]);
    assert.equal(await stockOf(p._id, "M"), 2);
    const [c1, c2] = await Promise.all([
        request(app).post(`/api/orders/${order._id}/cancel`).set(u.auth).send({}),
        request(app).post(`/api/orders/${order._id}/cancel`).set(u.auth).send({}),
    ]);
    assert.deepEqual([c1.status, c2.status].sort(), [200, 400]);
    assert.equal(await stockOf(p._id, "M"), 5);
    const fresh = await Order.findById(order._id);
    assert.equal(fresh.refund.status, "processed");
    assert.equal(fresh.refund.amount, 3 * 1000 + 3 * 50);
});
await test("admin state machine blocks illegal transitions", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const order = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
    const put = (status) => request(app).put(`/api/orders/${order._id}/status`).set(adminAuth).send({ status, trackingNumber: "T1", carrierName: "DTDC" });
    assert.equal((await put("delivered")).status, 409);
    assert.equal((await put("returned")).status, 409);
    assert.equal((await put("shipped")).status, 200);
    assert.equal((await put("cancelled")).status, 409);
    assert.equal((await put("delivered")).status, 200);
    assert.equal((await put("paid")).status, 409);
    const fresh = await Order.findById(order._id);
    assert.ok(fresh.deliveredAt && fresh.shippedAt);
    assert.equal(fresh.trackingNumber, "T1");
});
await test("return: approve, then receive (restock), then refund once by hand", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const order = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 2 }]);
    assert.equal((await request(app).post(`/api/orders/${order._id}/return`).set(u.auth).send({ reason: "x" })).status, 400);
    const put = (status) => request(app).put(`/api/orders/${order._id}/status`).set(adminAuth).send({ status });
    const refund = () => request(app).post(`/api/orders/${order._id}/refund`).set(adminAuth);
    await put("shipped");
    await put("delivered");
    assert.equal((await request(app).post(`/api/orders/${order._id}/return`).set(u.auth).send({ reason: "Too big" })).status, 200);
    const before = refunds.length;
    assert.equal((await put("returned")).status, 409, "cannot skip approval");
    assert.equal((await put("return-approved")).status, 200);
    assert.equal((await refund()).status, 400, "no refund before the parcel is received");
    assert.equal(await stockOf(p._id, "M"), 3, "approval alone does not restock");
    assert.equal((await put("returned")).status, 200);
    assert.equal(await stockOf(p._id, "M"), 5);
    assert.equal(refunds.length, before, "receiving does not refund");
    assert.equal((await refund()).status, 200);
    assert.equal(refunds.length, before + 1);
    assert.equal((await refund()).status, 400, "refund only once");
    assert.equal((await put("returned")).status, 409);
});
await test("return window counts from delivery date", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const order = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
    await Order.updateOne({ _id: order._id }, { status: "delivered", paidAt: new Date(Date.now() - 20 * 864e5), deliveredAt: new Date(Date.now() - 2 * 864e5) });
    assert.equal((await request(app).post(`/api/orders/${order._id}/return`).set(u.auth).send({ reason: "late ship" })).status, 200);
    const o2 = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
    await Order.updateOne({ _id: o2._id }, { status: "delivered", deliveredAt: new Date(Date.now() - 8 * 864e5) });
    assert.equal((await request(app).post(`/api/orders/${o2._id}/return`).set(u.auth).send({ reason: "x" })).status, 400);
});
await test("new exchange requests are rejected as unavailable", async () => {
    const u = await makeUser();
    const p = await makeProduct({ sizeStock: [{ size: "S", stock: 3 }, { size: "M", stock: 3 }], stock: 6 });
    const order = await placePaidOrder(u, [{ productId: p._id, size: "S", quantity: 1 }]);
    await Order.updateOne({ _id: order._id }, { status: "delivered", deliveredAt: new Date() });
    const itemId = order.items[0]._id;
    assert.equal((await request(app).post(`/api/orders/${order._id}/exchange`).set(u.auth).send({ reason: "fit", items: [{ itemId, size: "M" }] })).status, 404);
    assert.equal(await stockOf(p._id, "M"), 3, "no stock reserved");
});
await test("legacy exchange-requested order can still be rejected and release its reserved replacement", async () => {
    const u = await makeUser();
    const p = await makeProduct({ sizeStock: [{ size: "S", stock: 3 }, { size: "M", stock: 2 }], stock: 5 });
    const order = await placePaidOrder(u, [{ productId: p._id, size: "S", quantity: 1 }]);
    await Order.updateOne({ _id: order._id }, {
        status: "exchange-requested",
        deliveredAt: new Date(),
        exchangeReason: "fit",
        exchangeItems: [{ itemId: order.items[0]._id, productId: p._id, name: p.name, fromSize: "S", toSize: "M", quantity: 1, reserved: true }],
    });
    assert.equal((await request(app).put(`/api/orders/${order._id}/status`).set(adminAuth).send({ status: "delivered" })).status, 200);
    assert.equal(await stockOf(p._id, "M"), 3, "reserved replacement released");
});
await test("failed refund can be retried by admin", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const order = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
    refundShouldFail = true;
    const r = await request(app).put(`/api/orders/${order._id}/status`).set(adminAuth).send({ status: "cancelled" });
    refundShouldFail = false;
    assert.equal(r.status, 200);
    assert.equal((await Order.findById(order._id)).refund.status, "failed");
    assert.equal((await request(app).post(`/api/orders/${order._id}/refund`).set(adminAuth)).status, 200);
    assert.equal((await Order.findById(order._id)).refund.status, "processed");
    assert.equal((await request(app).post(`/api/orders/${order._id}/refund`).set(adminAuth)).status, 400);
});
await test("unpaid order cannot be admin-cancelled into phantom stock", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const res = await checkout(u.auth, [{ productId: p._id, size: "M", quantity: 1 }]);
    const order = await Order.findOne({ razorpayOrderId: res.body.orderId });
    assert.equal((await request(app).put(`/api/orders/${order._id}/status`).set(adminAuth).send({ status: "cancelled" })).status, 409);
    assert.equal((await request(app).put(`/api/orders/${order._id}/status`).set(adminAuth).send({ status: "failed" })).status, 200);
    assert.equal(await stockOf(p._id, "M"), 5);
    assert.equal((await request(app).put(`/api/orders/${order._id}/status`).set(adminAuth).send({ status: "failed" })).status, 409);
    assert.equal(await stockOf(p._id, "M"), 5);
});

await test("parcel returned to origin restocks and refunds", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const order = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 2 }]);
    const put = (status) => request(app).put(`/api/orders/${order._id}/status`).set(adminAuth).send({ status });
    assert.equal((await put("shipped")).status, 200);
    const before = refunds.length;
    assert.equal((await put("returned")).status, 200);
    assert.equal(await stockOf(p._id, "M"), 5);
    assert.equal(refunds.length, before + 1);
});

await test("retrying a refund that timed out but succeeded does not refund twice", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const order = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
    refundTimesOutAfterCreating = true;
    await request(app).put(`/api/orders/${order._id}/status`).set(adminAuth).send({ status: "cancelled" });
    refundTimesOutAfterCreating = false;
    assert.equal((await Order.findById(order._id)).refund.status, "failed");
    const before = refunds.length;
    assert.equal((await request(app).post(`/api/orders/${order._id}/refund`).set(adminAuth)).status, 200);
    assert.equal(refunds.length, before, "no second refund created");
    assert.equal((await Order.findById(order._id)).refund.status, "processed");
});

await test("duplicate webhook delivery (same event id) is ignored", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const res = await checkout(u.auth, [{ productId: p._id, size: "M", quantity: 1 }]);
    const { razorpay_payment_id } = pay(res.body.orderId);
    const evt = { event: "payment.captured", payload: { payment: { entity: { id: razorpay_payment_id, order_id: res.body.orderId } } } };
    const first = await webhook(evt, "evt_dup_1");
    assert.equal(first.status, 200);
    const second = await webhook(evt, "evt_dup_1");
    assert.equal(second.status, 200);
    assert.equal(second.body.duplicate, true);
    assert.equal((await Order.findOne({ razorpayOrderId: res.body.orderId })).status, "paid");
});
await test("late refund.failed event cannot undo a processed refund", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const order = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
    await request(app).post(`/api/orders/${order._id}/cancel`).set(u.auth).send({});
    assert.equal((await Order.findById(order._id)).refund.status, "processed");
    const evt = { event: "refund.failed", payload: { refund: { entity: { id: "rfnd_late", payment_id: order.razorpayPaymentId, status: "failed" } } } };
    assert.equal((await webhook(evt, "evt_late_refund")).status, 200);
    assert.equal((await Order.findById(order._id)).refund.status, "processed");
});

console.log("\nPrivacy (IDOR)");
await test("another customer cannot read an order by id or Razorpay id", async () => {
    const a = await makeUser();
    const b = await makeUser();
    const p = await makeProduct();
    const order = await placePaidOrder(a, [{ productId: p._id, size: "M", quantity: 1 }]);
    assert.equal((await request(app).get(`/api/orders/${order._id}`).set(b.auth)).status, 404);
    assert.equal((await request(app).get(`/api/orders/${order.razorpayOrderId}`).set(b.auth)).status, 404);
    assert.equal((await request(app).get(`/api/orders/${order.razorpayOrderId}`).set(a.auth)).status, 200);
    assert.equal((await request(app).get(`/api/orders/${order._id}`).set(adminAuth)).status, 200);
});

console.log("\nCart, reviews, catalog, admin products");
await test("cart sync ignores client prices, clamps to stock, drops junk", async () => {
    const u = await makeUser();
    const p = await makeProduct({ sizeStock: [{ size: "S", stock: 2 }, { size: "M", stock: 0 }], stock: 2 });
    const res = await request(app).post("/api/cart/sync").set(u.auth).send({ items: [
        { productId: p._id, size: "S", quantity: 9, price: 1 },
        { productId: "000000000000000000000000", size: "S", quantity: 1 },
        { productId: p._id, size: "XXL", quantity: 1 },
        { productId: "not-an-id", quantity: 1 },
    ] });
    assert.equal(res.status, 200);
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].price, 1000);
    assert.equal(res.body[0].quantity, 2);
    assert.equal(res.body[0].stock, 2);
});
await test("reviews: purchasers only, validated, deletable with rating recompute", async () => {
    const u = await makeUser();
    const stranger = await makeUser();
    const p = await makeProduct();
    assert.equal((await request(app).post(`/api/products/${p._id}/reviews`).set(stranger.auth).send({ rating: 5, comment: "great" })).status, 403);
    const order = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
    await Order.updateOne({ _id: order._id }, { status: "delivered", deliveredAt: new Date() });
    assert.equal((await request(app).post(`/api/products/${p._id}/reviews`).set(u.auth).send({ rating: 6, comment: "x" })).status, 400);
    const ok = await request(app).post(`/api/products/${p._id}/reviews`).set(u.auth).send({ rating: 4, comment: "nice" });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.ratings, 4);
    assert.equal(ok.body.reviews[0].verifiedPurchase, true);
    const del = await request(app).delete(`/api/products/${p._id}/reviews`).set(u.auth);
    assert.equal(del.status, 200);
    assert.equal(del.body.ratings, 0);
    assert.equal(del.body.numOfReviews, 0);
});
await test("reviewer account ids stay private; a shopper sees which review is theirs", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const url = `/api/products/${p._id}`;
    const order = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
    await Order.updateOne({ _id: order._id }, { status: "delivered", deliveredAt: new Date() });
    const added = await request(app).post(`${url}/reviews`).set(u.auth).send({ rating: 4, comment: "nice" });
    const guest = await request(app).get(url);
    const own = await request(app).get(url).set(u.auth);
    const admin = await request(app).get(url).set(adminAuth);
    for (const r of [added, guest, own]) assert.ok(!JSON.stringify(r.body).includes(String(u.user._id)));
    assert.deepEqual([added, guest, own, admin].map((r) => r.body.reviews[0].mine), [true, false, true, false]);
    assert.equal(admin.body.reviews[0].userId, String(u.user._id));
});
await test("search finds plurals and words spread across fields", async () => {
    const p = await makeProduct({ name: "Zephyr Classic", fabric: "Linen", color: "Teal" });
    const find = async (search) => (await request(app).get("/api/products").query({ search })).body.map((x) => String(x._id));
    for (const q of ["zephyr shirts", "Linen Shirts zephyr", "teal  zephyr", "zephyrs"]) assert.deepEqual(await find(q), [String(p._id)], q);
    assert.deepEqual(await find("zephyr trousers"), []);
    const facets = await request(app).get("/api/products/facets").query({ search: "zephyr shirts" });
    assert.equal(facets.status, 200);
    assert.ok(JSON.stringify(facets.body).includes("Teal"));
});
await test("a product cannot be created or edited below ₹1", async () => {
    const body = { name: "Free", category: "shirt", imageUrl: "https://x/y.jpg", sizes: ["M"], sizeStock: [{ size: "M", stock: 1 }] };
    const p = await makeProduct();
    for (const price of [0, 0.5, -1]) {
        assert.equal((await request(app).post("/api/admin/products").set(adminAuth).send({ ...body, price })).status, 400);
        assert.equal((await request(app).put(`/api/admin/products/${p._id}`).set(adminAuth).send({ price })).status, 400);
    }
    assert.equal((await request(app).post("/api/admin/products").set(adminAuth).send({ ...body, price: 1 })).status, 201);
});
await test("search input is treated literally (no regex injection)", async () => {
    const t = Date.now();
    const res = await request(app).get("/api/products").query({ search: "(a+)+$".repeat(5) });
    assert.equal(res.status, 200);
    assert.ok(Date.now() - t < 2000);
    const list = await request(app).get("/api/products").query({ page: 1, limit: 100000 });
    assert.equal(list.status, 200);
    assert.ok(!("reviews" in (list.body.products[0] || {})));
});
await test("admin product stock edit is rejected if orders changed stock meanwhile", async () => {
    const p = await makeProduct();
    const res = await request(app).put(`/api/admin/products/${p._id}`).set(adminAuth)
        .send({ sizes: JSON.stringify(["S", "M"]), sizeStock: JSON.stringify({ S: 10, M: 10 }), expectedStock: 999 });
    assert.equal(res.status, 409);
    const ok = await request(app).put(`/api/admin/products/${p._id}`).set(adminAuth)
        .send({ sizes: JSON.stringify(["S", "M"]), sizeStock: JSON.stringify({ S: 10, M: 4 }), expectedStock: 7 });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.stock, 14);
    // lower-case sizes are stored as the same size the shop already has
    const lower = await request(app).put(`/api/admin/products/${p._id}`).set(adminAuth)
        .send({ sizes: JSON.stringify(["s", "m"]), sizeStock: JSON.stringify({ s: 3, m: 4 }), expectedStock: 14 });
    assert.equal(lower.status, 200, JSON.stringify(lower.body));
    assert.deepEqual(lower.body.sizes, ["S", "M"]);
    assert.deepEqual(lower.body.sizeStock.map((e) => [e.size, e.stock]), [["S", 3], ["M", 4]]);
    const bad = await request(app).put(`/api/admin/products/${p._id}`).set(adminAuth).send({ category: "hat" });
    assert.equal(bad.status, 400);
});

await test("a stock edit is rejected when sizes moved even though the total did not", async () => {
    const p = await makeProduct();
    const save = (body) => request(app).put(`/api/admin/products/${p._id}`).set(adminAuth)
        .send({ sizes: JSON.stringify(["S", "M"]), ...body });
    await save({ sizeStock: JSON.stringify({ S: 5, M: 5 }) });
    // The form is open with S 5, M 5. Meanwhile one M sells and one S comes back.
    await Product.updateOne({ _id: p._id }, { $set: { sizeStock: [{ size: "S", stock: 6 }, { size: "M", stock: 4 }] } });
    const stale = await save({ sizeStock: JSON.stringify({ S: 5, M: 5 }), expectedStock: 10, expectedSizeStock: JSON.stringify({ S: 5, M: 5 }) });
    assert.equal(stale.status, 409, JSON.stringify(stale.body));
    const fresh = await save({ sizeStock: JSON.stringify({ S: 8, M: 4 }), expectedStock: 10, expectedSizeStock: JSON.stringify({ S: 6, M: 4 }) });
    assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
    assert.equal(fresh.body.stock, 12);
});

console.log("\nLegacy data migration");
await test("pre-existing paid order without flags restores stock exactly once", async () => {
    const u = await makeUser();
    const p = await makeProduct({ sizes: ["M"], sizeStock: [], stock: 5 });
    const legacy = await Order.collection.insertOne({
        userId: u.user._id, razorpayOrderId: "order_LEGACY1", razorpayPaymentId: "pay_legacy", invoiceNumber: "EXT-20260101-1234",
        items: [{ productId: p._id, name: "Shirt", price: 1000, quantity: 2, size: "M" }], totalAmount: 2000, shipping: 0, status: "paid", paidAt: new Date(), createdAt: new Date(),
    });
    await runStartupMigrations();
    assert.equal((await Order.findById(legacy.insertedId)).stockReserved, true);
    assert.equal((await request(app).post(`/api/orders/${legacy.insertedId}/cancel`).set(u.auth).send({})).status, 200);
    assert.equal(await stockOf(p._id), 7);
    await runStartupMigrations();
    assert.equal(await stockOf(p._id), 7);
});

console.log("\nOne-time codes");
await test("parallel wrong guesses can't exceed the attempt limit", async () => {
    const { saveOtp, verifyOtp } = await imp("utils/otpStore.js");
    await saveOtp("race@example.com", "123456", "reset");
    const guesses = await Promise.all([...Array(20)].map((_, i) => verifyOtp("race@example.com", String(200000 + i), "reset")));
    assert.ok(guesses.every((g) => !g.valid));
    const checked = guesses.filter((g) => g.message.startsWith("Invalid code")).length;
    assert.equal(checked, 5, `${checked} guesses were compared against the code`);
    assert.equal((await verifyOtp("race@example.com", "123456", "reset")).valid, false); // locked after 5
});

await test("two code requests at the same moment send only one code", async () => {
    const { saveOtp } = await imp("utils/otpStore.js");
    const results = await Promise.all([1, 2, 3].map(() => saveOtp("twice@example.com", "111111", "signup")));
    assert.equal(results.filter((r) => r.success).length, 1);
});

await test("admin uploads go through temp files that are removed afterwards", async () => {
    const fs = await import("node:fs");
    const os = await import("node:os");
    const tmpFiles = () => new Set(fs.readdirSync(os.tmpdir()).filter((n) => /^[0-9a-f]{32}$/.test(n)));
    const before = tmpFiles();
    const r = await request(app).post("/api/admin/products").set(adminAuth)
        .field("name", "Upload").field("category", "shirt").field("price", "100").field("sizes", JSON.stringify(["M"]))
        .attach("images", Buffer.from("fake-png"), { filename: "a.png", contentType: "image/png" });
    assert.equal(r.status, 400); // Cloudinary is not configured in tests
    await new Promise((res) => setTimeout(res, 100));
    assert.deepEqual([...tmpFiles()].filter((n) => !before.has(n)), []);
});

await test("admins sign in through the normal login; the separate admin logins are gone", async () => {
    assert.equal((await request(app).post("/api/auth/admin-login").send({ username: "boss", password: "correct horse battery" })).status, 404);
    assert.equal((await request(app).post("/api/auth/admin-google").send({ credential: "x" })).status, 404);
    const boss = await makeUser({ role: "admin" });
    const login = await request(app).post("/api/auth/login").send({ email: boss.user.email, password: "password123" });
    assert.equal(login.body.user.role, "admin");
    const { exp, iat } = JSON.parse(Buffer.from(login.body.token.split(".")[1], "base64url"));
    assert.equal(exp - iat, 12 * 3600); // admin rights get a 12-hour session
    assert.equal((await request(app).get("/api/orders/admin").set({ Authorization: `Bearer ${login.body.token}` })).status, 200);
    const shopper = await makeUser();
    const plain = await request(app).post("/api/auth/login").send({ email: shopper.user.email, password: "password123" });
    assert.equal(JSON.parse(Buffer.from(plain.body.token.split(".")[1], "base64url")).exp - JSON.parse(Buffer.from(plain.body.token.split(".")[1], "base64url")).iat, 7 * 24 * 3600);
    assert.equal((await request(app).get("/api/orders/admin").set({ Authorization: `Bearer ${plain.body.token}` })).status, 403);
});

await test("unpaid orders without a deadline are expired after startup", async () => {
    const u = await makeUser();
    const legacy = await Order.collection.insertOne({ userId: u.user._id, razorpayOrderId: "order_NODEADLINE", items: [], totalAmount: 100, status: "created", createdAt: new Date("2026-04-03") });
    await runStartupMigrations();
    await expireStaleOrders();
    assert.equal((await Order.findById(legacy.insertedId)).status, "failed");
});

console.log("\nSize case migration");
await test("lowercase sizes saved earlier are upper-cased everywhere", async () => {
    const { default: Cart } = await imp("models/Cart.js");
    const u = await makeUser();
    const p = await Product.collection.insertOne({ name: "Old", category: "shirt", price: 500, imageUrl: "https://x/y.jpg", sizes: ["s", "M"], sizeStock: [{ size: "s", stock: 2 }, { size: "M", stock: 1 }], stock: 3 });
    await Cart.collection.insertOne({ userId: u.user._id, items: [{ productId: p.insertedId, size: "s", quantity: 1 }] });
    const o = await Order.collection.insertOne({ userId: u.user._id, razorpayOrderId: "order_CASE1", items: [{ productId: p.insertedId, name: "Old", price: 500, quantity: 1, size: "s" }], totalAmount: 500, status: "paid", stockReserved: true, createdAt: new Date() });
    await runStartupMigrations();
    const prod = await Product.findById(p.insertedId).lean();
    assert.deepEqual(prod.sizes, ["S", "M"]);
    assert.deepEqual(prod.sizeStock.map((e) => e.size), ["S", "M"]);
    assert.equal((await Cart.findOne({ userId: u.user._id }).lean()).items[0].size, "S");
    assert.equal((await Order.findById(o.insertedId).lean()).items[0].size, "S");
    // a cancel now restocks the real size
    assert.equal((await request(app).post(`/api/orders/${o.insertedId}/cancel`).set(u.auth).send({})).status, 200);
    assert.equal((await Product.findById(p.insertedId).lean()).sizeStock.find((e) => e.size === "S").stock, 3);
});

console.log("\nFailure paths");
await test("a database error in the webhook gives a 500 for Razorpay to retry, not a crash", async () => {
    const { default: WebhookEvent } = await imp("models/WebhookEvent.js");
    const original = WebhookEvent.create;
    WebhookEvent.create = async () => { throw new Error("Atlas failover"); };
    try {
        const res = await webhook({ event: "payment.failed", payload: {} }, "evt_db_down");
        assert.equal(res.status, 500);
    } finally {
        WebhookEvent.create = original;
    }
    assert.equal((await webhook({ event: "payment.failed", payload: {} }, "evt_db_down")).status, 200); // the retry works
});
await test("a paid order that missed its invoice is finished by the next confirmation", async () => {
    const { default: Counter } = await imp("models/Counter.js");
    const u = await makeUser();
    const p = await makeProduct();
    const res = await checkout(u.auth, [{ productId: p._id, size: "M", quantity: 1 }]);
    const original = Counter.findOneAndUpdate;
    Counter.findOneAndUpdate = async () => { throw new Error("database blip"); };
    let verify;
    try {
        verify = await request(app).post("/api/payment/razorpay/verify").send(pay(res.body.orderId));
    } finally {
        Counter.findOneAndUpdate = original;
    }
    assert.equal(verify.status, 500);
    const stuck = await Order.findOne({ razorpayOrderId: res.body.orderId });
    assert.equal(stuck.status, "paid");
    assert.equal(stuck.invoiceNumber, undefined);
    const evt = { event: "payment.captured", payload: { payment: { entity: { id: stuck.razorpayPaymentId, order_id: res.body.orderId } } } };
    assert.equal((await webhook(evt, "evt_finish_1")).status, 200);
    assert.match((await Order.findOne({ razorpayOrderId: res.body.orderId })).invoiceNumber, /^EXT-\d{4}-\d{6}$/);
});
await test("a refund stuck at pending with no gateway id can be retried, a fresh one cannot", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const order = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
    const set = (requestedAt) => Order.updateOne({ _id: order._id }, { $set: { status: "cancelled", refund: { status: "pending", amount: 1050, reason: "x", requestedAt } } });
    await set(new Date());
    assert.equal((await request(app).post(`/api/orders/${order._id}/refund`).set(adminAuth)).status, 400);
    await set(new Date(Date.now() - 60 * 60 * 1000));
    assert.equal((await request(app).post(`/api/orders/${order._id}/refund`).set(adminAuth)).status, 200);
    assert.equal((await Order.findById(order._id)).refund.status, "processed");
});

// The invoice font only has Latin letters, and a delivered COD order stays paid through returns
await test("checkout refuses letters the invoice cannot print; a delivered COD invoice stays paid", async () => {
    const { generateInvoicePDFBuffer } = await imp("utils/pdfGenerator.js");
    const { inflateSync } = await import("node:zlib");
    const p = await makeProduct();
    const u = await makeUser();
    const order = (shippingAddress) => request(app).post("/api/payment/cod/order").set(u.auth).send({ items: [{ productId: p._id, size: "M", quantity: 1 }], shippingAddress });
    for (const field of ["name", "street", "city", "state", "country"]) {
        const res = await order({ ...address, [field]: "\u0C30\u0C35\u0C3F" });
        assert.equal(res.status, 400, field);
        assert.match(res.body.message, /English letters/);
    }
    assert.equal((await order({ ...address, name: "Ren\u00E9 D\u2019Souza", street: "12\u201314 M.G. Road" })).status, 201);

    const printed = async (extra) => {
        const pdf = (await generateInvoicePDFBuffer({ paymentMethod: "cod", totalAmount: 999, items: [], shippingAddress: address, ...extra })).toString("latin1");
        return [...pdf.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map((m) => { try { return inflateSync(Buffer.from(m[1], "latin1")).toString("latin1"); } catch { return ""; } }).join("");
    };
    for (const status of ["delivered", "return-requested", "exchanged"]) assert.match(await printed({ status, deliveredAt: new Date() }), /TOTAL PAID/, status);
    assert.match(await printed({ status: "shipped" }), /PAYABLE ON DELIVERY/);
    // An account name in another script falls back to the delivery name
    assert.match(await printed({ status: "shipped", userName: "\u0C30\u0C35\u0C3F", shippingAddress: { ...address, name: "Ravi Kumar" } }), /\(Ravi Kumar\) Tj[\s\S]*\(Ravi Kumar\) Tj/);
});

await test("invoice PDF downloads for the owner and an admin only, and bill templates render cleanly", async () => {
    const u = await makeUser();
    const other = await makeUser();
    const p = await makeProduct();
    const order = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
    const get = (auth) => request(app).get(`/api/orders/${order._id}/invoice`).set(auth || {}).buffer().parse((res, cb) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
    const mine = await get(u.auth);
    assert.equal(mine.status, 200);
    assert.match(mine.headers["content-type"], /application\/pdf/);
    assert.equal(mine.body.subarray(0, 5).toString(), "%PDF-");
    assert.ok(mine.body.length > 10000, "invoice PDF should contain rendered content");
    assert.equal((await get(adminAuth)).status, 200);
    assert.equal((await get(other.auth)).status, 404);
    assert.equal((await get()).status, 401);

    // Verify PDF & email bill rendering on discounted, shipped, refunded, and HTML-special-char inputs
    const { generateInvoicePDFBuffer } = await imp("utils/pdfGenerator.js");
    const { buildOrderConfirmationHtml, buildOrderConfirmationText, buildStatusEmailHtml } = await imp("utils/emailTemplates.js");
    const richOrder = {
        invoiceNumber: "EXT-2026-999999",
        status: "cancelled",
        userName: "A <script>alert(1)</script> Buyer",
        userEmail: "buyer@example.com",
        razorpayPaymentId: "pay_test_rich",
        paidAt: new Date("2026-12-21T10:00:00Z"),
        carrierName: "Blue Dart",
        trackingNumber: "BD123456789IN",
        shippingAddress: { name: "A Buyer", phone: "+91 98765 43210", street: "Road 12, Banjara Hills", city: "Hyderabad", state: "Telangana", pincode: "500034", country: "India" },
        items: [{ name: "Tailored Linen Shirt", size: "L", quantity: 2, price: 1299 }],
        discountAmount: 200,
        couponCode: "SAVE200",
        totalAmount: 2398,
        shipping: 99,
        refund: { status: "processed", amount: 2497, razorpayRefundId: "rfnd_test_rich" },
    };
    const richPdf = await generateInvoicePDFBuffer(richOrder);
    assert.equal(richPdf.subarray(0, 5).toString(), "%PDF-");
    assert.ok(richPdf.length > 10000);
    const html = buildOrderConfirmationHtml(richOrder);
    const text = buildOrderConfirmationText(richOrder);
    const statusHtml = buildStatusEmailHtml(richOrder, "Order shipped", ["Your parcel is on the way."]);
    assert.ok(!html.includes("<script>"), "email HTML must escape customer fields");
    assert.match(html, /GSTIN/);
    assert.match(html, /inclusive of applicable GST/i);
    assert.match(text, /GSTIN/);
    assert.match(statusHtml, /BD123456789IN/);
});

console.log("\nCatalogue filters");
await test("size filter means in stock in that size; facets leave their own filter out", async () => {
    await Product.deleteMany({});
    await makeProduct({ name: "Navy M gone", color: "Navy", sizeStock: [{ size: "S", stock: 2 }, { size: "M", stock: 0 }], stock: 2 });
    await makeProduct({ name: "Navy on sale", color: "Navy", price: 400, originalPrice: 800 });
    await makeProduct({ name: "White", color: "White", category: "trouser", sizes: ["32"], sizeStock: [], stock: 3 });
    const list = async (q) => (await request(app).get("/api/products").query({ ...q, page: 1 })).body;

    assert.deepEqual((await list({ size: "M" })).products.map((p) => p.name), ["Navy on sale"]);
    assert.equal((await list({ size: "32" })).total, 1); // legacy shared stock
    assert.equal((await list({ color: "Navy", onSale: "true" })).total, 1);
    assert.equal((await list({ maxPrice: "500" })).total, 1);

    const f = (await request(app).get("/api/products/facets").query({ category: "shirt", color: "White" })).body;
    assert.equal(f.total, 0);
    assert.deepEqual(f.color, [{ value: "Navy", count: 2 }]); // color counts ignore the color filter itself
    assert.deepEqual(f.size, []);
    const b = (await request(app).get("/api/products/facets").query({ bands: "0,500,1000" })).body.bands;
    assert.deepEqual(b, { 0: 1, 1000: 2 }); // 400 under 500, two at 1000
    // Dynamic priceRange, priceSlabs, and priceHistogram adapt automatically (including all-₹1000+ catalogs)
    await makeProduct({ name: "Premium Linen", category: "trouser", price: 2400 });
    await makeProduct({ name: "Tailored Wool", category: "trouser", price: 3200 });
    const tf = (await request(app).get("/api/products/facets").query({ category: "trouser" })).body;
    assert.equal(tf.priceRange.min, 1000);
    assert.equal(tf.priceRange.max, 3200);
    assert.equal(tf.priceSlabs.length, 3);
    assert.equal(tf.priceSlabs.reduce((sum, s) => sum + s.count, 0), 3);
    assert.equal(tf.priceHistogram.length, 12);
    assert.equal((await request(app).get("/api/products/facets").query({ bands: "500,0" })).status, 400);
    assert.equal((await request(app).get("/api/products?sort=constructor")).status, 200);
    assert.equal((await request(app).get("/api/products").query("size[$gt]=a")).status, 400);
});

console.log("\nAPI access guard");
await test("blocks disallowed origins, direct browser navigation, and unauthorized production scrapers", async () => {
    // Disallowed Origin is blocked before hitting the route
    assert.equal((await request(app).get("/api/products").set("Origin", "https://evil.example")).status, 403);
    // Direct browser tab navigation to JSON endpoint is blocked
    assert.equal((await request(app).get("/api/products").set("Sec-Fetch-Mode", "navigate").set("Sec-Fetch-Dest", "document")).status, 403);
    // robots.txt disallows crawling the API host
    const robots = await request(app).get("/robots.txt");
    assert.equal(robots.status, 200);
    assert.match(robots.text, /Disallow: \//);
    // X-Robots-Tag prevents indexing API responses
    const okRes = await request(app).get("/api/products");
    assert.equal(okRes.status, 200);
    assert.match(okRes.headers["x-robots-tag"] || "", /noindex/);

    // Verify strict production guard behavior directly
    const strictGuard = createApiGuard({ allowedOrigins: ["https://www.extractmenswear.com"], strict: true });
    const runGuard = (headers, path = "/products", method = "GET") => {
        let nextCalled = false;
        let status = 200;
        const req = { method, path, headers };
        const res = { status(code) { status = code; return { json() {} }; } };
        strictGuard(req, res, () => { nextCalled = true; });
        return { nextCalled, status };
    };

    // curl / script without Origin or custom header → 403
    assert.equal(runGuard({ "user-agent": "curl/8.4.0" }).status, 403);
    // Right Origin, missing X-Requested-With → 403
    assert.equal(runGuard({ origin: "https://www.extractmenswear.com", "user-agent": "Mozilla/5.0" }).status, 403);
    // Right Origin + X-Requested-With, but scraper User-Agent → 403
    assert.equal(runGuard({ origin: "https://www.extractmenswear.com", "x-requested-with": CLIENT_HEADER_VALUE, "user-agent": "python-requests/2.31" }).status, 403);
    // Right Origin + X-Requested-With + browser User-Agent → allowed
    assert.equal(runGuard({ origin: "https://www.extractmenswear.com", "x-requested-with": CLIENT_HEADER_VALUE, "user-agent": "Mozilla/5.0 Chrome/130.0" }).nextCalled, true);
    // Same-origin proxied GET using Referer + X-Requested-With + browser User-Agent → allowed
    assert.equal(runGuard({ referer: "https://www.extractmenswear.com/shirts", "x-requested-with": CLIENT_HEADER_VALUE, "user-agent": "Mozilla/5.0 Safari/605.1" }).nextCalled, true);
    // Razorpay redirect callback stays exempt even with navigate mode
    assert.equal(runGuard({ origin: "https://api.razorpay.com", "sec-fetch-mode": "navigate", "user-agent": "Mozilla/5.0" }, "/payment/razorpay/callback", "POST").nextCalled, true);
});

console.log("\nContact tickets");
await test("a contact message gets a ticket the sender can track and only an admin can update", async () => {
    const send = (email) => request(app).post("/api/contact").send({ name: "Ticket Tester", email, message: "Where is my parcel?" });
    const track = (body) => request(app).post("/api/contact/track").send(body);
    const first = await send("Ticket.Tester@Example.com");
    const second = await send("other@example.com");
    assert.equal(first.status, 201);
    assert.match(first.body.ticketNumber, /^TKT-\d{4}-\d{6}$/);
    assert.notEqual(first.body.ticketNumber, second.body.ticketNumber);

    const { ticketNumber, id } = first.body;
    const found = await track({ ticketNumber: ticketNumber.toLowerCase(), email: "ticket.tester@example.com" });
    assert.equal(found.status, 200);
    assert.equal(found.body.status, "received");
    assert.equal(found.body.message, undefined);
    assert.equal((await track({ ticketNumber, email: "other@example.com" })).status, 404);
    assert.equal((await track({ ticketNumber: { $ne: null }, email: { $ne: null } })).status, 400);

    const shopper = await makeUser();
    const setStatus = (auth, status) => request(app).put(`/api/admin/messages/${id}`).set(auth).send({ status });
    assert.equal((await request(app).get("/api/admin/messages").set(shopper.auth)).status, 403);
    assert.equal((await setStatus(shopper.auth, "resolved")).status, 403);
    assert.equal((await setStatus(adminAuth, "nonsense")).status, 400);
    assert.equal((await setStatus(adminAuth, "resolved")).status, 200);
    assert.equal((await track({ ticketNumber, email: "ticket.tester@example.com" })).body.status, "resolved");
    const list = await request(app).get("/api/admin/messages").set(adminAuth);
    assert.ok(list.body.some((m) => m.ticketNumber === ticketNumber && m.message === "Where is my parcel?"));
});

await test("the sender is emailed the ticket number, without the text they typed", async () => {
    const sent = [];
    const originalFetch = globalThis.fetch;
    Object.assign(process.env, { BREVO_API_KEY: "test", EMAIL_FROM: "shop@test.dev", ADMIN_NOTIFY_EMAIL: "team@test.dev" });
    globalThis.fetch = async (_url, opts) => { sent.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({}) }; };
    try {
        const res = await request(app).post("/api/contact").send({ name: "Buy Pills", email: "writer@example.com", message: "https://spam.example" });
        assert.equal(res.status, 201);
        await new Promise((r) => setTimeout(r, 300));
        const mine = sent.filter((m) => m.to[0].email === "writer@example.com");
        assert.equal(mine.length, 1);
        assert.ok(mine[0].subject.includes(res.body.ticketNumber));
        assert.ok(JSON.stringify(mine[0]).includes("/contact"));
        assert.ok(!/Buy Pills|spam\.example/.test(JSON.stringify(mine[0])));
        assert.equal(sent.filter((m) => m.to[0].email === "team@test.dev").length, 1);

        globalThis.fetch = async () => { throw new Error("mail down"); };
        assert.equal((await request(app).post("/api/contact").send({ name: "A", email: "writer@example.com", message: "Hi" })).status, 201);
    } finally {
        globalThis.fetch = originalFetch;
        delete process.env.BREVO_API_KEY;
        delete process.env.EMAIL_FROM;
        delete process.env.ADMIN_NOTIFY_EMAIL;
    }
});

console.log("\nSEO sitemap & audit regression checks");
await test("sitemap.xml serves static pages and live product URLs, rupeesInWords rounds paise cleanly, and refund webhook stores amount", async () => {
    const p = await makeProduct({ name: "Sitemap Linen Shirt", shippingCost: 75 });
    const sm = await request(app).get("/sitemap.xml");
    assert.equal(sm.status, 200);
    assert.match(sm.headers["content-type"], /xml/);
    assert.match(sm.text, /\/shirts<\/loc>/);
    assert.match(sm.text, new RegExp(`/product/${p._id}</loc>`));

    // rupeesInWords handles fractional paise rounding to 100 cleanly
    const { rupeesInWords } = await imp("utils/pdfGenerator.js");
    assert.equal(rupeesInWords(123.996), "Rupees One Hundred Twenty Four Only");
    assert.equal(rupeesInWords(1050.5), "Rupees One Thousand Fifty and Fifty Paise Only");
    assert.equal(rupeesInWords(0), "Rupees Zero Only");

    // Checkout order creation returns shippingCost in items, refund webhook populates refund.amount,
    // and return-approved can close back to delivered while legacy exchange approval is blocked
    const u = await makeUser();
    const orderRes = await checkout(u.auth, [{ productId: p._id, size: "M", quantity: 1 }]);
    assert.equal(orderRes.status, 200);
    assert.equal(orderRes.body.items[0].shippingCost, 75);
    const verified = await request(app).post("/api/payment/razorpay/verify").send(pay(orderRes.body.orderId));
    assert.equal(verified.status, 200);
    const ord = await Order.findById(verified.body.orderId);
    await Order.updateOne({ _id: ord._id }, { $set: { status: "return-approved" } });
    const closeRet = await request(app).put(`/api/orders/${ord._id}/status`).set(adminAuth).send({ status: "delivered" });
    assert.equal(closeRet.status, 200);
    assert.equal((await Order.findById(ord._id)).returnRejected, true);

    await Order.updateOne({ _id: ord._id }, { $set: { status: "exchange-requested" } });
    assert.equal((await request(app).put(`/api/orders/${ord._id}/status`).set(adminAuth).send({ status: "exchanged" })).status, 409);
    assert.equal((await request(app).put(`/api/orders/${ord._id}/status`).set(adminAuth).send({ status: "delivered" })).status, 200);

    // Dashboard-triggered refund webhook sets refund.amount in rupees
    const wh = await webhook(
        { event: "refund.processed", payload: { refund: { entity: { id: "rfnd_dash_1", payment_id: ord.razorpayPaymentId, amount: 107500 } } } },
        "evt_refund_amount_1",
    );
    assert.equal(wh.status, 200);
    assert.equal((await Order.findById(ord._id)).refund.amount, 1075);

    // Optional Cloud Scheduler cron endpoint is 404 when unconfigured, 401 on bad token, 200 on valid CRON_SECRET
    delete process.env.CRON_SECRET;
    assert.equal((await request(app).post("/api/internal/expire-orders")).status, 404);
    process.env.CRON_SECRET = "cron_test_secret_at_least_24_chars_ok";
    try {
        assert.equal((await request(app).post("/api/internal/expire-orders")).status, 401);
        assert.equal((await request(app).post("/api/internal/expire-orders").set("Authorization", "Bearer wrong_secret")).status, 401);
        const okCron = await request(app).post("/api/internal/expire-orders").set("Authorization", `Bearer ${process.env.CRON_SECRET}`);
        assert.equal(okCron.status, 200);
        assert.equal(okCron.body.ok, true);
    } finally {
        delete process.env.CRON_SECRET;
    }

    // Reviving a superseded/failed order with a oncePerUser coupon cannot bypass coupon limits
    const p2 = await makeProduct({ name: "Coupon Guard Shirt", price: 1000 });
    await Coupon.create({ code: "ONCEONLY", discountType: "percentage", discountValue: 10, oncePerUser: true, isActive: true });
    const u2 = await makeUser();
    const firstTry = await checkout(u2.auth, [{ productId: p2._id, size: "M", quantity: 1 }], { couponCode: "ONCEONLY" });
    assert.equal(firstTry.status, 200);
    // Second checkout supersedes firstTry (marking firstTry failed and releasing its coupon claim)
    const secondTry = await checkout(u2.auth, [{ productId: p2._id, size: "M", quantity: 1 }], { couponCode: "ONCEONLY" });
    assert.equal(secondTry.status, 200);
    // Pay the second order (consumes ONCEONLY for u2)
    const paidSecond = await request(app).post("/api/payment/razorpay/verify").send(pay(secondTry.body.orderId));
    assert.equal(paidSecond.status, 200);
    // Now attempt to pay the old superseded Razorpay order ID: must return 409, cancel & refund instead of reviving paid
    const paidFirst = await request(app).post("/api/payment/razorpay/verify").send(pay(firstTry.body.orderId));
    assert.equal(paidFirst.status, 409);
    assert.match(paidFirst.body.message || "", /coupon/i);
    const oldOrd = await Order.findOne({ razorpayOrderId: firstTry.body.orderId });
    assert.equal(oldOrd.status, "cancelled");
    assert.equal(oldOrd.refund?.amount, 950);
    assert.equal((await Coupon.findOne({ code: "ONCEONLY" })).usedCount, 1);

    // Oversized page query parameter is capped cleanly (no BSON skip 500)
    const bigPage = await request(app).get("/api/products?page=999999999999999999&limit=12");
    assert.equal(bigPage.status, 200);
    assert.deepEqual(bigPage.body.products, []);

    // razorpayCallback rejects non-string razorpay_payment_id array payloads
    const badCb = await request(app)
        .post("/api/payment/razorpay/callback")
        .type("form")
        .send("razorpay_order_id=order_x&razorpay_payment_id[]=pay_1&razorpay_signature=" + "a".repeat(64));
    assert.equal(badCb.status, 303);
    assert.match(badCb.headers.location || "", /\/orders\?payment=pending/);
});

console.log("\nCompetitive-review features (Store Profile, COD, Guest Checkout, Fit & Alerts)");
await test("admin storeProfile & cod settings validate, persist, and expose publicly", async () => {
    // Reject bad GSTIN & bad URL
    const badGstin = await request(app).put("/api/admin/settings").set(adminAuth).send({ key: "storeProfile", value: { gstin: "INVALID" } });
    assert.equal(badGstin.status, 400);
    const badUrl = await request(app).put("/api/admin/settings").set(adminAuth).send({ key: "storeProfile", value: { instagramUrl: "javascript:alert(1)" } });
    assert.equal(badUrl.status, 400);

    // Save valid store profile & COD settings
    const saveProf = await request(app).put("/api/admin/settings").set(adminAuth).send({
        key: "storeProfile",
        value: {
            legalName: "EXTRACT Menswear Pvt Ltd",
            gstin: "36ANOPH4936K1ZI",
            officeAddress: "Banjara Hills, Hyderabad, Telangana 500034",
            grievanceOfficerName: "Ravi Kumar",
            grievanceOfficerEmail: "grievance@extractmenswear.com",
            grievanceOfficerPhone: "+91 63030 87021",
            countryOfOrigin: "India",
            manufacturer: "EXTRACT Menswear, Hyderabad",
            whatsappNumber: "916303087021",
            instagramUrl: "https://instagram.com/extractmenswear",
        },
    });
    assert.equal(saveProf.status, 200);

    const saveCod = await request(app).put("/api/admin/settings").set(adminAuth).send({
        key: "cod",
        value: { enabled: true, fee: 49, maxOrderAmount: 2500 },
    });
    assert.equal(saveCod.status, 200);

    const pub = await request(app).get("/api/settings/storefront");
    assert.equal(pub.status, 200);
    assert.equal(pub.body.storeProfile.grievanceOfficerName, "Ravi Kumar");
    assert.equal(pub.body.cod.enabled, true);
    assert.equal(pub.body.cod.fee, 49);
    assert.equal(pub.body.cod.maxOrderAmount, 2500);
});

await test("guest checkout works end-to-end with token-gated invoice access and order tracking", async () => {
    const p = await makeProduct({ name: "Guest Linen Shirt", price: 1100, shippingCost: 50 });
    const guestOrderRes = await request(app).post("/api/payment/razorpay/order").send({
        guestEmail: "guestbuyer@example.com",
        shippingAddress: { name: "Guest Buyer", phone: "9876543210", street: "10 MG Road", city: "Hyderabad", state: "Telangana", pincode: "500001", country: "India" },
        items: [{ productId: p._id, size: "M", quantity: 1 }],
    });
    assert.equal(guestOrderRes.status, 200);
    assert.ok(guestOrderRes.body.guestToken, "guest checkout must return a guestToken");
    assert.ok(guestOrderRes.body.orderDbId, "guest checkout must return orderDbId");

    // Verify payment completes the guest order
    const verifyRes = await request(app).post("/api/payment/razorpay/verify").send(pay(guestOrderRes.body.orderId));
    assert.equal(verifyRes.status, 200);
    const { orderId, invoiceNumber } = verifyRes.body;
    assert.match(invoiceNumber, /^EXT-\d{4}-\d{6}$/);

    // Guest order & invoice PDF require the exact X-Guest-Token
    assert.equal((await request(app).get(`/api/orders/${orderId}`)).status, 401);
    assert.equal((await request(app).get(`/api/orders/${orderId}`).set("X-Guest-Token", "wrong_token")).status, 401);
    const okOrder = await request(app).get(`/api/orders/${orderId}`).set("X-Guest-Token", guestOrderRes.body.guestToken);
    assert.equal(okOrder.status, 200);
    assert.equal(okOrder.body.isGuest, true);

    const pdfRes = await request(app)
        .get(`/api/orders/${orderId}/invoice`)
        .set("X-Guest-Token", guestOrderRes.body.guestToken)
        .buffer()
        .parse((res, cb) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.body.subarray(0, 5).toString(), "%PDF-");

    // Public guest tracking endpoint matches invoiceNumber + email only
    assert.equal((await request(app).post("/api/orders/track").send({ invoiceNumber, email: "other@example.com" })).status, 404);
    const tracked = await request(app).post("/api/orders/track").send({ invoiceNumber, email: "guestbuyer@example.com" });
    assert.equal(tracked.status, 200);
    assert.equal(tracked.body.invoiceNumber, invoiceNumber);
    assert.equal(tracked.body.status, "paid");
    assert.equal(tracked.body.shippingSummary.pincode, "500001");
    assert.equal(tracked.body.shippingAddress, undefined, "tracking response must not leak street/phone PII");
});

await test("COD checkout enforces cap/toggle, reserves stock, adds codFee, and cancels without Razorpay refund", async () => {
    await request(app).put("/api/admin/settings").set(adminAuth).send({ key: "cod", value: { enabled: true, fee: 49, maxOrderAmount: 2000 } });
    const p = await makeProduct({ name: "COD Cotton Shirt", price: 900, shippingCost: 0 });
    const expensive = await makeProduct({ name: "Expensive Blazer Shirt", price: 2500, shippingCost: 0 });
    const addr = { name: "COD Shopper", phone: "9876543210", street: "22 Jubilee Hills", city: "Hyderabad", state: "Telangana", pincode: "500033", country: "India" };

    // Over maxOrderAmount -> 400
    const overCap = await request(app).post("/api/payment/cod/order").send({
        guestEmail: "cod@example.com",
        shippingAddress: addr,
        items: [{ productId: expensive._id, size: "M", quantity: 1 }],
    });
    assert.equal(overCap.status, 400);

    // Valid COD order (signed-in shopper)
    const initialStock = (await Product.findById(p._id)).stock;
    const u = await makeUser();
    const codRes = await request(app).post("/api/payment/cod/order").set(u.auth).send({
        shippingAddress: addr,
        items: [{ productId: p._id, size: "M", quantity: 1 }],
    });
    assert.equal(codRes.status, 201);
    assert.equal(codRes.body.paymentMethod, "cod");
    assert.equal(codRes.body.summary.codFee, 49);
    const codOrder = await Order.findById(codRes.body.orderId);
    assert.equal(codOrder.status, "paid");
    assert.equal(codOrder.paymentMethod, "cod");
    assert.equal(codOrder.codFee, 49);
    assert.equal((await Product.findById(p._id)).stock, initialStock - 1);

    // Cancel COD order -> restores stock cleanly, skips Razorpay refund
    const cancelRes = await request(app).post(`/api/orders/${codOrder._id}/cancel`).set(u.auth).send({ reason: "Changed mind" });
    assert.equal(cancelRes.status, 200);
    assert.equal((await Product.findById(p._id)).stock, initialStock);
    const cancelled = await Order.findById(codOrder._id);
    assert.equal(cancelled.status, "cancelled");
    assert.equal(cancelled.refund?.razorpayRefundId, undefined);

    // Disabled COD -> 400
    await request(app).put("/api/admin/settings").set(adminAuth).send({ key: "cod", value: { enabled: false, fee: 49, maxOrderAmount: 2000 } });
    const disabledCod = await request(app).post("/api/payment/cod/order").set(u.auth).send({
        shippingAddress: addr,
        items: [{ productId: p._id, size: "M", quantity: 1 }],
    });
    assert.equal(disabledCod.status, 400);
    // Restore default COD enabled
    await request(app).put("/api/admin/settings").set(adminAuth).send({ key: "cod", value: { enabled: true, fee: 49, maxOrderAmount: 3000 } });
});

await test("stock alerts, newsletter signup, review fitRating, and brand/fit facets work cleanly", async () => {
    const p = await makeProduct({
        name: "Peter England Slim Oxford",
        brand: "Peter England",
        fit: "Slim Fit",
        pattern: "Solid",
        collar: "Button-Down",
        sleeve: "Full Sleeve",
        modelInfo: "Model is 6'0\" and wears size L",
        sizes: ["M", "L"],
        sizeStock: [{ size: "M", stock: 2 }, { size: "L", stock: 0 }],
        stock: 2,
    });

    // Brand / fit / pattern / collar / sleeve filters & facets
    const brandList = await request(app).get("/api/products").query({ category: "shirt", brand: "Peter England", fit: "Slim Fit" });
    assert.equal(brandList.status, 200);
    assert.ok(brandList.body.some((x) => String(x._id) === String(p._id)));
    const facetRes = await request(app).get("/api/products/facets").query({ category: "shirt" });
    assert.equal(facetRes.status, 200);
    assert.ok(facetRes.body.brand.some((b) => b.value === "Peter England"));
    assert.ok(facetRes.body.fit.some((f) => f.value === "Slim Fit"));

    // Back-in-stock alert for sold-out size L
    const alertRes = await request(app).post(`/api/products/${p._id}/stock-alert`).send({ email: "alertuser@example.com", size: "L" });
    assert.equal(alertRes.status, 200);
    assert.equal(alertRes.body.ok, true);
    // Reject alert on in-stock size M
    const inStockAlert = await request(app).post(`/api/products/${p._id}/stock-alert`).send({ email: "alertuser@example.com", size: "M" });
    assert.equal(inStockAlert.status, 400);

    // Newsletter subscribe (idempotent + validates email)
    assert.equal((await request(app).post("/api/newsletter/subscribe").send({ email: "not-an-email" })).status, 400);
    const sub1 = await request(app).post("/api/newsletter/subscribe").send({ email: "fan@example.com", source: "footer" });
    assert.equal(sub1.status, 201);
    const sub2 = await request(app).post("/api/newsletter/subscribe").send({ email: "fan@example.com", source: "footer" });
    assert.equal(sub2.status, 201);

    // Review with fitRating persists and returns fitRating (requires delivered order)
    const u = await makeUser();
    const ord = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
    await Order.updateOne({ _id: ord._id }, { $set: { status: "delivered", deliveredAt: new Date() } });
    const revRes = await request(app).post(`/api/products/${p._id}/reviews`).set(u.auth).send({
        rating: 5,
        comment: "Great slim fit and fabric",
        fitRating: "true",
    });
    assert.equal(revRes.status, 201);
    assert.equal(revRes.body.reviews[0].fitRating, "true");
});

await test("a webhook is only marked handled after the work is done, so a crash mid-way is retried", async () => {
    const { default: WebhookEvent } = await imp("models/WebhookEvent.js");
    const u = await makeUser();
    const p = await makeProduct();
    const res = await checkout(u.auth, [{ productId: p._id, size: "M", quantity: 1 }]);
    const { razorpay_payment_id } = pay(res.body.orderId);
    const evt = { event: "payment.captured", payload: { payment: { entity: { id: razorpay_payment_id, order_id: res.body.orderId } } } };
    const original = razorpay.payments.fetch;
    let markedEarly = null;
    razorpay.payments.fetch = async (id) => {
        markedEarly = !!(await WebhookEvent.exists({ _id: "evt_crash" }));
        return original(id);
    };
    try {
        assert.equal((await webhook(evt, "evt_crash")).status, 200);
    } finally {
        razorpay.payments.fetch = original;
    }
    assert.equal(markedEarly, false);
    assert.equal((await webhook(evt, "evt_crash")).body.duplicate, true);
});

const guestCheckout = (ip, email, items, path = "razorpay") =>
    request(app).post(`/api/payment/${path}/order`).set("X-Forwarded-For", ip)
        .send({ guestEmail: email, shippingAddress: { ...address, phone: `9${String(Math.random()).slice(2, 11)}` }, items });

await test("a guest order is limited to 10 pieces", async () => {
    const p = await makeProduct({ price: 100, sizeStock: [{ size: "S", stock: 0 }, { size: "M", stock: 50 }], stock: 50 });
    const over = await guestCheckout("10.0.0.1", "bulk@example.com", [{ productId: p._id, size: "M", quantity: 11 }]);
    assert.equal(over.status, 400, JSON.stringify(over.body));
    assert.equal(await stockOf(p._id, "M"), 50);
    assert.equal((await guestCheckout("10.0.0.1", "bulk@example.com", [{ productId: p._id, size: "M", quantity: 10 }])).status, 200);
});

await test("one connection can't hold stock under endless made-up guest emails", async () => {
    const p = await makeProduct({ price: 100, sizeStock: [{ size: "S", stock: 0 }, { size: "M", stock: 50 }], stock: 50 });
    const line = [{ productId: p._id, size: "M", quantity: 1 }];
    for (let i = 0; i < 5; i++) assert.equal((await guestCheckout("10.0.0.2", `hoard${i}@example.com`, line)).status, 200);
    assert.equal((await guestCheckout("10.0.0.2", "hoard5@example.com", line)).status, 429);
    assert.equal((await guestCheckout("10.0.0.2", "hoard6@example.com", line, "cod")).status, 429);
    assert.equal(await stockOf(p._id, "M"), 45);
    // Retrying with the same email replaces the old hold; other shoppers are unaffected
    assert.equal((await guestCheckout("10.0.0.2", "hoard0@example.com", line)).status, 200);
    assert.equal((await guestCheckout("10.0.0.3", "honest@example.com", line)).status, 200);
});

await test("parallel guest checkouts from one connection can't slip past the limit", async () => {
    const p = await makeProduct({ price: 100, sizeStock: [{ size: "S", stock: 0 }, { size: "M", stock: 50 }], stock: 50 });
    await Promise.all(Array.from({ length: 12 }, (_, i) =>
        guestCheckout("10.0.0.4", `burst${i}@example.com`, [{ productId: p._id, size: "M", quantity: 1 }])));
    assert.ok((await stockOf(p._id, "M")) >= 45);
});

await test("the team is emailed when a refund fails, at once or later from Razorpay", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const failing = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
    const later = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
    await request(app).put(`/api/orders/${later._id}/status`).set(adminAuth).send({ status: "cancelled" });

    const sent = [];
    const originalFetch = globalThis.fetch;
    Object.assign(process.env, { BREVO_API_KEY: "test", EMAIL_FROM: "shop@test.dev", ADMIN_NOTIFY_EMAIL: "team@test.dev" });
    globalThis.fetch = async (_url, opts) => { sent.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({}) }; };
    const toTeam = (order) => sent.filter((m) => m.to[0].email === "team@test.dev" && m.subject.includes(order.invoiceNumber));
    try {
        refundShouldFail = true;
        await request(app).put(`/api/orders/${failing._id}/status`).set(adminAuth).send({ status: "cancelled" });
        await Order.updateOne({ _id: later._id }, { $set: { "refund.status": "pending" } });
        await webhook({ event: "refund.failed", payload: { refund: { entity: { id: "rfnd_x", payment_id: later.razorpayPaymentId } } } }, "evt_refund_fail");
        await new Promise((r) => setTimeout(r, 300));
        assert.equal(toTeam(failing).length, 1);
        assert.equal(toTeam(later).length, 1);
    } finally {
        refundShouldFail = false;
        globalThis.fetch = originalFetch;
        delete process.env.BREVO_API_KEY;
        delete process.env.EMAIL_FROM;
        delete process.env.ADMIN_NOTIFY_EMAIL;
    }
});

await test("the shop gets one email per new order, paid online or cash on delivery", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const sent = [];
    const originalFetch = globalThis.fetch;
    Object.assign(process.env, { BREVO_API_KEY: "test", EMAIL_FROM: "shop@test.dev", ADMIN_NOTIFY_EMAIL: "team@test.dev" });
    globalThis.fetch = async (_url, opts) => { sent.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({}) }; };
    const toTeam = () => sent.filter((m) => m.to[0].email === "team@test.dev");
    try {
        const { body } = await checkout(u.auth, [{ productId: p._id, size: "M", quantity: 2 }]);
        await new Promise((r) => setTimeout(r, 200));
        assert.equal(toTeam().length, 0); // nothing until it is paid
        const proof = pay(body.orderId);
        await Promise.all([request(app).post("/api/payment/razorpay/verify").send(proof), request(app).post("/api/payment/razorpay/verify").send(proof)]);
        await request(app).post("/api/payment/razorpay/verify").send(proof);
        await new Promise((r) => setTimeout(r, 300));
        assert.equal(toTeam().length, 1);
        const paid = await Order.findOne({ razorpayOrderId: body.orderId }).lean();
        assert.ok(toTeam()[0].subject.includes(paid.invoiceNumber));
        assert.match(toTeam()[0].textContent, /Paid online: Rs\.2100[\s\S]*Shirt \(Size M\) x2[\s\S]*411001[\s\S]*9876543210/);
        assert.equal(toTeam()[0].replyTo.email, u.user.email);

        const cod = await request(app).post("/api/payment/cod/order").set(u.auth).send({ items: [{ productId: p._id, size: "S", quantity: 1 }], shippingAddress: address });
        assert.ok(cod.status < 300, JSON.stringify(cod.body));
        await new Promise((r) => setTimeout(r, 300));
        assert.equal(toTeam().length, 2);
        assert.match(toTeam()[1].subject, /^New COD order/);
        assert.match(toTeam()[1].textContent, /collect Rs\./);
    } finally {
        globalThis.fetch = originalFetch;
        delete process.env.BREVO_API_KEY;
        delete process.env.EMAIL_FROM;
        delete process.env.ADMIN_NOTIFY_EMAIL;
    }
});

console.log("\nCheckout safety");
await test("COD asks again when the total differs from what the shopper saw", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const body = { shippingAddress: address, items: [{ productId: p._id, size: "M", quantity: 1 }] };
    const changed = await request(app).post("/api/payment/cod/order").set(u.auth).send({ ...body, expectedTotal: 900 });
    assert.equal(changed.status, 409, JSON.stringify(changed.body));
    assert.equal(changed.body.code, "PRICE_CHANGED");
    assert.equal(await stockOf(p._id, "M"), 5);
    const agreed = await request(app).post("/api/payment/cod/order").set(u.auth).send({ ...body, expectedTotal: changed.body.summary.total });
    assert.equal(agreed.status, 201, JSON.stringify(agreed.body));
});

await test("the order is saved before Razorpay is called, and removed if Razorpay fails", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const original = razorpay.orders.create;
    let savedFirst = false;
    razorpay.orders.create = async () => {
        savedFirst = !!(await Order.findOne({ userId: u.user._id, stockReserved: true }));
        throw new Error("gateway down");
    };
    try {
        assert.equal((await checkout(u.auth, [{ productId: p._id, size: "M", quantity: 2 }])).status, 500);
    } finally {
        razorpay.orders.create = original;
    }
    assert.equal(savedFirst, true);
    assert.equal(await stockOf(p._id, "M"), 5);
    assert.equal(await Order.countDocuments({ userId: u.user._id }), 0);
});

await test("a forged payment-failed message can't cancel an order Razorpay still sees as live", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const res = await checkout(u.auth, [{ productId: p._id, size: "M", quantity: 1 }]);
    razorpay.orders.fetchPayments = async () => ({ items: [{ status: "authorized" }] });
    await request(app).post("/api/payment/razorpay/callback").type("form")
        .send({ "error[description]": "x", "error[metadata]": JSON.stringify({ order_id: res.body.orderId }) });
    assert.equal((await Order.findOne({ razorpayOrderId: res.body.orderId })).status, "created");
});

await test("knowing a guest's email is not enough to cancel their open checkout", async () => {
    const p = await makeProduct();
    const line = [{ productId: p._id, size: "M", quantity: 1 }];
    const victim = await guestCheckout("10.0.1.1", "victim@example.com", line);
    assert.equal(victim.status, 200);
    assert.equal((await guestCheckout("10.0.1.2", "victim@example.com", line)).status, 200);
    assert.equal((await Order.findOne({ razorpayOrderId: victim.body.orderId })).status, "created");
});

console.log("\nReturns, restock alerts, sorting, revenue");
const codOrder = async (u, p) => {
    const res = await request(app).post("/api/payment/cod/order").set(u.auth).send({ shippingAddress: address, items: [{ productId: p._id, size: "M", quantity: 1 }] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.orderId;
};
const setStatus = (id, status, extra = {}) => request(app).put(`/api/orders/${id}/status`).set(adminAuth).send({ status, ...extra });

await test("a returned COD order can be recorded as refunded by hand, once", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const id = await codOrder(u, p);
    const record = (body) => request(app).post(`/api/orders/${id}/refund`).set(adminAuth).send(body);
    for (const s of ["shipped", "delivered"]) assert.equal((await setStatus(id, s)).status, 200);
    assert.equal((await record({ reference: "UPI123" })).status, 400);
    await Order.updateOne({ _id: id }, { $set: { status: "return-approved" } });
    assert.equal((await setStatus(id, "returned")).status, 200);
    assert.equal((await record({})).status, 400, "a payment reference is required");
    const ok = await record({ reference: "UPI123" });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const order = await Order.findById(id);
    assert.equal(order.refund.status, "processed");
    assert.equal(order.refund.reference, "UPI123");
    assert.equal(order.refund.amount, order.totalAmount + order.shipping + order.codFee);
    assert.equal((await record({ reference: "UPI456" })).status, 409);
});

await test("an undelivered COD parcel was never paid, so there is nothing to refund", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    const id = await codOrder(u, p);
    await setStatus(id, "shipped");
    await setStatus(id, "returned");
    assert.equal((await request(app).post(`/api/orders/${id}/refund`).set(adminAuth).send({ reference: "UPI1" })).status, 400);
});

await test("COD money counts as revenue only once delivered", async () => {
    const revenue = async () => (await request(app).get("/api/orders/admin/stats").set(adminAuth)).body.revenue;
    const u = await makeUser();
    const p = await makeProduct();
    const before = await revenue();
    const id = await codOrder(u, p);
    assert.equal(await revenue(), before);
    await setStatus(id, "shipped");
    assert.equal(await revenue(), before);
    await setStatus(id, "delivered");
    assert.ok((await revenue()) > before);
});

await test("back-in-stock emails go out when an order releases stock, to everyone waiting", async () => {
    const { default: StockAlert } = await imp("models/StockAlert.js");
    const u = await makeUser();
    const p = await makeProduct({ sizeStock: [{ size: "S", stock: 1 }, { size: "M", stock: 0 }], stock: 1 });
    const order = await placePaidOrder(u, [{ productId: p._id, size: "S", quantity: 1 }]);
    await StockAlert.insertMany(Array.from({ length: 130 }, (_, i) => ({ productId: p._id, size: "S", email: `w${i}@test.dev` })));
    const sent = [];
    const originalFetch = globalThis.fetch;
    Object.assign(process.env, { BREVO_API_KEY: "test", EMAIL_FROM: "shop@test.dev" });
    globalThis.fetch = async (_url, opts) => { sent.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({}) }; };
    try {
        assert.equal((await setStatus(order._id, "cancelled")).status, 200);
        const back = () => sent.filter((m) => m.subject.startsWith("Back in stock")).length;
        for (let i = 0; i < 100 && back() < 130; i++) await new Promise((r) => setTimeout(r, 100));
        assert.equal(back(), 130);
    } finally {
        globalThis.fetch = originalFetch;
        delete process.env.BREVO_API_KEY;
        delete process.env.EMAIL_FROM;
    }
});

await test("paging by price never repeats or skips products with the same price", async () => {
    const made = await Product.insertMany(Array.from({ length: 30 }, (_, i) => ({ name: `Tie ${i}`, category: "trouser", price: 777, imageUrl: "https://x/y.jpg", stock: 1 })));
    const sorts = [];
    const originalSort = mongoose.Query.prototype.sort;
    mongoose.Query.prototype.sort = function (arg) { if (this.model?.modelName === "Product") sorts.push(arg); return originalSort.call(this, arg); };
    try {
        for (const sort of ["price-low", "price-high", "discount", "name-az", "newest"]) await request(app).get(`/api/products?page=1&limit=12&sort=${sort}`);
    } finally {
        mongoose.Query.prototype.sort = originalSort;
    }
    assert.equal(sorts.length, 5);
    for (const s of sorts) assert.equal(Object.keys(s).at(-1), "_id", JSON.stringify(s));
    await Product.deleteMany({ _id: { $in: made.map((m) => m._id) } });
});

console.log("\nGST invoice and store details");
await test("GST breakup adds back to the amount charged, split by state", async () => {
    const { gstBreakup, gstForLine } = await imp("utils/gst.js");
    const profile = { gstRate: 5, gstRateHigh: 18, gstRateThreshold: 2500, hsnShirts: "6205", hsnTrousers: "6203" };
    assert.deepEqual(gstForLine(profile, "shirt", 999), { hsn: "6205", gstRate: 5 });
    assert.deepEqual(gstForLine(profile, "trouser", 3000), { hsn: "6203", gstRate: 18 });
    assert.deepEqual(gstForLine({}, "shirt", 999), {});
    const order = {
        items: [{ price: 999, quantity: 1, hsn: "6205", gstRate: 5 }, { price: 3000, quantity: 1, hsn: "6203", gstRate: 18 }],
        totalAmount: 3600, shipping: 50, codFee: 49, shippingAddress: { state: "Telangana" },
    };
    const total = (rows) => Math.round(rows.reduce((s, r) => s + r.taxable + r.cgst + r.sgst + r.igst, 0) * 100) / 100;
    const local = gstBreakup(order, "36ANOPH4936K1ZI");
    assert.equal(total(local), 3699);
    assert.ok(local.every((r) => r.cgst > 0 && r.cgst === r.sgst && r.igst === 0));
    const away = gstBreakup({ ...order, shippingAddress: { state: "Kerala" } }, "36ANOPH4936K1ZI");
    assert.equal(total(away), 3699);
    assert.ok(away.every((r) => r.igst > 0 && r.cgst === 0));
    assert.equal(gstBreakup({ ...order, items: [{ price: 999, quantity: 1 }] }, "36X"), null);
});

await test("GST details set by the admin are stored on new orders and printed on the invoice", async () => {
    const { generateInvoicePDFBuffer } = await imp("utils/pdfGenerator.js");
    const save = await request(app).put("/api/admin/settings").set(adminAuth)
        .send({ key: "storeProfile", value: { gstRate: "5", hsnShirts: "6205", hsnTrousers: "6203", grievanceOfficerPhone: "+91 90000 00000" } });
    assert.equal(save.status, 200, JSON.stringify(save.body));
    const bad = await request(app).put("/api/admin/settings").set(adminAuth).send({ key: "storeProfile", value: { gstRate: "90" } });
    assert.equal(bad.status, 400);
    const u = await makeUser();
    const p = await makeProduct();
    const order = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
    assert.equal(order.items[0].gstRate, 5);
    assert.equal(order.items[0].hsn, "6205");
    const pdf = async (o) => (await generateInvoicePDFBuffer(o, save.body.value)).length;
    const plain = order.toObject();
    delete plain.items[0].gstRate;
    assert.ok((await pdf(order)) > (await pdf(plain)));
    const { buildOrderConfirmationText } = await imp("utils/emailTemplates.js");
    assert.match(buildOrderConfirmationText(order, save.body.value), /90000 00000/);
    await mongoose.connection.collection("settings").deleteOne({ key: "storeProfile" });
});

await test("admin can list newsletter signups; customers can't", async () => {
    const { default: Subscriber } = await imp("models/Subscriber.js");
    await Subscriber.create({ email: "news@example.com" });
    const res = await request(app).get("/api/admin/subscribers").set(adminAuth);
    assert.equal(res.status, 200);
    assert.ok(res.body.some((s) => s.email === "news@example.com"));
    assert.equal((await request(app).get("/api/admin/subscribers").set((await makeUser()).auth)).status, 403);
});

console.log("\nGuest returns, restock retries, COD invoices, courier links");
{
    const { default: Alert } = await imp("models/StockAlert.js");
    const { retryRestockAlerts } = await imp("services/orderService.js");
    const codOrder = async (auth, productId) => {
        const res = await request(app).post("/api/payment/cod/order").set(auth).send({ shippingAddress: address, items: [{ productId, size: "M", quantity: 1 }] });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        return res.body.orderId;
    };
    const setStatus = async (id, body) => {
        const res = await request(app).put(`/api/orders/${id}/status`).set(adminAuth).send(body);
        assert.equal(res.status, 200, JSON.stringify(res.body));
    };

    await test("admin can record a return for a delivered guest order and refund it", async () => {
        const p = await makeProduct();
        const res = await request(app).post("/api/payment/razorpay/order").send({ guestEmail: "ret@guest.dev", shippingAddress: address, items: [{ productId: p._id, size: "M", quantity: 1 }] });
        const { body } = await request(app).post("/api/payment/razorpay/verify").send(pay(res.body.orderId));
        for (const status of ["shipped", "delivered", "return-requested", "return-approved", "returned"]) await setStatus(body.orderId, { status });
        assert.equal((await request(app).post(`/api/orders/${body.orderId}/refund`).set(adminAuth)).status, 200);
        assert.equal(await stockOf(p._id, "M"), 5);
    });

    await test("a failed restock email is kept and retried, at most five times", async () => {
        const realFetch = globalThis.fetch;
        let failing = true;
        process.env.BREVO_API_KEY = "test";
        process.env.EMAIL_FROM = "shop@test.dev";
        globalThis.fetch = async () => ({ ok: !failing, status: failing ? 500 : 201, json: async () => ({}) });
        try {
            const p = await makeProduct();
            const { _id } = await Alert.create({ productId: p._id, size: "M", email: "retry@test.dev" });
            const saved = () => Alert.findById(_id).lean();
            await retryRestockAlerts();
            await retryRestockAlerts();
            assert.equal((await saved()).attempts, 1, "waits an hour before the next try");
            const hourPasses = () => Alert.updateOne({ _id }, { $set: { lastFailedAt: new Date(Date.now() - 61 * 60 * 1000) } });
            for (let i = 0; i < 6; i++) { await hourPasses(); await retryRestockAlerts(); }
            assert.equal((await saved()).attempts, 5);
            assert.equal((await saved()).notified, false);
            await Alert.updateOne({ _id }, { $set: { attempts: 0 }, $unset: { lastFailedAt: 1 } });
            failing = false;
            await retryRestockAlerts();
            assert.equal((await saved()).notified, true);
        } finally {
            globalThis.fetch = realFetch;
            delete process.env.BREVO_API_KEY;
            delete process.env.EMAIL_FROM;
        }
    });

    await test("the sweep finishes a COD order left without an invoice number", async () => {
        const u = await makeUser();
        const p = await makeProduct();
        const id = await codOrder(u.auth, p._id);
        await Order.collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $unset: { invoiceNumber: 1 }, $set: { createdAt: new Date(Date.now() - 10 * 60 * 1000) } });
        await expireStaleOrders();
        assert.match((await Order.findById(id).lean()).invoiceNumber, /^EXT-\d{4}-\d{6}$/);
    });

    const unnumber = (id) => Order.collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $unset: { invoiceNumber: 1 }, $set: { createdAt: new Date(Date.now() - 10 * 60 * 1000) } });

    await test("the sweep numbers a shipped COD order and leaves the newer cart alone", async () => {
        const u = await makeUser();
        const p = await makeProduct();
        const id = await codOrder(u.auth, p._id);
        await unnumber(id);
        await setStatus(id, { status: "shipped" });
        await Cart.updateOne({ userId: u.user._id }, { $set: { items: [{ productId: p._id, size: "M", quantity: 1 }] } }, { upsert: true });
        await expireStaleOrders();
        assert.match((await Order.findById(id).lean()).invoiceNumber || "", /^EXT-/);
        assert.equal((await Cart.findOne({ userId: u.user._id }).lean()).items.length, 1);
    });

    await test("a COD order is still confirmed when the cart cannot be emptied", async () => {
        const u = await makeUser();
        const p = await makeProduct();
        const real = Cart.updateOne;
        Cart.updateOne = async () => { throw new Error("cart down"); };
        try {
            const res = await request(app).post("/api/payment/cod/order").set(u.auth).send({ shippingAddress: address, items: [{ productId: p._id, size: "M", quantity: 1 }] });
            assert.match(res.body.invoiceNumber || "", /^EXT-/, JSON.stringify(res.body));
        } finally {
            Cart.updateOne = real;
        }
    });

    await test("order lists carry the courier link", async () => {
        const u = await makeUser();
        const p = await makeProduct();
        const id = await codOrder(u.auth, p._id);
        await setStatus(id, { status: "shipped", carrierName: "Delhivery", trackingNumber: "AB1" });
        const link = "https://www.delhivery.com/track-v2/package/AB1";
        assert.equal((await request(app).get("/api/orders").set(u.auth)).body[0].trackingUrl, link);
        const all = (await request(app).get("/api/orders/admin").set(adminAuth)).body;
        assert.equal(all.find((o) => o._id === id).trackingUrl, link);
    });

    await test("COD paid orders generate PDF invoices without crashing and refund webhooks don't duplicate alerts", async () => {
        const u = await makeUser();
        const p = await makeProduct();
        const id = await codOrder(u.auth, p._id);
        const pdfRes = await request(app)
            .get(`/api/orders/${id}/invoice`)
            .set(u.auth)
            .buffer()
            .parse((res, cb) => { const c = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
        assert.equal(pdfRes.status, 200);
        assert.match(pdfRes.headers["content-type"], /application\/pdf/);
        assert.equal(pdfRes.body.subarray(0, 5).toString(), "%PDF-");

        // Duplicate refund.failed webhook (different event ID or retry) fires alert email only once
        const ord = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
        const sent = [];
        const realFetch = globalThis.fetch;
        Object.assign(process.env, { BREVO_API_KEY: "test", EMAIL_FROM: "shop@test.dev", ADMIN_EMAIL: "admin@test.dev" });
        globalThis.fetch = async (_url, opts) => { sent.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({}) }; };
        try {
            const evt = { event: "refund.failed", payload: { refund: { entity: { id: "rfnd_dup_1", payment_id: ord.razorpayPaymentId, amount: 105000 } } } };
            assert.equal((await webhook(evt, "evt_rf_dup_1")).status, 200);
            assert.equal((await webhook(evt, "evt_rf_dup_2")).status, 200);
            await new Promise((r) => setTimeout(r, 150));
            const alerts = sent.filter((m) => /refund failed/i.test(m.subject || ""));
            assert.equal(alerts.length, 1);
        } finally {
            globalThis.fetch = realFetch;
            delete process.env.BREVO_API_KEY;
            delete process.env.EMAIL_FROM;
            delete process.env.ADMIN_EMAIL;
        }
    });

    await test("webhook retries on Razorpay SDK 429 errors instead of swallowing paid orders", async () => {
        const u = await makeUser();
        const p = await makeProduct();
        const c = await checkout(u.auth, [{ productId: p._id, size: "M", quantity: 1 }]);
        const rzpOrderId = c.body.orderId;
        const origFetch = razorpay.payments.fetch;
        razorpay.payments.fetch = async () => {
            throw { statusCode: 429, error: { description: "Too many requests" } };
        };
        try {
            const evt = { event: "payment.captured", payload: { payment: { entity: { id: "pay_rl_1", order_id: rzpOrderId } } } };
            const res = await webhook(evt, "evt_rl_429_1");
            assert.equal(res.status, 500);
            assert.equal(await WebhookEvent.exists({ _id: "evt_rl_429_1" }), null);
        } finally {
            razorpay.payments.fetch = origFetch;
        }
    });

    await test("customer and guest order endpoints hide internal refund.error and statusHistory while admin still sees them", async () => {
        const u = await makeUser();
        const p = await makeProduct();
        const ord = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
        await Order.updateOne(
            { _id: ord._id },
            {
                $set: { "refund.status": "failed", "refund.error": "INTERNAL_GATEWAY_BALANCE_ERR" },
                $push: { statusHistory: { status: "note", by: "admin:test", note: "Internal note" } },
            }
        );

        const listRes = await request(app).get("/api/orders").set(u.auth);
        assert.equal(listRes.status, 200);
        assert.equal(listRes.body[0].statusHistory, undefined);
        assert.equal(listRes.body[0].refund?.error, undefined);

        const detailRes = await request(app).get(`/api/orders/${ord._id}`).set(u.auth);
        assert.equal(detailRes.status, 200);
        assert.equal(detailRes.body.statusHistory, undefined);
        assert.equal(detailRes.body.refund?.error, undefined);

        const adminRes = await request(app).get(`/api/orders/${ord._id}`).set(adminAuth);
        assert.equal(adminRes.status, 200);
        assert.equal(adminRes.body.refund?.error, "INTERNAL_GATEWAY_BALANCE_ERR");
        assert.ok(Array.isArray(adminRes.body.statusHistory) && adminRes.body.statusHistory.length > 0);
    });

    await test("failUnpaidOrder respects active paymentLockAt, finishPaidOrder skips cancelled orders, and discountFor never exceeds fractional subtotal", async () => {
        const u = await makeUser();
        const p = await makeProduct();
        const c = await checkout(u.auth, [{ productId: p._id, size: "M", quantity: 1 }]);
        const orderId = c.body.orderDbId;
        await Order.updateOne({ _id: orderId }, { $set: { paymentLockAt: new Date() } });
        assert.equal(await failUnpaidOrder(orderId, "Expiry race", "system"), false);
        assert.equal((await Order.findById(orderId).lean()).status, "created");

        // finishPaidOrder must not burn an invoice number on an already-cancelled order
        await Order.updateOne({ _id: orderId }, { $set: { status: "cancelled" }, $unset: { paymentLockAt: 1, invoiceNumber: 1 } });
        const cancelledOrder = await Order.findById(orderId);
        const afterFinish = await finishPaidOrder(cancelledOrder, cancelledOrder.razorpayOrderId, "pay_x", "sweep");
        assert.equal(afterFinish.invoiceNumber, undefined);

        // Fractional subtotal: ₹99.60 with 100% coupon must not exceed ₹99.60
        assert.ok(discountFor({ discountType: "percentage", discountValue: 100 }, 99.6) <= 99.6);
        assert.equal(discountFor({ discountType: "fixed", discountValue: 100 }, 99.6), 99);
    });

    await test("admin uppercase self-ID cannot bypass self-demotion/deletion and blank numeric inputs are rejected", async () => {
        const selfAdmin = await makeUser({ role: "admin" });
        const upperAdminId = String(selfAdmin.user._id).toUpperCase();
        const roleRes = await request(app).put(`/api/admin/users/${upperAdminId}/role`).set(selfAdmin.auth).send({ role: "user" });
        assert.equal(roleRes.status, 400);
        const delRes = await request(app).delete(`/api/admin/users/${upperAdminId}`).set(selfAdmin.auth);
        assert.equal(delRes.status, 400);

        const p = await makeProduct();
        const shipRes = await request(app).put("/api/admin/products/bulk-shipping").set(adminAuth).send({ productIds: [String(p._id)], shippingCost: "" });
        assert.equal(shipRes.status, 400);

        const codRes = await request(app).put("/api/admin/settings").set(adminAuth).send({ key: "cod", value: { enabled: true, fee: "", maxOrderAmount: "" } });
        assert.equal(codRes.status, 400);
    });

    await test("delayed refund.failed webhook for an earlier superseded refund does not clobber an active retry", async () => {
        const u = await makeUser();
        const p = await makeProduct();
        const ord = await placePaidOrder(u, [{ productId: p._id, size: "M", quantity: 1 }]);
        await Order.updateOne(
            { _id: ord._id },
            {
                $set: { status: "cancelled", refund: { status: "pending", amount: 1050, razorpayRefundId: "rfnd_retry_2", requestedAt: new Date() } },
                $push: {
                    statusHistory: {
                        $each: [
                            { status: "refund-pending", by: "system", note: "Refund rfnd_old_1 for ₹1050" },
                            { status: "refund-pending", by: "admin:1", note: "Refund rfnd_retry_2 for ₹1050" },
                        ],
                    },
                },
            }
        );
        const res = await webhook(
            { event: "refund.failed", payload: { refund: { entity: { id: "rfnd_old_1", payment_id: ord.razorpayPaymentId, amount: 105000 } } } },
            "evt_stale_rfnd_old_1"
        );
        assert.equal(res.status, 200);
        const after = await Order.findById(ord._id).lean();
        assert.equal(after.refund.status, "pending");
        assert.equal(after.refund.razorpayRefundId, "rfnd_retry_2");
    });

    await test("contact per-email throttle, invalid message id 404, StockAlert cleanup on delete, strict GSTIN length, and getOrderById trackingUrl", async () => {
        const { default: StockAlert } = await imp("models/StockAlert.js");
        // Per-email throttle caps at 3/hour across IPs
        for (let i = 0; i < 3; i++) {
            const r = await request(app)
                .post("/api/contact")
                .set("X-Forwarded-For", `10.1.0.${i + 1}`)
                .send({ name: "Flood", email: "flood-target@example.com", message: `Hello ${i}` });
            assert.equal(r.status, 201);
        }
        const fourth = await request(app)
            .post("/api/contact")
            .set("X-Forwarded-For", "10.1.0.99")
            .send({ name: "Flood", email: "flood-target@example.com", message: "Too many" });
        assert.equal(fourth.status, 429);

        // Malformed message ObjectId returns 404 instead of 400 CastError
        assert.equal((await request(app).put("/api/admin/messages/not-an-objectid").set(adminAuth).send({ status: "resolved" })).status, 404);

        // Deleting a product removes orphaned StockAlert documents
        const p = await makeProduct({ sizeStock: [{ size: "M", stock: 0 }], stock: 0 });
        await StockAlert.create({ productId: p._id, size: "M", email: "alert-orphan@test.dev" });
        assert.equal((await request(app).delete(`/api/admin/products/${p._id}`).set(adminAuth)).status, 200);
        assert.equal(await StockAlert.countDocuments({ productId: p._id }), 0);

        // GSTIN > 15 chars is rejected instead of silently truncated
        const badGstin = await request(app)
            .put("/api/admin/settings")
            .set(adminAuth)
            .send({ key: "storeProfile", value: { gstin: "36ANOPH4936K1ZIEXTRA" } });
        assert.equal(badGstin.status, 400);

        // getOrderById attaches trackingUrl just like getUserOrders
        const u = await makeUser();
        const p2 = await makeProduct();
        const ordId = await codOrder(u.auth, p2._id);
        await setStatus(ordId, { status: "shipped", carrierName: "Delhivery", trackingNumber: "TRK99" });
        const detail = await request(app).get(`/api/orders/${ordId}`).set(u.auth);
        assert.equal(detail.status, 200);
        assert.equal(detail.body.trackingUrl, "https://www.delhivery.com/track-v2/package/TRK99");
    });
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) console.log("Failed:\n - " + failures.join("\n - "));
await closeTestDb();
process.exit(failures.length ? 1 : 0);
