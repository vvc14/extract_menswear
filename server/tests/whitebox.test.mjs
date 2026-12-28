// White-box tests: written against the branches inside each module that e2e.test.mjs does not reach.
/* global Response, setImmediate */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import mongoose from "mongoose";
import request from "supertest";
import { OAuth2Client } from "google-auth-library";
import { connectTestDb } from "./db.mjs";

const imp = (rel) => import(new URL(`../${rel}`, import.meta.url).href);

process.env.JWT_SECRET = "test_secret_" + "x".repeat(40);
process.env.RAZORPAY_KEY_ID = "rzp_test_key";
process.env.RAZORPAY_KEY_SECRET = "rzp_test_secret";
process.env.RAZORPAY_WEBHOOK_SECRET = "whsec_test";
process.env.NODE_ENV = "test";
for (const key of ["EMAIL_USER", "EMAIL_FROM", "BREVO_API_KEY", "SMTP_HOST", "GOOGLE_CLIENT_ID", "CLOUDINARY_CLOUD_NAME"]) delete process.env[key];

const closeTestDb = await connectTestDb();
after(async () => {
    await closeTestDb();
    setImmediate(() => process.exit()); // timers inside the app keep the process alive
});

const { default: app } = await imp("app.js");
const { runStartupMigrations } = await imp("utils/startupMigrations.js");
const { markOrderPaid, finishPaidOrder, failUnpaidOrder, reserveCouponUse } = await imp("services/orderService.js");
const { signUserToken, signOtpToken } = await imp("utils/tokens.js");
const { reserveItems, reserveLine, releaseLine, normalizeSizeStock } = await imp("utils/inventory.js");
const { validateEmail, validateEmailDomain } = await imp("utils/emailValidator.js");
const { trackingUrlFor } = await imp("utils/storeProfile.js");
const { handleError } = await imp("utils/httpError.js");
const { cacheGet, cacheSet, cacheClearPrefix } = await imp("utils/cache.js");
const { default: razorpay } = await imp("config/razorpay.js");
const model = async (name) => (await imp(`models/${name}.js`)).default;
const [User, Product, Order, Coupon, Cart, Wishlist, Counter, Otp] =
    await Promise.all(["User", "Product", "Order", "Coupon", "Cart", "Wishlist", "Counter", "Otp"].map(model));

await runStartupMigrations();

let seq = 0;
const payments = new Map();
razorpay.orders.create = async ({ amount, currency }) => ({ id: `order_W${++seq}`, amount, currency });
razorpay.payments.fetch = async (id) => ({ id, ...payments.get(id) });
razorpay.payments.fetchMultipleRefund = async () => ({ items: [] });
razorpay.payments.refund = async (_, { amount }) => ({ id: `rfnd_W${++seq}`, amount, status: "processed" });

const makeUser = async (extra = {}) => {
    const user = await User.create({ name: "White Box", email: `w${++seq}@test.dev`, password: "password123", ...extra });
    return { user, auth: { Authorization: `Bearer ${signUserToken(user)}` } };
};
const makeProduct = (over = {}) => Product.create({
    name: "Shirt", category: "shirt", price: 1000, shippingCost: 0, imageUrl: "https://x/y.jpg",
    sizes: ["S", "M"], sizeStock: [{ size: "S", stock: 2 }, { size: "M", stock: 5 }], stock: 7, ...over,
});
const send = (method, url, auth, body) =>
    request(app)[method](url).set(auth || {}).set("X-Forwarded-For", `10.1.${seq >> 8 & 255}.${++seq & 255}`).send(body);
const address = { name: "A", phone: "9876543210", street: "1 Road", city: "Pune", state: "MH", pincode: "411001" };
const openOrder = async (buyer, product, extra = {}) => {
    const res = await send("post", "/api/payment/razorpay/order", buyer.auth, { items: [{ productId: product._id, size: "S", quantity: 1 }], shippingAddress: address, ...extra });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const paymentId = `pay_W${++seq}`;
    payments.set(paymentId, { order_id: res.body.orderId, amount: res.body.amount, currency: "INR", status: "captured" });
    return { order: await Order.findOne({ razorpayOrderId: res.body.orderId }), paymentId, confirm: { razorpayOrderId: res.body.orderId, razorpayPaymentId: paymentId, source: "test" } };
};
const stockOf = async (product) => {
    const p = await Product.findById(product._id).lean();
    return { total: p.stock, ...Object.fromEntries(p.sizeStock.map((s) => [s.size, s.stock])) };
};
const admin = await makeUser({ role: "admin" });

// ─── Email capture: the Brevo HTTP call is the only thing replaced ───
const withEmail = async (reply, fn) => {
    const realFetch = globalThis.fetch;
    const sent = [];
    Object.assign(process.env, { BREVO_API_KEY: "k", EMAIL_FROM: "orders@shop.test" });
    globalThis.fetch = async (url, init) => {
        assert.equal(url, "https://api.brevo.com/v3/smtp/email");
        sent.push(JSON.parse(init.body));
        return reply();
    };
    try {
        return await fn(sent);
    } finally {
        globalThis.fetch = realFetch;
        delete process.env.BREVO_API_KEY;
        delete process.env.EMAIL_FROM;
    }
};
const accepted = () => Response.json({ messageId: "m1" });

