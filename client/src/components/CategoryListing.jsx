import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from "react";
import { useDispatch } from "react-redux";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { HiOutlineAdjustments, HiOutlineX, HiOutlineSearch, HiOutlineChevronDown, HiOutlineSwitchVertical, HiOutlineCheck } from "react-icons/hi";
import API from "../services/api";
import { showAlert } from "../redux/alertSlice";
import { formatPriceLabel, formatPriceParam, parsePriceParam } from "../utils/priceBands";
import ProductCard from "./ProductCard";
import FilterSidebar, { EMPTY_FILTERS } from "./FilterSidebar";
import CategoryHeroShowcase from "./CategoryHeroShowcase";
import RackEmptyState from "./RackEmptyState";
import { Eagle } from "./brand/Logo";
import usePageTitle, { breadcrumbLd, resolveSiteUrl } from "../hooks/usePageTitle";
import useDialog from "../hooks/useDialog";
import { suppressBackToTop } from "./BackToTop";
import { lockBodyScroll } from "../utils/scrollLock";
import { isOffline } from "../utils/network";

const PER_PAGE = 12;

const SORTS = [
    { value: "newest", label: "Newest first" },
    { value: "discount", label: "Biggest discount" },
    { value: "price-low", label: "Price: low to high" },
    { value: "price-high", label: "Price: high to low" },
    { value: "name-az", label: "Name: A to Z" },
    { value: "name-za", label: "Name: Z to A" },
];
const LIST_KEYS = ["fit", "pattern", "collar", "sleeve", "fabric", "style", "size", "color"];

// Keep previously seen options for this category visible at count 0 when another filter
// narrows the rack, so sections above the cursor never collapse and shift the sidebar scroll.
const mergeFacetList = (prev = [], next = []) => {
    const map = new Map(next.map((o) => [o.value, o.count]));
    for (const o of prev) if (!map.has(o.value)) map.set(o.value, 0);
    return [...map]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => a.value.localeCompare(b.value));
};

function SkeletonCard() {
    return (
        <div className="animate-pulse bg-white dark:bg-transparent" aria-hidden="true">
            <div className="aspect-[3/4] bg-slate-100 dark:bg-slate-800" />
            <div className="pt-3 space-y-2.5">
                <div className="h-3 bg-slate-100 dark:bg-slate-800 w-1/3" />
                <div className="h-4 bg-slate-100 dark:bg-slate-800 w-4/5" />
                <div className="h-4 bg-slate-100 dark:bg-slate-800 w-1/2" />
                <div className="flex items-center gap-2 pt-0.5">
                    <div className="size-4 rounded-full bg-slate-100 dark:bg-slate-800" />
                    <div className="h-3 bg-slate-100 dark:bg-slate-800 w-16" />
                </div>
            </div>
        </div>
    );
}

const DEFAULT_RACK_STATE = { filters: EMPTY_FILTERS, sort: "newest", text: "" };

const normalizeRackState = (raw) => {
    if (!raw || typeof raw !== "object") return DEFAULT_RACK_STATE;
    const f = raw.filters && typeof raw.filters === "object" ? raw.filters : {};
    const parsedPrice = parsePriceParam(typeof f.price === "string" ? f.price : "");
    return {
        filters: {
            ...Object.fromEntries(
                LIST_KEYS.map((k) => [
                    k,
                    Array.isArray(f[k])
                        ? [...new Set(f[k].map((s) => String(s).trim()).filter(Boolean))]
                        : [],
                ]),
            ),
            price: parsedPrice ? formatPriceParam(parsedPrice.min, parsedPrice.max) : "",
            sale: Boolean(f.sale),
            stock: Boolean(f.stock),
        },
        sort: SORTS.some((s) => s.value === raw.sort) ? raw.sort : "newest",
        text: typeof raw.text === "string" ? raw.text.trim().slice(0, 100) : "",
    };
};

// Incoming shared/legacy rack URL (?size=M,L&price=600-1499&sale=1&stock=1&sort=discount&q=linen) -> state
const readUrl = (search) => {
    const q = new URLSearchParams(search);
    const list = (k) => (q.get(k) || "").split(",").map((s) => s.trim()).filter(Boolean);
    const rawPrice = q.get("price") || "";
    const parsedPrice = parsePriceParam(rawPrice);
    return normalizeRackState({
        filters: {
            ...Object.fromEntries(LIST_KEYS.map((k) => [k, list(k)])),
            price: parsedPrice ? formatPriceParam(parsedPrice.min, parsedPrice.max) : "",
            sale: q.get("sale") === "1",
            stock: q.get("stock") === "1",
        },
        sort: SORTS.some((s) => s.value === q.get("sort")) ? q.get("sort") : "newest",
        text: (q.get("q") || q.get("search") || "").slice(0, 100),
    });
};

