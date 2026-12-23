import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector, useStore } from "react-redux";
import { addToCart, MAX_QTY_PER_LINE } from "../redux/cartSlice";
import { toggleWishlist } from "../redux/wishlistSlice";
import { Link, useNavigate } from "react-router-dom";
import { HiOutlineHeart, HiHeart, HiOutlineCheck } from "react-icons/hi";
import { optimizeImageUrl, srcSetFor } from "../utils/imageSrcSet";
import { swatchFor } from "../utils/colors";
import { stockForSize } from "../utils/stock";

const MAX_SWATCHES = 5;

function MultiPhotoIcon() {
    return (
        <svg viewBox="0 0 20 20" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
            <rect x="4" y="3.5" width="9.5" height="12" rx="1" />
            <path d="M13.5 6h2a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-.5" strokeLinecap="round" />
        </svg>
    );
}

const isVeryLightHex = (hex) => {
    if (!hex) return false;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return r * 0.299 + g * 0.587 + b * 0.114 > 215;
};

function ProductCard({ product, colorVariants = [], compact = false, eager = false }) {
    const dispatch = useDispatch();
    const store = useStore();
    const navigate = useNavigate();
    const [activeId, setActiveId] = useState(product._id);
    const [addedLabel, setAddedLabel] = useState("");
    const [imgFailed, setImgFailed] = useState(false);
    const resetTimerRef = useRef(null);

    useEffect(() => {
        setActiveId(product._id);
    }, [product._id]);

    useEffect(() => {
        setAddedLabel("");
        if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    }, [activeId]);

    useEffect(() => () => {
        if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    }, []);

    // Build deduplicated color variants list (starts with this product so active dot is always first)
    const variants = useMemo(() => {
        const raw = [product, ...(Array.isArray(colorVariants) ? colorVariants : [])];
        const seen = new Set();
        const list = [];
        for (const v of raw) {
            if (!v?._id) continue;
            const colorKey = (v.color || "").trim().toLowerCase() || v._id;
            if (seen.has(colorKey)) continue;
            seen.add(colorKey);
            list.push(v);
        }
        return list;
    }, [product, colorVariants]);

    const active = useMemo(
        () => variants.find((v) => v._id === activeId) || product,
        [variants, activeId, product],
    );

    const isLoggedIn = useSelector((s) => !!s.auth.user);
    const isWishlisted = useSelector((s) => s.wishlist.items.some((i) => i._id === active._id));

    const image = active.images && active.images.length > 0 ? active.images[0] : active.imageUrl;
    const photoCount = active.images?.length || (active.imageUrl ? 1 : 0);

    useEffect(() => {
        setImgFailed(false);
    }, [image]);

    const sizes = Array.isArray(active.sizes) ? active.sizes : [];
    const hasSizes = sizes.length > 0;
    const outOfStock = (active.stock || 0) <= 0;
    const discount = active.discount || (active.originalPrice > active.price
        ? Math.round((1 - active.price / active.originalPrice) * 100)
        : 0);
    const originalPrice = active.originalPrice || 0;

    const handleQuickAdd = (e, size = "") => {
        e.preventDefault();
        e.stopPropagation();
        if (outOfStock) return;
        const avail = size ? stockForSize(active, size) : Math.max(0, active.stock || 0);
        if (avail <= 0) return;
        const normalizedSize = typeof size === "string" ? size.trim().toUpperCase() : "";
        const inCart = store.getState().cart.items.find(
            (i) => i._id === active._id && (i.size || "") === normalizedSize,
        )?.quantity || 0;
        const cap = Math.min(avail, MAX_QTY_PER_LINE);
        if (inCart >= cap) {
            setAddedLabel("Max in bag");
        } else {
            dispatch(addToCart({ ...active, size, stock: avail, qtyToAdd: 1 }));
            setAddedLabel(size ? `Added ${size} to bag` : "Added to bag");
        }
        if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
        resetTimerRef.current = setTimeout(() => setAddedLabel(""), 1800);
    };

    const handleWishlistToggle = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isLoggedIn) {
            navigate("/login?redirect=" + encodeURIComponent(window.location.pathname + window.location.search));
            return;
        }
        dispatch(toggleWishlist(active));
    };

    const eyebrow = [
        active.style,
        active.category === "shirt" ? "Shirts" : "Trousers",
        !active.style && active.fabric ? active.fabric : "",
    ]
        .filter(Boolean)
        .join(" ")
        .trim();

    const visibleSwatches = variants.filter((v) => v.color && v.color.trim()).slice(0, MAX_SWATCHES);
    const extraColorsCount = Math.max(0, variants.filter((v) => v.color && v.color.trim()).length - MAX_SWATCHES);

    return (
        <article className="group relative flex flex-col h-full">
            <div className="relative overflow-hidden bg-slate-100 dark:bg-slate-800" style={{ aspectRatio: "3/4" }}>
                <Link to={`/product/${active._id}`} className="block w-full h-full">
                    {image && !imgFailed ? (
                        <img
                            src={optimizeImageUrl(image, 640)}
                            srcSet={srcSetFor(image)}
                            sizes="(min-width: 1024px) 25vw, 50vw"
                            alt={active.name}
                            width="600"
                            height="800"
                            loading={eager ? "eager" : "lazy"}
                            fetchPriority={eager ? "high" : undefined}
                            decoding="async"
                            onError={() => setImgFailed(true)}
                            className={`w-full h-full object-cover object-top transition-transform duration-500 ease-out group-hover:scale-[1.03] ${outOfStock ? "grayscale opacity-60" : ""}`}
                        />
                    ) : (
                        <div className="w-full h-full flex items-center justify-center text-[13px] font-medium text-slate-500 dark:text-slate-400">
                            No photo
                        </div>
                    )}
                </Link>

                {/* Quiet top-left status tag (Sold out or Low stock only; % OFF lives cleanly next to price) */}
                {outOfStock ? (
                    <span className="pointer-events-none absolute top-2.5 left-2.5 bg-[#1c1a17]/90 text-[#f7f5f0] text-[10.5px] sm:text-[11px] font-semibold uppercase tracking-[0.1em] px-2 py-1">
                        Sold out
                    </span>
                ) : active.stock <= 5 ? (
                    <span className="pointer-events-none absolute top-2.5 left-2.5 bg-white/92 dark:bg-[#262421]/92 text-hot dark:text-rose-400 border border-hot/35 text-[10.5px] sm:text-[11px] font-semibold uppercase tracking-[0.08em] px-2 py-0.5 backdrop-blur-xs">
                        Only {active.stock} left
                    </span>
                ) : null}

                {/* Wishlist heart: subtle frosted circle, always visible */}
                <button
                    type="button"
                    className={`absolute top-2 right-2 z-10 w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center rounded-full backdrop-blur-xs transition-colors ${
                        isWishlisted
                            ? "bg-hot text-white shadow-sm"
                            : "bg-white/75 dark:bg-[#22211f]/75 text-ink dark:text-[#e0dbd2] hover:bg-white dark:hover:bg-[#302e2a]"
                    }`}
                    aria-label={isWishlisted ? `Remove ${active.name} from wishlist` : `Save ${active.name} to wishlist`}
                    aria-pressed={isWishlisted}
                    onClick={handleWishlistToggle}
                >
                    {isWishlisted ? <HiHeart className="w-5 h-5" aria-hidden="true" /> : <HiOutlineHeart className="w-5 h-5" aria-hidden="true" />}
                </button>

                {/* Desktop Hover Quick-Size Bar (slides in cleanly over bottom of photo, zero clutter at rest) */}
                {!outOfStock && (
                    <div
                        className="hidden [@media(hover:hover)_and_(pointer:fine)]:block absolute inset-x-2.5 bottom-2.5 z-10 opacity-0 translate-y-2 pointer-events-none group-hover:opacity-100 group-hover:translate-y-0 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:translate-y-0 group-focus-within:pointer-events-auto transition-all duration-250 ease-out"
                    >
                        <div className="bg-white/96 dark:bg-[#262421]/96 backdrop-blur-md border border-[#1c1a17]/15 dark:border-[#dcd6cc]/20 shadow-[0_10px_28px_-10px_rgba(28,26,23,0.32)] px-2 py-2">
                            {addedLabel ? (
                                <p role="status" className="flex items-center justify-center gap-1.5 py-1 text-[12px] font-semibold tracking-[0.04em] text-slate-900 dark:text-[#e0dbd2]">
                                    <HiOutlineCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                                    {addedLabel}
                                </p>
                            ) : hasSizes ? (
                                <div className="flex flex-wrap items-center justify-center gap-1" role="group" aria-label={`Quick add size for ${active.name}`}>
                                    {sizes.map((size) => {
                                        const avail = stockForSize(active, size);
                                        const soldOutSize = avail <= 0;
                                        return (
                                            <button
                                                key={size}
                                                type="button"
                                                disabled={soldOutSize}
                                                onClick={(e) => handleQuickAdd(e, size)}
                                                aria-label={soldOutSize ? `Size ${size} sold out` : `Quick add size ${size} to bag`}
                                                className={`relative min-w-[30px] h-7 px-1.5 text-[12.5px] font-serif tabular-nums transition-colors ${
                                                    soldOutSize
                                                        ? "text-slate-400/75 dark:text-slate-500/70 cursor-not-allowed after:content-[''] after:absolute after:left-1 after:right-1 after:top-1/2 after:h-px after:-rotate-[26deg] after:bg-slate-400/80 dark:after:bg-slate-500/80"
                                                        : "text-slate-900 dark:text-[#e0dbd2] hover:bg-[#1c1a17] hover:text-[#f7f5f0] dark:hover:bg-[#dcd6cc] dark:hover:text-[#22211f] cursor-pointer"
                                                }`}
                                            >
                                                {size}
                                            </button>
                                        );
                                    })}
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    onClick={(e) => handleQuickAdd(e, "")}
                                    className="w-full py-1 text-[12px] font-semibold uppercase tracking-[0.1em] text-slate-900 dark:text-[#e0dbd2] hover:bg-[#1c1a17] hover:text-[#f7f5f0] dark:hover:bg-[#dcd6cc] dark:hover:text-[#22211f] transition-colors cursor-pointer"
                                >
                                    Quick add to bag
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* Editorial Body — clean, gallery-like, no bulky bottom button */}
            <div className={`${compact ? "pt-2.5" : "pt-3"} flex-1 flex flex-col`}>
                <div className="flex items-center justify-between gap-2 mb-0.5">
                    <p className="text-[11px] sm:text-[11.5px] font-semibold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400 truncate">
                        {eyebrow}
                    </p>
                    {photoCount > 1 && (
                        <span className="text-slate-400 dark:text-slate-500" title={`${photoCount} photos`}>
                            <MultiPhotoIcon />
                        </span>
                    )}
                </div>

                <Link to={`/product/${active._id}`} className="group/title block min-h-6">
                    <h3
                        className={`${compact ? "text-[14px]" : "text-[15px] sm:text-[17px]"} font-serif font-normal text-slate-900 dark:text-white leading-snug line-clamp-1 group-hover/title:underline underline-offset-4 decoration-line`}
                    >
                        {active.name}
                    </h3>
                </Link>

                {/* Price row: selling price + struck MRP + % OFF */}
                <Link to={`/product/${active._id}`} className="mt-1 min-h-6 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className={`price-tag font-bold text-slate-900 dark:text-white ${compact ? "text-[14px]" : "text-[15px] sm:text-[16px]"}`}>
                        ₹{active.price.toLocaleString("en-IN")}
                    </span>
                    {originalPrice > active.price && (
                        <span className="text-[12.5px] sm:text-[13.5px] text-slate-400 dark:text-slate-500 line-through tabular-nums">
                            ₹{originalPrice.toLocaleString("en-IN")}
                        </span>
                    )}
                    {discount > 0 && (
                        <span className="text-[12px] sm:text-[12.5px] font-bold uppercase tracking-[0.04em] text-hot dark:text-rose-400">
                            {discount}% OFF
                        </span>
                    )}
                </Link>

                {/* Color swatches row directly below the card */}
                {visibleSwatches.length > 0 && (
                    <div className="mt-2.5 pt-0.5 flex items-center justify-between gap-2 min-w-0">
                        {visibleSwatches.length === 1 ? (
                            <Link to={`/product/${active._id}`} className="flex items-center gap-2 min-w-0 min-h-6">
                                <span className="relative grid size-5 shrink-0 place-items-center rounded-full ring-1 ring-slate-900 dark:ring-[#dcd6cc] ring-offset-2 ring-offset-white dark:ring-offset-[#22211f]">
                                    <span
                                        className={`block size-3.5 rounded-full ${
                                            isVeryLightHex(swatchFor(active.color)) || !swatchFor(active.color)
                                                ? "border border-slate-300 dark:border-slate-500"
                                                : ""
                                        }`}
                                        style={{ backgroundColor: swatchFor(active.color) || "#b8b2a6" }}
                                    />
                                </span>
                                <span className="text-[12px] sm:text-[13px] font-medium text-slate-600 dark:text-slate-400 truncate">
                                    {active.color}
                                </span>
                            </Link>
                        ) : (
                            <div className="flex items-center gap-1.5 min-w-0">
                                <div className="flex items-center gap-0.5 -ml-1 shrink-0" role="group" aria-label={`Available colors for ${active.name}`}>
                                    {visibleSwatches.map((v) => {
                                        const hex = swatchFor(v.color);
                                        const selected = v._id === active._id;
                                        const light = isVeryLightHex(hex);
                                        return (
                                            <button
                                                key={v._id}
                                                type="button"
                                                onClick={() => setActiveId(v._id)}
                                                onMouseEnter={() => setActiveId(v._id)}
                                                aria-label={`${v.color}${selected ? " (selected)" : ""}`}
                                                aria-pressed={selected}
                                                title={v.color}
                                                className="tap relative grid size-7 place-items-center rounded-full transition-transform cursor-pointer hover:scale-110"
                                            >
                                                <span
                                                    className={`grid size-5 place-items-center rounded-full ${
                                                        selected
                                                            ? "ring-1 ring-slate-900 dark:ring-[#dcd6cc] ring-offset-1 ring-offset-white dark:ring-offset-[#22211f]"
                                                            : ""
                                                    }`}
                                                >
                                                    <span
                                                        className={`block size-3.5 rounded-full ${
                                                            light || !hex ? "border border-slate-300 dark:border-slate-500" : ""
                                                        }`}
                                                        style={{ backgroundColor: hex || "#b8b2a6" }}
                                                    />
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                                <span className="text-[12px] sm:text-[13px] font-medium text-slate-600 dark:text-slate-400 truncate">
                                    {active.color}
                                </span>
                            </div>
                        )}
                        {extraColorsCount > 0 && (
                            <Link
                                to={`/product/${active._id}`}
                                className="shrink-0 inline-flex items-center justify-center min-w-[28px] min-h-[28px] px-1 text-[12px] font-semibold text-slate-600 dark:text-slate-400 underline underline-offset-2 hover:text-slate-900 dark:hover:text-white"
                            >
                                +{extraColorsCount}
                            </Link>
                        )}
                    </div>
                )}
            </div>
        </article>
    );
}

export default memo(ProductCard);
