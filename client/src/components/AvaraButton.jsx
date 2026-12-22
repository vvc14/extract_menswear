import React, { useState, useCallback, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { HiOutlineArrowRight, HiOutlineArrowLeft } from "react-icons/hi";

// ==========================================
// AVARA BUTTONS (adapted from avaraui.com/docs/reactjs/button)
// Pill buttons (or React Router Links when `to` is passed) with click ripple,
// loading spinner, and variant animations:
//  - "slide-icon":         Sliding circular arrow icon (SlideButton effect="icon")
//  - "spin-border":        Single conic spinning border + rising liquid fill (GlowingBorder outline)
//  - "shine-sweep":        Glossy auto-sweeping glare pill (GlowingBorder shine-sweep)
//  - "beacon-radar-pulse": Smooth aura beacon pulse + rising liquid fill
//  - "slide-text":         Rolling text pill (SlideButton effect="text")
//  - "back-pill":          Soft pill with gliding left arrow (IconButton)
//  - "icon-circle":        Compact circular icon toggle with micro-motion (IconButton)
// ==========================================

const cn = (...classes) => classes.filter(Boolean).join(" ");
const EASE = "ease-[cubic-bezier(0.22,1,0.36,1)]";

function Spinner({ className = "size-4" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={cn("animate-spin shrink-0", className)}
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeOpacity="0.25"
      />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function useRipples(disabled, onClick) {
  const [ripples, setRipples] = useState([]);
  const timersRef = useRef(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  const handleClick = useCallback(
    (e) => {
      if (disabled) {
        e.preventDefault();
        return;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height);
      const x = e.clientX ? e.clientX - rect.left - size / 2 : rect.width / 2 - size / 2;
      const y = e.clientY ? e.clientY - rect.top - size / 2 : rect.height / 2 - size / 2;
      const id = Date.now() + Math.random();
      setRipples((prev) => [...prev, { id, x, y, size }]);
      const t = window.setTimeout(() => {
        timersRef.current.delete(t);
        setRipples((prev) => prev.filter((r) => r.id !== id));
      }, 700);
      timersRef.current.add(t);
      onClick?.(e);
    },
    [disabled, onClick],
  );

  return { ripples, handleClick };
}

function RippleLayer({ ripples, colorClass }) {
  if (!ripples.length) return null;
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[inherit]"
    >
      {ripples.map((r) => (
        <span
          key={r.id}
          className={cn("absolute rounded-full animate-avara-ripple", colorClass)}
          style={{ left: r.x, top: r.y, width: r.size, height: r.size }}
        />
      ))}
    </span>
  );
}

const AvaraButton = React.forwardRef(function AvaraButton(
  {
    variant = "slide-icon",
    spinDirection = "cw",
    inverted: invertedProp = false,
    loading = false,
    disabled = false,
    to,
    icon,
    iconLeft,
    iconRight,
    children,
    className,
    onClick,
    type = "button",
    ...props
  },
  ref,
) {
  const isDisabled = Boolean(disabled || loading);
  const { ripples, handleClick } = useRipples(isDisabled, onClick);
  const beamRef = useRef(null);
  const Comp = to ? Link : "button";
  const compProps = to
    ? { to, "aria-disabled": isDisabled || undefined, tabIndex: isDisabled ? -1 : undefined }
    : { type, disabled: isDisabled };

  // Lock spinning border beams to the same global clock and pause GPU spin while off-screen
  useEffect(() => {
    if (isDisabled || (variant !== "spin-border" && variant !== "spin-border-dark")) return;
    const el = beamRef.current;
    if (!el || typeof el.getAnimations !== "function") return;
    const sync = () => {
      const anim = el.getAnimations()[0];
      if (!anim) return;
      const now = Number(document.timeline?.currentTime ?? performance.now());
      anim.currentTime = ((now % 3000) + 3000) % 3000;
    };
    sync();
    const raf = requestAnimationFrame(sync);
    let io = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(([entry]) => {
        el.style.animationPlayState = entry.isIntersecting ? "running" : "paused";
        if (entry.isIntersecting) sync();
      });
      io.observe(el.parentElement || el);
    }
    return () => {
      cancelAnimationFrame(raf);
      io?.disconnect();
    };
  }, [isDisabled, variant, spinDirection]);

  // ── 1. Slide Icon Pill (primary forward CTA: Continue, Sign In) ──
  if (variant === "slide-icon") {
    const activeIcon = icon || <HiOutlineArrowRight className="size-4" aria-hidden="true" />;
    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        onClick={handleClick}
        className={cn(
          `group relative inline-flex h-[52px] w-full items-center justify-center overflow-hidden rounded-full px-10 sm:px-12 text-[15px] font-semibold tracking-[0.03em] transition-[background-color,color,box-shadow,transform] duration-500 ${EASE}`,
          "bg-[#1c1a17] text-[#f7f5f0] hover:bg-[#000000] dark:bg-[#ece8e1] dark:text-[#12110f] dark:hover:bg-[#ffffff]",
          "shadow-[0_1px_2px_rgba(28,26,23,0.08),0_12px_30px_-14px_rgba(28,26,23,0.38)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.3),0_12px_30px_-14px_rgba(0,0,0,0.6)]",
          "active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none",
          className,
        )}
        {...props}
      >
        {/* Sliding Left Icon Badge (glides in on hover) */}
        {!loading && (
          <span
            aria-hidden="true"
            className={cn(
              `pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 grid size-8 place-items-center rounded-full bg-[#f7f5f0] text-[#1c1a17] dark:bg-[#12110f] dark:text-[#ece8e1]`,
              `-translate-x-10 opacity-0 blur-[2px] group-hover:translate-x-0 group-hover:opacity-100 group-hover:blur-0 transition-[transform,opacity,filter] duration-500 ${EASE} motion-reduce:transition-none z-20`,
            )}
          >
            {activeIcon}
          </span>
        )}

        {/* Label */}
        <span
          className={cn(
            `relative z-10 inline-flex items-center justify-center gap-2.5 whitespace-nowrap transition-transform duration-500 ${EASE} motion-reduce:transition-none`,
            !loading && "group-hover:translate-x-1.5",
          )}
        >
          {loading && <Spinner className="size-4" />}
          <span>{children}</span>
        </span>

        {/* Initial Right Icon Badge (glides out on hover) */}
        {!loading && (
          <span
            aria-hidden="true"
            className={cn(
              `pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 grid size-8 place-items-center rounded-full bg-[#f7f5f0]/15 text-[#f7f5f0] dark:bg-[#12110f]/12 dark:text-[#12110f]`,
              `group-hover:translate-x-10 group-hover:opacity-0 group-hover:blur-[2px] transition-[transform,opacity,filter] duration-500 ${EASE} motion-reduce:transition-none z-20`,
            )}
          >
            {activeIcon}
          </span>
        )}

        <RippleLayer
          ripples={ripples}
          colorClass="bg-[#f7f5f0]/20 dark:bg-[#12110f]/15"
        />
      </button>
    );
  }

  // ── 2. Animated Spin-Border Pill (light pill w/ dark beam, or dark pill w/ white beam) ──
  if (variant === "spin-border" || variant === "spin-border-dark") {
    const inverted = variant === "spin-border-dark";
    const trailing =
      iconRight !== undefined
        ? iconRight
        : !loading && !icon && !iconLeft ? (
            <HiOutlineArrowRight
              className={`size-4 transition-transform duration-300 group-hover:translate-x-1 ${EASE}`}
              aria-hidden="true"
            />
          ) : null;
    const widthClass = className && /\bw-/.test(className) ? "" : "w-full";
    return (
      <div
        className={cn(
          `group relative isolate inline-flex rounded-full p-[2px] overflow-hidden transition-opacity duration-300`,
          widthClass,
          inverted
            ? "bg-[#35322d] dark:bg-[#cbc5b8] shadow-[0_1px_2px_rgba(28,26,23,0.12),0_14px_32px_-14px_rgba(28,26,23,0.45)]"
            : "bg-[#d8d2c6] dark:bg-[#3a3630] shadow-[0_1px_2px_rgba(28,26,23,0.06),0_12px_30px_-14px_rgba(28,26,23,0.28)]",
          isDisabled && "opacity-50 pointer-events-none",
          className,
        )}
      >
        {/* Single Conic Spinning Border beam: ccw wraps an identical CW beam in scaleX(-1) for exact mirror symmetry */}
        {!isDisabled && (
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-0 group-hover:opacity-0 transition-opacity duration-300",
              spinDirection === "ccw" && "-scale-x-100",
            )}
          >
            <span
              ref={beamRef}
              className={cn(
                "block absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[350%] aspect-square animate-[spin_3s_linear_infinite] motion-reduce:animate-none",
                inverted
                  ? "bg-[conic-gradient(from_0deg,transparent_60%,#ffffff_84%,#ffffff_100%)] dark:bg-[conic-gradient(from_0deg,transparent_60%,#1c1a17_84%,#1c1a17_100%)]"
                  : "bg-[conic-gradient(from_0deg,transparent_60%,#1c1a17_84%,#1c1a17_100%)] dark:bg-[conic-gradient(from_0deg,transparent_60%,#ece8e1_84%,#ece8e1_100%)]",
              )}
            />
          </span>
        )}

        <Comp
          ref={ref}
          {...compProps}
          onClick={handleClick}
          className={cn(
            `relative z-10 inline-flex h-[48px] w-full items-center justify-center gap-2 overflow-hidden rounded-full px-4 sm:px-7 text-[14px] sm:text-[15px] font-semibold tracking-[0.03em] transition-[background-color,color,transform] duration-500 ${EASE} active:scale-[0.985]`,
            inverted
              ? "bg-[#1c1a17] text-[#f7f5f0] dark:bg-[#dcd6cc] dark:text-[#22211f]"
              : "bg-[#ffffff] text-[#1c1a17] dark:bg-[#302e2a] dark:text-[#dcd6cc]",
          )}
          {...props}
        >
          {/* Rising liquid fill wave on hover */}
          <span
            aria-hidden="true"
            className={cn(
              `pointer-events-none absolute inset-0 z-0 translate-y-full rounded-t-full transition-transform duration-600 ${EASE} group-hover:translate-y-0 group-hover:rounded-none motion-reduce:transition-none`,
              inverted
                ? "bg-[#ffffff] dark:bg-[#22211f]"
                : "bg-[#1c1a17] dark:bg-[#dcd6cc]",
            )}
          />

          <span
            className={cn(
              "relative z-10 inline-flex items-center justify-center gap-2.5 whitespace-nowrap transition-colors duration-300",
              inverted
                ? "group-hover:text-[#1c1a17] dark:group-hover:text-[#ece8e1]"
                : "group-hover:text-[#f7f5f0] dark:group-hover:text-[#12110f]",
            )}
          >
            {loading ? <Spinner className="size-4" /> : iconLeft || icon}
            <span>{children}</span>
            {!loading && trailing}
          </span>

          <RippleLayer
            ripples={ripples}
            colorClass={
              inverted
                ? "bg-[#1c1a17]/15 dark:bg-[#ece8e1]/20"
                : "bg-[#f7f5f0]/20 dark:bg-[#12110f]/15"
            }
          />
        </Comp>
      </div>
    );
  }

  // ── 2d. Social Login Pill (AvaraUI Social Login button) ──
  if (variant === "social") {
    return (
      <Comp
        ref={ref}
        {...compProps}
        onClick={handleClick}
        className={cn(
          `group relative inline-flex h-12 w-full items-center justify-center gap-3 overflow-hidden rounded-full px-6 text-[14px] font-semibold transition-[background-color,color,border-color,box-shadow,transform] duration-400 ${EASE}`,
          "bg-[#ffffff] text-[#1c1a17] border border-[#1c1a17]/14 hover:bg-[#efebe3] hover:border-[#1c1a17]/25",
          "dark:bg-[#292724] dark:text-[#e0dbd2] dark:border-[#dcd6cc]/16 dark:hover:bg-[#35332f] dark:hover:border-[#dcd6cc]/28",
          "shadow-[0_1px_2px_rgba(28,26,23,0.05),0_12px_28px_-14px_rgba(28,26,23,0.22)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.3),0_12px_28px_-14px_rgba(0,0,0,0.55)]",
          "active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none",
          className,
        )}
        {...props}
      >
        <span className="relative z-10 inline-flex items-center justify-center gap-2.5 whitespace-nowrap">
          {loading ? (
            <Spinner className="size-4" />
          ) : (
            (iconLeft || icon) && (
              <span className={`inline-flex shrink-0 transition-transform duration-300 group-hover:scale-110 ${EASE}`}>
                {iconLeft || icon}
              </span>
            )
          )}
          <span>{children}</span>
        </span>
        <RippleLayer
          ripples={ripples}
          colorClass="bg-[#1c1a17]/12 dark:bg-[#ffffff]/15"
        />
      </Comp>
    );
  }

  // ── 2b. Glossy Shine Sweep Pill (solid accent with continuous diagonal glare sweep) ──
  if (variant === "shine-sweep") {
    return (
      <Comp
        ref={ref}
        {...compProps}
        onClick={handleClick}
        className={cn(
          `group relative inline-flex h-[52px] items-center justify-center gap-2.5 overflow-hidden rounded-full px-7 text-[15px] font-semibold tracking-[0.03em] transition-[background-color,color,box-shadow,transform] duration-500 ${EASE}`,
          "bg-[#1c1a17] text-[#f7f5f0] hover:bg-[#000000] dark:bg-[#ece8e1] dark:text-[#12110f] dark:hover:bg-[#ffffff]",
          "shadow-[0_1px_2px_rgba(28,26,23,0.08),0_14px_32px_-14px_rgba(28,26,23,0.45)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.3),0_14px_32px_-14px_rgba(0,0,0,0.65)]",
          "active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none",
          className,
        )}
        {...props}
      >
        {/* Continuous auto-sweeping glossy glare beam */}
        {!isDisabled && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/45 dark:via-black/20 to-transparent animate-avara-shine motion-reduce:animate-none z-10"
          />
        )}

        <span className="relative z-20 inline-flex items-center justify-center gap-2.5 whitespace-nowrap">
          {loading ? <Spinner className="size-4" /> : iconLeft || icon}
          <span>{children}</span>
          {!loading && iconRight}
        </span>

        <RippleLayer
          ripples={ripples}
          colorClass="bg-[#f7f5f0]/20 dark:bg-[#12110f]/15"
        />
      </Comp>
    );
  }

  // ── 2c. Smooth Aura Beacon Pulse Pill ──
  if (variant === "beacon-radar-pulse") {
    return (
      <div
        className={cn(
          "group relative isolate inline-flex items-center justify-center rounded-full",
          isDisabled && "opacity-50 pointer-events-none",
          className,
        )}
      >
        {!isDisabled && (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 -z-10 rounded-full bg-[#1c1a17]/30 dark:bg-[#ece8e1]/30 animate-[ping_2.2s_cubic-bezier(0,0,0.2,1)_infinite] motion-reduce:animate-none"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-1 -z-20 rounded-full bg-[#1c1a17]/15 dark:bg-[#ece8e1]/15 blur-md animate-pulse motion-reduce:animate-none"
            />
          </>
        )}

        <Comp
          ref={ref}
          {...compProps}
          onClick={handleClick}
          className={cn(
            `relative z-10 inline-flex h-[52px] w-full items-center justify-center gap-2.5 overflow-hidden rounded-full border border-line px-7 text-[15px] font-semibold tracking-[0.03em] transition-[background-color,color,transform] duration-500 ${EASE} active:scale-[0.98]`,
            "bg-[#ffffff] text-[#1c1a17] dark:bg-[#302e2a] dark:text-[#dcd6cc] shadow-[0_1px_2px_rgba(28,26,23,0.06),0_12px_28px_-14px_rgba(28,26,23,0.26)]",
          )}
          {...props}
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 z-0 translate-y-full rounded-t-full bg-[#1c1a17] dark:bg-[#dcd6cc] transition-transform duration-500 ${EASE} group-hover:translate-y-0 group-hover:rounded-none motion-reduce:transition-none`}
          />
          <span className="relative z-10 inline-flex items-center justify-center gap-2.5 whitespace-nowrap transition-colors duration-300 group-hover:text-[#f7f5f0] dark:group-hover:text-[#22211f]">
            {loading ? <Spinner className="size-4" /> : iconLeft || icon}
            <span>{children}</span>
            {!loading && iconRight}
          </span>
          <RippleLayer
            ripples={ripples}
            colorClass="bg-[#f7f5f0]/20 dark:bg-[#12110f]/15"
          />
        </Comp>
      </div>
    );
  }

  // ── 2e. Horizontal Slide Background Wipe Pill (AvaraUI SlideButton effect="bg") ──
  if (variant === "slide-bg") {
    return (
      <Comp
        ref={ref}
        {...compProps}
        onClick={handleClick}
        className={cn(
          `group relative inline-flex min-h-[46px] w-full items-center justify-between gap-3 overflow-hidden rounded-full border px-4 py-2 text-[14px] font-semibold transition-[border-color,box-shadow,transform] duration-500 ${EASE}`,
          invertedProp
            ? "border-[#f7f5f0]/26 bg-[#ffffff]/[0.09] backdrop-blur-md text-[#f2eee7] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] hover:border-[#f7f5f0]"
            : "border-[#1c1a17]/15 bg-[#ffffff] text-[#1c1a17] shadow-[0_1px_2px_rgba(28,26,23,0.04)] hover:border-[#1c1a17]",
          "active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none",
          className,
        )}
        {...props}
      >
        {/* Horizontal left-to-right background wipe layer */}
        <span
          aria-hidden="true"
          className={cn(
            `pointer-events-none absolute inset-0 z-0 -translate-x-full transition-transform duration-500 ${EASE} group-hover:translate-x-0 motion-reduce:transition-none`,
            invertedProp ? "bg-[#f7f5f0]" : "bg-[#1c1a17]",
          )}
        />

        <span
          className={cn(
            `relative z-10 flex w-full items-center justify-between gap-2 transition-colors duration-400 ${EASE}`,
            invertedProp
              ? "group-hover:text-[#1c1a17]"
              : "group-hover:text-[#f7f5f0]",
          )}
        >
          {children}
        </span>

        <RippleLayer
          ripples={ripples}
          colorClass={invertedProp ? "bg-[#1c1a17]/15" : "bg-[#f7f5f0]/20"}
        />
      </Comp>
    );
  }

  // ── 3. Rolling Slide-Text Pill (Forgot password?, Resend code) ──
  if (variant === "slide-text") {
    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        onClick={handleClick}
        className={cn(
          `group relative inline-flex min-h-[44px] sm:min-h-[38px] items-center justify-center overflow-hidden rounded-full px-4 text-[13px] font-semibold transition-[background-color,color,transform] duration-300 ${EASE}`,
          "bg-[#1c1a17]/[0.06] text-[#1c1a17] hover:bg-[#1c1a17]/[0.12] dark:bg-[#ece8e1]/[0.1] dark:text-[#ece8e1] dark:hover:bg-[#ece8e1]/[0.18]",
          "active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none",
          className,
        )}
        {...props}
      >
        <span aria-hidden="true" className="invisible inline-flex items-center gap-1.5 whitespace-nowrap">
          {loading && <Spinner className="size-3.5" />}
          {children}
        </span>

        <span
          className={cn(
            `absolute inset-0 inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-transform duration-400 ${EASE} motion-reduce:transition-none`,
            !loading && "group-hover:-translate-y-full",
          )}
        >
          {loading && <Spinner className="size-3.5" />}
          {children}
        </span>

        {!loading && (
          <span
            aria-hidden="true"
            className={`absolute inset-0 inline-flex items-center justify-center gap-1.5 whitespace-nowrap translate-y-full transition-transform duration-400 ${EASE} motion-reduce:transition-none group-hover:translate-y-0`}
          >
            {children}
          </span>
        )}

        <RippleLayer
          ripples={ripples}
          colorClass="bg-[#1c1a17]/15 dark:bg-[#ece8e1]/20"
        />
      </button>
    );
  }

  // ── 4. Back Pill (Change email, Back to password, Cancel reset) ──
  if (variant === "back-pill") {
    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        onClick={handleClick}
        className={cn(
          `group relative inline-flex min-h-[44px] sm:min-h-[38px] items-center gap-2 overflow-hidden rounded-full pl-3 pr-4 text-[13px] font-semibold transition-[background-color,color,transform] duration-300 ${EASE}`,
          "bg-[#1c1a17]/[0.06] text-[#1c1a17] hover:bg-[#1c1a17]/[0.12] dark:bg-[#ece8e1]/[0.1] dark:text-[#ece8e1] dark:hover:bg-[#ece8e1]/[0.18]",
          "active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none",
          className,
        )}
        {...props}
      >
        <HiOutlineArrowLeft
          className={`relative z-10 size-4 transition-transform duration-300 group-hover:-translate-x-1 ${EASE}`}
          aria-hidden="true"
        />
        <span className="relative z-10 whitespace-nowrap">{children}</span>
        <RippleLayer
          ripples={ripples}
          colorClass="bg-[#1c1a17]/15 dark:bg-[#ece8e1]/20"
        />
      </button>
    );
  }

  // ── 5. Circular Icon Button (Show / hide password) ──
  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      onClick={handleClick}
      className={cn(
        `group relative grid size-11 sm:size-10 place-items-center overflow-hidden rounded-full transition-[background-color,color,transform] duration-300 ${EASE}`,
        "text-[#4d4943] hover:bg-[#1c1a17]/[0.08] hover:text-[#1c1a17] dark:text-[#b8b2a8] dark:hover:bg-[#ece8e1]/[0.14] dark:hover:text-[#ece8e1]",
        "active:scale-[0.92] disabled:opacity-50 disabled:pointer-events-none",
        className,
      )}
      {...props}
    >
      <span
        className={`relative z-10 transition-transform duration-300 group-hover:scale-110 ${EASE}`}
      >
        {icon || children}
      </span>
      <RippleLayer
        ripples={ripples}
        colorClass="bg-[#1c1a17]/15 dark:bg-[#ece8e1]/20"
      />
    </button>
  );
});

export default AvaraButton;
