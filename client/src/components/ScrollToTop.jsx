import { useEffect } from "react";
import { useLocation } from "react-router-dom";

// Scroll to the top on every navigation — including tapping a link to the page you're
// already on (e.g. "Shirts" in the footer while on /shirts), which changes only location.key.
export default function ScrollToTop() {
  const { pathname, hash, key, state } = useLocation();
  // Rack filters change the URL but the shopper stays where they are
  const keepScroll = state?.keepScroll === true;

  useEffect(() => {
    if (keepScroll) return;
    if (hash && hash.length > 1) {
      let id = "";
      try {
        id = decodeURIComponent(hash.slice(1));
      } catch {
        id = hash.slice(1);
      }
      if (id) {
        const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        const behavior = reduced ? "instant" : "smooth";
        // Some sections only appear once the products load, so keep looking for a while,
        // but never move the page after the visitor has started scrolling it themselves.
        const userEvents = ["wheel", "touchstart", "keydown", "pointerdown"];
        let timer = null;
        let attempts = 0;
        const stop = () => {
          window.clearTimeout(timer);
          userEvents.forEach((e) => window.removeEventListener(e, stop));
        };
        const tryScroll = () => {
          const el = document.getElementById(id);
          if (el) {
            el.scrollIntoView({ behavior });
            // Settle once more in case content above it loaded and moved it
            timer = window.setTimeout(() => {
              el.scrollIntoView({ behavior });
              stop();
            }, 1000);
            return;
          }
          attempts += 1;
          if (attempts === 7) window.scrollTo({ top: 0, left: 0, behavior: "instant" });
          if (attempts < 100) timer = window.setTimeout(tryScroll, 100);
          else stop();
        };
        timer = window.setTimeout(tryScroll, 80);
        userEvents.forEach((e) => window.addEventListener(e, stop, { passive: true }));
        return stop;
      }
    }
    // Jump instantly: the page-wide smooth scrolling would animate from the footer and can be
    // interrupted on iOS while the new page renders.
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname, hash, key, keepScroll]);

  return null;
}
