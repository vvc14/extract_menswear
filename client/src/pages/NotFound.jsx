import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
    HiOutlineArrowRight,
    HiOutlineBookOpen,
    HiOutlineHome,
    HiOutlineInformationCircle,
    HiOutlinePhone,
    HiOutlineQuestionMarkCircle,
    HiOutlineRefresh,
    HiOutlineSearch,
    HiOutlineShoppingBag,
    HiOutlineTag,
    HiOutlineTruck,
} from "react-icons/hi";
import { Eagle } from "../components/brand/Logo";
import AvaraButton from "../components/AvaraButton";
import useHoverPill from "../hooks/useHoverPill";
import usePageTitle from "../hooks/usePageTitle";

// Adapted from Avara UI MapNotFoundSection + SearchNotFoundSection
// (https://avaraui.com/r/not-found-map.json & https://avaraui.com/r/not-found-search.json)

const EASE = "ease-[cubic-bezier(0.22,1,0.36,1)]";
const ALL = "All";
const rise = (index, base = 0) => ({ "--nf-d": `${base + index * 60}ms` });

/** A closed, smooth contour line of a topographic hill. */
function contour(cx, cy, radius, ring) {
    const n = 16;
    const pts = Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        const wobble = 1 + 0.16 * Math.sin(a * 3 + ring * 0.7) + 0.08 * Math.sin(a * 5 + ring * 1.3);
        return [cx + Math.cos(a) * radius * wobble * 1.5, cy + Math.sin(a) * radius * wobble];
    });
    const at = (i) => pts[(i + n) % n];
    let d = `M${at(0)[0].toFixed(1)} ${at(0)[1].toFixed(1)}`;
    for (let i = 0; i < n; i++) {
        const [x0, y0] = at(i - 1);
        const [x1, y1] = at(i);
        const [x2, y2] = at(i + 1);
        const [x3, y3] = at(i + 2);
        d += `C${(x1 + (x2 - x0) / 6).toFixed(1)} ${(y1 + (y2 - y0) / 6).toFixed(1)} ${(x2 - (x3 - x1) / 6).toFixed(1)} ${(y2 - (y3 - y1) / 6).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    }
    return `${d}Z`;
}

const CONTOURS = [
    ...Array.from({ length: 9 }, (_, k) => ({ d: contour(230, 190, 30 + k * 22, k), index: k % 4 === 0 })),
    ...Array.from({ length: 8 }, (_, k) => ({ d: contour(780, 410, 26 + k * 22, k + 3), index: k % 4 === 0 })),
];

const SUGGESTIONS = [
    {
        label: "Shirts",
        description: "Plain, checked & tailored cuts for office and weekend",
        to: "/shirts",
        category: "Shop",
        icon: HiOutlineShoppingBag,
    },
    {
        label: "Trousers",
        description: "Formal, casual & slim fits cut for all-day comfort",
        to: "/trousers",
        category: "Shop",
        icon: HiOutlineShoppingBag,
    },
    {
        label: "Deals & Offers",
        description: "Marked-down shirts and trousers on the rack right now",
        to: "/shirts",
        state: { rackState: { filters: { sale: true } } },
        category: "Shop",
        icon: HiOutlineTag,
    },
    {
        label: "Size Guide",
        description: "Shirt S–XXL & trouser 28–38 measurement charts in inches & cm",
        to: "/size-guide",
        category: "Help",
        icon: HiOutlineBookOpen,
    },
    {
        label: "Shipping & Delivery",
        description: "Dispatched from Hyderabad and delivered across India",
        to: "/shipping",
        category: "Help",
        icon: HiOutlineTruck,
    },
    {
        label: "7-Day Returns",
        description: "Easy returns and refund timelines explained simply",
        to: "/returns",
        category: "Help",
        icon: HiOutlineRefresh,
    },
    {
        label: "About EXTRACT",
        description: "Our Hyderabad workshop, fabrics and tailoring standards",
        to: "/about",
        category: "Store",
        icon: HiOutlineInformationCircle,
    },
    {
        label: "Contact & Support",
        description: "Reach our store directly by phone or message",
        to: "/contact",
        category: "Store",
        icon: HiOutlinePhone,
    },
    {
        label: "FAQ",
        description: "Quick answers on orders, sizing, UPI and delivery",
        to: "/faq",
        category: "Help",
        icon: HiOutlineQuestionMarkCircle,
    },
];

const SHORTCUTS = [
    { to: "/shirts", label: "Shirts" },
    { to: "/trousers", label: "Trousers" },
    { to: "/size-guide", label: "Size Guide" },
    { to: "/about", label: "About" },
    { to: "/contact", label: "Contact" },
    { to: "/faq", label: "FAQ" },
];

/** Drifting topographic background from Avara UI MapNotFoundSection. */
function ContourMap() {
    return (
        <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 [mask-image:radial-gradient(ellipse_82%_76%_at_50%_46%,#000_32%,transparent_100%)]"
        >
            <svg
                viewBox="0 0 1000 600"
                preserveAspectRatio="xMidYMid slice"
                className="nf-loop size-full [animation:nf-drift_28s_ease-in-out_infinite_alternate]"
            >
                <g fill="none">
                    {CONTOURS.map((c, i) => (
                        <path
                            key={i}
                            d={c.d}
                            className={
                                c.index
                                    ? "stroke-[#1c1a17]/[0.13] dark:stroke-[#ece8e1]/[0.11]"
                                    : "stroke-[#1c1a17]/[0.06] dark:stroke-[#ece8e1]/[0.055]"
                            }
                            strokeWidth={c.index ? 1.5 : 1}
                        />
                    ))}
                </g>
            </svg>
        </div>
    );
}

/** Self-drawing dashed route leading to a gently bobbing pin from Avara UI MapNotFoundSection. */
function LostPin() {
    return (
        <svg viewBox="0 0 320 124" aria-hidden="true" className="h-auto w-full max-w-[260px] sm:max-w-[290px] overflow-visible">
            <defs>
                <mask id="nf-route-reveal">
                    <path
                        pathLength={1}
                        d="M12 104C60 104 62 60 110 66S168 108 214 78"
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth={8}
                        strokeLinecap="round"
                        className="nf-draw"
                        style={rise(1)}
                    />
                </mask>
            </defs>
            <path
                d="M12 104C60 104 62 60 110 66S168 108 214 78"
                fill="none"
                strokeLinecap="round"
                strokeDasharray="6 9"
                mask="url(#nf-route-reveal)"
                className="stroke-[#1c1a17]/35 dark:stroke-[#ece8e1]/35"
                strokeWidth={3}
            />
            <g className="[transform-box:fill-box]">
                <ellipse
                    cx="248"
                    cy="108"
                    rx="18"
                    ry="5"
                    className="nf-loop fill-[#1c1a17]/[0.14] dark:fill-black/45 blur-[2px] [animation:nf-breathe_2.6s_ease-in-out_infinite] [transform-box:fill-box] [transform-origin:center]"
                />
                <circle
                    cx="248"
                    cy="108"
                    r="24"
                    className="nf-loop fill-hot/25 dark:fill-rose-400/25 [animation:nf-ripple_2.6s_ease-out_infinite] [transform-box:fill-box] [transform-origin:center]"
                />
            </g>
            <g className="nf-loop [animation:nf-bob_2.6s_ease-in-out_infinite]">
                <path
                    d="M248 102C232 84 224 72 224 58a24 24 0 0 1 48 0c0 14-8 26-24 44z"
                    className="fill-hot dark:fill-[#e0dbd2] drop-shadow-[0_10px_8px_rgba(28,26,23,0.18)]"
                />
                <circle cx="248" cy="58" r="13" className="fill-[#f7f5f0] dark:fill-[#22211f]" />
                <text
                    x="248"
                    y="64"
                    textAnchor="middle"
                    className="fill-hot dark:fill-[#e0dbd2] text-[17px] font-bold"
                >
                    ?
                </text>
            </g>
        </svg>
    );
}

/** Avara UI gliding pill tab bar for filtering store suggestions. */
function CategoryTabs({ tabs, value, onChange }) {
    const refs = useRef({});
    const [box, setBox] = useState({ left: 0, width: 0 });
    const { containerProps, pillRef } = useHoverPill();

    useLayoutEffect(() => {
        const measure = () => {
            const el = refs.current[value];
            if (el) setBox({ left: el.offsetLeft, width: el.offsetWidth });
        };
        measure();
        window.addEventListener("resize", measure);
        return () => window.removeEventListener("resize", measure);
    }, [value, tabs]);

    const onKeyDown = (e) => {
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const next = tabs[(tabs.indexOf(value) + step + tabs.length) % tabs.length];
        if (!next) return;
        onChange(next);
        refs.current[next]?.focus();
    };

    return (
        <div
            {...containerProps}
            role="tablist"
            aria-label="Store page categories"
            onKeyDown={onKeyDown}
            className="relative flex w-fit max-w-full gap-0.5 rounded-full bg-[#efebe3] dark:bg-[#22211f] p-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
            <span
                ref={pillRef}
                aria-hidden="true"
                className="pointer-events-none absolute left-0 top-0 rounded-full bg-[#1c1a17]/[0.06] dark:bg-[#ece8e1]/[0.08] opacity-0"
            />
            <span
                aria-hidden="true"
                className={`pointer-events-none absolute bottom-1 top-1 rounded-full bg-white dark:bg-[#34322e] shadow-[0_1px_2px_rgba(28,26,23,0.08),0_6px_14px_-6px_rgba(28,26,23,0.2)] transition-[left,width] duration-500 ${EASE} motion-reduce:transition-none`}
                style={{ left: box.left, width: box.width }}
            />
            {tabs.map((tab) => (
                <button
                    key={tab}
                    ref={(el) => {
                        refs.current[tab] = el;
                    }}
                    data-pill
                    type="button"
                    role="tab"
                    aria-selected={tab === value}
                    tabIndex={tab === value ? 0 : -1}
                    onClick={() => onChange(tab)}
                    className={`relative z-10 shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-semibold whitespace-nowrap transition-colors duration-300 ${
                        tab === value
                            ? "text-[#1c1a17] dark:text-[#ece8e1]"
                            : "text-[#4d4943] dark:text-[#a8a298] hover:text-[#1c1a17] dark:hover:text-[#ece8e1]"
                    }`}
                >
                    {tab}
                </button>
            ))}
        </div>
    );
}

