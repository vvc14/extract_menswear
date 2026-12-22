import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { createPortal } from "react-dom";
import {
    HiOutlineArrowsExpand,
    HiOutlineChevronLeft,
    HiOutlineChevronRight,
    HiOutlinePlay,
    HiOutlineViewGrid,
    HiOutlineX,
    HiOutlineZoomIn,
    HiOutlineZoomOut,
} from "react-icons/hi";
import { lockBodyScroll } from "../utils/scrollLock";
import { optimizeImageUrl } from "../utils/imageSrcSet";
import { isLowBandwidth } from "../utils/network";

const REVEAL = "cubic-bezier(0.22, 1, 0.36, 1)";
const MAX_SCALE = 5;

const TRAY =
    "rounded-[24px] bg-[#ffffff] dark:bg-[#292724] p-2 ring-1 ring-[#e6e1d7] dark:ring-[#413e39] shadow-[0_1px_2px_rgb(28_26_23/0.05),0_18px_40px_-24px_rgb(28_26_23/0.20)]";
const STAGE_WELL = "bg-[#ffffff] dark:bg-[#252421]";
const STAGE_HEIGHT = "h-[clamp(290px,48svh,440px)] sm:h-[clamp(320px,52svh,468px)]";
const LIFT = "shadow-[0_1px_2px_rgba(28,26,23,0.08),0_6px_14px_-6px_rgba(28,26,23,0.18)]";
const SOFT = "ease-[cubic-bezier(0.22,1,0.36,1)]";
const FOCUS =
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1c1a17] dark:focus-visible:outline-[#dcd6cc]";
const ROUND_BUTTON = [
    "grid size-11 shrink-0 place-items-center rounded-full bg-[#ffffff]/95 dark:bg-[#302e2a]/95 text-[#1c1a17] dark:text-[#dcd6cc] ring-1 ring-[#e6e1d7]/90 dark:ring-[#413e39]",
    "transition-[opacity,background-color,transform] duration-300 hover:bg-[#f2efe8] dark:hover:bg-[#3b3833] active:scale-[0.96] cursor-pointer",
    LIFT,
    SOFT,
    FOCUS,
].join(" ");
const CHIP = [
    "rounded-full bg-[#ffffff]/92 dark:bg-[#302e2a]/92 text-[12px] font-medium tabular-nums text-[#1c1a17] dark:text-[#dcd6cc]",
    "ring-1 ring-[#e6e1d7]/85 dark:ring-[#413e39] backdrop-blur-md",
    LIFT,
].join(" ");

export const IMAGE_VIEWER_VARIANTS = [
    { id: "lens", label: "Magnifier", hint: "Hover to inspect fabric weave", touchHint: "Tap photo for full-screen zoom · Swipe for photos" },
    { id: "gallery", label: "Gallery", hint: "Smooth cursor hover zoom", touchHint: "Tap photo for full screen · Swipe for photos" },
    { id: "viewer", label: "Zoom & Pan", hint: "Double-click, drag & zoom controls", touchHint: "Pinch, double-tap or use + / − to zoom" },
    { id: "carousel", label: "Carousel", hint: "Swipeable horizontal slides", touchHint: "Swipe sideways · Tap any photo to zoom" },
    { id: "mosaic", label: "Mosaic", hint: "Editorial multi-photo collage", touchHint: "Tap any tile to open full-screen zoom" },
];

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const cx = (...parts) => parts.filter(Boolean).join(" ");

function prefersReducedMotion() {
    return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function usePrefersReducedMotion() {
    const [reduced, setReduced] = useState(prefersReducedMotion);
    useEffect(() => {
        if (typeof window === "undefined") return;
        const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
        const onChange = () => setReduced(mq.matches);
        mq.addEventListener("change", onChange);
        return () => mq.removeEventListener("change", onChange);
    }, []);
    return reduced;
}

function blurIn(elements, stagger = 55, baseDelay = 0) {
    if (prefersReducedMotion()) return;
    elements.forEach((el, i) => {
        el.animate?.(
            [
                { opacity: 0, transform: "translateY(8px)", filter: "blur(6px)" },
                { opacity: 1, transform: "translateY(0px)", filter: "blur(0px)" },
            ],
            {
                duration: 420,
                delay: baseDelay + i * stagger,
                easing: REVEAL,
                fill: "backwards",
            },
        );
    });
}

function useIntro(ref, key) {
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        blurIn(Array.from(el.querySelectorAll("[data-intro]")), 55, 0);
    }, [ref, key]);
}

function useImageSwap(ref, src) {
    const prev = useRef(src);
    useEffect(() => {
        if (prev.current === src) return;
        prev.current = src;
        if (prefersReducedMotion()) return;
        ref.current?.animate?.(
            [
                { opacity: 0, filter: "blur(8px)" },
                { opacity: 1, filter: "blur(0px)" },
            ],
            { duration: 420, easing: REVEAL },
        );
    }, [ref, src]);
}

const isVideoItem = (item) => item?.type === "video";
const altOf = (item, i, n) => item?.alt || `Product photo ${i + 1} of ${n}`;

const YOUTUBE_HOSTS = new Set(["youtu.be", "youtube.com", "m.youtube.com", "youtube-nocookie.com"]);

function parseYoutubeEmbedUrl(url) {
    if (!url || typeof url !== "string") return null;
    try {
        const u = new URL(url);
        if (u.protocol !== "https:" && u.protocol !== "http:") return null;
        const host = u.hostname.replace(/^www\./, "").toLowerCase();
        if (!YOUTUBE_HOSTS.has(host)) return null;
        if (host === "youtu.be") {
            const id = u.pathname.split("/").filter(Boolean)[0];
            return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` : null;
        }
        if (u.pathname.startsWith("/embed/")) {
            const id = u.pathname.split("/")[2];
            return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` : null;
        }
        if (u.pathname === "/watch") {
            const id = u.searchParams.get("v");
            return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` : null;
        }
        if (u.pathname.startsWith("/shorts/")) {
            const id = u.pathname.split("/")[2];
            return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` : null;
        }
    } catch {
        return null;
    }
    return null;
}

