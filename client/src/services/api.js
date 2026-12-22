import axios from "axios";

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
    try {
        const token = getToken?.() || JSON.parse(localStorage.getItem("extractAuth"))?.token;
        if (token) {
            config.headers.Authorization = `Bearer ${token}`;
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

        // While the server is starting (503) or briefly unreachable (network error / 502 from a proxy),
        // retry reads up to 3 times with a growing delay instead of showing an error.
        // Only idempotent reads: replaying a POST (e.g. checkout or payment verification) could duplicate it.
        const status = error.response?.status;
        const transient = error.message === "Network Error" || status === 502 || status === 503 || status === 504;
        config._retries = config._retries || 0;
        if (transient && config._retries < 3 && SAFE_METHODS.includes((config.method || "get").toLowerCase())) {
            config._retries += 1;
            await new Promise((r) => setTimeout(r, 1000 * config._retries));
            if (config.signal?.aborted) {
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
export const downloadInvoice = async (order) => {
    const ios = isIOSDevice();
    // Open the tab synchronously inside the tap gesture on iOS so Safari doesn't block it after await
    const iosWin = ios ? window.open("", "_blank") : null;
    try {
        const { data } = await API.get(`/orders/${order._id}/invoice`, { responseType: "blob" });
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
        throw err;
    }
};

// Human-readable message from an API error
export const apiErrorMessage = (err, fallback = "Something went wrong. Please try again.") =>
    err?.response?.data?.message || (err?.message === "Network Error" ? "Could not reach the server. Check your connection." : fallback);

export default API;
