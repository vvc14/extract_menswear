import crypto from "crypto";
import express from "express";
import cors from "cors";
import compression from "compression";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import mongoSanitize from "express-mongo-sanitize";
import hpp from "hpp";
import mongoose from "mongoose";
import productRoutes from "./routes/productRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import contactRoutes from "./routes/contactRoutes.js";
import cartRoutes from "./routes/cartRoutes.js";
import wishlistRoutes from "./routes/wishlistRoutes.js";
import orderRoutes from "./routes/orderRoutes.js";
import couponRoutes from "./routes/couponRoutes.js";
import { razorpayWebhook } from "./controllers/paymentController.js";
import { getPublicSettings } from "./controllers/adminController.js";
import { createApiGuard } from "./middleware/apiGuard.js";
import { expireStaleOrders } from "./services/orderService.js";
import Product from "./models/Product.js";
import Subscriber from "./models/Subscriber.js";
import { validateEmail } from "./utils/emailValidator.js";

const isProduction = process.env.NODE_ENV === "production";

const app = express();
const trustProxyRaw = process.env.TRUST_PROXY_HOPS;
const trustProxyNum = Number(trustProxyRaw);
app.set(
    "trust proxy",
    trustProxyRaw !== undefined && trustProxyRaw !== "" && Number.isInteger(trustProxyNum) && trustProxyNum >= 0
        ? trustProxyNum
        : 1
);
app.disable("x-powered-by");

app.use(compression());
app.use(helmet());

// ─── CORS — configured origins only ───
// CLIENT_URL plus optional comma-separated CORS_ORIGINS. Localhost is allowed only outside production.
const allowedOrigins = [
    process.env.CLIENT_URL,
    ...(process.env.CORS_ORIGINS || "").split(","),
    ...(isProduction ? [] : ["http://localhost:5173", "http://localhost:5174", "http://localhost:3000"]),
]
    .map((o) => (o || "").trim().replace(/\/+$/, ""))
    .filter(Boolean);
app.use(cors({
    origin: (origin, cb) => {
        // Requests without an Origin header (server-to-server, Razorpay webhooks, health checks) carry no browser credentials
        if (!origin || allowedOrigins.includes(origin)) cb(null, true);
        else cb(null, false);
    },
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "X-Client-Key", "X-Guest-Token", "Cache-Control"],
    credentials: true,
}));

// Keep search engines from indexing the API host (while allowing dynamic sitemap fetches)
app.get("/robots.txt", (_, res) => res.type("text/plain").send("User-agent: *\nDisallow: /\n"));

// ─── Startup gate ───
// server.js starts listening before MongoDB is connected (so the host and the dev proxy never
// see "connection refused") and marks the app ready once the DB and startup migrations are done.
// Until then API/sitemap requests wait briefly instead of failing. Ready by default (e.g. in tests).
export const startupGate = { ready: true, waiters: [] };
export const markStarting = () => { startupGate.ready = false; };
export const markReady = () => {
    startupGate.ready = true;
    startupGate.waiters.splice(0).forEach((w) => w.resolve(true));
};
export const abortStartup = () => {
    startupGate.ready = false;
    startupGate.waiters.splice(0).forEach((w) => w.resolve(false));
};
const waitUntilReady = (ms) =>
    startupGate.ready
        ? Promise.resolve(true)
        : new Promise((resolve) => {
            const entry = {
                resolve: (ok) => {
                    clearTimeout(timer);
                    resolve(ok);
                },
            };
            const timer = setTimeout(() => {
                const idx = startupGate.waiters.indexOf(entry);
                if (idx >= 0) startupGate.waiters.splice(idx, 1);
                resolve(false);
            }, ms);
            timer.unref?.();
            startupGate.waiters.push(entry);
        });

const requireReady = async (req, res, next) => {
    if (await waitUntilReady(20000)) return next();
    res.status(503).set("Retry-After", "3").json({ message: "Server is starting, please retry in a moment." });
};