function VideoMedia({ item, className }) {
    const youtubeEmbed = parseYoutubeEmbedUrl(item.src);
    if (youtubeEmbed) {
        return (
            <iframe
                className={cx("size-full bg-[#12110f]", className)}
                src={youtubeEmbed}
                title={item.alt || "Product video"}
                frameBorder="0"
                loading="lazy"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
            />
        );
    }
    return (
        <video
            className={cx("size-full object-contain bg-[#12110f]", className)}
            src={item.src}
            controls
            muted
            autoPlay={!isLowBandwidth()}
            preload="metadata"
            playsInline
            poster={optimizeImageUrl(item.poster, 720)}
        />
    );
}

function Counter({ index, total, className }) {
    if (total <= 1) return null;
    return (
        <span className={cx(CHIP, "px-3 py-1.5", className)}>
            {index + 1} / {total}
        </span>
    );
}

/* ------------------------------------------------------------------ */
/* Stage: a zoomable, pannable photo (used by Viewer and Lightbox)     */
/* ------------------------------------------------------------------ */

function fitTransform(el, src, s, x, y) {
    if (!el) return { src, s, x, y };
    const mx = ((s - 1) * el.clientWidth) / 2;
    const my = ((s - 1) * el.clientHeight) / 2;
    return { src, s, x: clamp(x, -mx, mx), y: clamp(y, -my, my) };
}