// ─── Accounts ───
test("sign-up, sign-in and password reset work from the emailed codes, each code once", () => withEmail(accepted, async (sent) => {
    const email = "new.person@shop-customer.dev";
    const codeFrom = (mail) => mail.subject.match(/^\d{6}/)[0];
    assert.equal((await send("post", "/api/auth/check-email", null, { email })).body.exists, false);
    assert.equal((await send("post", "/api/auth/send-otp", null, { email })).status, 200);
    assert.equal((await send("post", "/api/auth/send-otp", null, { email })).status, 429);
    const otp = codeFrom(sent[0]);
    const verified = await send("post", "/api/auth/verify-otp", null, { email, otp });
    assert.equal(verified.status, 200);
    assert.equal((await send("post", "/api/auth/verify-otp", null, { email, otp })).status, 400);

    const signup = { name: " New Person ", email, password: "secret-1", emailVerificationToken: verified.body.emailVerificationToken };
    const created = await send("post", "/api/auth/register", null, signup);
    assert.equal(created.status, 201);
    assert.equal(created.body.user.name, "New Person");
    assert.equal(created.body.user.role, "user");
    assert.equal((await send("post", "/api/auth/register", null, signup)).status, 409);
    assert.equal((await send("post", "/api/auth/send-otp", null, { email })).status, 409);

    assert.equal((await send("post", "/api/auth/forgot-password-send-otp", null, { email })).status, 200);
    const reset = await send("post", "/api/auth/verify-otp", null, { email, otp: codeFrom(sent[1]), purpose: "reset" });
    const change = { email, newPassword: "secret-2", emailVerificationToken: reset.body.emailVerificationToken };
    assert.equal((await send("post", "/api/auth/forgot-password-reset", null, change)).status, 200);
    assert.equal((await send("post", "/api/auth/forgot-password-reset", null, change)).status, 400, "reset proof is single use");
    assert.equal((await send("get", "/api/auth/profile", { Authorization: `Bearer ${created.body.token}` })).status, 401, "old session ends");
    assert.equal((await send("post", "/api/auth/login", null, { email, password: "secret-1" })).status, 401);
    assert.equal((await send("post", "/api/auth/login", null, { email: email.toUpperCase(), password: "secret-2" })).status, 200);
}));

test("a code that could not be emailed is thrown away so the shopper can ask again at once", () =>
    withEmail(() => Response.json({ message: "down" }, { status: 500 }), async () => {
        const email = "unlucky@shop-customer.dev";
        assert.equal((await send("post", "/api/auth/send-otp", null, { email })).status, 500);
        assert.equal(await Otp.countDocuments({ key: `signup:${email}` }), 0);
        const { user } = await makeUser();
        assert.equal((await send("post", "/api/auth/forgot-password-send-otp", null, { email: user.email })).status, 500);
        assert.equal(await Otp.countDocuments({ key: `reset:${user.email}` }), 0);
    }));

test("register and reset refuse every kind of bad input or proof", async () => {
    const { user } = await makeUser();
    const email = "refused@shop-customer.dev";
    const good = { name: "N", email, password: "secret-1", emailVerificationToken: signOtpToken(email, "signup") };
    for (const [why, over] of Object.entries({
        "no name": { name: " " }, "long name": { name: "n".repeat(81) }, "no proof": { emailVerificationToken: "" },
        "short password": { password: "12345" }, "password over 72 bytes": { password: "é".repeat(37) }, "object password": { password: {} },
        "bad email": { email: "nope" }, "someone else's proof": { emailVerificationToken: signOtpToken("other@x.dev", "signup") },
        "reset proof": { emailVerificationToken: signOtpToken(email, "reset") }, "session as proof": { emailVerificationToken: signUserToken(user) },
    })) assert.equal((await send("post", "/api/auth/register", null, { ...good, ...over })).status, 400, why);
    assert.equal(await User.countDocuments({ email }), 0);

    const reset = { email: user.email, newPassword: "secret-2", emailVerificationToken: signOtpToken(user.email, "reset") };
    for (const [why, over, status] of [
        ["signup proof", { emailVerificationToken: signOtpToken(user.email, "signup") }, 400],
        ["missing password", { newPassword: "" }, 400], ["short password", { newPassword: "123" }, 400],
        ["unknown account", { email: "ghost@x.dev" }, 404],
    ]) assert.equal((await send("post", "/api/auth/forgot-password-reset", null, { ...reset, ...over })).status, status, why);
    assert.equal((await send("post", "/api/auth/forgot-password-send-otp", null, { email: "ghost@x.dev" })).status, 404);
    assert.equal((await send("post", "/api/auth/verify-otp", null, { email })).status, 400);
    assert.equal((await send("post", "/api/auth/login", null, { email: user.email, password: { $ne: null } })).status, 400);
});

