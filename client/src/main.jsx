import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";

// Recover cleanly once when a new deploy invalidates hashed dynamic-import chunks on an open tab.
// Uses a 15s cooldown timestamp (not cleared before lazy chunks mount) to prevent infinite reload loops.
// When offline, do NOT force a full reload — let ErrorBoundary render an in-app offline retry screen.
window.addEventListener("vite:preloadError", (event) => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    try {
        const key = "extract-chunk-reload-at";
        const lastReload = Number(sessionStorage.getItem(key) || 0);
        if (!lastReload || Date.now() - lastReload > 15000) {
            sessionStorage.setItem(key, String(Date.now()));
            event.preventDefault();
            window.location.reload();
        }
    } catch { /* storage blocked: let ErrorBoundary handle it */ }
});

createRoot(document.getElementById("root")).render(
    <StrictMode>
        <App />
    </StrictMode>,
);

// Register the lightweight offline service worker in production (skip localhost dev so Vite HMR is untouched)
if (
    import.meta.env.PROD &&
    "serviceWorker" in navigator &&
    !/^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname)
) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("/sw.js").catch(() => {});
    });
}

// Fade out the branded preloader as soon as React mounts and fonts settle (capped at 250ms
// so fast visits paint immediately without an artificial stall; instant under reduced motion).
const preloader = document.getElementById("preloader");
if (preloader) {
    window.__extractBooted = true;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const dismiss = () => {
        preloader.classList.add("is-done");
        setTimeout(() => preloader.remove(), reduced ? 0 : 500);
    };
    if (reduced) {
        requestAnimationFrame(dismiss);
    } else {
        const fontsReady = Promise.race([
            document.fonts?.ready ?? Promise.resolve(),
            new Promise((r) => setTimeout(r, 250)),
        ]);
        fontsReady.then(() => requestAnimationFrame(dismiss));
    }
}