function Stage({
    src,
    alt,
    immersive = false,
    onSwipe,
    controlsAlign = "center",
    className,
    children,
}) {
    const surface = useRef(null);
    const img = useRef(null);
    const [rawT, setRawT] = useState(() => ({ src, s: 1, x: 0, y: 0 }));
    const t = useMemo(
        () => (rawT.src === src ? rawT : { src, s: 1, x: 0, y: 0 }),
        [rawT, src],
    );
    const tRef = useRef(t);
    const srcRef = useRef(src);
    const [busy, setBusy] = useState(false);
    const reduce = usePrefersReducedMotion();
    const points = useRef(new Map());
    const gesture = useRef({ dist: 0, startX: 0, startY: 0, wasPinching: false, lastTapTime: 0, lastTapX: 0, lastTapY: 0 });

    useLayoutEffect(() => {
        tRef.current = t;
        srcRef.current = src;
    }, [t, src]);

    const resetTransform = useCallback(() => {
        setRawT({ src: srcRef.current, s: 1, x: 0, y: 0 });
    }, []);

    const zoomAt = useCallback((next, px = 0, py = 0) => {
        const cur = tRef.current;
        const activeSrc = srcRef.current;
        const s = clamp(next, 1, MAX_SCALE);
        if (s <= 1) {
            setRawT({ src: activeSrc, s: 1, x: 0, y: 0 });
            return;
        }
        const k = s / cur.s;
        setRawT(fitTransform(surface.current, activeSrc, s, px - (px - cur.x) * k, py - (py - cur.y) * k));
    }, []);

    useEffect(() => {
        const el = surface.current;
        if (!el) return;
        const onWheel = (e) => {
            if (!immersive && !e.ctrlKey && !e.metaKey) return;
            e.preventDefault();
            const r = el.getBoundingClientRect();
            zoomAt(
                tRef.current.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)),
                e.clientX - r.left - r.width / 2,
                e.clientY - r.top - r.height / 2,
            );
        };
        const onTouchMove = (e) => {
            if (e.touches.length === 2) e.preventDefault();
        };
        el.addEventListener("wheel", onWheel, { passive: false });
        el.addEventListener("touchmove", onTouchMove, { passive: false });
        return () => {
            el.removeEventListener("wheel", onWheel);
            el.removeEventListener("touchmove", onTouchMove);
        };
    }, [immersive, zoomAt]);

    useImageSwap(img, src);

    const pinchDistance = () => {
        const [a, b] = Array.from(points.current.values());
        return Math.hypot(a.x - b.x, a.y - b.y);
    };

    const onPointerDown = (e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        try {
            e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
            // ignore synthetic pointer events
        }
        points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (points.current.size === 1) {
            gesture.current.startX = e.clientX;
            gesture.current.startY = e.clientY;
        }
        if (points.current.size === 2) {
            gesture.current.dist = pinchDistance();
            gesture.current.wasPinching = true;
        }
    };

    const onPointerMove = (e) => {
        const last = points.current.get(e.pointerId);
        if (!last) return;
        points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const cur = tRef.current;
        if (points.current.size === 2) {
            const d = pinchDistance();
            const r = e.currentTarget.getBoundingClientRect();
            const [a, b] = Array.from(points.current.values());
            if (gesture.current.dist > 0) {
                zoomAt(
                    cur.s * (d / gesture.current.dist),
                    (a.x + b.x) / 2 - r.left - r.width / 2,
                    (a.y + b.y) / 2 - r.top - r.height / 2,
                );
            }
            gesture.current.dist = d;
            setBusy(true);
        } else if (cur.s > 1) {
            setRawT(
                fitTransform(
                    surface.current,
                    srcRef.current,
                    cur.s,
                    cur.x + e.clientX - last.x,
                    cur.y + e.clientY - last.y,
                ),
            );
            setBusy(true);
        }
    };

    const onPointerEnd = (e) => {
        if (!points.current.delete(e.pointerId)) return;
        if (points.current.size < 2) gesture.current.dist = 0;
        const allLifted = points.current.size === 0;
        if (allLifted) setBusy(false);

        const wasPinch = gesture.current.wasPinching;
        if (allLifted) gesture.current.wasPinching = false;

        if (allLifted && !wasPinch && e.type === "pointerup" && e.pointerType !== "mouse") {
            const dx = e.clientX - gesture.current.startX;
            const dy = e.clientY - gesture.current.startY;
            if (Math.hypot(dx, dy) < 12) {
                const now = Date.now();
                if (
                    now - gesture.current.lastTapTime < 300 &&
                    Math.hypot(e.clientX - gesture.current.lastTapX, e.clientY - gesture.current.lastTapY) < 32
                ) {
                    gesture.current.lastTapTime = 0;
                    const r = e.currentTarget.getBoundingClientRect();
                    zoomAt(
                        tRef.current.s > 1 ? 1 : 2.5,
                        e.clientX - r.left - r.width / 2,
                        e.clientY - r.top - r.height / 2,
                    );
                    return;
                }
                gesture.current.lastTapTime = now;
                gesture.current.lastTapX = e.clientX;
                gesture.current.lastTapY = e.clientY;
            } else if (onSwipe && tRef.current.s === 1 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
                onSwipe(dx < 0 ? 1 : -1);
            }
        }
    };

    const onDoubleClick = (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        zoomAt(
            tRef.current.s > 1 ? 1 : 2.5,
            e.clientX - r.left - r.width / 2,
            e.clientY - r.top - r.height / 2,
        );
    };

    const onKeyDown = (e) => {
        if (e.key === "+" || e.key === "=") zoomAt(tRef.current.s * 1.5);
        else if (e.key === "-") zoomAt(tRef.current.s / 1.5);
        else if (e.key === "0") resetTransform();
    };

    const tool = cx(
        "grid h-10 min-w-10 place-items-center rounded-full px-2.5 text-[12px] font-medium tabular-nums text-[#1c1a17] dark:text-[#ece8e1]",
        "transition-colors duration-300 hover:bg-[#f2efe8] dark:hover:bg-[#2a2723] disabled:opacity-40 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default",
        SOFT,
        FOCUS,
    );

    return (
        <div className={cx("relative overflow-hidden", className)}>
            <div
                ref={surface}
                role="group"
                aria-roledescription="zoomable image"
                aria-label={`${alt}. Double-click or press plus and minus to zoom, zero to reset.`}
                tabIndex={0}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerEnd}
                onPointerCancel={onPointerEnd}
                onDoubleClick={onDoubleClick}
                onKeyDown={onKeyDown}
                style={{ touchAction: immersive || t.s > 1 ? "none" : "pan-y" }}
                className={cx(
                    "absolute inset-0 select-none",
                    t.s > 1 ? (busy ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in",
                    FOCUS,
                )}
            >
                <img
                    ref={img}
                    src={optimizeImageUrl(src, immersive ? 1400 : 960)}
                    alt={alt}
                    decoding="async"
                    draggable={false}
                    className="size-full object-contain will-change-transform"
                    style={{
                        transform: `translate(${t.x}px, ${t.y}px) scale(${t.s})`,
                        transition: busy || reduce ? "none" : `transform 500ms ${REVEAL}`,
                    }}
                />
            </div>
            {children}
            <div
                className={cx(
                    "pointer-events-none absolute bottom-3 z-20 flex",
                    controlsAlign === "right" ? "right-3 justify-end" : "inset-x-0 justify-center",
                )}
            >
                <div className={cx(CHIP, "pointer-events-auto flex items-center gap-0.5 p-1")}>
                    <button
                        type="button"
                        data-control="true"
                        className={tool}
                        disabled={t.s <= 1}
                        onClick={() => zoomAt(t.s / 1.5)}
                        aria-label="Zoom out"
                    >
                        <HiOutlineZoomOut className="size-4" aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        data-control="true"
                        className={tool}
                        disabled={t.s === 1}
                        onClick={resetTransform}
                        aria-label="Reset zoom"
                    >
                        {Math.round(t.s * 100)}%
                    </button>
                    <button
                        type="button"
                        data-control="true"
                        className={tool}
                        disabled={t.s >= MAX_SCALE}
                        onClick={() => zoomAt(Math.max(t.s, 1) * 1.5)}
                        aria-label="Zoom in"
                    >
                        <HiOutlineZoomIn className="size-4" aria-hidden="true" />
                    </button>
                </div>
            </div>
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Filmstrip: thumbnails with one sliding ring                         */
/* ------------------------------------------------------------------ */

function Filmstrip({ images, index, onSelect }) {
    const rail = useRef(null);
    const buttons = useRef([]);
    const [box, setBox] = useState(null);

    useLayoutEffect(() => {
        const place = (scroll) => {
            const b = buttons.current[index];
            const r = rail.current;
            if (!b || !r) return;
            setBox({ left: b.offsetLeft, width: b.offsetWidth });
            if (scroll && r.scrollWidth > r.clientWidth) {
                r.scrollTo({
                    left: b.offsetLeft - (r.clientWidth - b.offsetWidth) / 2,
                    behavior: prefersReducedMotion() ? "auto" : "smooth",
                });
            }
        };
        place(true);
        const onResize = () => place(false);
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, [index, images.length]);

    return (
        <div
            ref={rail}
            className="relative mx-auto flex w-fit max-w-full gap-2 p-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
            {box && (
                <span
                    aria-hidden="true"
                    className={cx(
                        "pointer-events-none absolute top-[3px] h-[62px] rounded-[14px] ring-2 ring-[#1c1a17] dark:ring-[#ece8e1] transition-[left,width] duration-500 motion-reduce:transition-none",
                        SOFT,
                    )}
                    style={{ left: box.left - 3, width: box.width + 6 }}
                />
            )}
            {images.map((item, i) => {
                const video = isVideoItem(item);
                const thumbSrc = video ? item.poster || item.src : item.src;
                return (
                    <button
                        key={`${item.src}-${i}`}
                        ref={(el) => {
                            buttons.current[i] = el;
                        }}
                        type="button"
                        onClick={() => onSelect(i)}
                        aria-label={video ? "Show product video" : `Show photo ${i + 1} of ${images.length}`}
                        aria-current={i === index ? "true" : undefined}
                        aria-pressed={i === index}
                        className={cx(
                            "relative size-14 shrink-0 overflow-hidden rounded-[11px] transition-opacity duration-300 cursor-pointer",
                            STAGE_WELL,
                            SOFT,
                            FOCUS,
                            i === index ? "opacity-100" : "opacity-60 hover:opacity-100",
                        )}
                    >
                        <img
                            src={optimizeImageUrl(thumbSrc, 160)}
                            srcSet={video ? undefined : item.srcSet}
                            sizes="64px"
                            alt=""
                            width={56}
                            height={56}
                            loading="lazy"
                            decoding="async"
                            draggable={false}
                            className="size-full object-cover object-center"
                        />
                        {video && (
                            <span
                                aria-hidden="true"
                                className="absolute inset-0 grid place-items-center bg-[#1c1a17]/45 text-[#ffffff]"
                            >
                                <HiOutlinePlay className="size-6 drop-shadow" />
                            </span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Lightbox: full-screen portal with zoom, pan, swipe & filmstrip      */
/* ------------------------------------------------------------------ */

export function Lightbox({ images, index, onIndex, onClose }) {
    const root = useRef(null);
    const closeButton = useRef(null);
    const closing = useRef(false);
    const n = images.length;
    const item = images[index] || images[0];

    const close = useCallback(() => {
        if (closing.current) return;
        closing.current = true;
        const el = root.current;
        if (!el?.animate || prefersReducedMotion()) return onClose();
        el.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 180,
            easing: "ease-out",
            fill: "forwards",
        }).onfinish = onClose;
    }, [onClose]);

    const go = useCallback((d) => onIndex((index + d + n) % n), [index, n, onIndex]);

    useEffect(() => {
        const el = root.current;
        const opener = document.activeElement;
        const releaseScroll = lockBodyScroll();
        closeButton.current?.focus();
        if (el && !prefersReducedMotion()) {
            el.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
            blurIn(Array.from(el.querySelectorAll("[data-intro]")), 55, 50);
        }
        return () => {
            releaseScroll();
            opener?.focus?.();
        };
    }, []);

    useEffect(() => {
        const onKeyDown = (e) => {
            if (e.key === "Escape") close();
            else if (e.key === "ArrowRight" && n > 1) go(1);
            else if (e.key === "ArrowLeft" && n > 1) go(-1);
            else if (e.key === "Tab" && root.current) {
                const items = Array.from(
                    root.current.querySelectorAll('button:not([disabled]), [tabindex="0"], iframe, video[controls]'),
                );
                if (!items.length) return;
                const first = items[0];
                const last = items[items.length - 1];
                if (e.shiftKey && document.activeElement === first) {
                    e.preventDefault();
                    last.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                    e.preventDefault();
                    first.focus();
                }
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [close, go, n]);

    if (!item) return null;

    return createPortal(
        <div
            ref={root}
            role="dialog"
            aria-modal="true"
            aria-label={item.alt || "Full-size photo viewer"}
            onClick={(e) => {
                if (e.target === e.currentTarget || e.target?.dataset?.backdrop) close();
            }}
            className="fixed inset-0 z-[120] h-dvh flex flex-col overscroll-contain bg-[#f7f5f0]/95 dark:bg-[#22211f]/95 backdrop-blur-2xl"
        >
            <div data-intro className="flex items-center justify-between gap-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(1rem,env(safe-area-inset-top))] sm:px-6 sm:pt-6">
                <div className="flex items-center gap-2">
                    <span className={cx(CHIP, "px-3 py-1.5")} aria-live="polite">
                        {index + 1} / {n}
                    </span>
                    {n > 1 && (
                        <div className="flex items-center gap-1.5 sm:hidden">
                            <button
                                type="button"
                                onClick={() => go(-1)}
                                aria-label="Previous photo"
                                className={ROUND_BUTTON}
                            >
                                <HiOutlineChevronLeft className="size-5" aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                onClick={() => go(1)}
                                aria-label="Next photo"
                                className={ROUND_BUTTON}
                            >
                                <HiOutlineChevronRight className="size-5" aria-hidden="true" />
                            </button>
                        </div>
                    )}
                </div>
                <button
                    ref={closeButton}
                    type="button"
                    onClick={close}
                    className={ROUND_BUTTON}
                    aria-label="Close full-size viewer"
                >
                    <HiOutlineX className="size-5" aria-hidden="true" />
                </button>
            </div>

            <div data-backdrop="true" className="relative min-h-0 flex-1 p-3 sm:px-24 sm:py-6">
                <div data-intro className="size-full">
                    {isVideoItem(item) ? (
                        <div className="size-full overflow-hidden rounded-[20px] bg-[#12110f] flex items-center justify-center">
                            <VideoMedia item={item} />
                        </div>
                    ) : (
                        <Stage
                            src={item.src}
                            alt={altOf(item, index, n)}
                            immersive
                            onSwipe={n > 1 ? go : undefined}
                            controlsAlign="center"
                            className="size-full rounded-[20px]"
                        />
                    )}
                </div>
                {n > 1 && (
                    <>
                        <button
                            type="button"
                            onClick={() => go(-1)}
                            aria-label="Previous photo"
                            className={cx(ROUND_BUTTON, "absolute left-4 top-1/2 hidden -translate-y-1/2 sm:grid")}
                        >
                            <HiOutlineChevronLeft className="size-5" aria-hidden="true" />
                        </button>
                        <button
                            type="button"
                            onClick={() => go(1)}
                            aria-label="Next photo"
                            className={cx(ROUND_BUTTON, "absolute right-4 top-1/2 hidden -translate-y-1/2 sm:grid")}
                        >
                            <HiOutlineChevronRight className="size-5" aria-hidden="true" />
                        </button>
                    </>
                )}
            </div>

            <div data-intro className="flex flex-col items-center gap-1.5 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6">
                {n > 1 && <Filmstrip images={images} index={index} onSelect={onIndex} />}
                <p className="hidden text-[12px] text-[#4d4943] dark:text-[#b8b2a8] sm:block">
                    Scroll or pinch to zoom · drag to pan · double-click to toggle · Esc to close
                </p>
            </div>
        </div>,
        document.body,
    );
}

/* ------------------------------------------------------------------ */
/* Variants                                                            */
/* ------------------------------------------------------------------ */

function useTouchSwipe(enabled, onSwipe) {
    const startRef = useRef(null);
    const lastSwipeAtRef = useRef(0);
    return {
        handlers: {
            onTouchStart: (e) => {
                if (!enabled || e.touches.length !== 1) return;
                startRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            },
            onTouchEnd: (e) => {
                if (!enabled || !startRef.current || !e.changedTouches.length) return;
                const dx = e.changedTouches[0].clientX - startRef.current.x;
                const dy = e.changedTouches[0].clientY - startRef.current.y;
                startRef.current = null;
                if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
                    lastSwipeAtRef.current = Date.now();
                    onSwipe(dx < 0 ? 1 : -1);
                }
            },
        },
        wasRecentSwipe: () => Date.now() - lastSwipeAtRef.current < 350,
    };
}

function NavArrows({ n, index, select }) {
    if (n <= 1) return null;
    return (
        <>
            <button
                type="button"
                data-control="true"
                onClick={(e) => {
                    e.stopPropagation();
                    select((index - 1 + n) % n);
                }}
                aria-label="Previous photo"
                className={cx(
                    ROUND_BUTTON,
                    "absolute left-3 top-1/2 z-20 -translate-y-1/2 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-95",
                )}
            >
                <HiOutlineChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <button
                type="button"
                data-control="true"
                onClick={(e) => {
                    e.stopPropagation();
                    select((index + 1) % n);
                }}
                aria-label="Next photo"
                className={cx(
                    ROUND_BUTTON,
                    "absolute right-3 top-1/2 z-20 -translate-y-1/2 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-95",
                )}
            >
                <HiOutlineChevronRight className="size-5" aria-hidden="true" />
            </button>
        </>
    );
}

function GalleryVariant({ images, index, select, open, enableLightbox, badges }) {
    const n = images.length;
    const img = useRef(null);
    const item = images[index];
    const video = isVideoItem(item);
    useImageSwap(img, item.src);
    const swipe = useTouchSwipe(n > 1 && !video, (d) => select((index + d + n) % n));

    const zoom = (e) => {
        const el = img.current;
        if (!el || video || e.pointerType !== "mouse") return;
        if (e.target.closest?.("[data-control]")) {
            el.style.transform = "";
            return;
        }
        const r = e.currentTarget.getBoundingClientRect();
        el.style.transformOrigin = `${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`;
        el.style.transform = "scale(2)";
    };
    const rest = () => {
        if (img.current) img.current.style.transform = "";
    };

    return (
        <>
            <div
                data-intro
                onPointerMove={zoom}
                onPointerLeave={rest}
                {...swipe.handlers}
                className={cx("group relative w-full overflow-hidden rounded-[18px]", STAGE_HEIGHT, STAGE_WELL)}
            >
                {video ? (
                    <VideoMedia item={item} />
                ) : (
                    <img
                        ref={img}
                        src={optimizeImageUrl(item.src, 960)}
                        srcSet={item.srcSet}
                        sizes="(min-width: 1024px) 540px, 100vw"
                        alt={altOf(item, index, n)}
                        fetchPriority={index === 0 ? "high" : undefined}
                        decoding="async"
                        draggable={false}
                        className={cx(
                            "pointer-events-none size-full object-contain object-center transition-transform duration-500 motion-reduce:transition-none",
                            SOFT,
                        )}
                    />
                )}
                {!video && enableLightbox && (
                    <button
                        type="button"
                        onClick={() => { if (!swipe.wasRecentSwipe()) open(); }}
                        tabIndex={-1}
                        aria-hidden="true"
                        className="absolute inset-0 cursor-zoom-in"
                    />
                )}
                {badges && <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap gap-2">{badges}</div>}
                <Counter index={index} total={n} className="pointer-events-none absolute bottom-3 left-3 z-20" />
                {!video && enableLightbox && (
                    <button
                        type="button"
                        data-control="true"
                        onClick={() => open()}
                        aria-label="Open the full-size photo"
                        className={cx(ROUND_BUTTON, "absolute right-3 top-3 z-20")}
                    >
                        <HiOutlineArrowsExpand className="size-4" aria-hidden="true" />
                    </button>
                )}
                <NavArrows n={n} index={index} select={select} />
            </div>
            {n > 1 && (
                <div data-intro>
                    <Filmstrip images={images} index={index} onSelect={select} />
                </div>
            )}
        </>
    );
}

function LensVariant({ images, index, select, open, enableLightbox, zoomLevel, lensShape, badges }) {
    const n = images.length;
    const item = images[index];
    const video = isVideoItem(item);
    const z = clamp(zoomLevel, 1.5, 6);
    const photo = useRef(null);
    const glass = useRef(null);
    const zoomed = useRef(null);
    const [active, setActive] = useState(false);
    const [hasHovered, setHasHovered] = useState(false);
    useImageSwap(photo, item.src);
    const swipe = useTouchSwipe(n > 1 && !video, (d) => select((index + d + n) % n));

    const track = (e) => {
        if (video || e.pointerType !== "mouse") return;
        if (e.target.closest?.("[data-control]")) {
            setActive(false);
            return;
        }
        if (!hasHovered) setHasHovered(true);
        const g = glass.current;
        const img = zoomed.current;
        if (!g || !img) return;
        const r = e.currentTarget.getBoundingClientRect();
        const d = clamp(r.width * 0.36, 120, 224);
        const x = e.clientX - r.left;
        const y = e.clientY - r.top;
        const zw = r.width * z;
        const zh = r.height * z;
        g.style.width = g.style.height = `${d}px`;
        g.style.transform = `translate(${x - d / 2}px, ${y - d / 2}px)`;
        img.style.width = `${zw}px`;
        img.style.height = `${zh}px`;
        img.style.transform = `translate(${clamp(d / 2 - x * z, d - zw, 0)}px, ${clamp(d / 2 - y * z, d - zh, 0)}px)`;
        setActive(true);
    };

    return (
        <>
            <div
                data-intro
                onPointerMove={track}
                onPointerLeave={() => setActive(false)}
                {...swipe.handlers}
                className={cx(
                    "group relative w-full overflow-hidden rounded-[18px]",
                    STAGE_HEIGHT,
                    STAGE_WELL,
                    active && !video && "cursor-none",
                )}
            >
                {video ? (
                    <VideoMedia item={item} />
                ) : (
                    <>
                        <img
                            ref={photo}
                            src={optimizeImageUrl(item.src, 960)}
                            srcSet={item.srcSet}
                            sizes="(min-width: 1024px) 540px, 100vw"
                            alt={altOf(item, index, n)}
                            fetchPriority={index === 0 ? "high" : undefined}
                            decoding="async"
                            draggable={false}
                            className="pointer-events-none size-full object-contain object-center"
                        />
                        <span
                            aria-hidden="true"
                            className={cx(
                                "pointer-events-none absolute inset-0 bg-[#1c1a17]/[0.05] transition-opacity duration-300 motion-reduce:transition-none",
                                SOFT,
                                active ? "opacity-100" : "opacity-0",
                            )}
                        />
                        <span
                            ref={glass}
                            aria-hidden="true"
                            className={cx(
                                "pointer-events-none absolute left-0 top-0 z-10 overflow-hidden ring-2 ring-[#e6e1d7] dark:ring-[#ece8e1]/45 shadow-[0_18px_40px_-10px_rgb(0_0_0/0.45)] transition-opacity duration-200 motion-reduce:transition-none",
                                STAGE_WELL,
                                SOFT,
                                lensShape === "square" ? "rounded-[18px]" : "rounded-full",
                                active ? "opacity-100" : "opacity-0",
                            )}
                        >
                            {hasHovered && (
                                <img
                                    ref={zoomed}
                                    src={item.src}
                                    alt=""
                                    decoding="async"
                                    draggable={false}
                                    className="absolute left-0 top-0 max-w-none object-contain object-center"
                                />
                            )}
                        </span>
                    </>
                )}
                {!video && enableLightbox && (
                    <button
                        type="button"
                        onClick={() => { if (!swipe.wasRecentSwipe()) open(); }}
                        tabIndex={-1}
                        aria-hidden="true"
                        className="absolute inset-0 cursor-[inherit]"
                    />
                )}
                {badges && <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap gap-2">{badges}</div>}
                <Counter index={index} total={n} className="pointer-events-none absolute bottom-3 left-3 z-20" />
                {!video && (
                    <span
                        className={cx(
                            CHIP,
                            "pointer-events-none hidden [@media(hover:hover)_and_(pointer:fine)]:sm:inline-flex items-center gap-1.5 px-3 py-1.5 absolute bottom-3 right-3 z-20 transition-opacity duration-300",
                            active ? "opacity-0" : "opacity-100",
                        )}
                    >
                        <HiOutlineZoomIn className="size-3.5" aria-hidden="true" />
                        Hover to inspect · Click for full screen
                    </span>
                )}
                {!video && enableLightbox && (
                    <button
                        type="button"
                        data-control="true"
                        onClick={() => open()}
                        aria-label="Open the full-size photo"
                        className={cx(ROUND_BUTTON, "absolute right-3 top-3 z-20")}
                    >
                        <HiOutlineArrowsExpand className="size-4" aria-hidden="true" />
                    </button>
                )}
                <NavArrows n={n} index={index} select={select} />
            </div>
            {n > 1 && (
                <div data-intro>
                    <Filmstrip images={images} index={index} onSelect={select} />
                </div>
            )}
        </>
    );
}

function CarouselVariant({ images, index, select, open, enableLightbox, badges }) {
    const n = images.length;
    const track = useRef(null);
    const programmatic = useRef(false);
    const timer = useRef(undefined);
    const first = useRef(true);

    useLayoutEffect(() => {
        const el = track.current;
        if (!el) return;
        const smooth = !first.current && !prefersReducedMotion();
        first.current = false;
        if (!el.clientWidth || Math.round(el.scrollLeft / el.clientWidth) === index) return;
        programmatic.current = true;
        el.scrollTo({ left: index * el.clientWidth, behavior: smooth ? "smooth" : "auto" });
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
            programmatic.current = false;
        }, smooth ? 700 : 60);
    }, [index]);

    useEffect(() => () => clearTimeout(timer.current), []);

    const onScroll = () => {
        const el = track.current;
        if (!el || programmatic.current || !el.clientWidth) return;
        const i = clamp(Math.round(el.scrollLeft / el.clientWidth), 0, n - 1);
        if (i !== index) select(i);
    };

    return (
        <div data-intro className={cx("group relative overflow-hidden rounded-[18px]", STAGE_WELL)}>
            <div
                ref={track}
                onScroll={onScroll}
                className={cx("flex w-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", STAGE_HEIGHT)}
            >
                {images.map((item, i) => {
                    const video = isVideoItem(item);
                    return (
                        <div key={`${item.src}-${i}`} className="size-full shrink-0 basis-full snap-center">
                            {video ? (
                                <VideoMedia item={item} />
                            ) : enableLightbox ? (
                                <button
                                    type="button"
                                    onClick={() => open(i)}
                                    aria-label={`Open photo ${i + 1} of ${n} full screen`}
                                    className={cx("block size-full cursor-zoom-in", FOCUS)}
                                >
                                    <img
                                        src={optimizeImageUrl(item.src, 960)}
                                        srcSet={item.srcSet}
                                        sizes="(min-width: 1024px) 540px, 100vw"
                                        alt={altOf(item, i, n)}
                                        loading={i === 0 ? "eager" : "lazy"}
                                        fetchPriority={i === 0 ? "high" : undefined}
                                        decoding="async"
                                        draggable={false}
                                        className="size-full object-contain object-center"
                                    />
                                </button>
                            ) : (
                                <img
                                    src={optimizeImageUrl(item.src, 960)}
                                    srcSet={item.srcSet}
                                    sizes="(min-width: 1024px) 540px, 100vw"
                                    alt={altOf(item, i, n)}
                                    loading={i === 0 ? "eager" : "lazy"}
                                    fetchPriority={i === 0 ? "high" : undefined}
                                    decoding="async"
                                    draggable={false}
                                    className="size-full object-contain object-center"
                                />
                            )}
                        </div>
                    );
                })}
            </div>
            {badges && <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap gap-2">{badges}</div>}
            <div className="absolute right-3 top-3 z-20 flex items-center gap-2">
                <Counter index={index} total={n} className="pointer-events-none" />
                {enableLightbox && !isVideoItem(images[index]) && (
                    <button
                        type="button"
                        data-control="true"
                        onClick={() => open(index)}
                        aria-label="Open the full-size photo"
                        className={ROUND_BUTTON}
                    >
                        <HiOutlineArrowsExpand className="size-4" aria-hidden="true" />
                    </button>
                )}
            </div>
            {n > 1 && (
                <>
                    <button
                        type="button"
                        data-control="true"
                        onClick={() => select((index - 1 + n) % n)}
                        aria-label="Previous photo"
                        className={cx(
                            ROUND_BUTTON,
                            "absolute left-3 top-1/2 z-20 hidden -translate-y-1/2 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-95 sm:grid",
                        )}
                    >
                        <HiOutlineChevronLeft className="size-5" aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        data-control="true"
                        onClick={() => select((index + 1) % n)}
                        aria-label="Next photo"
                        className={cx(
                            ROUND_BUTTON,
                            "absolute right-3 top-1/2 z-20 hidden -translate-y-1/2 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-95 sm:grid",
                        )}
                    >
                        <HiOutlineChevronRight className="size-5" aria-hidden="true" />
                    </button>
                    <div className={cx(CHIP, "absolute bottom-3 left-1/2 z-20 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden px-1")}>
                        {images.map((_, i) => (
                            <button
                                key={i}
                                type="button"
                                onClick={() => select(i)}
                                aria-label={`Go to photo ${i + 1}`}
                                aria-current={i === index ? "true" : undefined}
                                className={cx("grid h-11 min-w-[44px] shrink-0 place-items-center rounded-full px-1.5 cursor-pointer", FOCUS)}
                            >
                                <span
                                    className={cx(
                                        "block h-2 rounded-full transition-[width,background-color] duration-500 motion-reduce:transition-none",
                                        SOFT,
                                        i === index
                                            ? "w-6 bg-[#1c1a17] dark:bg-[#dcd6cc]"
                                            : "w-2 bg-[#1c1a17]/35 dark:bg-[#dcd6cc]/35",
                                    )}
                                />
                            </button>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
}

const MOSAIC_SPANS = {
    1: ["col-span-2 sm:col-span-2 sm:row-span-2"],
    2: ["col-span-1 sm:col-span-2", "col-span-1 sm:col-span-2"],
    3: ["col-span-1", "col-span-1", "col-span-2"],
    4: ["col-span-1", "col-span-1", "col-span-1", "col-span-1"],
};

function MosaicVariant({ images, open, enableLightbox, badges }) {
    const n = images.length;
    const small = images.slice(1, 5);
    const spans = MOSAIC_SPANS[small.length] || [];

    const tile = (item, i, span) => {
        const video = isVideoItem(item);
        const thumbSrc = video ? item.poster || item.src : item.src;
        return (
            <button
                key={`${item.src}-${i}`}
                data-intro
                type="button"
                disabled={!enableLightbox}
                onClick={() => open(i)}
                aria-label={video ? "Play product video full screen" : `Open photo ${i + 1} of ${n} full screen`}
                className={cx(
                    "group/tile relative min-h-0 overflow-hidden rounded-[16px] enabled:cursor-zoom-in ring-1 ring-[#e6e1d7]/60 dark:ring-[#2c2925]/80",
                    STAGE_WELL,
                    FOCUS,
                    span,
                )}
            >
                <img
                    src={optimizeImageUrl(thumbSrc, i === 0 ? 720 : 400)}
                    srcSet={video ? undefined : item.srcSet}
                    sizes="(min-width: 1024px) 270px, 50vw"
                    alt={altOf(item, i, n)}
                    loading={i === 0 ? "eager" : "lazy"}
                    fetchPriority={i === 0 ? "high" : undefined}
                    decoding="async"
                    draggable={false}
                    className={cx(
                        "size-full object-contain object-center transition-transform duration-700 group-enabled/tile:group-hover/tile:scale-105 motion-reduce:transition-none",
                        SOFT,
                    )}
                />
                {video && (
                    <span
                        aria-hidden="true"
                        className="absolute inset-0 grid place-items-center bg-[#1c1a17]/40 text-[#ffffff]"
                    >
                        <span className="grid size-12 place-items-center rounded-full bg-[#1c1a17]/75 backdrop-blur-sm">
                            <HiOutlinePlay className="size-6 translate-x-0.5" />
                        </span>
                    </span>
                )}
            </button>
        );
    };

    return (
        <div className="relative">
            <div
                className={cx(
                    "grid w-full gap-2",
                    STAGE_HEIGHT,
                    small.length
                        ? "grid-cols-2 grid-rows-3 sm:grid-cols-4 sm:grid-rows-2"
                        : "grid-cols-1",
                )}
            >
                {tile(images[0], 0, small.length ? "col-span-2 row-span-2" : "")}
                {small.map((item, i) => tile(item, i + 1, cx(spans[i], i >= 2 && "hidden sm:block")))}
            </div>
            {badges && <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap gap-2">{badges}</div>}
            {enableLightbox && (
                <button
                    type="button"
                    onClick={() => open(0)}
                    className={cx(
                        "absolute bottom-3 right-3 z-20 flex min-h-[44px] items-center gap-2 rounded-full bg-[#ffffff]/95 dark:bg-[#302e2a]/95 px-4 text-[13px] font-medium text-[#1c1a17] dark:text-[#dcd6cc] ring-1 ring-[#e6e1d7] dark:ring-[#413e39] transition-[background-color,transform] duration-300 hover:bg-[#f2efe8] dark:hover:bg-[#3b3833] active:scale-[0.98] cursor-pointer",
                        LIFT,
                        SOFT,
                        FOCUS,
                    )}
                >
                    <HiOutlineViewGrid className="size-4" aria-hidden="true" />
                    {n > 1 ? `Show all ${n} photos` : "Full screen"}
                </button>
            )}
        </div>
    );
}

function ViewerVariant({ images, index, select, open, enableLightbox, badges }) {
    const n = images.length;
    const item = images[index];
    const video = isVideoItem(item);

    return (
        <>
            <div data-intro>
                {video ? (
                    <div className={cx("relative w-full overflow-hidden rounded-[18px]", STAGE_HEIGHT, STAGE_WELL)}>
                        <VideoMedia item={item} />
                        {badges && <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap gap-2">{badges}</div>}
                        <Counter index={index} total={n} className="pointer-events-none absolute bottom-3 left-3 z-20" />
                    </div>
                ) : (
                    <Stage
                        src={item.src}
                        alt={altOf(item, index, n)}
                        onSwipe={n > 1 ? (d) => select((index + d + n) % n) : undefined}
                        controlsAlign="right"
                        className={cx("group w-full rounded-[18px]", STAGE_HEIGHT, STAGE_WELL)}
                    >
                        {badges && <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap gap-2">{badges}</div>}
                        <Counter index={index} total={n} className="pointer-events-none absolute bottom-3 left-3 z-20" />
                        {enableLightbox && (
                            <button
                                type="button"
                                data-control="true"
                                onClick={() => open()}
                                aria-label="Open the full-size photo"
                                className={cx(ROUND_BUTTON, "absolute right-3 top-3 z-20")}
                            >
                                <HiOutlineArrowsExpand className="size-4" aria-hidden="true" />
                            </button>
                        )}
                        <NavArrows n={n} index={index} select={select} />
                    </Stage>
                )}
            </div>
            {n > 1 && (
                <div data-intro>
                    <Filmstrip images={images} index={index} onSelect={select} />
                </div>
            )}
        </>
    );
}

const VARIANTS = {
    gallery: GalleryVariant,
    lens: LensVariant,
    carousel: CarouselVariant,
    mosaic: MosaicVariant,
    viewer: ViewerVariant,
};

function ImageViewer({
    variant = "lens",
    images: source = [],
    defaultImage = 0,
    enableLightbox = true,
    zoomLevel = 2.5,
    lensShape = "circle",
    badges = null,
    onImageChange,
    className,
    ...props
}) {
    const images = useMemo(
        () => source.filter(Boolean).map((item) => (typeof item === "string" ? { src: item } : item)),
        [source],
    );
    const n = images.length;
    const [current, setCurrent] = useState(defaultImage);
    const [isOpen, setIsOpen] = useState(false);
    const root = useRef(null);
    const index = clamp(current, 0, Math.max(n - 1, 0));

    const select = useCallback(
        (i) => {
            setCurrent(i);
            onImageChange?.(i);
        },
        [onImageChange],
    );

    const open = useCallback(
        (i) => {
            if (i !== undefined) select(i);
            setIsOpen(true);
        },
        [select],
    );

    const close = useCallback(() => setIsOpen(false), []);

    useIntro(root, variant);

    if (n === 0) return null;
    const ActiveVariant = VARIANTS[variant] || GalleryVariant;

    return (
        <div ref={root} className={cx("w-full", className)} {...props}>
            <div className={cx("flex flex-col gap-1.5", TRAY)}>
                <ActiveVariant
                    images={images}
                    index={index}
                    select={select}
                    open={open}
                    enableLightbox={enableLightbox}
                    zoomLevel={zoomLevel}
                    lensShape={lensShape}
                    badges={badges}
                />
            </div>
            {isOpen && enableLightbox && (
                <Lightbox images={images} index={index} onIndex={select} onClose={close} />
            )}
        </div>
    );
}

export default ImageViewer;
