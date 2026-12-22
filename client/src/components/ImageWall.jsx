import React, {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { optimizeImageUrl } from "../utils/imageSrcSet";
import { isLowBandwidth } from "../utils/network";

// ==========================================
// IMAGE WALL (adapted from avaraui.com/r/image-wall.json)
// An infinite staggered wall of cards with a camera hovering over it:
// rests zoomed in on one card, pulls back, glides to the next and settles,
// brightening the focused card while surrounding cards stay softly dimmed.
// Supports infinite 4-way dragging with momentum and direct card clicks.
// ==========================================

const cn = (...classes) => classes.filter(Boolean).join(" ");

const DEFAULT_CARD_W = 240;
const DEFAULT_FRAME_RATIO = 3 / 4;
const DEFAULT_GAP = 16;
const DEFAULT_STAGGER = 60;
const FLIGHT_PULL = 0.64;
const BAND_ZOOM = 0.78;
const PHONE_ZOOM = 0.66;
const CARD_BORDER = 1;
const CARD_PAD = 8;
const CAPTION_H = 20;
const CAPTION_GAP = 6;
const REST_DIM = 0.55;
const FLIGHT_DIM = 0.45 / REST_DIM;
const CENTER_TILE = "0,0";
const SCROLL_SETTLE = 150;

function cardMetrics(cardW, frameRatio) {
  const frameW = cardW - (CARD_BORDER + CARD_PAD) * 2;
  const frameH = Math.round(frameW / frameRatio);
  const cardH =
    CARD_BORDER + CARD_PAD + CAPTION_H + CAPTION_GAP + frameH + CARD_PAD + CARD_BORDER;
  return { cardW, cardH, frameW, frameH };
}

function layout(items, columns, gap, stagger, metrics) {
  const { cardW, cardH } = metrics;
  const colW = cardW + gap;
  if (!items.length) return { placed: [], width: 0, height: 0 };

  // Tag every item with its original index before padding/shifting so clicks and focus
  // callbacks always resolve the exact card even when row 2 is shifted.
  const indexed = items.map((item, idx) => ({ ...item, _sourceIndex: idx }));
  let fullItems = indexed;
  const remainder = indexed.length % columns;
  if (remainder !== 0) {
    fullItems = indexed.concat(indexed.slice(0, columns - remainder));
  }
  if (fullItems.length <= columns && indexed.length > 1) {
    // Shift by 2 when even-length lists alternate pairs (e.g. shirt/trouser) so pairing never breaks
    const shift = indexed.length >= 4 && indexed.length % 2 === 0 ? 2 : 1;
    const shifted = indexed.slice(shift).concat(indexed.slice(0, shift));
    const row2 =
      shifted.length >= columns
        ? shifted.slice(0, columns)
        : Array.from({ length: columns }, (_, i) => shifted[i % shifted.length]);
    fullItems = fullItems.concat(row2);
  }

  const rowsPerCol = Math.ceil(fullItems.length / columns);
  const pattern = [0, 1, 0.42, 1.25, 0.65, 1.1, 0.25, 0.85];
  const colOffsets = Array.from({ length: columns }, (_, c) =>
    stagger > 0 ? Math.round((pattern[c % pattern.length] ?? 0) * stagger) : 0,
  );

  const bottoms = [...colOffsets];
  const placed = fullItems.map((item, i) => {
    const c = i % columns;
    const card = { ...item, left: c * colW, top: bottoms[c] };
    bottoms[c] += cardH + gap;
    return card;
  });

  const height = rowsPerCol * (cardH + gap);
  const width = columns * colW;
  return { placed, width, height };
}

// ------------------------------------------
// Camera flights on the Web Animations API
// ------------------------------------------
const EASE_CSS = {
  linear: "linear",
  in1: "cubic-bezier(0.33333, 0, 0.66667, 0.33333)",
  out1: "cubic-bezier(0.33333, 0.66667, 0.66667, 1)",
  in2: "cubic-bezier(0.33333, 0, 0.66667, 0)",
  out2: "cubic-bezier(0.33333, 1, 0.66667, 1)",
};

const EASE_FN = {
  linear: (p) => p,
  in1: (p) => p * p,
  out1: (p) => 1 - (1 - p) * (1 - p),
  in2: (p) => p * p * p,
  out2: (p) => 1 - (1 - p) * (1 - p) * (1 - p),
};

function inOut(from, to, t0, t1, power) {
  return [
    { at: t0, value: from, ease: power === 1 ? "in1" : "in2" },
    { at: (t0 + t1) / 2, value: (from + to) / 2, ease: power === 1 ? "out1" : "out2" },
    { at: t1, value: to, ease: "linear" },
  ];
}

function valueAt(stops, t) {
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (t < a.at) return a.value;
    if (t < b.at) {
      return a.value + (b.value - a.value) * EASE_FN[a.ease]((t - a.at) / (b.at - a.at));
    }
  }
  return stops[stops.length - 1].value;
}

