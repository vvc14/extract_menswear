import { useState, useEffect, useCallback, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { HiOutlineX, HiOutlinePhone, HiOutlineArrowRight } from "react-icons/hi";
import API from "../services/api";
import { Eagle } from "../components/brand/Logo";
import HangTag from "../components/brand/HangTag";
import ImageWall from "../components/ImageWall";
import AvaraButton from "../components/AvaraButton";
import useShopStock, { deliveryLine } from "../hooks/useShopStock";
import { buildDynamicPriceBands, inBand, inr } from "../utils/priceBands";
import { FABRIC_NOTES } from "../utils/fabrics";
import usePageTitle from "../hooks/usePageTitle";
import useDialog from "../hooks/useDialog";
import { optimizeImageUrl, srcSetFor } from "../utils/imageSrcSet";
import { lockBodyScroll } from "../utils/scrollLock";
import { isLowBandwidth } from "../utils/network";

// The shop only uses these for shirts, so they never point to the trouser rack.
const SHIRT_ONLY_FABRICS = new Set(["oxford", "twill"]);

const PHONES = ["6303087021", "7842244095"];
const rackOf = (p) => (p.category?.toLowerCase() === "trouser" ? "trousers" : "shirts");
const imageOf = (p) => (p.images?.length ? p.images[0] : p.imageUrl);

const rise = {
    hidden: { opacity: 0, y: 28 },
    visible: (i = 0) => ({ opacity: 1, y: 0, transition: { delay: 0.08 + i * 0.09, duration: 0.5, ease: [0.2, 0.8, 0.2, 1] } }),
};

/** One name per card: the catalogue lists some pieces twice (one per colour/stock batch). */
function uniqueByName(list) {
    const seen = new Set();
    return list.filter((p) => (seen.has(p.name) ? false : (seen.add(p.name), true)));
}

/** Strictly alternate shirt -> trouser -> shirt -> trouser for the hero Image Wall. */
function interleaveRacks(shirts, trousers) {
    const interleaved = [];
    if (shirts.length && trousers.length) {
        const pairs = Math.max(shirts.length, trousers.length);
        for (let i = 0; i < pairs; i++) {
            interleaved.push(shirts[i % shirts.length]);
            interleaved.push(trousers[i % trousers.length]);
        }
    } else {
        interleaved.push(...shirts, ...trousers);
    }
    return interleaved;
}

/* ─────────── Shop window: interactive infinite Image Wall of the newest pieces ─────────── */
function HeroArrivals({ status, items }) {
    const navigate = useNavigate();
    const [activeIdx, setActiveIdx] = useState(0);
    const [halted, setHalted] = useState(true);
    const lowBw = isLowBandwidth();

    const displayItems = useMemo(() => (lowBw ? items.slice(0, 6) : items), [items, lowBw]);

    const wallItems = useMemo(
        () =>
            displayItems.map((p) => {
                const img = imageOf(p);
                return {
                    id: p._id,
                    title: p.name,
                    image: img,
                    srcSet: srcSetFor(img),
                };
            }),
        [displayItems],
    );

    const handleItemClick = useCallback(
        (item) => {
            if (item?.id) navigate(`/product/${item.id}`);
        },
        [navigate],
    );

    const handleFocus = useCallback((idx) => {
        setActiveIdx(idx);
    }, []);

    const handleHaltedChange = useCallback((isHalted) => {
        setHalted(isHalted);
    }, []);

    if (status === "loading") {
        return (
            <div id="new-arrivals" className="scroll-mt-32" role="status" aria-label="Loading new arrivals">
                <div className="mb-1.5">
                    <p className="section-label !mb-0.5 !text-[12px]">New on the rack</p>
                    <h2 className="display text-[30px] sm:text-[38px] text-white">Just in</h2>
                </div>
                <div className="h-[400px] sm:h-[440px] lg:h-[clamp(420px,calc(100dvh-225px),560px)] w-full bg-[var(--page-alt)]/50 wall-blend animate-pulse" />
            </div>
        );
    }

    const focused = displayItems[activeIdx] || displayItems[0];

    return (
        <div id="new-arrivals" className="scroll-mt-32">
            <div className="mb-1.5 flex flex-wrap items-end justify-between gap-2">
                <div>
                    <p className="section-label !mb-0.5 !text-[12px]">New on the rack</p>
                    <h2 className="display text-[30px] sm:text-[38px] text-white">Just in</h2>
                </div>
                <p className="text-[12px] font-medium text-white/75 pb-0.5">Drag to explore · Tap any piece</p>
            </div>
            <ImageWall
                items={wallItems}
                columns={lowBw ? 2 : 4}
                gap={18}
                stagger={64}
                cardWidth={280}
                frameRatio={3 / 4}
                zoom={1.06}
                mobileZoom={0.88}
                interval={1800}
                order="serial"
                draggable
                cardShadow
                highlightFocus
                onFocus={handleFocus}
                onHaltedChange={handleHaltedChange}
                onItemClick={handleItemClick}
                className="h-[400px] sm:h-[440px] lg:h-[clamp(420px,calc(100dvh-225px),560px)] w-full bg-transparent wall-blend"
            />
            <div
                className={`mt-1 min-h-[44px] flex items-center justify-between gap-4 px-1 transition-opacity duration-200 ${
                    halted && focused ? "opacity-100" : "opacity-0 pointer-events-none"
                }`}
                aria-hidden={!halted || !focused || undefined}
            >
                {focused && (
                    <>
                        <Link
                            to={`/product/${focused._id}`}
                            tabIndex={halted ? undefined : -1}
                            className="min-w-0 truncate py-2 text-[14px] font-medium text-white hover:underline underline-offset-4"
                        >
                            {focused.name}
                        </Link>
                        <Link
                            to={`/product/${focused._id}`}
                            tabIndex={halted ? undefined : -1}
                            className="shrink-0 py-2 text-[14px] font-medium text-white hover:underline underline-offset-4"
                        >
                            View →
                        </Link>
                    </>
                )}
            </div>
        </div>
    );
}

export default function Home() {
    usePageTitle(null, {
        canonical: "/",
        description: "Shop tailored men's shirts and trousers directly from EXTRACT Premium Wear in Hyderabad. Cotton, linen, oxford and twill styles delivered across India.",
    });
    const navigate = useNavigate();
    const stock = useShopStock();
    const [newArrivals, setNewArrivals] = useState([]);
    const [arrivalsState, setArrivalsState] = useState("loading"); // loading | ready | error
    const [selectedFabric, setSelectedFabric] = useState(null);
    const fabricDialogRef = useDialog(!!selectedFabric, () => setSelectedFabric(null));

    useEffect(() => {
        if (!selectedFabric) return;
        return lockBodyScroll();
    }, [selectedFabric]);

    /* Everything below is computed from the live catalogue, never typed in. */
    const live = useMemo(() => uniqueByName(stock.products.filter((p) => p.stock > 0)), [stock.products]);
    const delivery = useMemo(() => deliveryLine(stock.products), [stock.products]);


    const bands = useMemo(() => buildDynamicPriceBands(live).map((band) => {
        const pieces = live.filter((p) => inBand(p.price, band));
        return {
            ...band,
            count: pieces.length,
            from: pieces.length ? Math.min(...pieces.map((p) => p.price)) : 0,
            racks: ["shirts", "trousers"]
                .map((r) => ({ rack: r, count: pieces.filter((p) => rackOf(p) === r).length }))
                .filter((r) => r.count > 0),
        };
    }).filter((b) => b.count > 0), [live]);

    const cuts = useMemo(() => [...live]
        .filter((p) => p.discount > 0 && p.originalPrice > p.price)
        .sort((a, b) => b.discount - a.discount)
        .slice(0, 4), [live]);

    const fetchNewArrivals = useCallback(async () => {
        setArrivalsState("loading");
        try {
            const { data } = await API.get("/products?limit=30&sort=newest&newArrivals=true");
            const unique = uniqueByName(Array.isArray(data) ? data : []);
            let shirts = unique.filter((p) => rackOf(p) === "shirts");
            let trousers = unique.filter((p) => rackOf(p) === "trousers");

            // If one rack has no recent arrivals, pull its newest pieces so the wall always alternates shirt -> trouser
            if (shirts.length > 0 && trousers.length === 0) {
                const { data: tData } = await API.get("/products?category=trouser&limit=12&sort=newest").catch(() => ({ data: [] }));
                trousers = uniqueByName(Array.isArray(tData) ? tData : []);
            } else if (trousers.length > 0 && shirts.length === 0) {
                const { data: sData } = await API.get("/products?category=shirt&limit=12&sort=newest").catch(() => ({ data: [] }));
                shirts = uniqueByName(Array.isArray(sData) ? sData : []);
            }

            setNewArrivals(interleaveRacks(shirts, trousers));
            setArrivalsState("ready");
        } catch {
            setNewArrivals([]);
            setArrivalsState("error");
        }
    }, []);

    useEffect(() => { fetchNewArrivals(); }, [fetchNewArrivals]);

    // Offline / flaky-network fallback: populate the hero wall from the cached catalog snapshot
    const heroItems = useMemo(() => {
        if (newArrivals.length >= 3) return newArrivals;
        if (arrivalsState === "loading" || live.length < 3) return newArrivals;
        return interleaveRacks(
            live.filter((p) => rackOf(p) === "shirts").slice(0, 8),
            live.filter((p) => rackOf(p) === "trousers").slice(0, 8),
        );
    }, [newArrivals, arrivalsState, live]);
    const effectiveArrivalsState = heroItems.length >= 3 ? "ready" : arrivalsState;

    // Fabrics currently in stock, derived directly from the cached catalogue (avoids 2 extra facet requests).
    const fabrics = useMemo(() => {
        if (stock.status === "loading") return null;
        const map = new Map();
        for (const p of live) {
            const value = p.fabric?.trim();
            if (!value) continue;
            const rack = rackOf(p);
            if (rack === "trousers" && SHIRT_ONLY_FABRICS.has(value.toLowerCase())) continue;
            if (!map.has(value)) map.set(value, { name: value, racks: [] });
            const entry = map.get(value);
            if (!entry.racks.includes(rack)) entry.racks.push(rack);
        }
        return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
    }, [stock.status, live]);

    const handleFabricClick = (fabric) => {
        if (fabric.racks.length === 1) {
            navigate(`/${fabric.racks[0]}`, {
                state: { rackState: { filters: { fabric: [fabric.name] } }, fromFabricLink: true },
            });
        } else {
            setSelectedFabric(fabric.name);
        }
    };

    const [lead, ...restCuts] = cuts;

    return (
        <main id="main-content">

            {/* ═══════════ HERO: the shop window. Sign-style headline left, the real rail right ═══════════ */}
            <section className="board relative overflow-hidden border-b border-line">
                <Eagle className="pointer-events-none absolute -left-24 -bottom-24 h-[420px] w-auto text-white opacity-[0.06] lg:left-auto lg:right-[52%] lg:-bottom-32 lg:h-[560px]" />

                <div className="page-wrap relative grid grid-cols-1 lg:grid-cols-12 gap-8 items-start lg:items-center pt-3 pb-6 sm:pt-4 sm:pb-8 lg:pt-3 lg:pb-4">
                    <div className="lg:col-span-5 lg:-mt-6 @container">
                        <motion.p
                            initial="hidden" animate="visible" variants={rise} custom={0}
                            className="text-[13px] font-medium uppercase tracking-[0.08em] text-white/85 mb-3"
                            
                        >
                            EXTRACT Premium Wear · Hyderabad
                        </motion.p>

                        <h1 className="display text-[min(42px,12cqi)] min-[400px]:text-[min(50px,12cqi)] sm:text-[min(78px,12cqi)] lg:text-[min(54px,12cqi)] xl:text-[min(68px,12cqi)] 2xl:text-[min(84px,12cqi)]">
                            <motion.span initial="hidden" animate="visible" variants={rise} custom={1} className="block text-white">Sharp shirts.</motion.span>
                            <motion.span initial="hidden" animate="visible" variants={rise} custom={2} className="block sign-type mt-1">Solid trousers.</motion.span>
                        </h1>

                        <motion.p
                            initial="hidden" animate="visible" variants={rise} custom={3}
                            className="mt-5 max-w-md text-[16px] sm:text-[18px] leading-relaxed text-white/90"
                        >
                            Picked off our own racks in Hyderabad and sent anywhere in India.
                            {delivery?.free && <> <strong className="text-sign font-medium">{delivery.text}.</strong></>}
                        </motion.p>

                        <motion.div initial="hidden" animate="visible" variants={rise} custom={4} className="mt-7 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-3 sm:gap-4">
                            <AvaraButton
                                to="/shirts"
                                variant="spin-border-dark"
                                spinDirection="cw"
                                className="w-full sm:w-[196px] text-[14px] sm:text-[15px]"
                            >
                                Shop shirts
                            </AvaraButton>
                            <AvaraButton
                                to="/trousers"
                                variant="spin-border"
                                spinDirection="ccw"
                                className="w-full sm:w-[196px] text-[14px] sm:text-[15px]"
                            >
                                Shop trousers
                            </AvaraButton>
                        </motion.div>
                    </div>

                    <div className="lg:col-span-7 lg:pl-6">
                        {effectiveArrivalsState === "error" || (effectiveArrivalsState === "ready" && heroItems.length < 3) ? (
                            <div className="relative mx-2 sm:mx-10 lg:mx-0 border border-line bg-white p-2 sm:p-3">
                                <img src="/images/site/home-hero.jpg" alt="Folded shirts and trousers laid out with a tie" width="1920" height="1280" fetchPriority="high" className="w-full aspect-[4/3] object-cover" />
                            </div>
                        ) : (
                            <HeroArrivals status={effectiveArrivalsState} items={heroItems} />
                        )}
                    </div>
                </div>
            </section>

            {/* ═══════════ PRICE TAGS: shop by what you want to spend (counts are live) ═══════════ */}
            {stock.status === "error" && live.length === 0 && (
                <section aria-label="Live catalogue status" className="bg-slate-50 dark:bg-[var(--page-alt)] border-b border-line">
                    <div className="page-wrap py-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                            <p className="text-[16px] font-semibold text-slate-900 dark:text-white">Couldn't load today's live rack counts</p>
                            <p className="mt-1 text-[14px] text-slate-600 dark:text-slate-400">Check your internet connection and tap try again, or browse our shirts and trousers directly.</p>
                        </div>
                        <button type="button" onClick={stock.retry} className="btn-primary shrink-0">Try again</button>
                    </div>
                </section>
            )}
            {bands.length > 0 && (
                <section aria-labelledby="budget-heading" className="relative bg-slate-50 dark:bg-[var(--page-alt)] border-b border-line overflow-hidden">
                    {/* Subtle warm ambient glow so the frosted glass price tag catches light cleanly */}
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute right-[4%] top-1/2 -translate-y-1/2 h-80 w-80 rounded-full bg-[#dfd9cf]/40 dark:bg-[#dfd9cf]/[0.12] blur-3xl"
                    />
                    <div className="page-wrap relative py-16 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-start">
                        <div className="lg:col-span-4 lg:pt-10 @container">
                            <p className="section-label">Shop by price</p>
                            <h2 id="budget-heading" className="display text-[min(44px,14cqi)] sm:text-[min(60px,14cqi)] text-slate-900 dark:text-white">What's the budget?</h2>
                            <p className="mt-5 max-w-sm text-[16px] leading-relaxed text-slate-600 dark:text-slate-400">
                                Pick a tag. The count is what is on the rack right now.
                            </p>
                        </div>

                        <div className="lg:col-span-8">
                            <div className="rail-rod" aria-hidden="true" />
                            {/* phones: tags hang side by side and scroll along the rod; wider screens: all three in a row */}
                            <ul className="-mt-[7px] flex gap-5 overflow-x-auto snap-x snap-mandatory pb-6 pr-6 pl-2 sm:grid sm:grid-cols-3 sm:overflow-visible sm:pb-2 sm:px-4 lg:px-2 xl:px-6" aria-label="Price bands">
                                {bands.map((band, i) => {
                                    const tone = ["yellow", "white", "blue"][i % 3];
                                    const onBlue = tone === "blue";
                                    return (
                                        <li key={band.id} className={`hang-settle w-[min(240px,72vw)] shrink-0 snap-start sm:w-auto ${i === 1 ? "sm:[--drop:80px]" : i === 2 ? "sm:[--drop:56px]" : ""}`} style={{ animationDelay: `${i * 0.12}s` }}>
                                            <HangTag tone={tone} className="swing" tagClassName="@container lg:!px-3.5 xl:!px-5" style={{ "--string": "var(--drop, 40px)" }}>
                                                <p className="text-[14px] font-medium uppercase tracking-[0.06em] opacity-80" >
                                                    {band.count} {band.count === 1 ? "piece" : "pieces"}
                                                </p>
                                                <h3 className="display text-[min(34px,19cqi)] sm:text-[min(38px,19cqi)] leading-[0.95] mt-1">{band.label}</h3>
                                                <p className={`mt-2 text-[14px] font-semibold ${onBlue ? "text-white/90" : "text-ink/80"}`}>From {inr(band.from)}</p>
                                                <div className="mt-5 flex flex-col gap-2.5">
                                                    {band.racks.map(({ rack, count }) => (
                                                        <AvaraButton
                                                            key={rack}
                                                            to={`/${rack}`}
                                                            state={{ rackState: { filters: { price: band.id } } }}
                                                            data-price-band={band.id}
                                                            variant="slide-bg"
                                                            inverted={onBlue}
                                                            className="!px-3.5 lg:!px-2.5 xl:!px-4 text-[13px] xl:text-[14px]"
                                                        >
                                                            <span className="capitalize truncate">{rack}</span>
                                                            <span className="inline-flex items-center gap-1.5 xl:gap-2 shrink-0">
                                                                <span
                                                                    className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[12px] font-bold tabular-nums transition-colors duration-400 ${
                                                                        onBlue
                                                                            ? "bg-[#f7f5f0]/15 group-hover:bg-[#1c1a17]/12"
                                                                            : "bg-[#1c1a17]/[0.07] group-hover:bg-[#f7f5f0]/18"
                                                                    }`}
                                                                >
                                                                    {count}
                                                                </span>
                                                                <HiOutlineArrowRight
                                                                    className="size-3.5 opacity-60 transition-[transform,opacity] duration-300 group-hover:translate-x-0.5 group-hover:opacity-100"
                                                                    aria-hidden="true"
                                                                />
                                                            </span>
                                                        </AvaraButton>
                                                    ))}
                                                </div>
                                            </HangTag>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    </div>
                </section>
            )}

            {/* ═══════════ TWO RACKS ═══════════ */}
            <section aria-labelledby="racks-heading" className="bg-white dark:bg-night">
                <div className="page-wrap py-16 sm:py-24">
                    <h2 id="racks-heading" className="sr-only">Shop by rack</h2>
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-6 md:gap-8">
                        {[
                            { name: "Shirts", to: "/shirts", image: "/images/site/category-shirts.jpg", line: "Casual, formal and party wear", span: "md:col-span-7", ratio: "aspect-[4/5] md:aspect-[7/6]" },
                            { name: "Trousers", to: "/trousers", image: "/images/site/category-trousers.jpg", line: "Formal, casual and slim fit", span: "md:col-span-5 md:mt-24", ratio: "aspect-[4/5]" },
                        ].map((rack) => (
                            <Link key={rack.name} to={rack.to} className={`group relative block self-start border border-line  card-hover ${rack.span}`}>
                                <div className={`overflow-hidden ${rack.ratio}`}>
                                    <img src={rack.image} alt="" width="800" height="1200" loading="lazy" className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.04]" />
                                </div>
                                <div className="absolute left-0 bottom-0 board border-t border-r border-line px-5 py-4 sm:px-7 sm:py-5">
                                    <h3 className="display sign-type text-[40px] sm:text-[56px]">{rack.name}</h3>
                                    <p className="mt-2 text-[14px] sm:text-[15px] font-semibold text-white">{rack.line}</p>
                                </div>
                            </Link>
                        ))}
                    </div>
                </div>
            </section>

            {/* ═══════════ BIGGEST CUTS: one lead piece, the rest as a bill-style list ═══════════ */}
            {lead && (
                <section id="cuts" aria-labelledby="cuts-heading" className="bg-[#1c1a17] dark:bg-[var(--page-alt)] text-[#e0dbd2] scroll-mt-28">
                    <div className="page-wrap py-16 sm:py-20">
                        <div className="flex flex-wrap items-end justify-between gap-4 mb-10">
                            <h2 id="cuts-heading" className="display text-[44px] sm:text-[68px] lg:text-[80px]">
                                Biggest cuts <span className="block italic text-[#ece8e1]/80">on the rack</span>
                            </h2>
                            <p className="max-w-xs text-[16px] font-semibold text-[#ece8e1]">Sorted by discount, from the live price list.</p>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                            <Link to={`/product/${lead._id}`} className="group lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 bg-white text-ink border border-line transition-all">
                                <div className="relative overflow-hidden border-b sm:border-b-0 sm:border-r border-line bg-slate-100">
                                    <img src={optimizeImageUrl(imageOf(lead), 720)} srcSet={srcSetFor(imageOf(lead))} sizes="(min-width: 640px) 40vw, 100vw" alt={lead.name} width="600" height="800" loading="lazy" decoding="async" className="w-full h-full aspect-[3/4] sm:aspect-auto object-cover object-top group-hover:scale-[1.03] transition-transform duration-500" />
                                </div>
                                <div className="p-6 sm:p-8 flex flex-col @container">
                                    <p className="display text-[min(72px,33cqi)] sm:text-[min(96px,33cqi)] text-hot leading-[0.85]">{lead.discount}%</p>
                                    <p className="display text-[28px] text-hot">off</p>
                                    <h3 className="mt-6 text-[18px] sm:text-[20px] font-bold leading-snug" style={{ letterSpacing: 0 }}>{lead.name}</h3>
                                    <div className="mt-auto pt-6 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                                        <span className="price-tag text-[26px]">{inr(lead.price)}</span>
                                        <span className="text-[15px] text-[#4a4a4a] line-through">{inr(lead.originalPrice)}</span>
                                    </div>
                                    <p className="mt-3 text-[15px] font-medium text-hot">You save {inr(lead.originalPrice - lead.price)}</p>
                                </div>
                            </Link>

                            {restCuts.length > 0 && (
                                <ol className="lg:col-span-5 flex flex-col gap-4">
                                    {restCuts.map((p) => (
                                        <li key={p._id}>
                                            <Link to={`/product/${p._id}`} className="group flex items-center gap-3 sm:gap-4 bg-white text-ink border border-line p-3 sm:pr-4 transition-colors">
                                                <img src={optimizeImageUrl(imageOf(p), 240)} srcSet={srcSetFor(imageOf(p))} sizes="72px" alt="" width="120" height="160" loading="lazy" decoding="async" className="w-16 h-[86px] sm:w-[72px] sm:h-[96px] object-cover object-top border border-line shrink-0" />
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-[14px] sm:text-[15px] font-bold leading-snug line-clamp-2">{p.name}</p>
                                                    <div className="mt-2 flex flex-wrap items-center gap-2">
                                                        <span className="price-tag text-[15px] sm:text-[16px]">{inr(p.price)}</span>
                                                        <span className="text-[13px] sm:text-[14px] text-[#4a4a4a] line-through">{inr(p.originalPrice)}</span>
                                                        <span className="stamp text-[12px] sm:hidden">{p.discount}% off</span>
                                                    </div>
                                                </div>
                                                <span className="stamp text-[14px] shrink-0 hidden sm:inline-block">{p.discount}% off</span>
                                            </Link>
                                        </li>
                                    ))}
                                </ol>
                            )}
                        </div>
                    </div>
                </section>
            )}

            {/* ═══════════ FABRIC BOARD: built from what is actually in stock ═══════════ */}
            {fabrics?.length !== 0 && (
                <section aria-labelledby="fabric-heading" className="bg-white dark:bg-night">
                    <div className="page-wrap py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-10">
                        <div className="lg:col-span-4 @container">
                            <div className="lg:sticky lg:top-40">
                                <p className="section-label">Shop by cloth</p>
                                <h2 id="fabric-heading" className="display text-[min(44px,19cqi)] sm:text-[min(60px,19cqi)] text-slate-900 dark:text-white">Pick your fabric</h2>
                                <p className="mt-5 max-w-sm text-[16px] leading-relaxed text-slate-600 dark:text-slate-400">
                                    Every cloth we have in stock right now. Tap one to see what we carry in it.
                                </p>
                            </div>
                        </div>

                        {fabrics === null ? (
                            <ul className="lg:col-span-8 border-t border-line" role="status" aria-label="Loading fabrics">
                                {[0, 1, 2].map((i) => (
                                    <li key={i} className="border-b border-line py-6 px-4 animate-pulse">
                                        <div className="h-10 w-48 bg-slate-100 dark:bg-slate-800" />
                                        <div className="mt-3 h-4 w-72 max-w-full bg-slate-100 dark:bg-slate-800" />
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <ul className="lg:col-span-8 border-t border-line">
                                {fabrics.map((fabric, i) => (
                                    <li key={fabric.name} className="border-b border-line">
                                        <button
                                            type="button"
                                            onClick={() => handleFabricClick(fabric)}
                                            className="group w-full grid grid-cols-[auto_1fr] sm:grid-cols-[auto_1fr_auto] items-center gap-x-4 sm:gap-x-6 gap-y-2 py-5 sm:py-6 px-2 sm:px-4 text-left hover:bg-sign transition-colors"
                                        >
                                            <span className="text-[14px] font-medium tabular-nums text-slate-500 dark:text-slate-400 group-hover:text-ink">{String(i + 1).padStart(2, "0")}</span>
                                            <span className="min-w-0">
                                                <span className="block display text-[38px] sm:text-[58px] text-slate-900 dark:text-white group-hover:text-ink">{fabric.name}</span>
                                                {FABRIC_NOTES[fabric.name.toLowerCase()] && (
                                                    <span className="block mt-2 text-[14px] sm:text-[16px] text-slate-600 dark:text-slate-400 group-hover:text-ink">{FABRIC_NOTES[fabric.name.toLowerCase()]}</span>
                                                )}
                                            </span>
                                            <span className="col-start-2 sm:col-start-auto flex gap-2">
                                                {fabric.racks.map((r) => (
                                                    <span key={r} className="text-[14px] font-medium uppercase px-2 py-1 border border-line text-slate-900 dark:text-white group-hover:text-ink">{r}</span>
                                                ))}
                                            </span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </section>
            )}

            {/* ═══════════ WHOLESALE: the shop's own visiting card ═══════════ */}
            <section aria-labelledby="wholesale-heading" className="bg-sign text-ink border-y border-line">
                <div className="page-wrap py-14 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
                    <div className="lg:col-span-6">
                        <h2 id="wholesale-heading" className="display text-[44px] sm:text-[64px]">Buying in bulk?</h2>
                        <p className="mt-4 max-w-xl text-[17px] leading-relaxed font-medium">
                            Stocking a shop, kitting out a wedding party or ordering uniforms for a team? We sell wholesale too. Call the counter and ask for bulk rates.
                        </p>
                    </div>
                    <div className="lg:col-span-6 lg:justify-self-end w-full max-w-[520px]">
                        <div className="bolted board border border-line px-5 pt-7 pb-5 sm:px-8 sm:pt-8 sm:pb-6">
                            <div className="flex items-center gap-3 min-w-0">
                                <Eagle className="w-10 sm:w-12 h-auto text-white shrink-0" />
                                <div className="leading-none min-w-0">
                                    <p className="logo-word text-[24px] sm:text-[30px]">EXTRACT</p>
                                    <p className="logo-tag text-[9px] sm:text-[10px]">WHOLESALE &amp; RETAIL</p>
                                </div>
                            </div>
                            <ul className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {PHONES.map((p) => (
                                    <li key={p}>
                                        <a href={`tel:+91${p}`} className="flex items-center justify-center gap-2 min-h-[52px] px-4 bg-sign text-ink border border-line text-[17px] sm:text-[18px] whitespace-nowrap font-medium tabular-nums transition-transform">
                                            <HiOutlinePhone className="w-5 h-5 shrink-0" aria-hidden="true" />
                                            {p.slice(0, 5)} {p.slice(5)}
                                        </a>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </div>
                </div>
            </section>

            {/* ═══════════ Fabric sold on both racks: which one? ═══════════ */}
            <AnimatePresence>
                {selectedFabric && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-ink/80"
                        onClick={() => setSelectedFabric(null)}
                    >
                        <motion.div
                            initial={{ y: 16 }}
                            animate={{ y: 0 }}
                            exit={{ y: 16 }}
                            ref={fabricDialogRef}
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="fabric-dialog-title"
                            onClick={(e) => e.stopPropagation()}
                            className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain bg-white dark:bg-slate-900 border border-line shadow-2xl"
                        >
                            <div className="board relative border-b border-line px-6 py-5 pr-16">
                                <h3 id="fabric-dialog-title" className="display text-[32px] sm:text-[34px] sign-type">{selectedFabric}</h3>
                                <p className="mt-2 text-[15px] text-white/90">We stock {selectedFabric.toLowerCase()} in both racks. Which one?</p>
                                <button
                                    type="button"
                                    onClick={() => setSelectedFabric(null)}
                                    className="absolute top-3 right-3 w-11 h-11 flex items-center justify-center text-white hover:bg-white/10"
                                    aria-label="Close"
                                >
                                    <HiOutlineX className="w-6 h-6" aria-hidden="true" />
                                </button>
                            </div>
                            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3 sm:gap-4 p-5 sm:p-6">
                                <Link
                                    to="/shirts"
                                    state={{ rackState: { filters: { fabric: [selectedFabric] } }, fromFabricLink: true }}
                                    onClick={() => setSelectedFabric(null)}
                                    className="btn-buy !px-3"
                                >
                                    Shirts
                                </Link>
                                <Link
                                    to="/trousers"
                                    state={{ rackState: { filters: { fabric: [selectedFabric] } }, fromFabricLink: true }}
                                    onClick={() => setSelectedFabric(null)}
                                    className="btn-outline !px-3"
                                >
                                    Trousers
                                </Link>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </main>
    );
}