// Canonical signature used to avoid duplicate history pushes when rack state is unchanged
const rackStateKey = ({ filters, sort, text }) => {
    const q = new URLSearchParams();
    for (const k of LIST_KEYS) if (filters[k].length) q.set(k, filters[k].join(","));
    if (filters.price) q.set("price", filters.price);
    if (filters.sale) q.set("sale", "1");
    if (filters.stock) q.set("stock", "1");
    if (sort !== "newest") q.set("sort", sort);
    if (text) q.set("q", text);
    return q.toString();
};

// State -> API query (shared by the product list and the facet counts)
const apiQuery = (category, { filters, sort, text }) => {
    const q = new URLSearchParams({ category, sort });
    for (const k of LIST_KEYS) if (filters[k].length) q.set(k, filters[k].join(","));
    const parsedPrice = parsePriceParam(filters.price);
    if (parsedPrice) {
        if (parsedPrice.min > 0) q.set("minPrice", parsedPrice.min);
        // Use .99 upper bound so decimal prices (e.g. ₹599.50) align with slab/bucket boundaries
        if (parsedPrice.max != null) q.set("maxPrice", parsedPrice.max + 0.99);
    }
    if (filters.sale) q.set("onSale", "true");
    if (filters.stock) q.set("inStock", "true");
    if (text) q.set("search", text);
    return q.toString();
};

/**
 * Shared rack page for /shirts and /trousers.
 * config: { category, path, title, plural, blurb, heroImage, other: { to, label } }
 *
 * Filters, sort and rack search live in browser history state (location.state.rackState), keeping
 * the address bar cleanly on /shirts or /trousers while preserving Back-button undo, refresh
 * persistence, and returning from a product page. Incoming preset URLs (?sale=1, ?price=..., etc.)
 * are absorbed into history state and immediately scrubbed from the address bar.
 */
