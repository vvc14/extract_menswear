import crypto from "crypto";

export const CLIENT_HEADER_VALUE = "ExtractStorefront";

// Common non-browser CLI / scraping library User-Agents blocked in production
const SCRAPER_UA_RE = /(?:^|[\s/])(curl|wget|python-requests|python-urllib|aiohttp|httpx|scrapy|postmanruntime|insomnia|httpie|go-http-client|libwww-perl|java\/|okhttp|apache-httpclient|axios\/|node-fetch|undici|headlesschrome|phantomjs|slimerjs)/i;

// Endpoints mounted under /api that must work without storefront SPA headers
// (health check, Razorpay server-to-server webhook, and Razorpay redirect callback form POST)
const EXEMPT_PATHS = new Set([
    "/health",
    "/payment/razorpay/webhook",
    "/payment/razorpay/callback",
]);

const originOf = (raw) => {
    if (typeof raw !== "string" || !raw.trim()) return "";
    try {
        return new URL(raw).origin;
    } catch {
        return "";
    }
};

const safeTimingEqual = (a, b) => {
    const strA = String(a || "");
    const strB = String(b || "");
    if (!strA || !strB) return false;
    const hashA = crypto.createHash("sha256").update(strA, "utf8").digest();
    const hashB = crypto.createHash("sha256").update(strB, "utf8").digest();
    return crypto.timingSafeEqual(hashA, hashB);
};

export const createApiGuard = ({ allowedOrigins = [], strict = false } = {}) => {
    const allowedSet = new Set(
        allowedOrigins.map((o) => String(o || "").trim().replace(/\/+$/, "")).filter(Boolean)
    );

    return (req, res, next) => {
        const normalizedPath = req.path.replace(/\/+$/, "") || "/";
        if (req.method === "OPTIONS" || EXEMPT_PATHS.has(normalizedPath)) return next();

        // Always block direct browser address-bar navigations to JSON endpoints
        const fetchMode = String(req.headers["sec-fetch-mode"] || "").toLowerCase();
        const fetchDest = String(req.headers["sec-fetch-dest"] || "").toLowerCase();
        if (fetchMode === "navigate" || fetchDest === "document") {
            return res.status(403).json({ message: "Direct API access is not allowed." });
        }

        // Always reject any request that declares an Origin outside our storefront allowlist
        // BEFORE running controllers or touching MongoDB.
        const rawOrigin = typeof req.headers.origin === "string"
            ? req.headers.origin.trim().replace(/\/+$/, "")
            : "";
        if (rawOrigin && !allowedSet.has(rawOrigin)) {
            return res.status(403).json({ message: "Origin not allowed." });
        }

        if (!strict) return next();

        // ── Production strict checks ──
        // 1. Require a verified storefront Origin (or Referer origin on same-origin proxied GETs)
        const callerOrigin = rawOrigin || originOf(req.headers.referer);
        if (!callerOrigin || !allowedSet.has(callerOrigin)) {
            return res.status(403).json({ message: "Forbidden." });
        }

        // 2. Require our storefront custom header (forces CORS preflight & blocks simple cross-site requests)
        if (req.headers["x-requested-with"] !== CLIENT_HEADER_VALUE) {
            return res.status(403).json({ message: "Forbidden." });
        }

        // 3. Optional extra shared client key if API_CLIENT_KEY is configured in environment
        const expectedKey = process.env.API_CLIENT_KEY;
        if (expectedKey && !safeTimingEqual(req.headers["x-client-key"], expectedKey)) {
            return res.status(403).json({ message: "Forbidden." });
        }

        // 4. Reject obvious non-browser scraper / CLI User-Agents
        const ua = String(req.headers["user-agent"] || "");
        if (!ua || SCRAPER_UA_RE.test(ua)) {
            return res.status(403).json({ message: "Forbidden." });
        }

        return next();
    };
};
