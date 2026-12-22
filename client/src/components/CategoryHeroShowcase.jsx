import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
    HiOutlineArrowRight,
    HiOutlineChevronLeft,
    HiOutlineChevronRight,
} from "react-icons/hi";
import useShopStock from "../hooks/useShopStock";
import { inr } from "../utils/priceBands";
import { optimizeImageUrl, srcSetFor } from "../utils/imageSrcSet";
import { isLowBandwidth } from "../utils/network";

const REVEAL_EASE = [0.215, 0.61, 0.355, 1];
const SETTLE = { type: "spring", stiffness: 260, damping: 25, mass: 0.85 };
const FAN_SPREAD = 56;
const FAN_REACH = 96;
const AUTO_PLAY_MS = 3200;

const EDGE_MASK = {
    maskImage:
        "linear-gradient(to right, transparent 0%, #000 10%, #000 90%, transparent 100%), linear-gradient(to bottom, transparent 0%, #000 7%, #000 92%, transparent 100%)",
    WebkitMaskImage:
        "linear-gradient(to right, transparent 0%, #000 10%, #000 90%, transparent 100%), linear-gradient(to bottom, transparent 0%, #000 7%, #000 92%, transparent 100%)",
    maskComposite: "intersect",
    WebkitMaskComposite: "source-in",
};

const fanPose = (slot) => ({
    x: `${slot * FAN_SPREAD}%`,
    y: Math.abs(slot) * 14,
    rotate: slot * 8.5,
    scale: 1 - Math.abs(slot) * 0.15,
    zIndex: 30 - Math.abs(slot) * 10,
});

const imageOf = (p) => (p?.images?.length ? p.images[0] : p?.imageUrl) || "";