test("Google sign-in accepts only a verified email issued for this shop", async (t) => {
    const google = (body) => send("post", "/api/auth/google", null, body);
    assert.equal((await google({ credential: "c" })).status, 503);
    process.env.GOOGLE_CLIENT_ID = "shop-client";
    const realFetch = globalThis.fetch;
    t.after(() => { delete process.env.GOOGLE_CLIENT_ID; globalThis.fetch = realFetch; });

    let payload;
    t.mock.method(OAuth2Client.prototype, "verifyIdToken", async () => {
        if (!payload) throw new Error("bad signature");
        return { getPayload: () => payload };
    });
    assert.equal((await google({})).status, 400);
    assert.equal((await google({ credential: "c" })).status, 401);
    payload = { email: "g@shop-customer.dev", email_verified: false };
    assert.equal((await google({ credential: "c" })).status, 401);
    payload = { email: "G@shop-customer.dev", email_verified: true };
    const first = await google({ credential: "c" });
    assert.equal(first.status, 200);
    assert.equal(first.body.user.name, "g");
    assert.equal((await google({ credential: "c" })).body.user.id, first.body.user.id);
    const session = { Authorization: `Bearer ${first.body.token}` };
    assert.equal((await send("put", "/api/auth/profile", session, { password: "first-password" })).status, 200, "no old password to confirm");

    let audience = "another-site";
    let profile = { email: "g@shop-customer.dev", email_verified: true };
    t.mock.method(OAuth2Client.prototype, "getTokenInfo", async () => ({ aud: audience }));
    globalThis.fetch = async () => (profile ? Response.json(profile) : new Response("", { status: 500 }));
    assert.equal((await google({ accessToken: "a" })).status, 401, "token issued to another site");
    audience = "shop-client";
    assert.equal((await google({ accessToken: "a" })).status, 200);
    profile = { email: "g@shop-customer.dev" };
    assert.equal((await google({ accessToken: "a" })).status, 401);
    profile = null;
    assert.equal((await google({ accessToken: "a" })).status, 401);
});

test("profile addresses are validated, trimmed and keep one default", async () => {
    const { auth } = await makeUser();
    const save = (body) => send("put", "/api/auth/profile", auth, body);
    for (const [why, body] of Object.entries({
        "blank name": { name: " " }, "long name": { name: "n".repeat(81) }, "not a list": { addresses: {} },
        "eleven": { addresses: Array(11).fill(address) }, "null entry": { addresses: [null] },
        "missing city": { addresses: [{ ...address, city: "" }] }, "long street": { addresses: [{ ...address, street: "s".repeat(201) }] },
        "short phone": { addresses: [{ ...address, phone: "12345" }] }, "letters in pincode": { addresses: [{ ...address, pincode: "41100A" }] },
    })) assert.equal((await save(body)).status, 400, why);
    const ok = await save({ addresses: [{ ...address, city: " Pune ", isDefault: true }, { ...address, isDefault: true }] });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.addresses.map((a) => [a.city, a.country, a.isDefault]), [["Pune", "India", true], ["Pune", "India", false]]);
    assert.equal(ok.body.password, undefined);
});

test("a deleted account's session stops working, and an expired session cannot check out as a guest", async () => {
    const u = await makeUser();
    const p = await makeProduct();
    await send("post", "/api/cart/add", u.auth, { productId: p._id, size: "S" });
    assert.equal((await send("delete", `/api/admin/users/${u.user._id}`, admin.auth)).status, 200);
    assert.equal(await Cart.countDocuments({ userId: u.user._id }), 0);
    assert.equal((await send("get", "/api/cart", u.auth)).status, 401);
    assert.equal((await send("get", "/api/cart")).status, 401);
    assert.equal((await send("post", "/api/payment/razorpay/order", u.auth, { items: [{ productId: p._id, size: "S", quantity: 1 }], shippingAddress: address })).status, 401);
    assert.equal((await stockOf(p)).S, 2);
});

test("disposable and undeliverable email domains are refused; our own DNS trouble is not held against the shopper", async (t) => {
    for (const bad of ["", null, "a@b", "a@mailinator.com", "a b@x.com", `${"a".repeat(250)}@x.com`]) assert.equal((await validateEmail(bad)).valid, false, String(bad));
    const fail = (code) => async () => { throw Object.assign(new Error(code), { code }); };
    let mx, a;
    t.mock.method(dns.Resolver.prototype, "resolveMx", (d) => mx(d));
    t.mock.method(dns.Resolver.prototype, "resolve4", (d) => a(d));
    const check = async (domain, onMx, onA) => { mx = onMx; a = onA; return (await validateEmailDomain(`x@${domain}`)).valid; };
    assert.equal(await check("mx.test", async () => [{ exchange: "m" }]), true);
    assert.equal(await check("missing.test", fail("ENOTFOUND")), false);
    assert.equal(await check("missing.test", async () => [{ exchange: "m" }]), false, "answer is remembered");
    assert.equal(await check("slow.test", fail("ETIMEOUT")), true);
    assert.equal(await check("slow.test", fail("ENOTFOUND")), false, "a timeout is not remembered");
    assert.equal(await check("a-only.test", fail("ENODATA"), async () => ["1.2.3.4"]), true);
    assert.equal(await check("nothing.test", fail("ENODATA"), fail("ENODATA")), false);
    assert.equal(await check("a-slow.test", fail("ENODATA"), fail("ESERVFAIL")), true);
    assert.equal((await validateEmailDomain("nodomain")).valid, false);
    assert.equal((await validateEmailDomain("a@yopmail.com")).valid, false);
});

