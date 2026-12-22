import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
    HiOutlineArrowRight,
    HiOutlineRefresh,
    HiOutlineSparkles,
    HiOutlineStatusOffline,
    HiOutlineTag,
    HiOutlineX,
} from "react-icons/hi";
import Hanger from "./brand/Hanger";
import AvaraButton from "./AvaraButton";
import useHoverPill from "../hooks/useHoverPill";

const rise = (index) => ({ "--nf-d": `${index * 60}ms` });

/**
 * Avara UI-styled empty rack & connection error card.
 * Soft elevated tray surface, subtle contour rings, gently swaying hangers on a rail
 * (auto-paused when off-screen), interactive filter removal chips, Avara CTA buttons,
 * and a gliding-pill quick-jump bar.
 */
export default function RackEmptyState({
    mode = "empty", // "empty" | "error"
    offline = false,
    plural = "pieces",
    activeChips = [],
    onClear,
    onRetry,
    onQuickSale,
    other,
}) {
    const shellRef = useRef(null);
    const [live, setLive] = useState(true);
    const { containerProps: quickProps, pillRef: quickPillRef } = useHoverPill();

    useEffect(() => {
        const el = shellRef.current;
        if (!el || typeof IntersectionObserver === "undefined") return;
        const io = new IntersectionObserver(([entry]) => setLive(entry?.isIntersecting ?? true));
        io.observe(el);
        return () => io.disconnect();
    }, []);

    const isError = mode === "error";
    const badgeText = isError
        ? offline
            ? "Offline · Auto-sync ready"
            : "Connection interrupted"
        : activeChips.length > 0
            ? `0 matching ${plural}`
            : "Fresh stock arriving";

    const headingText = isError
        ? offline
            ? "You're offline"
            : "Rack did not load"
        : "Empty hangers";

    const bodyText = isError
        ? offline
            ? "Reconnect to browse live stock and filters — we'll reload this rack automatically as soon as you're back online."
            : "We could not reach the store right now. Check your connection and give the rack another pull."
        : activeChips.length > 0
            ? `No ${plural} match your current filters. Drop a filter below, clear them all, or browse the other rack.`
            : `Nothing is hanging here right now. Check back soon or explore our other rack.`;

    return (
        <section
            ref={shellRef}
            data-nf-paused={!live}
            aria-label={headingText}
            className="relative isolate mx-auto max-w-2xl overflow-hidden rounded-[28px] border border-line/90 bg-white/85 dark:bg-[#2a2825]/85 backdrop-blur-md px-6 py-10 sm:px-12 sm:py-14 text-center shadow-[0_1px_2px_rgb(28_26_23/0.04),0_22px_54px_-28px_rgb(28_26_23/0.22)] dark:shadow-[0_1px_2px_rgb(0_0_0/0.28),0_24px_56px_-26px_rgb(0_0_0/0.55)]"
        >
            {/* Soft Avara ambient glow & delicate contour rings */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-0 -z-10 h-56 w-80 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#dfd9cf]/55 dark:bg-[#ece8e1]/[0.07] blur-3xl"
            />
            <svg
                viewBox="0 0 600 280"
                preserveAspectRatio="xMidYMid slice"
                aria-hidden="true"
                className="nf-loop pointer-events-none absolute inset-0 -z-10 size-full opacity-75 [mask-image:radial-gradient(ellipse_78%_75%_at_50%_42%,#000_25%,transparent_100%)] [animation:nf-drift_26s_ease-in-out_infinite_alternate]"
            >
                <g fill="none" className="stroke-[#1c1a17]/[0.07] dark:stroke-[#ece8e1]/[0.07]">
                    <ellipse cx="300" cy="115" rx="125" ry="62" strokeWidth="1" />
                    <ellipse cx="300" cy="115" rx="195" ry="96" strokeWidth="1" strokeDasharray="4 6" />
                    <ellipse cx="300" cy="115" rx="265" ry="130" strokeWidth="1.2" />
                </g>
            </svg>

            {/* Illuminated visual stage */}
            <div className="nf-rise flex justify-center" style={rise(0)}>
                {isError ? (
                    <div className="relative inline-flex items-center justify-center rounded-[22px] border border-line/80 bg-[#f4f0e8]/90 dark:bg-[#22211f]/90 px-8 py-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                        <span
                            aria-hidden="true"
                            className="nf-loop absolute size-16 rounded-full bg-hot/15 dark:bg-rose-400/15 [animation:nf-ripple_2.6s_ease-out_infinite]"
                        />
                        <span className="relative grid size-14 place-items-center rounded-full bg-white dark:bg-[#2e2c28] border border-line shadow-sm text-hot dark:text-rose-400">
                            <HiOutlineStatusOffline className="size-7" aria-hidden="true" />
                        </span>
                    </div>
                ) : (
                    <div className="relative inline-flex flex-col items-center rounded-[22px] border border-line/80 bg-[#f4f0e8]/90 dark:bg-[#22211f]/90 px-8 sm:px-10 pt-5 pb-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                        {/* Brushed clothes rail rod */}
                        <span
                            aria-hidden="true"
                            className="absolute inset-x-5 top-[31px] h-[2px] rounded-full bg-gradient-to-r from-transparent via-[#1c1a17]/30 to-transparent dark:via-[#ece8e1]/30"
                        />
                        <div className="relative flex items-start gap-4 sm:gap-7" aria-hidden="true">
                            <Hanger className="w-14 sm:w-[68px] text-[#1c1a17]/25 dark:text-[#ece8e1]/22 -rotate-2" />
                            <Hanger
                                className="nf-loop w-16 sm:w-[76px] text-[#1c1a17]/80 dark:text-[#ece8e1]/85 origin-[50%_18%] [animation:nf-sway_3.8s_ease-in-out_infinite]"
                            />
                            <Hanger className="w-14 sm:w-[68px] text-[#1c1a17]/25 dark:text-[#ece8e1]/22 rotate-2" />
                        </div>
                    </div>
                )}
            </div>

            {/* Eyebrow pill */}
            <div className="nf-rise mt-6 flex justify-center" style={rise(1)}>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-[#f4f0e8]/90 dark:bg-[#22211f]/90 px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#4d4943] dark:text-[#b8b2a8]">
                    <span
                        aria-hidden="true"
                        className={`size-1.5 rounded-full ${isError ? "bg-hot dark:bg-rose-400" : "bg-[#1c1a17]/60 dark:bg-[#ece8e1]/60"}`}
                    />
                    {badgeText}
                </span>
            </div>

            {/* Editorial heading & body */}
            <h2
                className="nf-rise display mt-4 text-[32px] sm:text-[42px] leading-[1.05] text-slate-900 dark:text-[#ece8e1]"
                style={rise(2)}
            >
                {headingText}
            </h2>
            <p
                className="nf-rise mx-auto mt-3 max-w-md text-[15px] sm:text-[16px] leading-relaxed text-slate-600 dark:text-[#b8b2a8]"
                style={rise(3)}
            >
                {bodyText}
            </p>

            {/* One-tap removable active filter pills right inside the card */}
            {!isError && activeChips.length > 0 && (
                <div className="nf-rise mt-5 flex flex-wrap items-center justify-center gap-2" style={rise(4)}>
                    {activeChips.map((chip) => (
                        <button
                            key={chip.key}
                            type="button"
                            onClick={chip.remove}
                            aria-label={`Remove filter: ${chip.label}`}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-line bg-[#f7f5f0] dark:bg-[#22211f] px-3 py-1 text-[12.5px] font-semibold text-slate-800 dark:text-[#e0dbd2] hover:border-[#1c1a17] dark:hover:border-[#ece8e1] hover:bg-[#efebe3] dark:hover:bg-[#32302c] transition-colors cursor-pointer"
                        >
                            <span>{chip.label}</span>
                            <HiOutlineX className="size-3.5 opacity-65" aria-hidden="true" />
                        </button>
                    ))}
                </div>
            )}

            {/* Avara UI primary & secondary actions */}
            <div
                className="nf-rise mt-7 flex flex-col sm:flex-row items-center justify-center gap-3"
                style={rise(5)}
            >
                {isError ? (
                    <AvaraButton
                        variant="shine-sweep"
                        onClick={onRetry}
                        iconLeft={<HiOutlineRefresh className="size-4" aria-hidden="true" />}
                        className="w-full sm:w-auto !h-[48px] !px-7 text-[14px]"
                    >
                        Try again
                    </AvaraButton>
                ) : (
                    <>
                        {activeChips.length > 0 && (
                            <AvaraButton
                                variant="shine-sweep"
                                onClick={onClear}
                                className="w-full sm:w-auto !h-[48px] !px-7 text-[14px]"
                            >
                                Clear filters
                            </AvaraButton>
                        )}
                        {other && (
                            <AvaraButton
                                to={other.to}
                                variant="slide-bg"
                                className="!w-full sm:!w-auto !min-h-[48px] !px-6 text-[14px]"
                            >
                                <span>{other.label}</span>
                                <HiOutlineArrowRight
                                    className="size-4 shrink-0 transition-transform duration-300 group-hover:translate-x-0.5"
                                    aria-hidden="true"
                                />
                            </AvaraButton>
                        )}
                    </>
                )}
            </div>

            {/* Avara gliding-pill quick suggestions */}
            {!isError && (
                <div className="nf-rise mt-8 flex flex-col items-center" style={rise(6)}>
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-[#9c968d]">
                        Or jump straight to
                    </p>
                    <div
                        {...quickProps}
                        className="relative inline-flex flex-wrap items-center justify-center gap-1 rounded-[20px] bg-[#efebe3]/90 dark:bg-[#22211f]/90 p-1.5 border border-line/60"
                    >
                        <span
                            ref={quickPillRef}
                            aria-hidden="true"
                            className="pointer-events-none absolute left-0 top-0 rounded-full bg-[#1c1a17]/[0.08] dark:bg-[#ece8e1]/[0.1] opacity-0"
                        />
                        {onQuickSale && (
                            <button
                                type="button"
                                data-pill
                                onClick={onQuickSale}
                                className="relative z-10 inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold text-[#1c1a17] dark:text-[#e0dbd2]"
                            >
                                <HiOutlineTag className="size-3.5 text-hot dark:text-rose-400" aria-hidden="true" />
                                <span>On sale {plural}</span>
                            </button>
                        )}
                        {onClear && (
                            <button
                                type="button"
                                data-pill
                                onClick={onClear}
                                className="relative z-10 inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold text-[#1c1a17] dark:text-[#e0dbd2]"
                            >
                                <HiOutlineSparkles className="size-3.5 opacity-75" aria-hidden="true" />
                                <span>All {plural}</span>
                            </button>
                        )}
                        <Link
                            to="/size-guide"
                            data-pill
                            className="relative z-10 inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold text-[#1c1a17] dark:text-[#e0dbd2]"
                        >
                            <span>Size guide</span>
                        </Link>
                    </div>
                </div>
            )}
        </section>
    );
}
