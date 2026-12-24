import axios from "axios";
import { isLowBandwidth, isOffline } from "../utils/network";

// In production the storefront and API live on different hosts, so VITE_API_URL must be set
// at build time (e.g. https://api.yourstore.com/api). "/api" only works with the Vite dev proxy.
if (import.meta.env.PROD && !import.meta.env.VITE_API_URL) {
    console.error("VITE_API_URL is not set: API requests will go to the storefront host and fail.");
}

const API = axios.create({
    baseURL: import.meta.env.VITE_API_URL || "/api",
    timeout: 20000,
    headers: {
        "X-Requested-With": "ExtractStorefront",
        ...(import.meta.env.VITE_API_CLIENT_KEY ? { "X-Client-Key": import.meta.env.VITE_API_CLIENT_KEY } : {}),
    },
});

// Called when the server rejects our session (expired, revoked, or role changed).
// Registered by the store to avoid a circular import.
let onUnauthorized = null;
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };
let getToken = null;
export const setTokenGetter = (fn) => { getToken = fn; };

// Requests in flight, for the page-top loading bar (components/LoadingBar.jsx)
let inFlight = 0;
const listeners = new Set();
const setInFlight = (n) => { inFlight = Math.max(0, n); listeners.forEach((l) => l()); };
export const subscribeInFlight = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const getInFlight = () => inFlight;

API.interceptors.request.use((config) => {
    if (!config._counted) { config._counted = true; setInFlight(inFlight + 1); }
    // Give slow 2G/3G connections extra breathing room unless a higher explicit timeout was set
    if (isLowBandwidth() && (!config.timeout || config.timeout <= 20000)) {
        config.timeout = 35000;
    }
    try {
        const token = getToken?.() || JSON.parse(localStorage.getItem("extractAuth"))?.token;
        if (token) {
            config.headers.Authorization = `Bearer ${token}`;
        } else if (config.headers?.Authorization) {
            delete config.headers.Authorization;
        }
    } catch (err) {
        console.error("Error setting API token:", err);
    }
    return config;
});

const SAFE_METHODS = ["get", "head", "options"];

const done = (config) => {
    if (config?._counted) { config._counted = false; setInFlight(inFlight - 1); }
};

API.interceptors.response.use(
    (response) => { done(response.config); return response; },
    async (error) => {
        const config = error.config || {};
        if (axios.isCancel(error) || error.code === "ERR_CANCELED" || config.signal?.aborted) {
            done(config);
            return Promise.reject(error);
        }

        // Fail fast when the browser is clearly offline (avoid 6s of doomed retry loops).
        // When online, retry idempotent reads on transient blips (network error, timeout, 502/503/504).
        const status = error.response?.status;
        const isTimeout = error.code === "ECONNABORTED" || /timeout/i.test(error.message || "");
        const transient = !isOffline() && (error.message === "Network Error" || isTimeout || status === 502 || status === 503 || status === 504);
        config._retries = config._retries || 0;
        const maxRetries = isTimeout ? 1 : 3;
        if (transient && config._retries < maxRetries && SAFE_METHODS.includes((config.method || "get").toLowerCase())) {
            config._retries += 1;
            await new Promise((r) => setTimeout(r, 1000 * config._retries));
            if (config.signal?.aborted || isOffline()) {
                done(config);
                return Promise.reject(error);
            }
            return API(config); // still counted: the bar stays up through retries
        }
        done(config);

        // Session no longer valid: sign out locally so the UI doesn't keep failing.
        // Login endpoints return 401 for wrong credentials, which says nothing about the current session.
        const url = config.url || "";
        const isCredentialCheck = url.startsWith("/auth/") && !url.startsWith("/auth/profile");
        if (error.response?.status === 401 && config.headers?.Authorization && !isCredentialCheck && onUnauthorized) {
            onUnauthorized();
        }
        return Promise.reject(error);
    }
);

const isIOSDevice = () =>
    typeof navigator !== "undefined" &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

// Download the invoice PDF, the same file the shop emails (the server draws it)
export const downloadInvoice = async (order, guestToken = "") => {
    const ios = isIOSDevice();
    // Open the tab synchronously inside the tap gesture on iOS so Safari doesn't block it after await
    const iosWin = ios ? window.open("", "_blank") : null;
    try {
        const reqOpts = { responseType: "blob", timeout: 45000 };
        if (guestToken) reqOpts.headers = { "X-Guest-Token": guestToken };
        const { data } = await API.get(`/orders/${order._id}/invoice`, reqOpts);
        const blob = data instanceof Blob && data.type === "application/pdf"
            ? data
            : new Blob([data], { type: "application/pdf" });
        const url = URL.createObjectURL(blob);
        if (ios) {
            if (iosWin && !iosWin.closed) {
                iosWin.location.href = url;
            } else {
                window.location.assign(url);
            }
        } else {
            const link = document.createElement("a");
            link.href = url;
            link.download = `Extract_Invoice_${order.invoiceNumber || "order"}.pdf`;
            document.body.appendChild(link);
            link.click();
            link.remove();
        }
        // Keep the blob URL alive long enough for Safari/mobile PDF viewers to render and save it.
        setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
        if (iosWin && !iosWin.closed) iosWin.close();
        // Parse JSON error body returned inside a Blob so apiErrorMessage surfaces the real server message
        if (err?.response?.data instanceof Blob && (err.response.data.type || "").includes("json")) {
            try {
                const text = await err.response.data.text();
                err.response.data = JSON.parse(text);
            } catch { /* keep original blob */ }
        }
        throw err;
    }
};

// Human-readable message from an API error (handles offline, slow-3G timeouts, and server responses cleanly)
export const apiErrorMessage = (err, fallback = "Something went wrong. Please try again.") => {
    if (err?.response?.data?.message) return err.response.data.message;
    if (isOffline()) return "You appear to be offline. Check your connection and try again.";
    if (err?.code === "ECONNABORTED" || /timeout/i.test(err?.message || "")) {
        return "The connection timed out. Please try again on a steadier network.";
    }
    if (err?.message === "Network Error") {
        return "Could not reach the server. Check your connection and try again.";
    }
    return fallback;
};

export default API;