// ─── Coupons ───
test("coupon preview: each refusal reason, and the discount maths at its limits", async () => {
    const { auth } = await makeUser();
    const guest = { Authorization: "Bearer not-a-token" };
    const make = (code, over) => Coupon.create({ code, discountType: "percentage", discountValue: 10, ...over });
    await Promise.all([
        make("WOFF", { isActive: false }), make("WOLD", { expiryDate: new Date(Date.now() - 1000) }), make("WFULL", { usageLimit: 1, usedCount: 1 }),
        make("WONCE", { oncePerUser: true }), make("WMIN", { minOrderValue: 500 }), make("WBIG", { discountType: "fixed", discountValue: 900 }),
    ]);
    const preview = async (code, subtotal, who = auth) => {
        const r = await send("post", "/api/coupons/validate", who, { code, subtotal });
        return r.status === 200 ? r.body.discountAmount : r.status;
    };
    assert.deepEqual(await Promise.all([
        preview("", 100), preview("WMIN", 0), preview("WMIN", "abc"), preview({ $ne: "" }, 100), preview("NOPE", 100), preview("WOFF", 100),
        preview("WOLD", 100), preview("WFULL", 100), preview("WONCE", 100, guest), preview("WMIN", 499.99),
    ]), [400, 400, 400, 400, 404, 400, 400, 400, 401, 400]);
    assert.equal(await preview(" wmin ", 500), 50);
    assert.equal(await preview("WONCE", 1000), 100);
    assert.equal(await preview("WBIG", 300), 300, "never more than the bag");
});

test("coupon claims are refused once expired, full, switched off or already used", async () => {
    const { user } = await makeUser();
    const base = { discountType: "fixed", discountValue: 10 };
    const [off, old, full, once] = await Coupon.create([
        { ...base, code: "ROFF", isActive: false }, { ...base, code: "ROLD", expiryDate: new Date(Date.now() - 1000) },
        { ...base, code: "RFULL", usageLimit: 1, usedCount: 1 }, { ...base, code: "RONCE", oncePerUser: true },
    ]);
    for (const c of [off, old, full]) assert.equal(await reserveCouponUse(c, user._id), null, c.code);
    assert.equal(await reserveCouponUse(once, null), null, "guests cannot use a once-per-customer code");
    const tries = await Promise.all([1, 2, 3].map(() => reserveCouponUse(once, user._id)));
    assert.equal(tries.filter(Boolean).length, 1);
});

test("admin coupons: create, edit rules, public list and delete", async () => {
    const api = (method, path, body) => send(method, `/api/admin/coupons${path}`, admin.auth, body);
    const made = await api("post", "", { code: " wbx-1 ", discountType: "fixed", discountValue: "500", usageLimit: "", expiryDate: "2099-01-31", minOrderValue: "" });
    assert.equal(made.status, 201);
    assert.equal(made.body.code, "WBX-1");
    assert.equal(made.body.expiryDate, "2099-01-31T18:29:59.999Z", "valid to the end of that day in India");
    const id = `/${made.body._id}`;
    assert.equal((await api("post", "", { code: "WBX-1", discountType: "fixed", discountValue: 5 })).status, 409);
    for (const [why, body] of Object.entries({
        "500 as a percentage": { discountType: "percentage" }, "fraction limit": { usageLimit: 1.5 }, "zero limit": { usageLimit: 0 },
        "bad date": { expiryDate: "soon" }, "negative minimum": { minOrderValue: -1 }, "zero value": { discountValue: 0 }, "bad code": { code: "a b" },
    })) assert.equal((await api("put", id, body)).status, 400, why);

    await Coupon.create({ code: "WTAKEN", discountType: "fixed", discountValue: 5, isPublic: false });
    assert.equal((await api("put", id, { code: "WTAKEN" })).status, 409);
    assert.equal((await api("put", id, { code: "WBX-2", isPublic: "true" })).body.code, "WBX-2");
    const listed = (await send("get", "/api/coupons")).body.map((c) => c.code);
    assert.ok(listed.includes("WBX-2"));
    assert.ok(!listed.includes("WTAKEN"), "private codes are not listed");
    await Coupon.updateOne({ code: "WBX-2" }, { usedCount: 1 });
    assert.equal((await api("put", id, { code: "WBX-3" })).status, 409, "a used code cannot be renamed");
    await api("put", id, { usageLimit: 1 });
    assert.ok(!(await send("get", "/api/coupons")).body.some((c) => c.code === "WBX-2"), "used-up codes are not listed");
    assert.ok((await api("get", "")).body.every((c) => c.usedBy === undefined));
    assert.deepEqual([(await api("delete", id)).status, (await api("delete", id)).status, (await api("delete", "/zzz")).status, (await api("put", "/zzz", {})).status], [200, 404, 404, 404]);
});

