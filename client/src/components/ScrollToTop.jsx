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
        let timer = null;
        let attempts = 0;
        const tryScroll = () => {
          const el = document.getElementById(id);
          if (el) {
            el.scrollIntoView({ behavior });
            return;
          }
          if (attempts < 6) {
            attempts += 1;
            timer = window.setTimeout(tryScroll, 100);
          } else {
            window.scrollTo({ top: 0, left: 0, behavior: "instant" });
          }
        };
        timer = window.setTimeout(tryScroll, 80);
        return () => { if (timer) window.clearTimeout(timer); };
      }
    }
    // Jump instantly: the page-wide smooth scrolling would animate from the footer and can be
    // interrupted on iOS while the new page renders.
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [pathname, hash, key, keepScroll]);

  return null;
}
