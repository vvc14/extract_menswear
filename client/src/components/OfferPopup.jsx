import { useEffect, useState, useCallback, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  HiOutlineX,
  HiOutlineArrowRight,
  HiOutlineTag,
  HiOutlineCheck,
  HiOutlineClipboardCopy,
  HiOutlineSparkles,
} from "react-icons/hi";
import useStorefrontSettings from "../hooks/useStorefrontSettings";
import useDialog from "../hooks/useDialog";
import { lockBodyScroll } from "../utils/scrollLock";

const EASE = [0.22, 1, 0.36, 1];
const STORAGE_PREFIX = "extractOfferDismissed:";
const SKIP_PATHS = new Set(["/login", "/register", "/payment-success", "/cart"]);

const rise = (i) => ({ "--i": i });

function wasDismissed(offer) {
  if (!offer || offer.frequency === "always") return false;
  const key = `${STORAGE_PREFIX}${offer.version || 0}`;
  try {
    if (offer.frequency === "once") return localStorage.getItem(key) === "1";
    return sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function markDismissed(offer) {
  if (!offer || offer.frequency === "always") return;
  const key = `${STORAGE_PREFIX}${offer.version || 0}`;
  try {
    if (offer.frequency === "once") localStorage.setItem(key, "1");
    else sessionStorage.setItem(key, "1");
  } catch {
    /* ignore private-mode storage errors */
  }
}

function isExternalLink(href) {
  return /^https?:\/\//i.test(href || "");
}

/**
 * AvaraUI-styled Storefront Offer Pop-up.
 * Supports two admin-selectable modes:
 *  - "center": Centered AvaraUI Dialog over a blurred veil (bottom sheet on phones)
 *  - "top":    Non-blocking upward floating AvaraUI Toast/Banner card at top of screen
 *
 * Pass `previewConfig` + `onPreviewClose` to render a live preview inside Admin.
 */
export default function OfferPopup({ previewConfig = null, onPreviewClose = null }) {
  const isPreview = Boolean(previewConfig);
  const { offerPopup } = useStorefrontSettings();
  const { pathname } = useLocation();
  const offer = isPreview ? previewConfig : offerPopup;

  const [open, setOpen] = useState(isPreview);
  const [copied, setCopied] = useState(false);
  const [imgError, setImgError] = useState(false);
  const copyTimerRef = useRef(null);
  const dismissedThisLoadRef = useRef(false);
  const offerVersionRef = useRef(offer?.version);

  useEffect(() => {
    setImgError(false);
  }, [offer?.imageUrl]);

  useEffect(() => {
    if (offerVersionRef.current !== offer?.version) {
      offerVersionRef.current = offer?.version;
      dismissedThisLoadRef.current = false;
    }
  }, [offer?.version]);

  useEffect(() => () => {
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
  }, []);

  const dismiss = useCallback(() => {
    setOpen(false);
    if (isPreview) {
      onPreviewClose?.();
    } else {
      dismissedThisLoadRef.current = true;
      markDismissed(offer);
    }
  }, [isPreview, onPreviewClose, offer]);

  const dialogRef = useDialog(open && offer?.style !== "top", dismiss);

  // Lock page scroll while the center offer dialog is open
  useEffect(() => {
    if (!open || offer?.style === "top") return;
    return lockBodyScroll();
  }, [open, offer?.style]);

  // Storefront auto-trigger with configurable delay & frequency (defers while another modal is open)
  useEffect(() => {
    if (isPreview) {
      setOpen(true);
      return;
    }
    if (!offer?.enabled || !offer?.title?.trim() || SKIP_PATHS.has(pathname) || dismissedThisLoadRef.current || wasDismissed(offer)) {
      setOpen(false);
      return;
    }

    const delayMs = Math.max(0, (Number(offer.delaySeconds) || 0) * 1000);
    let timer = null;
    const tryOpen = () => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        timer = window.setTimeout(tryOpen, 1200);
        return;
      }
      setOpen(true);
    };
    timer = window.setTimeout(tryOpen, delayMs);
    return () => window.clearTimeout(timer);
  }, [isPreview, offer, pathname]);

  // Escape closes top floating pop-up too (useDialog already handles center modal)
  useEffect(() => {
    if (!open || offer?.style !== "top") return;
    const onKey = (e) => {
      if (e.key === "Escape") dismiss();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, offer?.style, dismiss]);

  const handleCopy = async () => {
    if (!offer?.couponCode) return;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(offer.couponCode);
        ok = true;
      }
    } catch {
      /* fall through to legacy fallback */
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = offer.couponCode;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch {
        /* ignore */
      }
    }
    if (ok) {
      setCopied(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    }
  };

  if (!offer || (!isPreview && (!offer.enabled || !offer.title?.trim()))) return null;

  const dark = offer.theme === "dark";
  const ctaHref = offer.ctaLink || "/shirts?sale=1";
  const ctaLabel = offer.ctaLabel || "Shop now";

  const surfaceClass = dark
    ? "bg-[#1c1a17]/95 text-[#f7f5f0] border-[#ece8e1]/15"
    : "bg-[#ffffff]/96 text-[#1c1a17] border-line";
  const mutedClass = dark ? "text-[#c9c3b8]" : "text-[#4d4943]";
  const badgeClass = dark
    ? "bg-[#ece8e1]/12 text-[#ece8e1] border-[#ece8e1]/20"
    : "bg-[#efebe3] text-[#1c1a17] border-line";
  const ctaClass = dark
    ? "bg-[#f7f5f0] text-[#1c1a17] hover:bg-[#ffffff]"
    : "bg-[#1c1a17] text-[#f7f5f0] hover:bg-[#000000]";
  const couponBtnClass = dark
    ? "border-[#ece8e1]/30 bg-[#ece8e1]/10 text-[#f7f5f0] hover:bg-[#ece8e1]/20"
    : "border-[#1c1a17]/25 bg-[#f7f5f0] text-[#1c1a17] hover:bg-[#efebe3]";
  const closeBtnClass = dark
    ? "bg-[#ece8e1]/10 text-[#f7f5f0] hover:bg-[#ece8e1]/20"
    : "bg-[#efebe3] text-[#1c1a17] hover:bg-[#e3ddd2]";

  const renderCta = (className) => {
    const content = (
      <>
        <span>{ctaLabel}</span>
        <HiOutlineArrowRight className="size-4 shrink-0" aria-hidden="true" />
      </>
    );
    if (isPreview) {
      return (
        <button type="button" onClick={dismiss} className={className}>
          {content}
        </button>
      );
    }
    if (isExternalLink(ctaHref)) {
      return (
        <a
          href={ctaHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={dismiss}
          className={className}
        >
          {content}
        </a>
      );
    }
    return (
      <Link to={ctaHref} onClick={dismiss} className={className}>
        {content}
      </Link>
    );
  };

  // ── Mode 1: Upward / Top Floating Pop-up (AvaraUI blur-soft floating card) ──
  if (offer.style === "top") {
    return (
      <AnimatePresence>
        {open && (
          <motion.div
            role="region"
            aria-label={offer.title || "Store offer"}
            initial={{ opacity: 0, y: -28, scale: 0.96, filter: "blur(8px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -20, scale: 0.97, filter: "blur(6px)" }}
            transition={{ duration: 0.42, ease: EASE }}
            className="fixed left-1/2 top-[calc(env(safe-area-inset-top)+6.25rem)] lg:top-[calc(env(safe-area-inset-top)+8rem)] z-[45] w-[min(40rem,calc(100vw-1.5rem))] -translate-x-1/2"
          >
            <div
              className={`relative flex flex-col sm:flex-row sm:items-center gap-3.5 rounded-[22px] border p-4 pr-14 backdrop-blur-xl shadow-[0_16px_48px_-16px_rgb(18_17_15/0.38)] ${surfaceClass}`}
            >
              {offer.imageUrl && !imgError && (
                <div className="hidden sm:block size-16 shrink-0 overflow-hidden rounded-[14px] border border-current/10">
                  <img
                    src={offer.imageUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    onError={() => setImgError(true)}
                    className="size-full object-cover object-top"
                  />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  {offer.badge && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] ${badgeClass}`}
                    >
                      <HiOutlineSparkles className="size-3" aria-hidden="true" />
                      {offer.badge}
                    </span>
                  )}
                  {offer.couponCode && (
                    <button
                      type="button"
                      onClick={handleCopy}
                      className={`inline-flex items-center gap-1.5 rounded-full border border-dashed px-2.5 py-0.5 text-[11px] font-bold tracking-[0.08em] transition-colors ${couponBtnClass}`}
                      title="Copy coupon code"
                    >
                      <HiOutlineTag className="size-3" aria-hidden="true" />
                      <span>{offer.couponCode}</span>
                      {copied ? (
                        <HiOutlineCheck className="size-3 text-emerald-500" aria-hidden="true" />
                      ) : (
                        <HiOutlineClipboardCopy className="size-3 opacity-70" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>
                <p className="display text-[20px] sm:text-[22px] leading-snug">
                  {offer.title}
                </p>
                {offer.message && (
                  <p className={`mt-0.5 text-[13px] leading-snug line-clamp-2 ${mutedClass}`}>
                    {offer.message}
                  </p>
                )}
              </div>

              <div className="shrink-0">
                {renderCta(
                  `inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-full px-5 text-[13px] font-semibold transition-all active:scale-[0.98] ${ctaClass}`,
                )}
              </div>

              <button
                type="button"
                onClick={dismiss}
                aria-label="Close offer"
                className={`absolute right-2.5 top-2.5 grid size-11 place-items-center rounded-full transition-colors ${closeBtnClass}`}
              >
                <HiOutlineX className="size-4" aria-hidden="true" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    );
  }

  // ── Mode 2: Normal Center Offer Pop-up (AvaraUI Dialog + mobile bottom sheet) ──
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24 }}
          className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center bg-[#12110f]/55 backdrop-blur-xs p-0 sm:p-4"
          onClick={dismiss}
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="offer-popup-title"
            initial={{ opacity: 0, y: 28, scale: 0.96, filter: "blur(8px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: 20, scale: 0.97, filter: "blur(6px)" }}
            transition={{ duration: 0.42, ease: EASE }}
            onClick={(e) => e.stopPropagation()}
            className={`relative w-full sm:max-w-[460px] max-h-[90dvh] flex flex-col overflow-hidden rounded-t-[28px] sm:rounded-[28px] border backdrop-blur-xl shadow-[0_32px_80px_-24px_rgb(18_17_15/0.55)] ${surfaceClass}`}
          >
            {/* Mobile drag handle visual cue (AvaraUI bottom-sheet polish) */}
            <div className="sm:hidden shrink-0 flex justify-center pt-2.5 pb-1" aria-hidden="true">
              <span className={`h-1 w-10 rounded-full ${dark ? "bg-[#ece8e1]/25" : "bg-[#1c1a17]/20"}`} />
            </div>

            <button
              type="button"
              onClick={dismiss}
              aria-label="Close offer pop-up"
              className={`absolute right-3 top-3 z-10 grid size-11 place-items-center rounded-full backdrop-blur-md transition-colors ${closeBtnClass}`}
            >
              <HiOutlineX className="size-5" aria-hidden="true" />
            </button>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain filter-scroll">
            {offer.imageUrl && !imgError && (
              <div className="relative aspect-[16/9] max-h-[200px] sm:max-h-[220px] w-full overflow-hidden border-b border-current/10">
                <img
                  src={offer.imageUrl}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  onError={() => setImgError(true)}
                  className="size-full object-cover object-top"
                />
              </div>
            )}

            <div className="p-5 sm:p-7 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-7">
              {offer.badge && (
                <span
                  style={rise(0)}
                  className={`nb-rise inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] ${badgeClass}`}
                >
                  <HiOutlineSparkles className="size-3.5" aria-hidden="true" />
                  {offer.badge}
                </span>
              )}

              <h2
                id="offer-popup-title"
                style={rise(1)}
                className="nb-rise display mt-3 text-[32px] sm:text-[38px] leading-[1.06]"
              >
                {offer.title}
              </h2>

              {offer.message && (
                <p
                  style={rise(2)}
                  className={`nb-rise mt-3 text-[15px] leading-relaxed ${mutedClass}`}
                >
                  {offer.message}
                </p>
              )}

              {offer.couponCode && (
                <div style={rise(3)} className="nb-rise mt-5">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className={`flex w-full items-center justify-between gap-3 rounded-[16px] border border-dashed px-4 py-3 text-left transition-colors ${couponBtnClass}`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <HiOutlineTag className="size-4 shrink-0 opacity-80" aria-hidden="true" />
                      <span className="flex flex-col">
                        <span className={`text-[10px] font-semibold uppercase tracking-[0.14em] ${mutedClass}`}>
                          Use code at checkout
                        </span>
                        <span className="text-[16px] font-bold tracking-[0.12em]">
                          {offer.couponCode}
                        </span>
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold">
                      {copied ? (
                        <>
                          <HiOutlineCheck className="size-4 text-emerald-500" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <HiOutlineClipboardCopy className="size-4" aria-hidden="true" />
                          Copy
                        </>
                      )}
                    </span>
                  </button>
                </div>
              )}

              <div style={rise(4)} className="nb-rise mt-6 flex flex-col gap-2.5">
                {renderCta(
                  `flex h-12 w-full items-center justify-center gap-2 rounded-full px-6 text-[14px] font-semibold transition-all active:scale-[0.98] ${ctaClass}`,
                )}
                <button
                  type="button"
                  onClick={dismiss}
                  className={`min-h-[44px] w-full rounded-full text-[13px] font-medium transition-opacity hover:opacity-80 ${mutedClass}`}
                >
                  Maybe later
                </button>
              </div>
            </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