// Dynamic XML sitemap with static storefront pages + live product detail URLs (cached 5 min)
const SITEMAP_STATIC = [
    { path: "/", changefreq: "daily", priority: "1.0" },
    { path: "/shirts", changefreq: "daily", priority: "0.9" },
    { path: "/trousers", changefreq: "daily", priority: "0.9" },
    { path: "/about", changefreq: "monthly", priority: "0.7" },
    { path: "/size-guide", changefreq: "monthly", priority: "0.7" },
    { path: "/shipping", changefreq: "monthly", priority: "0.6" },
    { path: "/returns", changefreq: "monthly", priority: "0.6" },
    { path: "/faq", changefreq: "monthly", priority: "0.6" },
    { path: "/contact", changefreq: "monthly", priority: "0.6" },
    { path: "/terms", changefreq: "yearly", priority: "0.3" },
    { path: "/privacy", changefreq: "yearly", priority: "0.3" },
];
const escapeXml = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]));
const sha256Digest = (s) => crypto.createHash("sha256").update(String(s || ""), "utf8").digest();
let sitemapCache = { xml: "", expiresAt: 0, ttlSec: 300 };

const sitemapLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    // In-memory cache hits do zero DB work and should never 429 shared Vercel Edge IPs
    skip: () => Boolean(sitemapCache.xml && Date.now() < sitemapCache.expiresAt),
    standardHeaders: true,
    legacyHeaders: false,
    message: "Too many requests.",
});

app.get("/sitemap.xml", sitemapLimiter, async (req, res) => {
    const now = Date.now();
    if (sitemapCache.xml && now < sitemapCache.expiresAt) {
        const ttl = sitemapCache.ttlSec || 300;
        return res
            .type("application/xml")
            .set("Cache-Control", `public, max-age=${ttl}, s-maxage=${ttl}, stale-while-revalidate=600`)
            .set("CDN-Cache-Control", `public, s-maxage=${ttl}, stale-while-revalidate=600`)
            .send(sitemapCache.xml);
    }

    await waitUntilReady(15000);
    const dbReady = mongoose.connection.readyState === 1 && startupGate.ready;
    let products = null;
    if (dbReady) {
        try {
            products = await Product.find({}, "_id createdAt").sort({ createdAt: -1 }).limit(10000).lean();
        } catch {
            products = null;
        }
    }

    // Never serve a 200 OK product-less sitemap during cold starts or transient DB errors
    if (products === null) {
        if (sitemapCache.xml) {
            return res
                .type("application/xml")
                .set("Cache-Control", "public, max-age=60")
                .send(sitemapCache.xml);
        }
        return res
            .status(503)
            .set("Retry-After", "60")
            .set("Cache-Control", "no-store")
            .type("text/plain")
            .send("Sitemap temporarily unavailable, please retry.");
    }

    const baseUrl = (process.env.CLIENT_URL || "https://www.extractmenswear.com").trim().replace(/\/+$/, "");
    const urls = [
        ...SITEMAP_STATIC.map((u) => `  <url>\n    <loc>${escapeXml(baseUrl + u.path)}</loc>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`),
        ...products.map((p) => {
            const parsedDate = p.createdAt ? new Date(p.createdAt) : null;
            const lastmod = parsedDate && !Number.isNaN(parsedDate.getTime())
                ? `\n    <lastmod>${parsedDate.toISOString().slice(0, 10)}</lastmod>`
                : "";
            return `  <url>\n    <loc>${escapeXml(`${baseUrl}/product/${p._id}`)}</loc>${lastmod}\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`;
        }),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
    const ttlSec = products.length > 0 ? 300 : 60;
    sitemapCache = { xml, expiresAt: now + ttlSec * 1000, ttlSec };
    return res
        .type("application/xml")
        .set("Cache-Control", `public, max-age=${ttlSec}, s-maxage=${ttlSec}, stale-while-revalidate=600`)
        .set("CDN-Cache-Control", `public, s-maxage=${ttlSec}, stale-while-revalidate=600`)
        .send(xml);
});

// Default to no-store and noindex across every API route so private / PII responses are never cached
// by browsers/proxies and API endpoints are never indexed by search engines.
app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    res.vary("Origin");
    res.vary("X-Requested-With");
    next();
});