function fly(canvas, path, on) {
  const ms = path.duration * 1000;
  const cameraAt = (time) => ({
    x: valueAt(path.x, time / 1000),
    y: valueAt(path.y, time / 1000),
    s: valueAt(path.s, time / 1000),
  });
  const frames = (stops, value) =>
    stops.map((stop, i) => ({
      offset: stop.at / path.duration,
      easing: EASE_CSS[stop.ease],
      ...value(stop, i),
    }));
  const options = { duration: ms, fill: "forwards" };
  const animations =
    typeof canvas.animate === "function"
      ? [
          canvas.animate(
            frames(path.x, (stop, i) => ({
              translate: `${stop.value}px ${path.y[i]?.value ?? 0}px`,
            })),
            options,
          ),
          canvas.animate(
            frames(path.s, (stop) => ({ scale: String(stop.value) })),
            options,
          ),
        ]
      : [];

  let state = "running";
  let frame = 0;
  const time = () => Math.min(animations[0]?.currentTime ?? ms, ms);
  const tick = () => {
    if (state !== "running") return;
    on.update(cameraAt(time()));
    frame = requestAnimationFrame(tick);
  };
  const release = () => {
    state = "over";
    cancelAnimationFrame(frame);
    for (const animation of animations) animation.cancel();
  };

  if (animations.length === 0) {
    state = "over";
    on.update(cameraAt(ms));
    on.complete();
  } else {
    frame = requestAnimationFrame(tick);
    Promise.all(animations.map((a) => a.finished)).then(
      () => {
        if (state === "over") return;
        on.complete();
        release();
      },
      () => {},
    );
  }

  return {
    isActive: () => state === "running",
    paused: () => state === "paused",
    pause: () => {
      if (state !== "running") return;
      state = "paused";
      cancelAnimationFrame(frame);
      for (const animation of animations) animation.pause();
      on.update(cameraAt(time()));
    },
    resume: () => {
      if (state !== "paused") return;
      state = "running";
      for (const animation of animations) animation.play();
      frame = requestAnimationFrame(tick);
    },
    kill: () => {
      if (state === "over") return;
      on.freeze(cameraAt(time()));
      release();
    },
  };
}

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// ------------------------------------------
// Card
// ------------------------------------------
const WallCard = React.memo(function WallCard({
  card,
  left,
  top,
  copy,
  metrics,
  dim = REST_DIM,
  isFocus,
  isCenter,
  highlightFocus = true,
  cardShadow = false,
  hasItemClick = false,
}) {
  const activeFocus = highlightFocus && (cardShadow ? isFocus : Boolean(isCenter));
  const activeCenter = highlightFocus && isCenter;
  const opacity = highlightFocus ? (activeFocus ? 1 : dim) : 1;
  const filter =
    cardShadow && highlightFocus ? (activeFocus ? "none" : "grayscale(25%)") : "none";
  const transform =
    cardShadow && highlightFocus
      ? activeFocus
        ? activeCenter
          ? "scale(1.03)"
          : "scale(1.015)"
        : "none"
      : "none";
  const zIndex = highlightFocus ? (activeCenter ? 14 : activeFocus ? 10 : 1) : 1;
  const boxShadow =
    cardShadow && highlightFocus && activeFocus
      ? "0 20px 40px -20px rgb(28 26 23 / 0.28)"
      : undefined;

  return (
    <figure
      aria-hidden={copy || undefined}
      data-card
      data-card-x={left}
      data-card-y={top}
      className={cn(
        "group absolute flex flex-col gap-[6px] overflow-hidden border border-line bg-[var(--surface)] p-[8px] select-none duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
        cardShadow ? "transition-[opacity,transform,filter,box-shadow]" : "transition-opacity",
        hasItemClick
          ? "pointer-events-auto cursor-pointer hover:!opacity-100 hover:!filter-none"
          : "pointer-events-none",
        cardShadow && "shadow-[0_1px_2px_rgba(28,26,23,0.05),0_10px_28px_-14px_rgba(28,26,23,0.18)]",
      )}
      style={{
        left,
        top,
        width: metrics.cardW,
        height: metrics.cardH,
        opacity,
        filter,
        transform,
        zIndex,
        boxShadow,
      }}
    >
      <figcaption
        className={cn(
          "flex h-[20px] shrink-0 items-center justify-between gap-2 px-0.5 text-[12px] leading-none select-none transition-colors duration-300",
          activeFocus
            ? "font-semibold text-[#1c1a17] dark:text-[#dcd6cc]"
            : "font-medium text-[#45413b] dark:text-[#a29c92]",
        )}
      >
        <span className="truncate">{card.title}</span>
        {card.subtitle && (
          <span className="shrink-0 tabular-nums font-medium">{card.subtitle}</span>
        )}
      </figcaption>
      <div
        className="relative min-h-0 overflow-hidden bg-[var(--page-alt)] select-none"
        style={{ height: metrics.frameH }}
      >
        <img
          src={optimizeImageUrl(card.image, 560)}
          srcSet={card.srcSet}
          sizes={`${metrics.frameW}px`}
          alt={copy ? "" : (card.title || "")}
          width={metrics.frameW}
          height={metrics.frameH}
          loading={activeFocus ? "eager" : "lazy"}
          fetchPriority={activeCenter ? "high" : "low"}
          decoding="async"
          draggable={false}
          className={cn(
            "absolute inset-0 h-full w-full object-cover object-top select-none pointer-events-none transition-transform duration-500 ease-out",
            hasItemClick && "group-hover:scale-[1.04]",
          )}
        />
      </div>
    </figure>
  );
});

