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
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "X-Client-Key", "Cache-Control"],
    credentials: true,
}));

// Keep search engines from indexing the API host
app.get("/robots.txt", (_, res) => res.type("text/plain").send("User-agent: *\nDisallow: /\n"));

// ─── Startup gate ───
// server.js starts listening before MongoDB is connected (so the host and the dev proxy never
// see "connection refused") and marks the app ready once the DB and startup migrations are done.
// Until then API requests wait briefly instead of failing. Ready by default (e.g. in tests).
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