export default function CategoryListing({ config }) {
    const { category, path, title, plural, blurb, heroImage, other } = config;
    const categoryJsonLd = useMemo(
        () => [
            breadcrumbLd([{ name: "Home", path: "/" }, { name: title, path }]),
            {
                "@context": "https://schema.org",
                "@type": "CollectionPage",
                name: `${title} — EXTRACT Premium Wear`,
                description: blurb,
                url: resolveSiteUrl(path),
            },
        ],
        [title, path, blurb],
    );
    usePageTitle(title, {
        canonical: path,
        description: `${blurb} Shop men's ${plural} online from EXTRACT Premium Wear, Hyderabad — delivered across India.`,
        ogImage: heroImage,
        jsonLd: categoryJsonLd,
    });
    const navigate = useNavigate();
    const dispatch = useDispatch();
    const location = useLocation();
    const [products, setProducts] = useState([]);
    const [facets, setFacets] = useState(null);
    const [status, setStatus] = useState("loading"); // loading | ready | error
    const [refreshing, setRefreshing] = useState(false); // a new filter is loading over the current grid
    const [loadingMore, setLoadingMore] = useState(false);
    const [loadMoreError, setLoadMoreError] = useState(false);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(false);
    const [total, setTotal] = useState(0);
    const [showMobileFilter, setShowMobileFilter] = useState(false);
    const [showMobileSort, setShowMobileSort] = useState(false);
    const [fetchTick, setFetchTick] = useState(0);
    const loadMoreRef = useRef(null);
    const rackRef = useRef(null);
    const gridRef = useRef(null);
    const filterScrollRef = useRef(null);
    const savedFilterScroll = useRef(null);
    const pendingFocus = useRef(false);
    const requestSeq = useRef(0); // only the latest request may update the list
    const page1AbortRef = useRef(null);
    const state = useMemo(
        () => (location.search ? readUrl(location.search) : normalizeRackState(location.state?.rackState)),
        [location.search, location.state],
    );
    const { filters, sort } = state;
    // Arrived from a pure fabric preset link: if that fabric alone is empty, notify and show the whole rack
    const onlyFabricActive =
        filters.fabric.length > 0 &&
        !filters.price &&
        !filters.sale &&
        !filters.stock &&
        !filters.size.length &&
        !filters.color.length &&
        !filters.style.length &&
        !filters.fit.length &&
        !filters.pattern.length &&
        !filters.collar.length &&
        !filters.sleeve.length &&
        !state.text;
    const isFabricLink = Boolean(
        onlyFabricActive &&
        (location.state?.fromFabricLink || (location.search && new URLSearchParams(location.search).has("fabric"))),
    );
    const fabricLabel = filters.fabric.join(", ");

    // Absorb any incoming query string (popups, bookmarks, shared links) into hidden history state
    // and scrub the address bar back to the clean /shirts or /trousers path before paint.
    useLayoutEffect(() => {
        if (!location.search) return;
        const fromSearch = readUrl(location.search);
        const hasFabric = new URLSearchParams(location.search).has("fabric");
        const baseState = location.state && typeof location.state === "object" ? location.state : {};
        navigate(path, {
            replace: true,
            state: {
                ...baseState,
                rackState: fromSearch,
                fromFabricLink: Boolean(baseState.fromFabricLink || hasFabric),
            },
        });
    }, [location.search, location.state, navigate, path]);

    // Group sibling products that share the same garment name so each card can display interactive color swatches
    const colorVariantsByName = useMemo(() => {
        const map = new Map();
        for (const p of products) {
            const key = (p.name || "").trim().toLowerCase();
            if (!key) continue;
            if (!map.has(key)) map.set(key, []);
            map.get(key).push(p);
        }
        return map;
    }, [products]);
    const [searchDraft, setSearchDraft] = useState(state.text);
    const ownSearch = useRef(null);
    // Follow Back, Clear and shared links, but not the box's own search: a letter typed as it ran would be lost
    useEffect(() => {
        const own = ownSearch.current === state.text;
        ownSearch.current = null;
        if (!own) setSearchDraft((d) => (d.trim() === state.text ? d : state.text));
    }, [state.text]);

    const plural1 = (n) => (n === 1 ? plural.slice(0, -1) : plural);

    const focusImages = useCallback(() => {
        const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
        const target = isDesktop ? rackRef.current : (gridRef.current || rackRef.current);
        if (!target) return;
        const offset = isDesktop
            ? (filterScrollRef.current ? (parseFloat(getComputedStyle(filterScrollRef.current).top) || 128) : 128)
            : ((document.querySelector("header")?.getBoundingClientRect().height || 64) + 12);
        const targetY = Math.max(0, Math.round(window.scrollY + target.getBoundingClientRect().top - offset));
        if (Math.abs(window.scrollY - targetY) < 4) return;
        const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
        window.scrollTo({ top: targetY, behavior });
    }, []);

    const closeMobileAndFocus = useCallback(() => {
        setShowMobileFilter(false);
        requestAnimationFrame(() => {
            requestAnimationFrame(() => focusImages());
        });
    }, [focusImages]);

    const closeMobileSort = useCallback(() => setShowMobileSort(false), []);
    const mobileFilterDialogRef = useDialog(showMobileFilter, closeMobileAndFocus);
    const mobileSortDialogRef = useDialog(showMobileSort, closeMobileSort);

    // Reserve bottom room below the Footer on < lg so the fixed Sort/Filter bar never overlaps it
    useEffect(() => {
        if (showMobileFilter || showMobileSort) return;
        const root = document.documentElement;
        root.style.setProperty("--buy-bar", "calc(3.25rem + env(safe-area-inset-bottom))");
        return () => root.style.removeProperty("--buy-bar");
    }, [showMobileFilter, showMobileSort]);

    // Hide floating BackToTop on < lg while the fixed bottom Sort/Filter bar is active so buttons never overlap
    useEffect(() => {
        const mq = window.matchMedia("(max-width: 1023px)");
        let release = null;
        const sync = () => {
            if (mq.matches && !release) release = suppressBackToTop();
            else if (!mq.matches && release) { release(); release = null; }
        };
        sync();
        mq.addEventListener("change", sync);
        return () => {
            mq.removeEventListener("change", sync);
            if (release) release();
        };
    }, []);

    // Lock background scroll while the mobile filter or sort bottom sheet is open
    useEffect(() => {
        if (!showMobileFilter && !showMobileSort) return;
        const mq = window.matchMedia("(min-width: 1024px)");
        if (mq.matches) {
            setShowMobileFilter(false);
            setShowMobileSort(false);
            return;
        }
        const releaseScroll = lockBodyScroll();
        const onResize = (e) => {
            if (e.matches) {
                setShowMobileFilter(false);
                setShowMobileSort(false);
            }
        };
        mq.addEventListener("change", onResize);
        return () => {
            releaseScroll();
            mq.removeEventListener("change", onResize);
        };
    }, [showMobileFilter, showMobileSort]);

    // Filters push a hidden history entry on the clean path (Back undoes them without exposing query params);
    // typing in rack search replaces the current history entry.
    const go = useCallback((next, replace = false) => {
        const nextState = normalizeRackState({ ...state, ...next });
        if (rackStateKey(nextState) !== rackStateKey(state) || location.search) {
            navigate(path, { replace, state: { keepScroll: true, rackState: nextState } });
        }
    }, [state, location.search, navigate, path]);

    const setFilters = useCallback((f) => {
        if (filterScrollRef.current) {
            savedFilterScroll.current = filterScrollRef.current.scrollTop;
        }
        // On desktop, center immediately onto the product grid while keeping the sidebar scroll fixed.
        // On mobile, stay inside the filter sheet while it is open (so multiple filters can be chosen),
        // and auto-center onto the products when removing chips / clearing while the sheet is closed.
        const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
        if (isDesktop || !showMobileFilter) {
            pendingFocus.current = true;
            go({ filters: f });
            focusImages();
        } else {
            go({ filters: f });
        }
    }, [go, focusImages, showMobileFilter]);

    // Cancel pending auto-focus if the user manually scrolls the page while a filter fetch is in flight
    useEffect(() => {
        const cancelWindowFocus = (e) => {
            if (filterScrollRef.current?.contains(e.target)) return;
            pendingFocus.current = false;
        };
        window.addEventListener("wheel", cancelWindowFocus, { passive: true });
        window.addEventListener("touchstart", cancelWindowFocus, { passive: true });
        return () => {
            window.removeEventListener("wheel", cancelWindowFocus);
            window.removeEventListener("touchstart", cancelWindowFocus);
        };
    }, []);

    // Keep the filter sidebar's internal scroll position untouched across filter clicks and facet updates
    useLayoutEffect(() => {
        const el = filterScrollRef.current;
        if (el && savedFilterScroll.current !== null) {
            el.scrollTop = savedFilterScroll.current;
        }
    }, [filters, facets]);

    // Once the latest page-1 fetch settles, finalize sidebar scroll preservation and image focus
    useLayoutEffect(() => {
        if (!fetchTick) return;
        const el = filterScrollRef.current;
        if (el && savedFilterScroll.current !== null) {
            el.scrollTop = savedFilterScroll.current;
            savedFilterScroll.current = null;
        }
        if (pendingFocus.current) {
            pendingFocus.current = false;
            focusImages();
        }
    }, [fetchTick, focusImages]);

    useEffect(() => {
        const t = setTimeout(() => {
            const text = searchDraft.trim();
            if (text === state.text) return;
            ownSearch.current = text;
            go({ text }, true);
        }, 350);
        return () => clearTimeout(t);
    }, [searchDraft, state.text, go]);

    const query = useMemo(() => apiQuery(category, state), [category, state]);

    const fetchPage = useCallback(async (pageNum, append = false) => {
        const seq = ++requestSeq.current;
        let controller = null;
        if (append) {
            setLoadingMore(true);
            setLoadMoreError(false);
        } else {
            page1AbortRef.current?.abort();
            controller = new AbortController();
            page1AbortRef.current = controller;
            setRefreshing(true);
            setLoadMoreError(false);
        }
        try {
            const reqOpts = controller ? { signal: controller.signal } : undefined;
            const [{ data }, facetRes] = await Promise.all([
                API.get(`/products?${query}&page=${pageNum}&limit=${PER_PAGE}`, reqOpts),
                append ? Promise.resolve(null) : API.get(`/products/facets?${query}`, reqOpts).catch(() => null),
            ]);
            if (seq !== requestSeq.current) return;
            if (pageNum === 1 && isFabricLink && fabricLabel && data.total === 0) {
                dispatch(showAlert({
                    title: "Fabric not available",
                    message: `We don't have any ${fabricLabel} ${plural} right now. Showing all ${plural} instead.`,
                }));
                navigate(path, { replace: true, state: { rackState: DEFAULT_RACK_STATE } });
                return;
            }
            setProducts((prev) => {
                if (!append) return data.products;
                const seen = new Set(prev.map((p) => p._id));
                return [...prev, ...data.products.filter((p) => !seen.has(p._id))];
            });
            setHasMore(data.hasMore);
            setTotal(data.total);
            setPage(data.page);
            if (facetRes) {
                const incoming = facetRes.data;
                setFacets((prev) => (prev && prev._category === category ? {
                    ...incoming,
                    _category: category,
                    size: mergeFacetList(prev.size, incoming.size),
                    color: mergeFacetList(prev.color, incoming.color),
                    fit: mergeFacetList(prev.fit, incoming.fit),
                    pattern: mergeFacetList(prev.pattern, incoming.pattern),
                    collar: mergeFacetList(prev.collar, incoming.collar),
                    sleeve: mergeFacetList(prev.sleeve, incoming.sleeve),
                    fabric: mergeFacetList(prev.fabric, incoming.fabric),
                    style: mergeFacetList(prev.style, incoming.style),
                } : { ...incoming, _category: category }));
            }
            setStatus("ready");
        } catch (err) {
            if (err?.code === "ERR_CANCELED" || controller?.signal.aborted) return;
            if (seq !== requestSeq.current) return;
            if (append) {
                setLoadMoreError(true);
            } else {
                setProducts([]);
                setStatus("error");
                setHasMore(false);
            }
        } finally {
            if (seq === requestSeq.current) {
                setLoadingMore(false);
                setRefreshing(false);
                if (!append) setFetchTick((t) => t + 1);
            }
        }
    }, [category, query, isFabricLink, fabricLabel, dispatch, navigate, plural, path]);

    useEffect(() => {
        fetchPage(1);
        return () => page1AbortRef.current?.abort();
    }, [fetchPage]);

    // Automatically reload the rack if the visitor was offline and reconnects
    useEffect(() => {
        if (status !== "error") return;
        const onOnline = () => fetchPage(1);
        window.addEventListener("online", onOnline);
        return () => window.removeEventListener("online", onOnline);
    }, [status, fetchPage]);

    const loadMore = useCallback(() => {
        if (loadingMore || refreshing || !hasMore) return;
        fetchPage(page + 1, true);
    }, [page, hasMore, loadingMore, refreshing, fetchPage]);

    useEffect(() => {
        if (!loadMoreRef.current) return;
        const observer = new IntersectionObserver(
            ([entry]) => { if (entry.isIntersecting && hasMore && !loadingMore) loadMore(); },
            { rootMargin: "300px" }
        );
        observer.observe(loadMoreRef.current);
        return () => observer.disconnect();
    }, [hasMore, loadingMore, loadMore]);

    // Removable chips for whatever is filtering the rack right now
    const drop = (k, v) => ({ ...filters, [k]: filters[k].filter((x) => x !== v) });
    const activePriceObj = parsePriceParam(filters.price);
    const activeChips = [
        ...(state.text ? [{ key: "q", label: `"${state.text}"`, remove: () => { setSearchDraft(""); go({ text: "" }); } }] : []),
        ...(filters.sale ? [{ key: "sale", label: "On sale", remove: () => setFilters({ ...filters, sale: false }) }] : []),
        ...(filters.stock ? [{ key: "stock", label: "In stock", remove: () => setFilters({ ...filters, stock: false }) }] : []),
        ...(activePriceObj ? [{ key: "price", label: formatPriceLabel(activePriceObj.min, activePriceObj.max), remove: () => setFilters({ ...filters, price: "" }) }] : []),
        ...filters.size.map((s) => ({ key: `size-${s}`, label: `Size ${s}`, remove: () => setFilters(drop("size", s)) })),
        ...filters.color.map((c) => ({ key: `color-${c}`, label: c, remove: () => setFilters(drop("color", c)) })),
        ...filters.fit.map((f) => ({ key: `fit-${f}`, label: f, remove: () => setFilters(drop("fit", f)) })),
        ...filters.pattern.map((p) => ({ key: `pattern-${p}`, label: p, remove: () => setFilters(drop("pattern", p)) })),
        ...filters.collar.map((c) => ({ key: `collar-${c}`, label: c, remove: () => setFilters(drop("collar", c)) })),
        ...filters.sleeve.map((s) => ({ key: `sleeve-${s}`, label: s, remove: () => setFilters(drop("sleeve", s)) })),
        ...filters.fabric.map((f) => ({ key: `fabric-${f}`, label: f, remove: () => setFilters(drop("fabric", f)) })),
        ...filters.style.map((s) => ({ key: `style-${s}`, label: s, remove: () => setFilters(drop("style", s)) })),
    ];
    const clearAll = () => {
        if (filterScrollRef.current) savedFilterScroll.current = filterScrollRef.current.scrollTop;
        pendingFocus.current = true;
        setSearchDraft("");
        go({ filters: EMPTY_FILTERS, text: "" });
        focusImages();
    };

    return (
        <main id="main-content">
            {/* Rack header: the rack's name + live AvaraUI 3-card tilted fan showcase */}
            <section className="board relative overflow-hidden border-b border-line">
                <Eagle className="pointer-events-none absolute left-[38%] -bottom-20 h-[320px] w-auto text-white opacity-[0.06]" />
                <div className="page-wrap relative py-10 sm:py-12 md:py-9 grid grid-cols-1 md:grid-cols-12 items-center gap-6 lg:gap-10">
                    <div className="md:col-span-6 lg:col-span-6 @container">
                        <nav aria-label="Breadcrumb" className="mb-5 text-[14px] font-semibold text-white/80">
                            <Link to="/" className="hover:text-sign underline-offset-4 hover:underline tap">Home</Link>
                            <span className="mx-2" aria-hidden="true">/</span>
                            <span aria-current="page" className="text-white">{title}</span>
                        </nav>
                        <h1 className="display sign-type text-[min(104px,16cqi)]">{title}</h1>
                        <p className="mt-4 max-w-md text-[16px] sm:text-[18px] leading-relaxed text-white/90">{blurb}</p>
                    </div>
                    <div className="hidden md:flex md:col-span-6 lg:col-span-6 justify-center md:justify-end">
                        <CategoryHeroShowcase category={category} title={title} fallbackImage={heroImage} />
                    </div>
                </div>
            </section>

            <div className="page-wrap pt-8 pb-24 lg:pb-16 flex flex-col gap-6">
                {/* Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
                    <div className="relative w-full lg:w-[320px]">
                        <label htmlFor={`search-${category}`} className="sr-only">Search {plural}</label>
                        <HiOutlineSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" aria-hidden="true" />
                        <input
                            id={`search-${category}`}
                            type="search"
                            value={searchDraft}
                            onChange={(e) => setSearchDraft(e.target.value)}
                            maxLength={100}
                            placeholder={`Search ${plural}: colour, fit`}
                            className="w-full min-h-[44px] pl-10 pr-3 bg-white dark:bg-slate-900 border border-control text-[16px] lg:text-[15px] text-slate-900 dark:text-white placeholder-slate-500 outline-none!"
                        />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 min-w-0 order-last lg:order-none w-full lg:w-auto lg:flex-1">
                        <p className="text-[15px] text-slate-600 dark:text-slate-400 mr-2" aria-live="polite">
                            {status === "loading" ? `Loading ${plural}...` : status === "error" ? "Could not load" : (
                                <><span className="font-medium text-slate-900 dark:text-white text-[18px] tabular-nums">{total}</span> {plural1(total)}</>
                            )}
                        </p>
                        {activeChips.map((c) => (
                            <button
                                key={c.key}
                                type="button"
                                onClick={c.remove}
                                className="tap inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-2.5 text-[14px] font-medium bg-ink text-white dark:bg-sign dark:text-ink border border-line hover:bg-hot dark:hover:bg-white"
                                aria-label={`Remove filter: ${c.label}`}
                            >
                                {c.label}
                                <HiOutlineX className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                        ))}
                        {activeChips.length > 1 && (
                            <button type="button" onClick={clearAll} className="tap min-h-[40px] sm:min-h-[36px] px-1 text-[14px] font-medium text-slate-900 dark:text-white underline underline-offset-4 hover:no-underline">
                                Clear all
                            </button>
                        )}
                    </div>
                    <div className="w-full lg:w-auto flex items-center gap-2 sm:gap-3 lg:ml-auto">
                        <label htmlFor={`sort-${category}`} className="sr-only">Sort {plural}</label>
                        <div className="relative flex-1 lg:flex-none min-w-0">
                            <select
                                id={`sort-${category}`}
                                value={sort}
                                onChange={(e) => {
                                    pendingFocus.current = true;
                                    go({ sort: e.target.value });
                                    focusImages();
                                }}
                                className="w-full appearance-none min-h-[44px] bg-white dark:bg-slate-900 border border-control pl-3 sm:pl-4 pr-9 text-[16px] lg:text-[14px] font-bold text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                                {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                            </select>
                            <HiOutlineChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-600 dark:text-slate-300" aria-hidden="true" />
                        </div>
                        <button
                            type="button"
                            onClick={() => setShowMobileFilter((o) => !o)}
                            className={`lg:hidden shrink-0 flex items-center gap-2 min-h-[44px] px-4 border border-line text-[14px] font-bold transition-colors ${showMobileFilter ? "bg-ink text-sign dark:bg-sign dark:text-ink" : "text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800"}`}
                            aria-expanded={showMobileFilter}
                            aria-controls={`filters-${category}`}
                        >
                            {showMobileFilter ? <HiOutlineX className="w-4 h-4" aria-hidden="true" /> : <HiOutlineAdjustments className="w-4 h-4" aria-hidden="true" />}
                            <span>{showMobileFilter ? "Close" : "Filters"}</span>
                            {activeChips.length > 0 && !showMobileFilter && (
                                <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold bg-ink text-sign dark:bg-sign dark:text-ink tabular-nums">
                                    {activeChips.length}
                                </span>
                            )}
                        </button>
                    </div>
                </div>

                <div ref={rackRef} className="flex flex-col lg:flex-row gap-6 lg:gap-10">
                    <div
                        id={`filters-${category}`}
                        onClick={(e) => {
                            if (showMobileFilter && e.target === e.currentTarget) closeMobileAndFocus();
                        }}
                        className={`${
                            showMobileFilter
                                ? "fixed inset-0 z-[90] flex items-end bg-[#12110f]/55 backdrop-blur-xs lg:static lg:inset-auto lg:z-auto lg:block lg:bg-transparent lg:backdrop-blur-none"
                                : "hidden lg:block"
                        } w-full lg:w-[260px] shrink-0`}
                    >
                        <div
                            ref={mobileFilterDialogRef}
                            role={showMobileFilter ? "dialog" : undefined}
                            aria-modal={showMobileFilter ? "true" : undefined}
                            aria-label={showMobileFilter ? "Product filters" : undefined}
                            className="w-full max-h-[82dvh] flex flex-col bg-white dark:bg-slate-900 rounded-t-[24px] shadow-2xl border-t border-line overflow-hidden lg:max-h-none lg:block lg:bg-transparent lg:dark:bg-transparent lg:rounded-none lg:shadow-none lg:border-0 lg:overflow-visible"
                        >
                            {/* Mobile bottom-sheet drag cue & close bar */}
                            <div className="lg:hidden flex items-center justify-between px-4 pt-2.5 pb-1.5 border-b border-line bg-white dark:bg-slate-900 shrink-0">
                                <span className="w-11" aria-hidden="true" />
                                <span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-slate-600" aria-hidden="true" />
                                <button
                                    type="button"
                                    onClick={closeMobileAndFocus}
                                    aria-label="Close filters"
                                    className="grid size-11 place-items-center rounded-full text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                    <HiOutlineX className="w-5 h-5" aria-hidden="true" />
                                </button>
                            </div>

                            <div
                                ref={filterScrollRef}
                                onWheel={() => { savedFilterScroll.current = null; }}
                                onTouchStart={() => { savedFilterScroll.current = null; }}
                                onPointerDown={() => { savedFilterScroll.current = null; }}
                                className="flex-1 min-h-0 overflow-y-auto overscroll-contain filter-scroll lg:sticky lg:top-32 lg:max-h-[calc(100dvh-9rem)]"
                            >
                                <FilterSidebar category={category} value={filters} onChange={setFilters} facets={facets} />
                            </div>

                            {/* Pinned mobile bottom bar: live count + 1 tap focuses right onto the filtered products */}
                            <div className="lg:hidden shrink-0 border-t border-line bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-4 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
                                <button
                                    type="button"
                                    onClick={closeMobileAndFocus}
                                    className="btn-primary w-full"
                                >
                                    {refreshing ? "Checking the rack..." : `Show ${total} ${plural1(total)}`}
                                </button>
                            </div>
                        </div>
                    </div>

                    <div ref={gridRef} className="flex-1 min-w-0 relative" aria-busy={refreshing}>
                        {status === "loading" ? (
                            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-5" role="status" aria-label={`Loading ${plural}`}>
                                {[...Array(8)].map((_, i) => <SkeletonCard key={i} />)}
                            </div>
                        ) : status === "error" ? (
                            <RackEmptyState
                                mode="error"
                                offline={isOffline()}
                                plural={plural}
                                onRetry={() => fetchPage(1)}
                                other={other}
                            />
                        ) : products.length === 0 ? (
                            <RackEmptyState
                                mode="empty"
                                plural={plural}
                                activeChips={activeChips}
                                onClear={clearAll}
                                onQuickSale={() => {
                                    setSearchDraft("");
                                    go({ filters: { ...EMPTY_FILTERS, sale: true }, text: "" });
                                }}
                                other={other}
                            />
                        ) : (
                            <>
                                <h2 className="sr-only">{title}</h2>
                                <ul className={`grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-5 gap-y-7 sm:gap-y-9 transition-opacity ${refreshing ? "opacity-40 pointer-events-none" : ""}`}>
                                    {products.map((p, i) => (
                                        <li key={p._id}>
                                            <ProductCard
                                                product={p}
                                                colorVariants={colorVariantsByName.get((p.name || "").trim().toLowerCase())}
                                                eager={i < 4}
                                            />
                                        </li>
                                    ))}
                                </ul>

                                <div ref={loadMoreRef} className="flex justify-center py-10" aria-live="polite">
                                    {loadingMore && (
                                        <p className="flex items-center gap-3 text-[15px] font-bold text-slate-600 dark:text-slate-400">
                                            <span className="w-5 h-5 border border-line border-t-primary dark:border-t-sign rounded-full animate-spin" aria-hidden="true" />
                                            Loading more {plural}...
                                        </p>
                                    )}
                                    {loadMoreError && !loadingMore && (
                                        <div className="flex items-center gap-3 text-[15px] text-slate-600 dark:text-slate-400">
                                            <span>Could not load more {plural}.</span>
                                            <button type="button" onClick={loadMore} className="font-bold text-primary dark:text-sign underline underline-offset-4 cursor-pointer">
                                                Try again
                                            </button>
                                        </div>
                                    )}
                                    {!hasMore && !loadingMore && !loadMoreError && (
                                        <p className="text-[15px] font-bold text-slate-600 dark:text-slate-400">
                                            You've reached the end of the rack.{" "}
                                            <Link to={other.to} className="tap text-primary dark:text-sign underline underline-offset-4">{other.label}</Link>
                                        </p>
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>
            {/* Fixed mobile Sort & Filter bottom bar (thumb-reachable while browsing the rack) */}
            {!showMobileFilter && !showMobileSort && (
                <div
                    role="region"
                    aria-label="Mobile sort and filter bar"
                    className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-line bg-[#ffffff]/95 dark:bg-[#1e1d1b]/95 backdrop-blur-md shadow-[0_-8px_24px_rgba(0,0,0,0.08)] pb-[max(0.25rem,env(safe-area-inset-bottom))]"
                >
                    <div className="grid grid-cols-2 divide-x divide-line">
                        <button
                            type="button"
                            onClick={() => setShowMobileSort(true)}
                            className="flex items-center justify-center gap-2 min-h-[48px] text-[13px] font-bold uppercase tracking-[0.08em] text-slate-900 dark:text-white active:bg-slate-100 dark:active:bg-slate-800"
                        >
                            <HiOutlineSwitchVertical className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Sort</span>
                            {sort !== "newest" && (
                                <span className="size-1.5 rounded-full bg-hot dark:bg-sign shrink-0" aria-hidden="true" />
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowMobileFilter(true)}
                            className="flex items-center justify-center gap-2 min-h-[48px] text-[13px] font-bold uppercase tracking-[0.08em] text-slate-900 dark:text-white active:bg-slate-100 dark:active:bg-slate-800"
                        >
                            <HiOutlineAdjustments className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Filter</span>
                            {activeChips.length > 0 && (
                                <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold bg-ink text-sign dark:bg-sign dark:text-ink tabular-nums">
                                    {activeChips.length}
                                </span>
                            )}
                        </button>
                    </div>
                </div>
            )}

            {/* Mobile Sort Bottom Sheet */}
            {showMobileSort && (
                <div
                    className="lg:hidden fixed inset-0 z-[90] flex items-end bg-[#12110f]/55 backdrop-blur-xs"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) closeMobileSort();
                    }}
                >
                    <div
                        ref={mobileSortDialogRef}
                        role="dialog"
                        aria-modal="true"
                        aria-label={`Sort ${plural}`}
                        className="w-full bg-white dark:bg-slate-900 rounded-t-[24px] shadow-2xl border-t border-line overflow-hidden pb-[max(1rem,env(safe-area-inset-bottom))]"
                    >
                        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line">
                            <h2 className="text-[16px] font-bold uppercase tracking-[0.08em] text-slate-900 dark:text-white">Sort by</h2>
                            <button
                                type="button"
                                onClick={closeMobileSort}
                                aria-label="Close sort options"
                                className="grid size-10 place-items-center rounded-full text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                <HiOutlineX className="w-5 h-5" aria-hidden="true" />
                            </button>
                        </div>
                        <ul className="divide-y divide-line/60 px-2 py-1">
                            {SORTS.map((s) => {
                                const active = sort === s.value;
                                return (
                                    <li key={s.value}>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                pendingFocus.current = true;
                                                go({ sort: s.value });
                                                closeMobileSort();
                                                requestAnimationFrame(() => focusImages());
                                            }}
                                            className={`w-full flex items-center justify-between min-h-[48px] px-4 text-[15px] ${
                                                active
                                                    ? "font-bold text-primary dark:text-sign"
                                                    : "font-medium text-slate-700 dark:text-slate-300"
                                            }`}
                                        >
                                            <span>{s.label}</span>
                                            {active && <HiOutlineCheck className="w-5 h-5 shrink-0" aria-hidden="true" />}
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                </div>
            )}
        </main>
    );
}