// ─── Bag and wishlist ───
test("bag: add, change, remove and clear follow stock, size and quantity limits", async () => {
    const { auth } = await makeUser();
    const [p, plain, gone] = await Promise.all([makeProduct(), makeProduct({ sizes: [], sizeStock: [], stock: 30 }), makeProduct({ sizeStock: [], stock: 0 })]);
    const add = (body) => send("post", "/api/cart/add", auth, body);
    const change = (body) => send("put", "/api/cart/update", auth, body);
    assert.equal((await change({ productId: p._id, size: "S", quantity: 1 })).status, 404, "no bag yet");
    assert.equal((await send("delete", `/api/cart/item/${p._id}?size=S`, auth)).status, 404);
    for (const [status, body] of [
        [400, { productId: "x" }], [400, { productId: p._id, size: "S", quantity: 0 }], [400, { productId: p._id, size: "S", quantity: 1.5 }],
        [400, { productId: p._id, size: "S", quantity: 21 }], [404, { productId: new mongoose.Types.ObjectId() }], [400, { productId: p._id, size: "XL" }],
        [400, { productId: p._id }], [400, { productId: plain._id, size: "S" }], [409, { productId: gone._id, size: "S" }], [409, { productId: p._id, size: "S", quantity: 3 }],
    ]) assert.equal((await add(body)).status, status, JSON.stringify(body));

    assert.equal((await add({ productId: p._id, size: " s " })).body[0].quantity, 1);
    assert.equal((await add({ productId: p._id, size: "S" })).body[0].quantity, 2);
    assert.equal((await add({ productId: p._id, size: "S" })).status, 409, "adds up with what is already in the bag");
    assert.equal((await add({ productId: plain._id, quantity: 20 })).body.length, 2);
    assert.equal((await add({ productId: plain._id })).status, 400, "20 per item");
    assert.equal((await change({ productId: p._id, size: "M", quantity: 1 })).status, 404);
    assert.equal((await change({ productId: p._id, size: "S", quantity: -1 })).status, 400);
    assert.equal((await change({ productId: p._id, size: "S", quantity: 9 })).body.find((i) => i.size === "S").quantity, 2, "held to stock");
    assert.equal((await change({ productId: p._id, size: "S", quantity: 0 })).body.length, 1, "0 removes the line");
    await add({ productId: p._id, size: "M" });
    assert.deepEqual((await send("delete", `/api/cart/item/${p._id}?size=m`, auth)).body.map((i) => i.productId._id), [String(plain._id)]);
    await send("delete", `/api/admin/products/${plain._id}`, admin.auth);
    assert.deepEqual((await send("get", "/api/cart", auth)).body, []);
    await add({ productId: p._id, size: "M" });
    assert.equal((await send("delete", "/api/cart/clear", auth)).status, 200);
    assert.deepEqual((await send("get", "/api/cart", auth)).body, []);
});

test("bag: adds arriving at the same moment are all kept", async () => {
    const { auth } = await makeUser();
    const products = await Promise.all([1, 2, 3].map(() => makeProduct()));
    const replies = await Promise.all(products.map((p) => send("post", "/api/cart/add", auth, { productId: p._id, size: "M" })));
    assert.deepEqual(replies.map((r) => r.status), [200, 200, 200]);
    assert.equal((await send("get", "/api/cart", auth)).body.length, 3);
});

test("wishlist: sync, toggle, remove and clear use shop data, not the shopper's", async () => {
    const { auth } = await makeUser();
    const [a, b] = await Promise.all([makeProduct({ price: 700 }), makeProduct()]);
    const toggle = (productId) => send("post", "/api/wishlist/toggle", auth, { productId });
    assert.equal((await send("delete", `/api/wishlist/item/${a._id}`, auth)).status, 404);
    assert.deepEqual((await send("get", "/api/wishlist", auth)).body, []);
    const synced = await send("post", "/api/wishlist/sync", auth, { items: [{ productId: a._id, price: 1 }, { productId: a._id }, { productId: "junk" }, null, { productId: new mongoose.Types.ObjectId() }] });
    assert.deepEqual(synced.body.map((i) => i.price), [700]);
    assert.equal((await toggle("junk")).status, 400);
    assert.equal((await toggle(new mongoose.Types.ObjectId())).status, 404);
    const on = await toggle(b._id);
    assert.deepEqual([on.body.added, on.body.items.length], [true, 2]);
    assert.equal((await toggle(b._id)).body.added, false);
    assert.deepEqual((await send("delete", `/api/wishlist/item/${a._id}`, auth)).body, []);
    await toggle(a._id);
    await send("delete", "/api/wishlist/clear", auth);
    assert.deepEqual((await send("get", "/api/wishlist", auth)).body, []);
});

test("wishlist: a double tap never saves the same piece twice", async () => {
    const { user, auth } = await makeUser();
    const p = await makeProduct();
    await Wishlist.create({ userId: user._id, items: [] });
    const taps = await Promise.all([1, 2].map(() => send("post", "/api/wishlist/toggle", auth, { productId: p._id })));
    assert.deepEqual(taps.map((r) => r.status), [200, 200]);
    const { items } = await Wishlist.findOne({ userId: user._id }).lean();
    assert.equal(items.length, 0, "on, then off again");
});

// ─── Stock ───
test("a multi-line reservation that fails gives back the lines it already took", async () => {
    const [a, b] = await Promise.all([makeProduct(), makeProduct()]);
    const result = await reserveItems([{ productId: a._id, size: "S", quantity: 2 }, { productId: b._id, size: "S", quantity: 3 }]);
    assert.equal(result.ok, false);
    assert.equal(String(result.failed.productId), String(b._id));
    assert.deepEqual([await stockOf(a), await stockOf(b)], Array(2).fill({ total: 7, S: 2, M: 5 }));
    assert.equal(await reserveLine(a._id, "S", 0), false);
    assert.equal(await reserveLine(a._id, "S", 1.5), false);
    assert.equal(await reserveLine(new mongoose.Types.ObjectId(), "S", 1), false);
});

