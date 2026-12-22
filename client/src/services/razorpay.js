import { isLowBandwidth } from "../utils/network";

let inflightLoad = null;
let preconnected = false;

// Lightweight DNS + TLS warmup for Razorpay on /cart (zero JS bytes downloaded until needed)
export const preconnectRazorpay = () => {
    if (preconnected || typeof document === "undefined") return;
    preconnected = true;
    for (const href of ["https://checkout.razorpay.com", "https://api.razorpay.com"]) {
        if (document.head.querySelector(`link[rel="preconnect"][href="${href}"]`)) continue;
        const link = document.createElement("link");
        link.rel = "preconnect";
        link.href = href;
        link.crossOrigin = "";
        document.head.appendChild(link);
    }
};

const loadRazorpayAttempt = (timeoutMs) =>
    new Promise((resolve) => {
        // Remove any stale script tag that previously failed so retries re-fetch cleanly
        document.getElementById("razorpay-sdk")?.remove();

        const script = document.createElement("script");
        script.id = "razorpay-sdk";
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.async = true;

        let settled = false;
        const finish = (ok) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeoutId);
            if (!ok) script.remove();
            resolve(ok);
        };

        const timeoutId = setTimeout(() => finish(false), timeoutMs);
        script.onload = () => finish(Boolean(window.Razorpay));
        script.onerror = () => finish(false);
        document.body.appendChild(script);
    });

const loadRazorpayScript = () => {
    if (window.Razorpay) return Promise.resolve(true);
    if (inflightLoad) return inflightLoad;

    const timeoutMs = isLowBandwidth() ? 40000 : 30000;
    inflightLoad = loadRazorpayAttempt(timeoutMs)
        .then(async (ok) => {
            if (ok || navigator.onLine === false) return ok;
            // One automatic retry for transient cellular drops while fetching Razorpay Checkout
            await new Promise((r) => setTimeout(r, 1000));
            return loadRazorpayAttempt(timeoutMs);
        })
        .finally(() => {
            inflightLoad = null;
        });

    return inflightLoad;
};

// Preload SDK eagerly so checkout opens instantly
export const preloadRazorpay = () => { loadRazorpayScript(); };

// The server holds stock for 30 minutes; close Checkout well before that.
const CHECKOUT_TIMEOUT_SECONDS = 15 * 60;

/**
 * Opens Razorpay Checkout.
 * onSuccess(response)  — payment completed (response has order/payment ids + signature)
 * onDismiss()          — customer closed Checkout or it timed out without a successful payment
 * onFailure(message)   — SDK failed to load, or a payment attempt failed (Checkout stays open for retry)
 */
// Phones and tablets: mobile browsers (iOS Safari, Brave, in-app browsers) block the pop-up window
// Razorpay opens for net banking and some wallets, so the payment fails. Redirect mode sends the
// whole page to the bank instead and Razorpay posts the result to our callback URL.
const shouldUseRedirect = () =>
    /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)); // iPadOS reports as Mac

// Absolute URL of the API callback that receives redirect-mode results
const razorpayCallbackUrl = () => {
    const base = import.meta.env.VITE_API_URL || "/api";
    const apiBase = /^https?:\/\//i.test(base) ? base : `${window.location.origin}${base}`;
    return `${apiBase.replace(/\/+$/, "")}/payment/razorpay/callback?return=${encodeURIComponent(window.location.origin)}`;
};

export const initiateRazorpayPayment = async ({ orderId, amount, currency, prefill, onSuccess, onDismiss, onFailure }) => {
    const key = import.meta.env.VITE_RAZORPAY_KEY_ID;
    if (!key) {
        onFailure?.("Online payment is temporarily unavailable. Please contact support.");
        onDismiss?.();
        return;
    }

    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
        onFailure?.("Payment service failed to load. Please check your connection and try again.");
        onDismiss?.();
        return;
    }

    let completed = false;
    const options = {
        key,
        amount,
        currency,
        order_id: orderId,
        name: "EXTRACT Premium Wear",
        description: "EXTRACT Premium Wear order",
        theme: { color: "#1a1a1a" },
        prefill: prefill || {},
        timeout: CHECKOUT_TIMEOUT_SECONDS,
        retry: { enabled: true },
        // On phones: full-page redirect to the bank instead of a (blocked) pop-up; the result is
        // posted to our server, which verifies it and sends the shopper to the success page
        ...(shouldUseRedirect() ? { redirect: true, callback_url: razorpayCallbackUrl() } : {}),
        handler: (response) => {
            completed = true;
            onSuccess?.(response);
        },
        modal: {
            confirm_close: true,
            ondismiss: () => { if (!completed) onDismiss?.(); },
        },
    };

    try {
        const rzp = new window.Razorpay(options);
        rzp.on("payment.failed", (resp) => {
            onFailure?.(resp?.error?.description || "Payment failed. You can try again.");
        });
        rzp.open();
    } catch {
        onFailure?.("Could not open payment checkout. Please try again.");
        onDismiss?.();
    }
};
