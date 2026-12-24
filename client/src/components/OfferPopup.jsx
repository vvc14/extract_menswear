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
import { Eagle } from "./brand/Logo";
import useStorefrontSettings from "../hooks/useStorefrontSettings";
import useDialog from "../hooks/useDialog";
import { lockBodyScroll } from "../utils/scrollLock";
import { optimizeImageUrl, srcSetFor } from "../utils/imageSrcSet";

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
 * Editorial Storefront Offer Pop-up (AvaraUI-inspired).
 * Supports two admin-selectable modes:
 *  - "center": Split editorial lookbook dialog when an image is set (bottom sheet on phones)
 *  - "top":    Non-blocking upward floating glass banner card below the navbar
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
  const dismissedPathRef = useRef(null);
  const offerVersionRef = useRef(offer?.version);

  const offerEnabled = Boolean(offer?.enabled);
  const offerTitle = (offer?.title || "").trim();
  const offerVersion = offer?.version || 0;
  const offerFrequency = offer?.frequency || "session";
  const offerDelay = Number(offer?.delaySeconds) || 0;

  useEffect(() => {
    setImgError(false);
  }, [offer?.imageUrl]);

  useEffect(() => {
    if (offerVersionRef.current !== offerVersion) {
      offerVersionRef.current = offerVersion;
      dismissedPathRef.current = null;
    }
  }, [offerVersion]);

  useEffect(() => () => {
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
  }, []);

  const dismiss = useCallback(() => {
    setOpen(false);
    if (isPreview) {
      onPreviewClose?.();
    } else {
      dismissedPathRef.current = pathname;
      markDismissed(offer);
    }
  }, [isPreview, onPreviewClose, offer, pathname]);

  const dialogRef = useDialog(open && offer?.style !== "top", dismiss);

  // Lock page scroll while the center offer dialog is open
  useEffect(() => {
    if (!open || offer?.style === "top") return;
    return lockBodyScroll();
  }, [open, offer?.style]);

  // Storefront auto-trigger keyed on primitive offer fields so background refreshes never reset the timer
  useEffect(() => {
    if (isPreview) {
      setOpen(true);
      return;
    }
    const alreadyDismissedHere =
      offerFrequency === "always"
        ? dismissedPathRef.current === pathname
        : dismissedPathRef.current !== null || wasDismissed({ frequency: offerFrequency, version: offerVersion });

    if (!offerEnabled || !offerTitle || SKIP_PATHS.has(pathname) || alreadyDismissedHere) {
      setOpen(false);
      return;
    }

    const delayMs = Math.max(0, offerDelay * 1000);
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
  }, [isPreview, offerEnabled, offerTitle, offerVersion, offerFrequency, offerDelay, pathname]);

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

  if (!offer || (!isPreview && (!offerEnabled || !offerTitle))) return null;

  const dark = offer.theme === "dark";
  const hasImage = Boolean(offer.imageUrl && !imgError);
  const ctaHref = offer.ctaLink || "/shirts?sale=1";
  const ctaLabel = offer.ctaLabel || "Shop now";

  const surfaceClass = dark
    ? "bg-[#262421] text-[#e2ddd4] border-[#dcd6cc]/16"
    : "bg-[#faf8f3] text-[#1c1a17] border-[#1c1a17]/12";
  const mutedClass = dark ? "text-[#b8b1a6]" : "text-[#4d4943]";
  const badgeClass = dark
    ? "bg-[#dcd6cc]/12 text-[#e6dfd4] border-[#dcd6cc]/22"
    : "bg-[#efebe3] text-[#1c1a17] border-[#1c1a17]/15";
  const ctaClass = dark
    ? "bg-[#e2ddd4] text-[#1f1e1c] hover:bg-[#efeae0] shadow-[0_10px_28px_-10px_rgba(226,221,212,0.45)]"
    : "bg-[#1c1a17] text-[#f7f5f0] hover:bg-[#000000] shadow-[0_12px_28px_-10px_rgba(28,26,23,0.45)]";
  const couponWrapClass = dark
    ? "border-[#dcd6cc]/28 bg-[#312e2a]/85 text-[#e8e3da] hover:border-[#dcd6cc]/45 hover:bg-[#38342f]"
    : "border-[#1c1a17]/25 bg-[#ffffff] text-[#1c1a17] hover:border-[#1c1a17]/45 hover:bg-[#f4f0e8]";
  const copyPillClass = dark
    ? "bg-[#dcd6cc]/14 text-[#e8e3da] group-hover/coupon:bg-[#dcd6cc] group-hover/coupon:text-[#1f1e1c]"
    : "bg-[#efebe3] text-[#1c1a17] group-hover/coupon:bg-[#1c1a17] group-hover/coupon:text-[#f7f5f0]";
  const closeBtnClass = dark
    ? "bg-[#262421]/80 text-[#e8e3da] border border-[#dcd6cc]/20 hover:bg-[#36332f]"
    : "bg-[#ffffff]/90 text-[#1c1a17] border border-[#1c1a17]/15 hover:bg-[#efebe3]";

  const renderCta = (className) => {
    const content = (
      <>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-avara-shine"
        />
        <span className="relative z-10">{ctaLabel}</span>
        <HiOutlineArrowRight
          className="relative z-10 size-4 shrink-0 transition-transform duration-300 group-hover/cta:translate-x-1"
          aria-hidden="true"
        />
      </>
    );
    const fullClass = `group/cta relative overflow-hidden ${className}`;
    if (isPreview) {
      return (
        <button type="button" onClick={dismiss} className={fullClass}>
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
          className={fullClass}
        >
          {content}
        </a>
      );
    }
    return (
      <Link to={ctaHref} onClick={dismiss} className={fullClass}>
        {content}
      </Link>
    );
  };

  // ── Mode 1: Upward / Top Floating Pop-up (non-blocking editorial ribbon card) ──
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
            className="fixed left-1/2 top-[calc(env(safe-area-inset-top)+5rem)] lg:top-[calc(env(safe-area-inset-top)+7.25rem)] z-[45] w-[min(42rem,calc(100vw-1.5rem))] -translate-x-1/2"
          >
            <div
              className={`relative flex flex-col sm:flex-row sm:items-center gap-3.5 rounded-[22px] border p-4 pr-14 backdrop-blur-xl shadow-[0_20px_54px_-16px_rgb(18_17_15/0.42)] ${surfaceClass}`}
            >
              {hasImage && (
                <div className="hidden sm:block size-[68px] shrink-0 overflow-hidden rounded-[14px] border border-current/12 bg-[#d6d3cd]">
                  <img
                    src={optimizeImageUrl(offer.imageUrl, 240)}
                    srcSet={srcSetFor(offer.imageUrl)}
                    sizes="68px"
                    alt=""
                    width={68}
                    height={68}
                    loading="lazy"
                    decoding="async"
                    onError={() => setImgError(true)}
                    className="size-full object-cover object-[50%_54%]"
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
                      className={`group/coupon inline-flex items-center gap-1.5 rounded-full border border-dashed px-2.5 py-0.5 text-[11px] font-bold tracking-[0.08em] transition-colors ${couponWrapClass}`}
                      title="Copy coupon code"
                    >
                      <HiOutlineTag className="size-3" aria-hidden="true" />
                      <span>{offer.couponCode}</span>
                      {copied ? (
                        <HiOutlineCheck className="size-3 text-emerald-500" aria-hidden="true" />
                      ) : (
                        <HiOutlineClipboardCopy className="size-3 opacity-75" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>
                <p className="display text-[20px] sm:text-[23px] leading-snug">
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
                className={`absolute right-2.5 top-2.5 grid size-10 place-items-center rounded-full transition-colors ${closeBtnClass}`}
              >
                <HiOutlineX className="size-4" aria-hidden="true" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    );
  }

  // ── Mode 2: Center Editorial Showcase Pop-up (Split Lookbook on desktop, Sheet on phones) ──
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center bg-[#181715]/60 backdrop-blur-sm p-0 sm:p-5"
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
            transition={{ duration: 0.44, ease: EASE }}
            onClick={(e) => e.stopPropagation()}
            className={`relative w-full ${
              hasImage ? "sm:max-w-[740px]" : "sm:max-w-[460px]"
            } max-h-[92dvh] flex flex-col overflow-hidden rounded-t-[28px] sm:rounded-[26px] border shadow-[0_36px_90px_-24px_rgb(15_14_12/0.65)] ${surfaceClass}`}
          >
            {/* Subtle top luxury accent bar */}
            <div
              aria-hidden="true"
              className={`h-[2px] w-full shrink-0 ${
                dark
                  ? "bg-gradient-to-r from-transparent via-[#dcd6cc]/55 to-transparent"
                  : "bg-gradient-to-r from-transparent via-[#1c1a17]/40 to-transparent"
              }`}
            />

            {/* High-contrast close button (always crisp on both photo and card surface) */}
            <button
              type="button"
              onClick={dismiss}
              aria-label="Close offer pop-up"
              className={`absolute right-3.5 top-3.5 z-20 grid size-10 place-items-center rounded-full backdrop-blur-md shadow-sm transition-all active:scale-95 ${
                hasImage
                  ? dark
                    ? "bg-[#1c1a17]/75 text-[#f7f5f0] border border-white/20 hover:bg-[#1c1a17] sm:bg-[#312e2a] sm:text-[#e8e3da] sm:border-[#dcd6cc]/20 sm:hover:bg-[#3e3a35]"
                    : "bg-[#1c1a17]/75 text-[#f7f5f0] border border-white/20 hover:bg-[#1c1a17] sm:bg-[#efebe3] sm:text-[#1c1a17] sm:border-[#1c1a17]/15 sm:hover:bg-[#e3ddd2]"
                  : closeBtnClass
              }`}
            >
              <HiOutlineX className="size-4.5" aria-hidden="true" />
            </button>

            <div
              className={`flex-1 min-h-0 overflow-y-auto overscroll-contain filter-scroll ${
                hasImage ? "grid grid-cols-1 sm:grid-cols-[44%_56%]" : "flex flex-col"
              }`}
            >
              {/* Visual Lookbook Panel — portrait-friendly on desktop so shirts/trousers show in full */}
              {hasImage && (
                <div className="relative h-[230px] sm:h-auto sm:min-h-[430px] w-full overflow-hidden bg-[#d5d3ce] dark:bg-[#2d2b27] sm:border-r border-b sm:border-b-0 border-current/10">
                  <img
                    src={optimizeImageUrl(offer.imageUrl, 640)}
                    srcSet={srcSetFor(offer.imageUrl)}
                    sizes="(min-width: 640px) 326px, 100vw"
                    alt=""
                    loading="lazy"
                    decoding="async"
                    onError={() => setImgError(true)}
                    className="size-full object-cover object-[50%_54%] transition-transform duration-700 ease-out hover:scale-[1.03]"
                  />
                  {/* Soft bottom gradient for editorial depth + brand pill */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#1c1a17]/55 via-[#1c1a17]/15 to-transparent"
                  />
                  <div className="pointer-events-none absolute left-3.5 bottom-3.5 inline-flex items-center gap-1.5 rounded-full bg-[#1c1a17]/70 px-3 py-1 backdrop-blur-md border border-white/15">
                    <Eagle className="h-3.5 w-auto text-[#f7f5f0]" />
                    <span className="font-serif text-[10px] tracking-[0.24em] mr-[-0.24em] text-[#f7f5f0] uppercase">
                      EXTRACT
                    </span>
                  </div>
                </div>
              )}

              {/* Offer Content Panel */}
              <div className="relative flex flex-col justify-center p-5 sm:p-8 sm:pr-10 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pb-8">
                {/* Faint ambient Eagle emblem in corner when no photo */}
                {!hasImage && (
                  <Eagle
                    aria-hidden="true"
                    className={`pointer-events-none absolute -right-10 -bottom-10 h-44 w-auto ${
                      dark ? "text-[#dcd6cc]/[0.04]" : "text-[#1c1a17]/[0.04]"
                    }`}
                  />
                )}

                {offer.badge && (
                  <span
                    style={rise(0)}
                    className={`nb-rise self-start inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] ${badgeClass}`}
                  >
                    <HiOutlineSparkles className="size-3.5 shrink-0" aria-hidden="true" />
                    {offer.badge}
                  </span>
                )}

                <h2
                  id="offer-popup-title"
                  style={rise(1)}
                  className="nb-rise display mt-3.5 text-[30px] sm:text-[38px] leading-[1.05] tracking-[-0.015em]"
                >
                  {offer.title}
                </h2>

                {offer.message && (
                  <p
                    style={rise(2)}
                    className={`nb-rise mt-3 text-[14.5px] sm:text-[15px] leading-relaxed ${mutedClass}`}
                  >
                    {offer.message}
                  </p>
                )}

                {offer.couponCode && (
                  <div style={rise(3)} className="nb-rise mt-5">
                    <button
                      type="button"
                      onClick={handleCopy}
                      className={`group/coupon flex w-full items-center justify-between gap-3 rounded-[16px] border border-dashed px-4 py-3 text-left transition-all active:scale-[0.99] ${couponWrapClass}`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span
                          className={`grid size-9 shrink-0 place-items-center rounded-full ${
                            dark ? "bg-[#dcd6cc]/12" : "bg-[#efebe3]"
                          }`}
                        >
                          <HiOutlineTag className="size-4 opacity-85" aria-hidden="true" />
                        </span>
                        <span className="flex flex-col min-w-0">
                          <span className={`text-[10px] font-semibold uppercase tracking-[0.14em] ${mutedClass}`}>
                            Tap to copy code
                          </span>
                          <span className="text-[16px] sm:text-[17px] font-bold tracking-[0.14em] truncate">
                            {offer.couponCode}
                          </span>
                        </span>
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors ${copyPillClass}`}
                      >
                        {copied ? (
                          <>
                            <HiOutlineCheck className="size-4 text-emerald-500" aria-hidden="true" />
                            Copied
                          </>
                        ) : (
                          <>
                            <HiOutlineClipboardCopy className="size-3.5" aria-hidden="true" />
                            Copy
                          </>
                        )}
                      </span>
                    </button>
                  </div>
                )}

                <div style={rise(4)} className="nb-rise mt-6 flex flex-col gap-2">
                  {renderCta(
                    `flex h-12 w-full items-center justify-center gap-2 rounded-full px-6 text-[14px] font-semibold tracking-[0.02em] transition-all active:scale-[0.98] ${ctaClass}`,
                  )}
                  <button
                    type="button"
                    onClick={dismiss}
                    className={`min-h-[42px] w-full rounded-full text-[13px] font-medium transition-opacity hover:opacity-80 ${mutedClass}`}
                  >
                    No thanks, maybe later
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