test("returned stock lands correctly after the admin removed the size or switched stock mode", async () => {
    const removed = await makeProduct({ sizes: ["M"], sizeStock: [{ size: "M", stock: 5 }], stock: 5 });
    await releaseLine(removed._id, "S", 2);
    assert.deepEqual(await stockOf(removed), { total: 7, S: 2, M: 5 });
    assert.ok((await Product.findById(removed._id)).sizes.includes("S"));
    const shared = await makeProduct({ sizeStock: [], stock: 3 });
    await releaseLine(shared._id, "S", 2);
    assert.deepEqual(await stockOf(shared), { total: 5 });
    await releaseLine(shared._id, "S", -5);
    await releaseLine(new mongoose.Types.ObjectId(), "S", 1);
    assert.deepEqual(await stockOf(shared), { total: 5 });

    // The mode changes between the read and the write
    const switched = await makeProduct({ sizeStock: [], stock: 3 });
    const realFindById = Product.findById;
    Product.findById = (...args) => {
        Product.findById = realFindById;
        const query = realFindById.apply(Product, args);
        return { select: () => ({ lean: async () => {
            const seen = await query.lean();
            await Product.updateOne({ _id: switched._id }, { sizeStock: [{ size: "S", stock: 3 }, { size: "M", stock: 0 }] });
            return seen;
        } }) };
    };
    await releaseLine(switched._id, "S", 2);
    assert.deepEqual(await stockOf(switched), { total: 5, S: 5, M: 0 });
});

test("size stock from the admin form: accepted shapes and refusals", () => {
    const sizes = ["S", "M"];
    const expected = { sizeStock: [{ size: "S", stock: 2 }, { size: "M", stock: 0 }], total: 2 };
    for (const raw of ['[{"size":" s ","stock":"2"}]', { S: 2 }, [{ size: "S", stock: 2 }, { size: "XL", stock: 9 }]]) assert.deepEqual(normalizeSizeStock(raw, sizes), expected);
    for (const raw of ["{bad", 5, null, [{ stock: 1 }], ...[-1, 1.5, "", " ", null, true, {}, "x", undefined].map((stock) => [{ size: "S", stock }])]) {
        assert.throws(() => normalizeSizeStock(raw, sizes), Error, JSON.stringify(raw));
    }
});

// ─── Payment confirmation races ───
test("payment captured by someone else first still confirms; other gateway states do not", async () => {
    const buyer = await makeUser();
    const p = await makeProduct();
    const { order, paymentId, confirm } = await openOrder(buyer, p);
    payments.get(paymentId).status = "failed";
    await assert.rejects(markOrderPaid(confirm), { statusCode: 400 });
    payments.get(paymentId).status = "authorized";
    razorpay.payments.capture = async () => { throw new Error("gateway down"); };
    await assert.rejects(markOrderPaid(confirm), /gateway down/);
    assert.equal((await Order.findById(order._id)).status, "created");
    razorpay.payments.capture = async () => { payments.get(paymentId).status = "captured"; throw new Error("already captured"); };
    assert.equal((await markOrderPaid(confirm)).order.status, "paid");
    await assert.rejects(markOrderPaid({ ...confirm, razorpayOrderId: "order_none" }), { statusCode: 404 });
});

test("a confirmation waits for the one in progress, then takes over", async () => {
    const buyer = await makeUser();
    const p = await makeProduct();
    const { order, confirm } = await openOrder(buyer, p);
    await Order.updateOne({ _id: order._id }, { paymentLockAt: new Date() });
    assert.equal(await failUnpaidOrder(order._id, "expired", "system"), false, "not expired while being confirmed");
    const waiting = markOrderPaid(confirm);
    setTimeout(() => Order.updateOne({ _id: order._id }, { $unset: { paymentLockAt: 1 } }).exec(), 400);
    assert.equal((await waiting).order.status, "paid");
    assert.deepEqual(await stockOf(p), { total: 6, S: 1, M: 5 });
});

test("five confirmations at once: one invoice number, one stock deduction", async () => {
    const buyer = await makeUser();
    const p = await makeProduct();
    const { order, confirm } = await openOrder(buyer, p);
    const before = (await Counter.findById("invoice"))?.seq || 0;
    const results = await Promise.all(Array.from({ length: 5 }, () => markOrderPaid(confirm)));
    assert.equal(new Set(results.map((r) => r.order.invoiceNumber)).size, 1);
    assert.equal((await Counter.findById("invoice")).seq, before + 1);
    assert.equal(results.filter((r) => !r.alreadyProcessed).length, 1);
    assert.deepEqual(await stockOf(p), { total: 6, S: 1, M: 5 });
    assert.equal((await Order.findById(order._id)).statusHistory.filter((h) => h.status === "paid").length, 1);
});