// ------------------------------------------
// Wall
// ------------------------------------------
const ImageWallInner = forwardRef(function ImageWallInner(
  {
    items,
    columns = 4,
    gap = DEFAULT_GAP,
    stagger = DEFAULT_STAGGER,
    cardWidth = DEFAULT_CARD_W,
    frameRatio = DEFAULT_FRAME_RATIO,
    interval: intervalProp = 5000,
    intervalTime = 5000,
    order = "serial",
    zoom = 0.92,
    mobileZoom,
    intro = 0,
    anchor,
    onFocus,
    onHaltedChange,
    onItemClick,
    draggable = true,
    drift = false,
    cardDim = REST_DIM,
    highlightFocus: highlightFocusProp = true,
    focus: focusProp,
    cardShadow = true,
    className,
    onMouseEnter,
    onMouseLeave,
    onKeyDown,
    ...props
  },
  ref,
) {
  const interval =
    typeof intervalProp === "boolean" ? (intervalProp ? intervalTime : 0) : intervalProp;
  const highlightFocus = focusProp ?? highlightFocusProp;
  const ax = anchor?.x ?? 0.5;
  const ay = anchor?.y ?? 0.5;

  const metrics = useMemo(() => cardMetrics(cardWidth, frameRatio), [cardWidth, frameRatio]);
  const { placed, width, height } = useMemo(
    () => layout(items, columns, gap, stagger, metrics),
    [items, columns, gap, stagger, metrics],
  );
  const n = placed.length;

  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const cameraRef = useRef({ x: 0, y: 0, s: zoom });
  const flightRef = useRef(null);

  const [focus, setFocus] = useState(0);
  const focusRef = useRef(0);
  const lastCenterIndexRef = useRef(0);
  const [centerKey, setCenterKey] = useState("");
  const centerKeyRef = useRef("");
  const [focusKeys, setFocusKeys] = useState(() => new Set());
  const focusKeysRef = useRef("");
  const [hasInteracted, setHasInteracted] = useState(false);
  const hasInteractedRef = useRef(false);
  const onFocusRef = useRef(onFocus);
  const onHaltedChangeRef = useRef(onHaltedChange);
  const placedRef = useRef(placed);
  const tileRef = useRef({ width, height });
  const metricsRef = useRef(metrics);

  const [flying, setFlying] = useState(false);
  const [hover, setHover] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [tiles, setTiles] = useState(CENTER_TILE);
  const tilesRef = useRef(CENTER_TILE);
  const sizeRef = useRef({ w: 0, h: 0 });

  useLayoutEffect(() => {
    focusRef.current = focus;
    onFocusRef.current = onFocus;
    onHaltedChangeRef.current = onHaltedChange;
    placedRef.current = placed;
    tileRef.current = { width, height };
    metricsRef.current = metrics;
  }, [focus, onFocus, onHaltedChange, placed, width, height, metrics]);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    sizeRef.current = { w: wrap.clientWidth, h: wrap.clientHeight };
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      sizeRef.current = { w: entry.contentRect.width, h: entry.contentRect.height };
    });
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  const cull = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const { x, y, s } = cameraRef.current;
    const { width: tw, height: th } = tileRef.current;
    const { cardW, cardH } = metricsRef.current;
    if (!tw || !th || !s) return;

    let { w, h } = sizeRef.current;
    if (!w || !h) {
      w = wrap.clientWidth;
      h = wrap.clientHeight;
    }
    if (!w || !h) return;

    const margin = cardW;
    const minX = -x / s - margin;
    const maxX = (w - x) / s + margin;
    const minY = -y / s - margin;
    const maxY = (h - y) / s + margin;

    const minDx = Math.floor(minX / tw);
    const maxDx = Math.floor(maxX / tw);
    const minDy = Math.floor(minY / th);
    const maxDy = Math.floor(maxY / th);

    const keep = [];
    for (let dy = minDy; dy <= maxDy; dy++) {
      for (let dx = minDx; dx <= maxDx; dx++) {
        keep.push(`${dx},${dy}`);
      }
    }

    const key = keep.join("|") || CENTER_TILE;
    if (key !== tilesRef.current) {
      tilesRef.current = key;
      setTiles(key);
    }

    if (!highlightFocus) return;

    const centerCanvasX = (w * ax - x) / s;
    const centerCanvasY = (h * ay - y) / s;
    const baseDx = Math.floor(centerCanvasX / tw);
    const baseDy = Math.floor(centerCanvasY / th);
    const placedList = placedRef.current;
    const halfW = cardW / 2;
    const halfH = cardH / 2;

    let centerDist = Infinity;
    let nextCenterKey = "";
    let centerIndex = 0;
    let centerCx = 0;
    let centerCy = 0;

    for (let cdy = baseDy - 1; cdy <= baseDy + 1; cdy++) {
      for (let cdx = baseDx - 1; cdx <= baseDx + 1; cdx++) {
        const offsetX = cdx * tw;
        const offsetY = cdy * th;
        for (let i = 0; i < placedList.length; i++) {
          const card = placedList[i];
          const cx = card.left + offsetX + halfW;
          const cy = card.top + offsetY + halfH;
          const dist = (cx - centerCanvasX) ** 2 + (cy - centerCanvasY) ** 2;
          if (dist < centerDist) {
            centerDist = dist;
            nextCenterKey = `${cdx},${cdy},${i}`;
            centerIndex = i;
            centerCx = cx;
            centerCy = cy;
          }
        }
      }
    }

    const targetTop = { x: centerCx, y: centerCy - (cardH + gap) };
    const targetBottom = { x: centerCx, y: centerCy + (cardH + gap) };
    const targetLeft = { x: centerCx - (cardW + gap), y: centerCy };
    const targetRight = { x: centerCx + (cardW + gap), y: centerCy };

    let topDist = Infinity,
      topKey = "";
    let bottomDist = Infinity,
      bottomKey = "";
    let leftDist = Infinity,
      leftKey = "";
    let rightDist = Infinity,
      rightKey = "";

    for (let cdy = baseDy - 2; cdy <= baseDy + 2; cdy++) {
      for (let cdx = baseDx - 2; cdx <= baseDx + 2; cdx++) {
        const offsetX = cdx * tw;
        const offsetY = cdy * th;
        for (let i = 0; i < placedList.length; i++) {
          const k = `${cdx},${cdy},${i}`;
          if (k === nextCenterKey) continue;
          const card = placedList[i];
          const cx = card.left + offsetX + halfW;
          const cy = card.top + offsetY + halfH;

          const dTop = (cx - targetTop.x) ** 2 + (cy - targetTop.y) ** 2;
          if (dTop < topDist) {
            topDist = dTop;
            topKey = k;
          }
          const dBottom = (cx - targetBottom.x) ** 2 + (cy - targetBottom.y) ** 2;
          if (dBottom < bottomDist) {
            bottomDist = dBottom;
            bottomKey = k;
          }
          const dLeft = (cx - targetLeft.x) ** 2 + (cy - targetLeft.y) ** 2;
          if (dLeft < leftDist) {
            leftDist = dLeft;
            leftKey = k;
          }
          const dRight = (cx - targetRight.x) ** 2 + (cy - targetRight.y) ** 2;
          if (dRight < rightDist) {
            rightDist = dRight;
            rightKey = k;
          }
        }
      }
    }

    const focusList = [nextCenterKey, topKey, bottomKey, leftKey, rightKey].filter(Boolean);
    const focusKeysStr = focusList.slice().sort().join("|");

    if (
      focusKeysStr &&
      (focusKeysStr !== focusKeysRef.current || nextCenterKey !== centerKeyRef.current)
    ) {
      focusKeysRef.current = focusKeysStr;
      centerKeyRef.current = nextCenterKey;
      lastCenterIndexRef.current = centerIndex;
      setCenterKey(nextCenterKey);
      setFocusKeys(new Set(focusList));
    }
  }, [ax, ay, gap, highlightFocus]);

  const paint = useCallback(() => {
    const el = canvasRef.current;
    if (!el) return;
    const { x, y, s } = cameraRef.current;
    el.style.translate = `${x}px ${y}px`;
    el.style.scale = String(s);
    el.style.opacity = "1";
    cull();
  }, [cull]);

  // ---- Interactive 4-way drag / pan, click hit-test & optional ambient drift ----
  const [isDragging, setIsDragging] = useState(false);
  const [isCoasting, setIsCoasting] = useState(false);
  const dragRef = useRef({
    active: false,
    pointerType: "mouse",
    captured: false,
    startX: 0,
    startY: 0,
    camStartX: 0,
    camStartY: 0,
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    vx: 0,
    vy: 0,
    moved: false,
  });
  const momentumAnimRef = useRef(null);
  const driftAnimRef = useRef(null);
  const lastFlightCullRef = useRef(0);

  const startAmbientDrift = useCallback(() => {
    if (!drift || prefersReducedMotion()) return;
    if (momentumAnimRef.current) return;
    if (driftAnimRef.current) cancelAnimationFrame(driftAnimRef.current);

    const dx = typeof drift === "object" ? (drift.x ?? -0.35) : -0.35;
    const dy = typeof drift === "object" ? (drift.y ?? -0.15) : -0.15;

    const tickDrift = () => {
      if (dragRef.current.active) {
        driftAnimRef.current = null;
        return;
      }
      cameraRef.current.x += dx;
      cameraRef.current.y += dy;
      const el = canvasRef.current;
      if (el) {
        el.style.translate = `${cameraRef.current.x}px ${cameraRef.current.y}px`;
      }
      cull();
      driftAnimRef.current = requestAnimationFrame(tickDrift);
    };
    driftAnimRef.current = requestAnimationFrame(tickDrift);
  }, [drift, cull]);

  const hitTestCard = useCallback(
    (clientX, clientY) => {
      const wrap = wrapRef.current;
      const { width: tw, height: th } = tileRef.current;
      const { cardW, cardH } = metricsRef.current;
      if (!wrap || !tw || !th) return -1;

      const rect = wrap.getBoundingClientRect();
      const { x, y, s } = cameraRef.current;
      if (!s) return -1;
      const canvasX = (clientX - rect.left - x) / s;
      const canvasY = (clientY - rect.top - y) / s;
      const baseDx = Math.floor(canvasX / tw);
      const baseDy = Math.floor(canvasY / th);
      const placedList = placedRef.current;

      for (let cdy = baseDy - 1; cdy <= baseDy + 1; cdy++) {
        for (let cdx = baseDx - 1; cdx <= baseDx + 1; cdx++) {
          const offsetX = cdx * tw;
          const offsetY = cdy * th;
          for (let i = 0; i < placedList.length; i++) {
            const c = placedList[i];
            const left = c.left + offsetX;
            const top = c.top + offsetY;
            if (
              canvasX >= left &&
              canvasX <= left + cardW &&
              canvasY >= top &&
              canvasY <= top + cardH
            ) {
              return c._sourceIndex ?? (items.length > 0 ? i % items.length : i);
            }
          }
        }
      }
      return -1;
    },
    [items.length],
  );

  const handlePointerDown = useCallback(
    (e) => {
      if (e.button !== 0) return;
      if (!draggable && !onItemClick) return;
      const isTouch = e.pointerType === "touch";
      if (!isTouch) {
        if (draggable) {
          hasInteractedRef.current = true;
          setHasInteracted(true);
        }
        flightRef.current?.kill();
        setFlying(false);
        if (momentumAnimRef.current) {
          cancelAnimationFrame(momentumAnimRef.current);
          momentumAnimRef.current = null;
          setIsCoasting(false);
        }
        if (driftAnimRef.current) {
          cancelAnimationFrame(driftAnimRef.current);
          driftAnimRef.current = null;
        }
      }

      const d = dragRef.current;
      d.active = true;
      d.pointerType = e.pointerType || "mouse";
      d.captured = false;
      d.startX = e.clientX;
      d.startY = e.clientY;
      d.lastX = e.clientX;
      d.lastY = e.clientY;
      d.camStartX = cameraRef.current.x;
      d.camStartY = cameraRef.current.y;
      d.lastTime = performance.now();
      d.vx = 0;
      d.vy = 0;
      d.moved = false;

      // On touch screens, wait for horizontal drag intent before capturing so vertical page scrolling stays native.
      if (!isTouch) {
        if (draggable) setIsDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
          d.captured = true;
        } catch {
          /* ignore synthetic events */
        }
      }
    },
    [draggable, onItemClick],
  );

  const handlePointerMove = useCallback(
    (e) => {
      const d = dragRef.current;
      if (!d.active) return;

      const deltaX = e.clientX - d.startX;
      const deltaY = e.clientY - d.startY;
      if (d.pointerType === "touch" && !d.captured) {
        if (Math.abs(deltaY) > 10 && Math.abs(deltaY) >= Math.abs(deltaX)) {
          // User is scrolling the page vertically — yield cleanly to native scroll.
          d.active = false;
          return;
        }
        if (draggable && Math.abs(deltaX) > 10 && Math.abs(deltaX) > Math.abs(deltaY)) {
          hasInteractedRef.current = true;
          setHasInteracted(true);
          flightRef.current?.kill();
          setFlying(false);
          if (momentumAnimRef.current) {
            cancelAnimationFrame(momentumAnimRef.current);
            momentumAnimRef.current = null;
            setIsCoasting(false);
          }
          if (driftAnimRef.current) {
            cancelAnimationFrame(driftAnimRef.current);
            driftAnimRef.current = null;
          }
          d.camStartX = cameraRef.current.x;
          d.camStartY = cameraRef.current.y;
          d.startX = e.clientX;
          d.startY = e.clientY;
          d.lastX = e.clientX;
          d.lastY = e.clientY;
          d.lastTime = performance.now();
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
            d.captured = true;
          } catch {
            /* ignore */
          }
          d.moved = true;
          setIsDragging(true);
          return;
        } else {
          return;
        }
      }
      if (!d.moved && Math.hypot(deltaX, deltaY) > 6) {
        d.moved = true;
      }
      if (!draggable) return;

      const now = performance.now();
      const dt = Math.max(1, now - d.lastTime);
      const stepX = e.clientX - d.lastX;
      const stepY = e.clientY - d.lastY;

      d.vx = (stepX / dt) * 16.67;
      d.vy = (stepY / dt) * 16.67;
      d.lastX = e.clientX;
      d.lastY = e.clientY;
      d.lastTime = now;

      cameraRef.current.x = d.camStartX + deltaX;
      cameraRef.current.y = d.camStartY + deltaY;

      const el = canvasRef.current;
      if (el) {
        el.style.translate = `${cameraRef.current.x}px ${cameraRef.current.y}px`;
      }
      cull();
    },
    [cull, draggable],
  );

  const handlePointerUp = useCallback(
    (e) => {
      const d = dragRef.current;
      if (!d.active) return;
      d.active = false;
      setIsDragging(false);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }

      if (!d.moved && onItemClick && e.type !== "pointercancel") {
        const clickedIndex = hitTestCard(e.clientX, e.clientY);
        if (clickedIndex >= 0) {
          const rawItem = items[clickedIndex] ?? placedRef.current[clickedIndex];
          if (rawItem) onItemClick(rawItem, clickedIndex);
        }
      }

      if (!draggable) return;

      const maxV = 28;
      let vx = Math.max(-maxV, Math.min(maxV, d.vx || 0));
      let vy = Math.max(-maxV, Math.min(maxV, d.vy || 0));

      const tickMomentum = () => {
        if (Math.abs(vx) < 0.15 && Math.abs(vy) < 0.15) {
          momentumAnimRef.current = null;
          focusRef.current = lastCenterIndexRef.current;
          setIsCoasting(false);
          startAmbientDrift();
          return;
        }
        cameraRef.current.x += vx;
        cameraRef.current.y += vy;
        vx *= 0.93;
        vy *= 0.93;

        const el = canvasRef.current;
        if (el) {
          el.style.translate = `${cameraRef.current.x}px ${cameraRef.current.y}px`;
        }
        cull();
        momentumAnimRef.current = requestAnimationFrame(tickMomentum);
      };

      if (Math.hypot(vx, vy) > 0.5) {
        setIsCoasting(true);
        momentumAnimRef.current = requestAnimationFrame(tickMomentum);
      } else {
        if (d.moved) focusRef.current = lastCenterIndexRef.current;
        setIsCoasting(false);
        startAmbientDrift();
      }
    },
    [cull, startAmbientDrift, onItemClick, items, hitTestCard, draggable],
  );

  const flightHooks = useCallback(
    (complete) => ({
      update: (camera) => {
        cameraRef.current = camera;
        const now = performance.now();
        if (now - lastFlightCullRef.current >= 100) {
          lastFlightCullRef.current = now;
          cull();
        }
      },
      freeze: (camera) => {
        cameraRef.current = camera;
        paint();
      },
      complete,
    }),
    [cull, paint],
  );

  const restFor = useCallback(
    (i) => {
      const wrap = wrapRef.current;
      const card = placed[i];
      if (!wrap || !card) return { x: 0, y: 0, s: zoom };
      const W = wrap.clientWidth;
      const H = wrap.clientHeight;
      const base =
        W <= 640
          ? (mobileZoom ?? Math.min(zoom, PHONE_ZOOM))
          : H < 320
            ? Math.min(zoom, BAND_ZOOM)
            : zoom;
      // Keep the focused card large and card-sized while preserving neighbor cards peeking around all edges
      const maxFitH = H > 0 ? (H * 0.86) / metrics.cardH : base;
      const maxFitW = W > 0 ? (W * 0.76) / metrics.cardW : base;
      const s = Math.min(base, maxFitH, maxFitW);
      const cx = card.left + metrics.cardW / 2;
      const cy = card.top + metrics.cardH / 2;
      return { x: W * ax - s * cx, y: H * ay - s * cy, s };
    },
    [placed, zoom, mobileZoom, ax, ay, metrics.cardW, metrics.cardH],
  );

  const introDone = useRef(false);
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || n === 0) return;
    const snap = () => {
      flightRef.current?.kill();
      cameraRef.current = restFor(focusRef.current);
      paint();
      setFlying(false);
    };
    let introLive = false;
    if (!introDone.current && intro > 0 && n > 0 && !prefersReducedMotion()) {
      introDone.current = true;
      introLive = true;
      const target = restFor(focusRef.current);
      const cam = cameraRef.current;
      cam.s = target.s * FLIGHT_PULL;
      cam.x = target.x - wrap.clientWidth * 0.35;
      cam.y = target.y - wrap.clientHeight * 0.2;
      paint();
      setFlying(true);
      const driftDur = intro / 1000;
      const duration = driftDur + 1;
      flightRef.current = canvasRef.current
        ? fly(
            canvasRef.current,
            {
              x: inOut(cam.x, target.x, 0, duration, 1),
              y: inOut(cam.y, target.y, 0, duration, 1),
              s: [
                { at: 0, value: cam.s, ease: "linear" },
                ...inOut(cam.s, target.s, driftDur, duration, 2),
              ],
              duration,
            },
            flightHooks(() => {
              introLive = false;
              cameraRef.current = restFor(focusRef.current);
              paint();
              setFlying(false);
              startAmbientDrift();
            }),
          )
        : null;
    } else if (!introDone.current) {
      introDone.current = true;
      snap();
      startAmbientDrift();
    } else if (
      drift &&
      !driftAnimRef.current &&
      !momentumAnimRef.current &&
      !dragRef.current.active
    ) {
      startAmbientDrift();
    }

    const handleResize = () => {
      if (hasInteractedRef.current || drift || flightRef.current) {
        cull();
        return;
      }
      snap();
    };
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(handleResize);
    ro?.observe(wrap);
    return () => {
      ro?.disconnect();
      if (introLive) {
        flightRef.current?.kill();
        setFlying(false);
      }
    };
  }, [restFor, paint, flightHooks, intro, n, startAmbientDrift, drift, cull]);

  const flyTo = useCallback(
    (i) => {
      const { width: tw, height: th } = tileRef.current;
      if (tw > 0 && th > 0) {
        const wrap = wrapRef.current;
        const W = wrap?.clientWidth ?? 0;
        const H = wrap?.clientHeight ?? 0;
        const s = cameraRef.current.s || 1;
        const centerCanvasX = (W * ax - cameraRef.current.x) / s;
        const centerCanvasY = (H * ay - cameraRef.current.y) / s;
        const tileDx = Math.floor(centerCanvasX / tw);
        const tileDy = Math.floor(centerCanvasY / th);
        if (tileDx !== 0 || tileDy !== 0) {
          cameraRef.current.x += tileDx * tw * s;
          cameraRef.current.y += tileDy * th * s;
        }
      }
      hasInteractedRef.current = false;
      setHasInteracted(false);
      if (momentumAnimRef.current) {
        cancelAnimationFrame(momentumAnimRef.current);
        momentumAnimRef.current = null;
        setIsCoasting(false);
      }
      if (driftAnimRef.current) {
        cancelAnimationFrame(driftAnimRef.current);
        driftAnimRef.current = null;
      }
      const target = restFor(i);
      flightRef.current?.kill();
      if (prefersReducedMotion()) {
        cameraRef.current = target;
        paint();
        setFocus(i);
        return;
      }
      const canvas = canvasRef.current;
      if (!canvas) return;
      setFlying(true);
      const cam = cameraRef.current;
      const pull = target.s * FLIGHT_PULL;
      const flightDuration =
        interval > 0 ? Math.max(0.65, Math.min(2.4, (interval / 3000) * 1.4)) : 1.5;
      const halfDur = flightDuration / 2;
      flightRef.current = fly(
        canvas,
        {
          x: inOut(cam.x, target.x, 0, flightDuration, 2),
          y: inOut(cam.y, target.y, 0, flightDuration, 2),
          s: [
            ...inOut(cam.s, pull, 0, halfDur, 2).slice(0, -1),
            ...inOut(pull, target.s, halfDur, flightDuration, 2),
          ],
          duration: flightDuration,
        },
        flightHooks(() => {
          cameraRef.current = restFor(i);
          paint();
          setFlying(false);
          setFocus(i);
        }),
      );
    },
    [restFor, paint, flightHooks, ax, ay, interval],
  );

  const isHalted = !(flying && !hover) && !isDragging && !isCoasting;
  useEffect(() => {
    onHaltedChangeRef.current?.(isHalted);
    if (!isHalted) return;
    const placedIdx = hasInteracted || (flying && hover) ? lastCenterIndexRef.current : focus;
    const sourceIdx =
      placedRef.current[placedIdx]?._sourceIndex ??
      (items.length > 0 ? placedIdx % items.length : placedIdx);
    onFocusRef.current?.(sourceIdx);
  }, [isHalted, focus, hasInteracted, flying, hover, items.length]);

  const roundRef = useRef([]);
  const nextCard = useCallback(() => {
    const current = focusRef.current;
    if (order === "serial") return (current + 1) % n;
    if (roundRef.current.length === 0) {
      const round = Array.from({ length: n }, (_, i) => i);
      for (let i = round.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [round[i], round[j]] = [round[j], round[i]];
      }
      if (round[0] === current && n > 1) [round[0], round[n - 1]] = [round[n - 1], round[0]];
      roundRef.current = round;
    }
    return roundRef.current.shift() ?? (current + 1) % n;
  }, [order, n]);

  const [scrolling, setScrolling] = useState(false);
  useEffect(() => {
    let settle = 0;
    let active = false;
    const onScroll = () => {
      if (!active) {
        active = true;
        setScrolling(true);
      }
      window.clearTimeout(settle);
      settle = window.setTimeout(() => {
        active = false;
        setScrolling(false);
      }, SCROLL_SETTLE);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(settle);
    };
  }, []);

  const holdFlight = hover || scrolling || hidden;
  useEffect(() => {
    const flight = flightRef.current;
    if (!flight) return;
    if (holdFlight) flight.pause();
    else if (flight.paused()) flight.resume();
  }, [holdFlight]);

  const paused = hover || hidden || !onScreen || scrolling;
  useEffect(() => {
    if (interval <= 0 || n < 2 || paused || flying || isDragging || isCoasting || drift || prefersReducedMotion() || isLowBandwidth()) return;
    const t = window.setTimeout(() => flyTo(nextCard()), interval);
    return () => window.clearTimeout(t);
  }, [focus, interval, n, paused, flying, isDragging, isCoasting, flyTo, nextCard, drift]);

  useEffect(
    () => () => {
      flightRef.current?.kill();
      if (momentumAnimRef.current) cancelAnimationFrame(momentumAnimRef.current);
      if (driftAnimRef.current) cancelAnimationFrame(driftAnimRef.current);
    },
    [],
  );

  useEffect(() => {
    const onVisibility = () => {
      const isHidden = document.hidden;
      setHidden(isHidden);
      if (isHidden) {
        if (driftAnimRef.current) {
          cancelAnimationFrame(driftAnimRef.current);
          driftAnimRef.current = null;
        }
      } else {
        startAmbientDrift();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [startAmbientDrift]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((e) => e.isIntersecting);
        setOnScreen(visible);
        if (visible) startAmbientDrift();
        else if (driftAnimRef.current) {
          cancelAnimationFrame(driftAnimRef.current);
          driftAnimRef.current = null;
        }
      },
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [startAmbientDrift]);

  const offsets = useMemo(
    () =>
      tiles.split("|").map((t) => {
        const [dx, dy] = t.split(",").map(Number);
        return { dx, dy };
      }),
    [tiles],
  );

  const lit = flying ? -1 : focus;
  const cards = useMemo(
    () =>
      offsets.map(({ dx, dy }) => {
        const copy = dx !== 0 || dy !== 0;
        return placed.map((card, i) => {
          const key = `${dx},${dy},${i}`;
          const isFocus = highlightFocus
            ? focusKeys.size > 0
              ? focusKeys.has(key)
              : !copy && i === lit
            : false;
          const isCenter = highlightFocus
            ? cardShadow
              ? key === centerKey
              : hasInteracted || Boolean(drift)
                ? key === centerKey
                : !copy && i === lit
            : false;
          return (
            <WallCard
              key={key}
              card={card}
              left={card.left + dx * width}
              top={card.top + dy * height}
              copy={copy}
              metrics={metrics}
              dim={cardDim}
              isFocus={isFocus}
              isCenter={isCenter}
              highlightFocus={highlightFocus}
              cardShadow={cardShadow}
              hasItemClick={Boolean(onItemClick)}
            />
          );
        });
      }),
    [
      offsets,
      placed,
      width,
      height,
      metrics,
      lit,
      cardDim,
      centerKey,
      focusKeys,
      highlightFocus,
      cardShadow,
      hasInteracted,
      drift,
      onItemClick,
    ],
  );

  const activeSourceIdx = placed[focus]?._sourceIndex ?? (items.length > 0 ? focus % items.length : 0);
  const activeItem = items[activeSourceIdx];

  return (
    <div
      role="region"
      tabIndex={onItemClick ? 0 : undefined}
      aria-label={activeItem ? `New arrivals wall: ${activeItem.title}` : "Image wall"}
      {...props}
      ref={(node) => {
        wrapRef.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) ref.current = node;
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHover(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") setHover(false);
      }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onKeyDown={(e) => {
        if (onItemClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          const placedIdx = hasInteractedRef.current ? lastCenterIndexRef.current : focusRef.current;
          const idx =
            placedRef.current[placedIdx]?._sourceIndex ??
            (items.length > 0 ? placedIdx % items.length : 0);
          if (items[idx]) onItemClick(items[idx], idx);
        }
        onKeyDown?.(e);
      }}
      className={cn(
        "relative h-96 w-full overflow-hidden select-none touch-pan-y [@media(hover:hover)_and_(pointer:fine)]:touch-none",
        draggable && (isDragging ? "cursor-grabbing" : "cursor-grab"),
        className,
      )}
    >
      <div
        ref={canvasRef}
        className="absolute left-0 top-0 opacity-0 transition-opacity duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none will-change-transform"
        style={{ width, height, transformOrigin: "0 0" }}
      >
        <div
          className="absolute inset-0 transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
          style={{ opacity: highlightFocus && flying && !hover ? FLIGHT_DIM : 1 }}
        >
          {cards}
        </div>
      </div>
    </div>
  );
});

export default React.memo(ImageWallInner);
