import { useCallback, useRef } from "react";

const PILL_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const PILL_SLIDE = `transform 280ms ${PILL_EASE}, width 280ms ${PILL_EASE}, height 280ms ${PILL_EASE}, opacity 150ms ease`;
const PILL_FADE = "opacity 150ms ease";

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Sliding pill highlight (from AvaraUI animate.ts).
 * Spread `containerProps` on a `position: relative` parent, mark each tracked
 * item with `data-pill`, and render `<span ref={pillRef} aria-hidden ... />`.
 */
export default function useHoverPill() {
  const pillRef = useRef(null);
  const shown = useRef(false);

  const show = useCallback((item) => {
    const pill = pillRef.current;
    if (!pill) return;
    pill.style.transition =
      shown.current && !prefersReducedMotion() ? PILL_SLIDE : PILL_FADE;
    const host = pill.offsetParent;
    let x = item.offsetLeft;
    let y = item.offsetTop;
    if (host && item.offsetParent !== host) {
      const a = item.getBoundingClientRect();
      const b = host.getBoundingClientRect();
      const scale = (host.offsetWidth ? b.width / host.offsetWidth : 1) || 1;
      x = (a.left - b.left) / scale - host.clientLeft + host.scrollLeft;
      y = (a.top - b.top) / scale - host.clientTop + host.scrollTop;
    }
    pill.style.transform = `translate(${x}px, ${y}px)`;
    pill.style.width = `${item.offsetWidth}px`;
    pill.style.height = `${item.offsetHeight}px`;
    pill.style.opacity = "1";
    shown.current = true;
  }, []);

  const hide = useCallback(() => {
    const pill = pillRef.current;
    if (!pill) return;
    pill.style.transition = PILL_FADE;
    pill.style.opacity = "0";
    shown.current = false;
  }, []);

  const itemAt = (target, group) => {
    const item = target instanceof Element ? target.closest("[data-pill]") : null;
    return item && item.parentElement?.closest("[data-pill-group]") === group
      ? item
      : null;
  };

  const containerProps = {
    "data-pill-group": "",
    onPointerOver: (e) => {
      if (e.pointerType === "touch") return;
      const item = itemAt(e.target, e.currentTarget);
      if (item) show(item);
    },
    onPointerLeave: hide,
    onFocus: (e) => {
      const item = itemAt(e.target, e.currentTarget);
      if (item && e.target instanceof Element && e.target.matches(":focus-visible")) {
        show(item);
      }
    },
    onBlur: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) hide();
    },
  };

  return { containerProps, pillRef, hide };
}