test("late payment after the coupon ran out: cancelled, refunded in full, stock returned", async () => {
    const buyer = await makeUser();
    const p = await makeProduct();
    const coupon = await Coupon.create({ code: "WLATE", discountType: "fixed", discountValue: 100, usageLimit: 1 });
    const { order, confirm } = await openOrder(buyer, p, { couponCode: "WLATE" });
    assert.equal(order.couponReserved, true);
    await failUnpaidOrder(order._id, "expired", "system");
    assert.equal((await Coupon.findById(coupon._id)).usedCount, 0);
    await Coupon.updateOne({ _id: coupon._id }, { usedCount: 1 });
    const result = await markOrderPaid(confirm);
    assert.equal(result.cancelled, true);
    assert.equal(result.order.refund.status, "processed");
    assert.equal(result.order.refund.amount, 900);
    assert.deepEqual(await stockOf(p), { total: 7, S: 2, M: 5 });
    assert.equal((await Coupon.findById(coupon._id)).usedCount, 1, "the other shopper keeps their use");
});

test("finishing a paid order twice at once counts its coupon and invoice once", async () => {
    const buyer = await makeUser();
    const p = await makeProduct();
    const coupon = await Coupon.create({ code: "WFIN", discountType: "fixed", discountValue: 100, oncePerUser: true });
    const { order, paymentId, confirm } = await openOrder(buyer, p);
    const paid = await Order.findByIdAndUpdate(order._id, { status: "paid", razorpayPaymentId: paymentId, couponCode: "WFIN", couponReserved: false }, { returnDocument: "after" });
    const done = await Promise.all([1, 2].map(() => finishPaidOrder(paid, confirm.razorpayOrderId, paymentId, "test")));
    assert.equal(new Set(done.map((o) => o.invoiceNumber)).size, 1);
    const after = await Coupon.findById(coupon._id);
    assert.deepEqual([after.usedCount, after.usedBy.map(String)], [1, [String(buyer.user._id)]]);
});

// ─── Admin ───
const newProduct = { name: "Oxford", category: "shirt", price: 800, originalPrice: 1000, sizes: ["s", "M"], color: "navy blue", imageUrl: "https://unsplash.com/photos/blue-shirt-AbC123" };
test("admin product form: derived fields and refusals", async () => {
    const add = (over) => send("post", "/api/admin/products", admin.auth, { ...newProduct, ...over });
    const { status, body } = await add({ sizeStock: { S: 1, M: 2 }, stock: 99 });
    assert.equal(status, 201);
    assert.deepEqual([body.discount, body.color, body.stock, body.sizes, body.imageUrl], [20, "Navy Blue", 3, ["S", "M"], "https://unsplash.com/photos/AbC123/download"]);
    for (const [why, over] of Object.entries({
        "no name": { name: " " }, "no price": { price: "" }, "null price": { price: null }, "negative price": { price: -1 }, "text price": { price: "abc" },
        "MRP below price": { originalPrice: 100 }, "category": { category: "shoe" }, "no sizes": { sizes: [] }, "blank size": { sizes: [" "] },
        "same size twice": { sizes: ["s", "S"] }, "sizes not a list": { sizes: '{"a":1}' }, "broken sizes": { sizes: "[" }, "half a shirt": { stock: 1.5 },
        "script image": { imageUrl: "javascript:alert(1)" }, "other-site image": { existingImages: ["//evil.test/x.png"] },
        "eleven images": { existingImages: Array.from({ length: 11 }, (_, i) => `/i${i}.png`) }, "bad size stock": { sizeStock: { S: -1 } },
    })) assert.equal((await add(over)).status, 400, why);
});

test("admin product edits: narrowing sizes keeps counts, bad values are refused", async () => {
    const p = await makeProduct();
    const edit = (body, id = p._id) => send("put", `/api/admin/products/${id}`, admin.auth, body);
    const narrowed = await edit({ sizes: ["M", "L"] });
    assert.deepEqual(narrowed.body.sizeStock, [{ size: "M", stock: 5 }, { size: "L", stock: 0 }]);
    assert.equal(narrowed.body.stock, 5);
    assert.deepEqual([(await edit({ price: 500, originalPrice: 1000 })).body.discount, (await edit({ originalPrice: "" })).body.discount], [50, 0]);
    for (const [why, body] of Object.entries({
        "blank name": { name: " " }, "category": { category: "shoe" }, "no images": { existingImages: [] }, "bad image": { existingImages: ["ftp://x"] },
        "bad image link": { imageUrl: "x" }, "bad size stock": { sizeStock: "{" }, "negative stock": { stock: -1 },
    })) assert.equal((await edit(body)).status, 400, why);
    assert.deepEqual([(await edit({}, "zzz")).status, (await edit({}, new mongoose.Types.ObjectId())).status], [404, 404]);
    const shared = await edit({ stock: 4 });
    assert.deepEqual([shared.body.stock, shared.body.sizeStock], [4, []]);
});

test("an unreadable expectedSizeStock is a bad request, not a server error", async () => {
    const p = await makeProduct();
    const r = await send("put", `/api/admin/products/${p._id}`, admin.auth, { sizeStock: { S: 1, M: 1 }, expectedSizeStock: "{bad" });
    assert.equal(r.status, 400);
});

