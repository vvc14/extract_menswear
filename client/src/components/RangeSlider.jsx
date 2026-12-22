import { useEffect, useRef, useState } from "react";

// Adapted from Avara UI Range Slider ("pill" variant — https://avaraui.com/r/range-slider.json)
// Tall vertical pill thumbs over a soft rounded well, pill-shaped distribution histogram,
// optional scale marks, native pointer capture (mouse/touch/pen), keyboard support, and
// onValueCommit on release so dragging stays smooth without spamming API calls.

const cn = (...classes) => classes.filter(Boolean).join(" ");
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const decimals = (n) => {
    const s = String(n);
    return s.includes(".") ? s.split(".")[1].length : 0;
};

// Rail inset matches `inset-x-2.5` (0.625rem) so the 14px pill thumbs never overflow the track edges
const RAIL_INSET = "0.625rem";
const railEdge = (p) => `calc(${RAIL_INSET} + (100% - 2 * ${RAIL_INSET}) * ${p / 100})`;

export default function RangeSlider({
    value,
    min = 0,
    max = 100,
    step = 1,
    onValueChange,
    onValueCommit,
    format = String,
    label = "Price range",
    marks = [],
    histogram = [],
    disabled = false,
    className = "",
}) {
    const isRange = Array.isArray(value);
    const vals = isRange ? value : [value];
    const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
    const [dragging, setDragging] = useState(null);
    const draggingRef = useRef(null);
    const pointerIdRef = useRef(null);
    const trackRef = useRef(null);
    const latestValsRef = useRef(vals);
    useEffect(() => {
        latestValsRef.current = vals;
    });

    const span = max - min || 1;
    const pct = (v) => clamp(((v - min) / span) * 100, 0, 100);

    const snap = (v) => {
        const n = Math.round((v - min) / safeStep) * safeStep + min;
        return clamp(Number(n.toFixed(decimals(safeStep))), min, max);
    };

    const computeNext = (i, raw) => {
        const cur = latestValsRef.current;
        const lo = i === 1 ? cur[0] : min;
        const hi = i === 0 && cur.length === 2 ? cur[1] : max;
        const next = [...cur];
        next[i] = clamp(snap(raw), lo, hi);
        return next;
    };

    const setThumb = (i, raw, commit = false) => {
        const cur = latestValsRef.current;
        const next = computeNext(i, raw);
        const changed = next[i] !== cur[i];
        if (changed) {
            latestValsRef.current = next;
            onValueChange?.(isRange ? [next[0], next[1]] : next[0]);
        }
        if (commit) {
            onValueCommit?.(isRange ? [next[0], next[1]] : next[0]);
        }
    };

    // Nearest thumb wins; when both thumbs are stacked, allow moving away from min/max without deadlocking
    const nearest = (v) => {
        const cur = latestValsRef.current;
        if (cur.length !== 2) return 0;
        const d0 = Math.abs(v - cur[0]);
        const d1 = Math.abs(v - cur[1]);
        if (d1 < d0) return 1;
        if (d0 < d1) return 0;
        if (cur[0] === cur[1]) {
            if (cur[0] <= min) return 1;
            if (cur[1] >= max) return 0;
            return v >= cur[1] ? 1 : 0;
        }
        return v > cur[1] ? 1 : 0;
    };

    const valueAt = (clientX) => {
        const r = trackRef.current?.getBoundingClientRect();
        if (!r || !r.width) return min;
        return min + clamp((clientX - r.left) / r.width, 0, 1) * span;
    };

    const handlePointerDown = (e) => {
        if (disabled) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        if (pointerIdRef.current !== null) return;
        const v = valueAt(e.clientX);
        const i = nearest(v);
        pointerIdRef.current = e.pointerId;
        draggingRef.current = i;
        try {
            e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
            /* ignore synthetic events */
        }
        setDragging(i);
        setThumb(i, v, false);
        e.currentTarget.querySelectorAll("[role='slider']")[i]?.focus({ preventScroll: true });
    };

    const handlePointerMove = (e) => {
        if (draggingRef.current === null) return;
        if (pointerIdRef.current !== null && e.pointerId !== pointerIdRef.current) return;
        setThumb(draggingRef.current, valueAt(e.clientX), false);
    };

    const handlePointerEnd = (e) => {
        if (draggingRef.current === null) return;
        if (e && pointerIdRef.current !== null && e.pointerId !== pointerIdRef.current) return;
        draggingRef.current = null;
        pointerIdRef.current = null;
        setDragging(null);
        const cur = latestValsRef.current;
        onValueCommit?.(isRange ? [cur[0], cur[1]] : cur[0]);
    };

    const handleKeyDown = (i) => (e) => {
        if (disabled) return;
        const big = Math.max(safeStep, Math.round(span / 10 / safeStep) * safeStep || safeStep);
        const delta = {
            ArrowRight: safeStep,
            ArrowUp: safeStep,
            ArrowLeft: -safeStep,
            ArrowDown: -safeStep,
            PageUp: big,
            PageDown: -big,
        };
        let next;
        if (e.key in delta) next = vals[i] + delta[e.key];
        else if (e.key === "Home") next = min;
        else if (e.key === "End") next = max;
        if (next === undefined) return;
        e.preventDefault();
        setThumb(i, next, true);
    };

    const from = isRange ? vals[0] : min;
    const to = vals[vals.length - 1];
    const fromPct = pct(from);
    const toPct = pct(to);

    const fillStyle = {
        left: isRange ? railEdge(fromPct) : 0,
        right: `calc(100% - ${railEdge(toPct)})`,
    };

    return (
        <div
            className={cn(
                "w-full select-none",
                disabled && "pointer-events-none opacity-45",
                className,
            )}
        >
            {/* Avara-style pill histogram bars above the track */}
            {histogram.length > 0 && (
                <div className="mb-2 flex h-10 items-end justify-between gap-1 px-2.5" aria-hidden="true">
                    {histogram.map((bin, idx) => {
                        const binStart = min + (idx / histogram.length) * span;
                        const binEnd = min + ((idx + 1) / histogram.length) * span;
                        const inRange = binEnd >= from && binStart <= to;
                        const hasItems = (bin.count || 0) > 0;
                        const heightPct = hasItems ? Math.max(22, Math.round((bin.ratio || 0) * 100)) : 12;
                        return (
                            <span
                                key={idx}
                                className={cn(
                                    "flex-1 max-w-[10px] rounded-full transition-colors duration-200 motion-reduce:transition-none",
                                    !hasItems
                                        ? "bg-[#1c1a17]/10 dark:bg-[#ece8e1]/10"
                                        : inRange
                                            ? "bg-[#1c1a17] dark:bg-[#ece8e1]"
                                            : "bg-[#1c1a17]/20 dark:bg-[#ece8e1]/20",
                                )}
                                style={{ height: `${heightPct}%` }}
                            />
                        );
                    })}
                </div>
            )}

            {/* Avara UI "pill" track + tall vertical pill thumbs */}
            <div
                className="relative flex h-11 touch-none items-center cursor-pointer"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                onLostPointerCapture={handlePointerEnd}
            >
                <div className="relative h-9 w-full rounded-[12px] bg-[#efebe3] dark:bg-[#2c2a26]">
                    {/* Active range fill clipped cleanly inside the rounded well */}
                    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]" aria-hidden="true">
                        <div
                            className={cn(
                                "absolute inset-y-0 bg-[#1c1a17]/15 dark:bg-[#ece8e1]/18",
                                dragging === null && "transition-[left,right] duration-200 ease-out motion-reduce:transition-none",
                            )}
                            style={fillStyle}
                        />
                    </div>

                    {/* Inset rail so tall pill thumbs stay cleanly within bounds */}
                    <div ref={trackRef} className="absolute inset-y-0 inset-x-2.5">
                        {vals.map((v, i) => {
                            const isActive = dragging === i;
                            const thumbAria = `${label}${isRange ? (i === 0 ? " minimum" : " maximum") : ""}`;
                            return (
                                <div
                                    key={i}
                                    role="slider"
                                    tabIndex={disabled ? -1 : 0}
                                    aria-label={thumbAria}
                                    aria-orientation="horizontal"
                                    aria-disabled={disabled || undefined}
                                    aria-valuemin={i === 1 ? vals[0] : min}
                                    aria-valuemax={i === 0 && isRange ? vals[1] : max}
                                    aria-valuenow={v}
                                    aria-valuetext={format(v)}
                                    onKeyDown={handleKeyDown(i)}
                                    className={cn(
                                        "absolute top-1/2 -translate-x-1/2 -translate-y-1/2 outline-none ease-out motion-reduce:transition-none",
                                        "h-11 w-[14px] rounded-[8px] bg-[#1c1a17] dark:bg-[#ece8e1]",
                                        "shadow-[0_2px_8px_-1px_rgba(28,26,23,0.45)] dark:shadow-[0_2px_10px_-1px_rgba(236,232,225,0.38)]",
                                        "hover:scale-y-105 focus-visible:ring-4 focus-visible:ring-[#1c1a17]/20 dark:focus-visible:ring-[#ece8e1]/25",
                                        dragging === null
                                            ? "transition-[left,transform] duration-200"
                                            : "transition-transform duration-200",
                                        isActive ? "z-20 scale-y-105 cursor-grabbing" : "z-10 cursor-grab",
                                    )}
                                    style={{ left: `${pct(v)}%` }}
                                />
                            );
                        })}
                    </div>
                </div>
            </div>

            {/* Clean scale ticks under the track */}
            {marks.length > 0 && (
                <div
                    className="mt-1.5 flex items-center justify-between px-0.5 text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400"
                    aria-hidden="true"
                >
                    {marks.map((m, idx) => (
                        <span key={`${m}-${idx}`}>{format(m)}</span>
                    ))}
                </div>
            )}
        </div>
    );
}