// ─── Razorpay webhook: needs the raw body for signature verification, so it is
//     registered before the JSON parser and sanitisers (still gated on DB readiness & rate-limited) ───
const webhookLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many webhook requests." },
});
app.post(
    "/api/payment/razorpay/webhook",
    webhookLimiter,
    requireReady,
    express.raw({ type: "application/json", limit: "1mb" }),
    razorpayWebhook,
);

// Health check (used by the host to decide when a new deploy can take traffic)
app.get("/api/health", (_, res) => {
    const dbReady = mongoose.connection.readyState === 1 && startupGate.ready;
    res.status(dbReady ? 200 : 503).json({ status: dbReady ? "ok" : "starting", db: mongoose.connection.readyState === 1 ? "connected" : "disconnected" });
});

// Optional cron trigger (e.g. Google Cloud Scheduler when running Cloud Run with min-instances=0).
// Invisible (404) unless CRON_SECRET (>= 24 chars) is configured in environment variables.
const cronLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many cron requests." },
});
app.post("/api/internal/expire-orders", cronLimiter, requireReady, async (req, res) => {
    const secret = (process.env.CRON_SECRET || "").trim();
    if (secret.length < 24) return res.status(404).json({ message: "Not found" });
    const header = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    if (!token || !crypto.timingSafeEqual(sha256Digest(secret), sha256Digest(token))) {
        return res.status(401).json({ message: "Unauthorized" });
    }
    try {
        await expireStaleOrders({ awaitAlerts: true });
        return res.json({ ok: true });
    } catch (error) {
        console.error("Cron expire-orders error:", error.message);
        return res.status(500).json({ message: "Expiry job failed" });
    }
});

app.use("/api", requireReady);

// Development (everything comes from one machine/IP) gets roomier limits; production is strict
const isStrict = ["production", "test"].includes(process.env.NODE_ENV);

// ─── Rate limiting — global ───
app.use(rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: isStrict ? 300 : 3000,
    skip: (req) => req.method === "GET",
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many requests, please try again later." },
}));
// Read limit (tighter in production to deter bulk catalog scraping)
app.use(rateLimit({
    windowMs: 60 * 1000,
    limit: isProduction ? 240 : isStrict ? 600 : 6000,
    skip: (req) => req.method !== "GET",
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many requests, please slow down." },
}));

// Block direct browser navigation, disallowed origins, and unauthorized scrapers before parsing bodies or hitting DB
app.use("/api", createApiGuard({ allowedOrigins, strict: isProduction }));

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// ─── Prevent NoSQL injection & HTTP parameter pollution ───
app.use(mongoSanitize());
app.use(hpp());

// ─── Routes ───
app.use("/api/products", productRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/payment", paymentRoutes);
app.use("/api/contact", contactRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/coupons", couponRoutes);
app.get("/api/settings/storefront", getPublicSettings);

const newsletterLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many signup attempts. Please try again later." },
});
app.post("/api/newsletter/subscribe", newsletterLimiter, async (req, res) => {
    try {
        const raw = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
        const check = await validateEmail(raw);
        if (!check.valid) return res.status(400).json({ message: check.message || "Please enter a valid email address" });
        const rawSource = typeof req.body?.source === "string" ? req.body.source.trim().toLowerCase() : "footer";
        const source = ["footer", "popup"].includes(rawSource) ? rawSource : "footer";
        await Subscriber.updateOne(
            { email: raw },
            { $setOnInsert: { email: raw, source, subscribedAt: new Date() } },
            { upsert: true }
        );
        return res.status(201).json({ message: "You're on the list for new arrivals and store drops." });
    } catch (error) {
        console.error("Newsletter subscribe error:", error.message);
        return res.status(500).json({ message: "Could not save your email right now." });
    }
});

app.use("/api", (req, res) => res.status(404).json({ message: "Not found" }));

// ─── Global error handler — never leak internals ───
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    if (err?.type === "entity.parse.failed") return res.status(400).json({ message: "Malformed JSON body" });
    if (err?.type === "entity.too.large") return res.status(413).json({ message: "Request body too large" });
    console.error("Unhandled error:", err);
    const status = err.statusCode || err.status;
    res.status(status && status < 500 ? status : 500).json({
        message: status && status < 500 ? err.message : "Something went wrong. Please try again.",
    });
});

export default app;