test("bulk shipping, category options, roles and settings validate their input", async () => {
    const p = await makeProduct();
    const api = (method, path, body) => send(method, `/api/admin${path}`, admin.auth, body);
    for (const body of [{ productIds: [] }, { productIds: ["x"], shippingCost: 1 }, ...[undefined, null, true, " ", -1, "x"].map((shippingCost) => ({ productIds: [p._id], shippingCost }))]) {
        assert.equal((await api("put", "/products/bulk-shipping", body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await api("put", "/products/bulk-shipping", { productIds: [p._id], shippingCost: "75" })).status, 200);
    assert.equal((await Product.findById(p._id)).shippingCost, 75);

    assert.deepEqual((await api("get", "/category-options")).body.shirt.sizes, ["S", "M", "L", "XL", "XXL"]);
    assert.equal((await api("put", "/category-options", { category: "shoe" })).status, 400);
    assert.equal((await api("put", "/category-options", { category: "shirt", styles: "Plain" })).status, 400);
    assert.deepEqual((await api("put", "/category-options", { category: "shirt", sizes: ["s", " S ", "", 4, "m"] })).body.sizes, ["S", "M"]);

    const { user } = await makeUser();
    assert.equal((await api("put", `/users/${user._id}/role`, { role: "owner" })).status, 400);
    assert.deepEqual([(await api("put", "/users/zzz/role", { role: "user" })).status, (await api("delete", "/users/zzz")).status, (await api("delete", `/users/${new mongoose.Types.ObjectId()}`)).status], [404, 404, 404]);
    assert.ok((await api("get", "/users")).body.every((u) => u.password === undefined && u.tokenVersion === undefined));

    const set = (key, value) => api("put", "/settings", { key, value });
    for (const [key, value] of [
        ["constructor", 1], ["newArrivalsDays", 0], ["newArrivalsDays", 1.5], ["offerPopup", []], ["offerPopup", { enabled: true }],
        ["offerPopup", { ctaLink: "javascript:alert(1)" }], ["offerPopup", { imageUrl: "//evil.test" }], ["announcementBar", null],
        ["announcementBar", { link: "/\\evil.test" }], ["storeProfile", { instagramUrl: "http://x" }], ["storeProfile", { gstRate: 41 }], ["storeProfile", { hsnShirts: "12" }],
    ]) assert.equal((await set(key, value)).status, 400, `${key} ${JSON.stringify(value)}`);
    const popup = (await set("offerPopup", { enabled: true, title: "Sale", style: "x", delaySeconds: 99, couponCode: "save10" })).body.value;
    assert.deepEqual([popup.style, popup.delaySeconds, popup.couponCode, popup.ctaLink], ["center", 30, "SAVE10", "/shirts?sale=1"]);
    assert.equal((await api("get", "/settings")).body.offerPopup.title, "Sale");
});

test("uploads: wrong file types and missing storage give a clear 400", async () => {
    const upload = (type) => request(app).post("/api/admin/products").set(admin.auth).attach("images", crypto.randomBytes(20), { filename: "f", contentType: type });
    const wrong = await upload("text/html");
    assert.equal(wrong.status, 400);
    assert.match(wrong.body.message, /Unsupported file type/);
    const unset = await upload("image/png");
    assert.equal(unset.status, 400);
    assert.match(unset.body.message, /not configured/);
});

// ─── Small shared helpers ───
test("courier links: known carriers, unknown carriers and unsafe numbers", () => {
    assert.equal(trackingUrlFor("Delhivery", ""), "");
    const hosts = { "Delhivery": "www.delhivery.com", "Blue Dart": "www.bluedart.com", "DTDC": "www.dtdc.in", "XpressBees": "www.xpressbees.com", "Ecom Express": "ecomexpress.in", "Shadowfax": "tracker.shadowfax.in",
        "Shiprocket": "shiprocket.co", "Ekart": "ekartlogistics.com", "India Post": "www.indiapost.gov.in", "Trackon": "trackon.in", "Professional Couriers": "www.tpcindia.com", "Amazon": "track.amazon.in", "Local Van": "www.google.com" };
    for (const [carrier, host] of Object.entries(hosts)) assert.equal(new URL(trackingUrlFor(carrier, "A1")).host, host, carrier);
    assert.equal(new URL(trackingUrlFor("Delhivery", "1/../?x=#")).pathname, "/track-v2/package/1%2F..%2F%3Fx%3D%23");
});

test("errors map to safe replies and never leak internals", (t) => {
    t.mock.method(console, "error", () => {});
    const reply = (error) => {
        const out = {};
        handleError({ status(code) { out.status = code; return this; }, json(body) { out.message = body.message; } }, error);
        return out;
    };
    assert.equal(reply({ name: "CastError" }).status, 400);
    assert.deepEqual(reply({ name: "ValidationError", errors: { a: { message: "Bad a" } } }), { status: 400, message: "Bad a" });
    assert.equal(reply({ code: 11000 }).status, 409);
    const secret = reply(new Error("mongodb://user:pass@host"));
    assert.equal(secret.status, 500);
    assert.doesNotMatch(secret.message, /mongodb/);
});

test("the in-memory cache expires, stays bounded and clears by prefix", (t) => {
    let now = 1000;
    t.mock.method(Date, "now", () => now);
    cacheSet("wb:a", 0, 50);
    assert.equal(cacheGet("wb:a"), 0);
    now += 51;
    assert.equal(cacheGet("wb:a"), undefined);
    for (let i = 0; i < 251; i++) cacheSet(`wb:${i}`, i);
    assert.equal(cacheGet("wb:0"), undefined, "oldest goes first");
    assert.equal(cacheGet("wb:250"), 250);
    cacheClearPrefix("wb:");
    assert.equal(cacheGet("wb:250"), undefined);
});