/** Avara UI-enhanced 404 Not Found page tailored to EXTRACT Premium Wear. */
export default function NotFound() {
    usePageTitle("Page not found", { noindex: true });
    const navigate = useNavigate();
    const shellRef = useRef(null);
    const [live, setLive] = useState(true);
    const [query, setQuery] = useState("");
    const [tab, setTab] = useState(ALL);

    const { containerProps: rowProps, pillRef: rowPillRef, hide: hideRowPill } = useHoverPill();
    const { containerProps: shortcutProps, pillRef: shortcutPillRef } = useHoverPill();

    useEffect(() => {
        const el = shellRef.current;
        if (!el || typeof IntersectionObserver === "undefined") return;
        const io = new IntersectionObserver(([entry]) => setLive(entry?.isIntersecting ?? true));
        io.observe(el);
        return () => io.disconnect();
    }, []);

    const tabs = useMemo(
        () => [ALL, ...Array.from(new Set(SUGGESTIONS.map((s) => s.category)))],
        [],
    );

    const rows = useMemo(() => {
        const q = query.trim().toLowerCase();
        return SUGGESTIONS
            .filter((s) => tab === ALL || s.category === tab)
            .filter((s) => !q || `${s.label} ${s.description}`.toLowerCase().includes(q))
            .slice(0, 5);
    }, [tab, query]);

    useEffect(() => {
        hideRowPill();
    }, [tab, query, hideRowPill]);

    const handleSearchSubmit = (e) => {
        e.preventDefault();
        const trimmed = query.trim();
        if (!trimmed) {
            navigate("/shirts");
            return;
        }
        if (rows.length === 1) {
            navigate(rows[0].to, { state: rows[0].state });
            return;
        }
        const targetRack = /trouser|pant|chino|denim|jean|waist/i.test(trimmed) ? "/trousers" : "/shirts";
        navigate(targetRack, { state: { rackState: { text: trimmed } } });
    };

    return (
        <main id="main-content" className="bg-[var(--page)]">
            <section
                ref={shellRef}
                data-nf-paused={!live}
                className="relative isolate flex min-h-[78dvh] w-full flex-col items-center justify-center overflow-hidden px-4 py-12 sm:px-6 sm:py-16 text-center"
            >
                <ContourMap />

                {/* Soft warm ambient halo & subtle brand eagle watermark */}
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute left-1/2 top-[16%] -z-10 size-[min(86vw,540px)] -translate-x-1/2 rounded-full bg-[#dfd9cf]/55 dark:bg-[#ece8e1]/[0.06] blur-[110px]"
                />
                <Eagle
                    aria-hidden="true"
                    className="pointer-events-none absolute right-[-60px] bottom-[-40px] -z-10 h-[300px] sm:h-[400px] w-auto text-[#1c1a17] dark:text-[#ece8e1] opacity-[0.035]"
                />

                <div className="flex w-full max-w-xl flex-col items-center">
                    {/* Avara Map LostPin illustration */}
                    <div className="nf-rise flex w-full justify-center" style={rise(0)}>
                        <LostPin />
                    </div>

                    {/* Focus-pulled 404 display numeral */}
                    <p
                        aria-hidden="true"
                        className="nf-focus display mt-2 select-none text-[clamp(4.5rem,17vw,7.25rem)] leading-none tracking-[-0.04em] text-[#1c1a17] dark:text-[#ece8e1]"
                        style={rise(1)}
                    >
                        404
                    </p>

                    <div className="nf-rise mt-3" style={rise(2)}>
                        <span className="inline-flex items-center gap-2 rounded-full border border-line bg-white/80 dark:bg-[#2a2825]/85 backdrop-blur-xs px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#4d4943] dark:text-[#b8b2a8]">
                            <span className="size-1.5 rounded-full bg-hot dark:bg-rose-400" aria-hidden="true" />
                            Off the rack · Page not found
                        </span>
                    </div>

                    <h1
                        className="nf-rise display mt-4 text-balance text-[clamp(1.85rem,5vw,2.75rem)] leading-[1.08] text-slate-900 dark:text-[#ece8e1]"
                        style={rise(3)}
                    >
                        Shutter&apos;s down on this page
                    </h1>

                    <p
                        className="nf-rise mt-3 max-w-md text-pretty text-[15px] sm:text-[16px] leading-relaxed text-slate-600 dark:text-[#b8b2a8]"
                        style={rise(4)}
                    >
                        This link may be old, or the piece sold out and came off the rack. Search the store below or jump straight to an open counter.
                    </p>

                    {/* Primary & secondary Avara UI actions */}
                    <div
                        className="nf-rise mt-7 flex w-full sm:w-auto flex-col sm:flex-row items-center justify-center gap-3"
                        style={rise(5)}
                    >
                        <AvaraButton
                            to="/"
                            variant="shine-sweep"
                            iconLeft={<HiOutlineHome className="size-4" aria-hidden="true" />}
                            className="w-full sm:w-auto !h-[48px] !px-7 text-[14.5px]"
                        >
                            Back to the shop
                        </AvaraButton>
                        <AvaraButton
                            variant="back-pill"
                            onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/"))}
                            className="w-full sm:w-auto !min-h-[48px] !px-5 text-[14px] justify-center"
                        >
                            Go back
                        </AvaraButton>
                    </div>

                    {/* Avara SearchNotFoundSection interactive soft tray */}
                    <div
                        className="nf-rise mt-9 w-full rounded-[28px] border border-line/85 bg-white/90 dark:bg-[#2a2825]/90 backdrop-blur-md p-2.5 sm:p-3.5 text-left shadow-[0_1px_2px_rgb(28_26_23/0.04),0_20px_48px_-24px_rgb(28_26_23/0.22)] dark:shadow-[0_1px_2px_rgb(0_0_0/0.25),0_22px_50px_-24px_rgb(0_0_0/0.55)]"
                        style={rise(6)}
                    >
                        <form
                            role="search"
                            onSubmit={handleSearchSubmit}
                            className="flex items-center gap-2 rounded-full bg-[#efebe3] dark:bg-[#22211f] p-1.5 pl-4 transition-shadow duration-300 focus-within:ring-2 focus-within:ring-[#1c1a17]/20 dark:focus-within:ring-[#ece8e1]/25"
                        >
                            <HiOutlineSearch
                                className="size-4 shrink-0 text-[#4d4943] dark:text-[#a8a298]"
                                aria-hidden="true"
                            />
                            <input
                                type="search"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder="Search shirts, trousers, size guide, returns..."
                                aria-label="Search the store"
                                className="h-9 min-w-0 flex-1 bg-transparent text-[14px] text-[#1c1a17] dark:text-[#ece8e1] outline-none placeholder:text-[#66615a] dark:placeholder:text-[#9c968d]"
                            />
                            <button
                                type="submit"
                                aria-label="Search store"
                                className={`grid size-9 shrink-0 place-items-center rounded-full bg-[#1c1a17] text-[#f7f5f0] dark:bg-[#ece8e1] dark:text-[#1c1a17] transition-[transform,opacity] duration-300 ${EASE} hover:opacity-90 active:scale-[0.95]`}
                            >
                                <HiOutlineArrowRight className="size-4" aria-hidden="true" />
                            </button>
                        </form>

                        <div className="mt-3 px-1">
                            <CategoryTabs tabs={tabs} value={tab} onChange={setTab} />
                        </div>

                        <div {...rowProps} className="relative mt-2" role="tabpanel">
                            <span
                                ref={rowPillRef}
                                aria-hidden="true"
                                className="pointer-events-none absolute left-0 top-0 rounded-[16px] bg-[#1c1a17]/[0.055] dark:bg-[#ece8e1]/[0.07] opacity-0"
                            />
                            {rows.length === 0 ? (
                                <p className="px-3 py-6 text-center text-[14px] text-slate-600 dark:text-[#a8a298]">
                                    No pages match &ldquo;{query.trim()}&rdquo;. Press Enter to search our live racks.
                                </p>
                            ) : (
                                rows.map((row) => {
                                    const Icon = row.icon;
                                    return (
                                        <Link
                                            key={`${tab}|${row.label}`}
                                            data-pill
                                            to={row.to}
                                            state={row.state}
                                            className="group/row relative z-10 flex items-center gap-3 rounded-[16px] px-2.5 py-2.5 transition-colors"
                                        >
                                            <span className="grid size-9 shrink-0 place-items-center rounded-[12px] bg-[#efebe3] dark:bg-[#22211f] text-[#4d4943] dark:text-[#b8b2a8] transition-colors duration-300 group-hover/row:text-[#1c1a17] dark:group-hover/row:text-[#ece8e1]">
                                                <Icon className="size-4" aria-hidden="true" />
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-[14px] font-semibold text-[#1c1a17] dark:text-[#ece8e1]">
                                                    {row.label}
                                                </span>
                                                <span className="block truncate text-[12px] text-[#59544d] dark:text-[#a8a298]">
                                                    {row.description}
                                                </span>
                                            </span>
                                            <HiOutlineArrowRight
                                                className="size-4 shrink-0 -rotate-45 text-[#4d4943] dark:text-[#a8a298] opacity-0 transition-[opacity,transform] duration-300 group-hover/row:opacity-100 group-hover/row:translate-x-0.5 group-hover/row:-translate-y-0.5 group-focus-visible/row:opacity-100"
                                                aria-hidden="true"
                                            />
                                        </Link>
                                    );
                                })
                            )}
                        </div>
                    </div>

                    {/* Avara gliding-pill open-counter shortcuts */}
                    <nav aria-label="Open counters" className="nf-rise mt-8 w-full max-w-xl" style={rise(7)}>
                        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-[#9c968d]">
                            Open counters
                        </p>
                        <div
                            {...shortcutProps}
                            className="relative inline-flex flex-wrap items-center justify-center gap-1 rounded-[22px] border border-line/70 bg-[#efebe3]/90 dark:bg-[#2a2825]/85 p-1.5"
                        >
                            <span
                                ref={shortcutPillRef}
                                aria-hidden="true"
                                className="pointer-events-none absolute left-0 top-0 rounded-full bg-[#1c1a17]/[0.08] dark:bg-[#ece8e1]/[0.1] opacity-0"
                            />
                            {SHORTCUTS.map((l) => (
                                <Link
                                    key={l.to}
                                    data-pill
                                    to={l.to}
                                    className="relative z-10 inline-flex min-h-[38px] items-center rounded-full px-3.5 text-[13px] font-semibold text-[#1c1a17] dark:text-[#e0dbd2]"
                                >
                                    {l.label}
                                </Link>
                            ))}
                        </div>
                    </nav>
                </div>
            </section>
        </main>
    );
}