function FanCard({ item, slot, isFront, intro, onSelect }) {
    const [settled, setSettled] = useState(false);
    const rest = fanPose(slot);
    const delay = intro && !settled ? Math.abs(slot) * 0.08 : 0;

    const mountPose = intro
        ? slot === 0
            ? { ...rest, y: 18, scale: 0.94, opacity: 0, filter: "blur(6px)" }
            : { ...rest, opacity: 0, filter: "blur(4px)" }
        : { ...rest, x: `${slot * FAN_REACH}%`, scale: 0.72, opacity: 0 };

    const cardBody = (
        <div className="relative size-full overflow-hidden rounded-[20px] isolate bg-[#f7f5f0]/88 dark:bg-[#292724]/86 backdrop-blur-xl">
            <img
                src={optimizeImageUrl(item.image, 540)}
                srcSet={item.srcSet}
                sizes="220px"
                alt={item.title}
                width={192}
                height={256}
                loading={isFront ? "eager" : "lazy"}
                fetchPriority={isFront ? "high" : "low"}
                decoding="async"
                draggable={false}
                className="size-full object-cover object-center mix-blend-multiply dark:mix-blend-normal transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/fancard:scale-[1.04]"
            />
            {isFront && (
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#f7f5f0]/95 via-[#f7f5f0]/78 to-transparent dark:from-[#22211f]/95 dark:via-[#22211f]/78 dark:to-transparent pt-7 pb-2.5 px-3">
                    <div className="rounded-[12px] bg-[#f7f5f0]/60 dark:bg-[#22211f]/60 backdrop-blur-md px-2.5 py-1.5 ring-1 ring-[#1c1a17]/[0.08] dark:ring-[#dcd6cc]/[0.14]">
                        <p className="truncate text-[12px] font-semibold leading-tight text-[#1c1a17] dark:text-[#dcd6cc]">
                            {item.title}
                        </p>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                            <span className="truncate text-[11px] font-semibold tabular-nums text-[#45413b] dark:text-[#c2bdb4]">
                                {item.priceLabel}
                                {item.fabric ? ` · ${item.fabric}` : ""}
                            </span>
                            <HiOutlineArrowRight
                                className="size-3.5 shrink-0 text-[#1c1a17] dark:text-[#ece8e1] transition-transform duration-300 group-hover/fancard:translate-x-0.5"
                                aria-hidden="true"
                            />
                        </div>
                    </div>
                </div>
            )}
            {!isFront && (
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-[#f7f5f0]/24 dark:bg-[#22211f]/32 transition-opacity duration-300 group-hover/fancard:opacity-0"
                />
            )}
        </div>
    );

    return (
        <motion.div
            key={item.id}
            initial={mountPose}
            animate={{
                ...rest,
                opacity: isFront ? 1 : 0.84,
                filter: "blur(0px)",
            }}
            exit={{
                x: `${slot * FAN_REACH}%`,
                y: 18,
                rotate: slot * 11,
                scale: 0.72,
                opacity: 0,
                filter: "blur(8px)",
                zIndex: 5,
                transition: { duration: 0.3, ease: [0.25, 1, 0.5, 1] },
            }}
            onAnimationComplete={() => setSettled(true)}
            transition={{
                ...SETTLE,
                delay,
                opacity: { duration: 0.32, delay },
                filter: { duration: 0.45, delay, ease: REVEAL_EASE },
            }}
            style={{ transformOrigin: "bottom center" }}
            className={[
                "group/fancard absolute left-1/2 top-0 -ml-[76px] h-[206px] w-[152px] lg:-ml-[96px] lg:h-[256px] lg:w-[192px]",
                "rounded-[20px] ring-1 ring-[#1c1a17]/[0.09] dark:ring-[#ece8e1]/[0.13]",
                isFront
                    ? "shadow-[0_18px_38px_-22px_rgba(28,26,23,0.24)] dark:shadow-[0_20px_42px_-20px_rgba(0,0,0,0.62)]"
                    : "shadow-[0_10px_24px_-16px_rgba(28,26,23,0.16)] dark:shadow-[0_12px_28px_-16px_rgba(0,0,0,0.5)] cursor-pointer",
            ].join(" ")}
        >
            {isFront ? (
                <Link
                    to={`/product/${item.id}`}
                    aria-label={`View ${item.title} (${item.priceLabel})`}
                    className="block size-full rounded-[20px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1c1a17] dark:focus-visible:outline-[#ece8e1]"
                >
                    {cardBody}
                </Link>
            ) : (
                <button
                    type="button"
                    onClick={() => onSelect(slot)}
                    aria-label={`Bring ${item.title} to front`}
                    className="block size-full rounded-[20px] text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1c1a17] dark:focus-visible:outline-[#ece8e1]"
                >
                    {cardBody}
                </button>
            )}
        </motion.div>
    );
}

/**
 * Interactive AvaraUI-inspired 3-card tilted fan showcase for the category hero (/shirts & /trousers).
 * Uses live stock from useShopStock() so filtering the rack below never empties the showcase.
 */
export default function CategoryHeroShowcase({ category, title, fallbackImage }) {
    const { status, products } = useShopStock();
    const reduceMotion = Boolean(useReducedMotion());
    const rootRef = useRef(null);
    const [indexState, setIndexState] = useState({ category, idx: 0 });
    const [interacted, setInteracted] = useState(false);
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    const [inView, setInView] = useState(true);
    const paused = hovered || focused;

    const items = useMemo(() => {
        const cat = category?.toLowerCase();
        const matching = products.filter(
            (p) => p.category?.toLowerCase() === cat && imageOf(p),
        );
        const inStock = matching.filter((p) => p.stock > 0);
        const ordered = inStock.length >= 3 ? inStock : [...inStock, ...matching.filter((p) => p.stock <= 0)];
        const seen = new Set();
        const unique = [];
        for (const p of ordered) {
            if (seen.has(p.name)) continue;
            seen.add(p.name);
            const img = imageOf(p);
            unique.push({
                id: p._id,
                title: p.name,
                priceLabel: inr(p.price),
                fabric: p.fabric || "",
                image: img,
                srcSet: srcSetFor(img),
            });
            if (unique.length >= 8) break;
        }
        return unique;
    }, [products, category]);

    const total = items.length;
    const hasItems = total > 0;
    const rawIndex = indexState.category === category ? indexState.idx : 0;
    const currentIndex = hasItems ? rawIndex % total : 0;

    useEffect(() => {
        if (!hasItems) return;
        const root = rootRef.current;
        if (!root) return;
        const pauseMouse = (e) => { if (e.pointerType === "mouse") setHovered(true); };
        const resumeMouse = (e) => { if (e.pointerType === "mouse") setHovered(false); };
        const pauseFocus = () => setFocused(true);
        const resumeFocus = (e) => {
            if (!root.contains(e.relatedTarget)) setFocused(false);
        };
        root.addEventListener("pointerenter", pauseMouse);
        root.addEventListener("pointerleave", resumeMouse);
        root.addEventListener("focusin", pauseFocus);
        root.addEventListener("focusout", resumeFocus);
        const observer = typeof IntersectionObserver !== "undefined"
            ? new IntersectionObserver(([entry]) => setInView(entry.isIntersecting))
            : null;
        observer?.observe(root);
        return () => {
            root.removeEventListener("pointerenter", pauseMouse);
            root.removeEventListener("pointerleave", resumeMouse);
            root.removeEventListener("focusin", pauseFocus);
            root.removeEventListener("focusout", resumeFocus);
            observer?.disconnect();
        };
    }, [hasItems]);

    useEffect(() => {
        if (paused || !inView || total < 2 || reduceMotion || isLowBandwidth()) return;
        const timer = window.setTimeout(() => {
            setInteracted(true);
            setIndexState({ category, idx: (currentIndex + 1) % total });
        }, AUTO_PLAY_MS);
        return () => window.clearTimeout(timer);
    }, [paused, inView, total, currentIndex, reduceMotion, category]);

    if (status === "loading" && total === 0) {
        return (
            <div
                className="relative flex w-full max-w-[460px] flex-col items-center"
                role="status"
                aria-label={`Loading ${title} preview`}
            >
                <div className="relative h-[260px] lg:h-[286px] w-full animate-pulse">
                    <div className="absolute left-1/2 top-4 -ml-[162px] h-[204px] w-[150px] -rotate-[8.5deg] rounded-[20px] bg-[#e6e1d7]/70 dark:bg-[#24221e]/80" />
                    <div className="absolute left-1/2 top-4 ml-[12px] h-[204px] w-[150px] rotate-[8.5deg] rounded-[20px] bg-[#e6e1d7]/70 dark:bg-[#24221e]/80" />
                    <div className="absolute left-1/2 top-0 -ml-[90px] h-[240px] w-[180px] rounded-[20px] bg-[#ebe6dc] dark:bg-[#2c2925] ring-1 ring-[#e6e1d7] dark:ring-[#3a3630]" />
                </div>
            </div>
        );
    }

    if (total === 0) {
        if (!fallbackImage) return null;
        return (
            <div className="w-[210px] lg:w-[230px] aspect-[3/4] isolate overflow-hidden rounded-[20px] bg-[#f7f5f0]/88 dark:bg-[#292724]/86 backdrop-blur-xl ring-1 ring-[#1c1a17]/[0.09] dark:ring-[#dcd6cc]/[0.14] shadow-[0_18px_38px_-22px_rgba(28,26,23,0.22)]">
                <img
                    src={fallbackImage}
                    alt=""
                    className="size-full object-cover object-center mix-blend-multiply dark:mix-blend-normal"
                />
            </div>
        );
    }

    const step = (delta) => {
        setInteracted(true);
        setIndexState({ category, idx: (currentIndex + delta + total) % total });
    };

    const handleSelect = (slot) => {
        if (slot > 0) step(1);
        else if (slot < 0) step(-1);
    };

    const slots = total >= 3 ? [-1, 0, 1] : total === 2 ? [0, 1] : [0];
    const visible = slots.map((slot) => ({
        item: items[(currentIndex + slot + total) % total],
        slot,
    }));

    return (
        <div
            ref={rootRef}
            role="region"
            aria-roledescription="carousel"
            aria-label={`Featured ${title.toLowerCase()} from the rack`}
            className="flex w-full max-w-[470px] flex-col items-center select-none"
        >
            <div
                style={EDGE_MASK}
                className="relative w-full overflow-hidden px-4 pt-4 pb-8"
            >
                <div className="relative h-[244px] lg:h-[270px] w-full">
                    <AnimatePresence initial={false}>
                        {visible.map(({ item, slot }) => (
                            <FanCard
                                key={item.id}
                                item={item}
                                slot={slot}
                                isFront={slot === 0}
                                intro={!interacted}
                                onSelect={handleSelect}
                            />
                        ))}
                    </AnimatePresence>
                </div>
            </div>

            {total > 1 && (
                <div className="-mt-2 flex items-center gap-2.5">
                    <button
                        type="button"
                        onClick={() => step(-1)}
                        aria-label={`Previous ${title.toLowerCase()} preview`}
                        className="grid size-11 place-items-center rounded-full bg-transparent text-[#1c1a17] dark:text-[#ece8e1] ring-1 ring-[#1c1a17]/[0.14] dark:ring-[#ece8e1]/[0.18] backdrop-blur-sm hover:bg-[#1c1a17]/[0.07] dark:hover:bg-[#ece8e1]/[0.10] active:scale-95 transition-all cursor-pointer"
                    >
                        <HiOutlineChevronLeft className="size-4" aria-hidden="true" />
                    </button>
                    <span
                        aria-live="polite"
                        className="min-w-[44px] text-center text-[12px] font-medium tabular-nums text-[#4d4943] dark:text-[#b8b2a8]"
                    >
                        {currentIndex + 1} / {total}
                    </span>
                    <button
                        type="button"
                        onClick={() => step(1)}
                        aria-label={`Next ${title.toLowerCase()} preview`}
                        className="grid size-11 place-items-center rounded-full bg-transparent text-[#1c1a17] dark:text-[#ece8e1] ring-1 ring-[#1c1a17]/[0.14] dark:ring-[#ece8e1]/[0.18] backdrop-blur-sm hover:bg-[#1c1a17]/[0.07] dark:hover:bg-[#ece8e1]/[0.10] active:scale-95 transition-all cursor-pointer"
                    >
                        <HiOutlineChevronRight className="size-4" aria-hidden="true" />
                    </button>
                </div>
            )}
        </div>
    );
}
