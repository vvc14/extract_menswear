import { useEffect, useMemo, useState } from "react";
import { HiChevronDown, HiCheck } from "react-icons/hi";
import { formatPriceLabel, formatPriceParam, inr, parsePriceParam } from "../utils/priceBands";
import { swatchFor, isDarkSwatch } from "../utils/colors";
import RangeSlider from "./RangeSlider";

function FilterSection({ title, count = 0, defaultOpen = false, children }) {
    const [open, setOpen] = useState(defaultOpen || count > 0);
    useEffect(() => {
        if (count > 0) setOpen(true);
    }, [count]);

    return (
        <div className="border-b border-line last:border-0">
            <button
                onClick={() => setOpen(!open)}
                type="button"
                className="w-full min-h-[48px] flex items-center justify-between py-3 text-left group"
                aria-expanded={open}
            >
                <span className="text-[15px] font-medium text-slate-900 dark:text-white uppercase">
                    {title}
                    {count > 0 && <span className="ml-2 text-[14px] text-primary dark:text-sign normal-case">({count})</span>}
                </span>
                <HiChevronDown
                    aria-hidden="true"
                    className={`w-5 h-5 text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white transition-transform duration-200 ${open ? "rotate-180" : ""}`}
                />
            </button>
            {open && <div className="pb-4">{children}</div>}
        </div>
    );
}

const chip = (active, empty) =>
    `border transition-colors  disabled:opacity-40 disabled:cursor-not-allowed disabled:active:translate-y-0 ${active
        ? "bg-primary text-white border-line dark:bg-sign dark:text-ink   "
        : `bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-line  ${empty ? "" : " dark:hover:border-sign"}`}`;

const Count = ({ n }) => <span className="ml-auto pl-2 text-[14px] font-bold tabular-nums opacity-70">{n}</span>;

export const EMPTY_FILTERS = {
    price: "",
    brand: [],
    fit: [],
    pattern: [],
    collar: [],
    sleeve: [],
    fabric: [],
    style: [],
    size: [],
    color: [],
    sale: false,
    stock: false,
};

const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "3XL", "4XL"];
const sizeRank = (s) => {
    const i = SIZE_ORDER.indexOf(String(s).toUpperCase());
    return i >= 0 ? i : 100 + (parseFloat(s) || 0);
};

// Facet options with counts. Selected values stay visible (so they can be unticked) even if
// other filters have left them with zero products.
const withSelected = (options = [], selected = []) => {
    const map = new Map(options.map((o) => [o.value, o.count]));
    for (const s of selected) if (!map.has(s)) map.set(s, 0);
    return [...map].map(([value, count]) => ({ value, count }));
};

/**
 * Baymard-aligned hybrid menswear price control:
 * 1. Avara UI dual-thumb RangeSlider with price distribution histogram bounded to live catalog min–max
 * 2. Synced Min / Max ₹ numeric inputs for exact mobile/desktop budgets
 * 3. Auto-computed dynamic quick-pick slabs spanning the real price spread with live counts
 */
function PriceFilterControl({ priceParam, priceRange, priceSlabs = [], priceHistogram = [], facetsLoaded = false, onChangePrice }) {
    const parsed = useMemo(() => parsePriceParam(priceParam), [priceParam]);
    const sliderMin = priceRange?.floor ?? 0;
    const sliderMax = priceRange?.ceil ?? 0;
    const step = priceRange?.step || 50;
    const hasSpread = Boolean(priceRange && sliderMax > sliderMin);

    const committedPair = useMemo(() => {
        if (!hasSpread) return [0, 0];
        if (!parsed) return [sliderMin, sliderMax];
        const lo = Math.max(sliderMin, Math.min(sliderMax, parsed.min));
        const hi = parsed.max == null ? sliderMax : Math.max(lo, Math.min(sliderMax, parsed.max));
        return [lo, hi];
    }, [hasSpread, parsed, sliderMin, sliderMax]);

    // Show actual active filter values in Min/Max boxes even when another filter temporarily shifts priceRange
    const displayPair = useMemo(() => {
        if (!parsed) return committedPair;
        return [parsed.min, parsed.max ?? sliderMax];
    }, [parsed, committedPair, sliderMax]);

    const [draft, setDraft] = useState(committedPair);
    const [minText, setMinText] = useState(String(displayPair[0]));
    const [maxText, setMaxText] = useState(String(displayPair[1]));
    const [editingField, setEditingField] = useState(null);

    useEffect(() => {
        setDraft(committedPair);
    }, [committedPair]);

    useEffect(() => {
        if (editingField === null) {
            setMinText(String(displayPair[0]));
            setMaxText(String(displayPair[1]));
        }
    }, [displayPair, editingField]);

    const marks = useMemo(() => {
        if (!hasSpread) return [];
        const mid = Math.round(((sliderMin + sliderMax) / 2) / step) * step;
        return mid > sliderMin && mid < sliderMax ? [sliderMin, mid, sliderMax] : [sliderMin, sliderMax];
    }, [hasSpread, sliderMin, sliderMax, step]);

    const displayVal = (field, raw) => {
        if (editingField === field) return raw;
        const num = parseInt(raw, 10);
        return Number.isFinite(num) ? num.toLocaleString("en-IN") : raw;
    };

    const commitRange = (lo, hi) => {
        if (!hasSpread) return;
        const cleanLo = Math.max(sliderMin, Math.min(sliderMax, Math.round(lo)));
        const cleanHi = Math.max(cleanLo, Math.min(sliderMax, Math.round(hi)));
        if (cleanLo <= sliderMin && cleanHi >= sliderMax) {
            if (priceParam) onChangePrice("");
            return;
        }
        const nextParam = formatPriceParam(cleanLo, cleanHi);
        if (nextParam !== priceParam) onChangePrice(nextParam);
    };

    const handleInputCommit = (field) => {
        setEditingField(null);
        const parsedLo = minText.trim() === "" ? sliderMin : parseInt(minText, 10);
        const parsedHi = maxText.trim() === "" ? sliderMax : parseInt(maxText, 10);
        let lo = Number.isFinite(parsedLo) ? Math.max(sliderMin, Math.min(sliderMax, parsedLo)) : committedPair[0];
        let hi = Number.isFinite(parsedHi) ? Math.max(sliderMin, Math.min(sliderMax, parsedHi)) : committedPair[1];
        // Honor whichever bound the shopper just edited if they crossed the other end
        if (lo > hi) {
            if (field === "max") lo = hi;
            else hi = lo;
        }
        setDraft([lo, hi]);
        setMinText(String(lo));
        setMaxText(String(hi));
        commitRange(lo, hi);
    };

    const handleInputKeyDown = (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
        }
    };

    const slabs = useMemo(
        () =>
            (Array.isArray(priceSlabs) ? priceSlabs : []).map((s) => ({
                ...s,
                label: formatPriceLabel(s.isFirst && s.min === 0 ? 0 : s.min, s.max),
            })),
        [priceSlabs],
    );

    if (!hasSpread && slabs.length === 0) {
        return (
            <div className="flex flex-col gap-2">
                <p className="text-[13px] text-slate-500 dark:text-slate-400">
                    {facetsLoaded ? "No prices in current selection." : "Checking prices..."}
                </p>
                {priceParam && (
                    <button
                        type="button"
                        onClick={() => onChangePrice("")}
                        className="self-start min-h-[36px] text-[13px] font-semibold text-primary dark:text-sign underline underline-offset-4 hover:no-underline cursor-pointer"
                    >
                        Reset price
                    </button>
                )}
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-3.5">
            {hasSpread && (
                <div className="space-y-3">
                    <RangeSlider
                        min={sliderMin}
                        max={sliderMax}
                        step={step}
                        value={draft}
                        format={inr}
                        label="Price"
                        marks={marks}
                        histogram={priceHistogram}
                        onValueChange={([lo, hi]) => {
                            setEditingField(null);
                            setDraft([lo, hi]);
                            setMinText(String(lo));
                            setMaxText(String(hi));
                        }}
                        onValueCommit={([lo, hi]) => commitRange(lo, hi)}
                    />

                    {/* Avara-style Minimum / Maximum editable cards */}
                    <div className="grid grid-cols-2 gap-2">
                        <label className="block cursor-text rounded-[12px] border border-line bg-[#f7f5f0]/80 dark:bg-[#24221e] px-3 py-2 transition-colors focus-within:border-[#1c1a17] dark:focus-within:border-[#ece8e1]">
                            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Minimum</span>
                            <span className="mt-0.5 flex items-baseline gap-0.5 text-[15px] font-bold tabular-nums text-slate-900 dark:text-white">
                                <span aria-hidden="true">₹</span>
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    value={displayVal("min", minText)}
                                    onFocus={(e) => {
                                        const el = e.currentTarget;
                                        setEditingField("min");
                                        requestAnimationFrame(() => el.select());
                                    }}
                                    onChange={(e) => setMinText(e.target.value.replace(/\D/g, ""))}
                                    onBlur={() => handleInputCommit("min")}
                                    onKeyDown={handleInputKeyDown}
                                    aria-label="Minimum price"
                                    className="w-full min-w-0 bg-transparent text-[15px] font-bold tabular-nums text-slate-900 dark:text-white outline-none"
                                />
                            </span>
                        </label>
                        <label className="block cursor-text rounded-[12px] border border-line bg-[#f7f5f0]/80 dark:bg-[#24221e] px-3 py-2 transition-colors focus-within:border-[#1c1a17] dark:focus-within:border-[#ece8e1]">
                            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Maximum</span>
                            <span className="mt-0.5 flex items-baseline gap-0.5 text-[15px] font-bold tabular-nums text-slate-900 dark:text-white">
                                <span aria-hidden="true">₹</span>
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    value={displayVal("max", maxText)}
                                    onFocus={(e) => {
                                        const el = e.currentTarget;
                                        setEditingField("max");
                                        requestAnimationFrame(() => el.select());
                                    }}
                                    onChange={(e) => setMaxText(e.target.value.replace(/\D/g, ""))}
                                    onBlur={() => handleInputCommit("max")}
                                    onKeyDown={handleInputKeyDown}
                                    aria-label="Maximum price"
                                    className="w-full min-w-0 bg-transparent text-[15px] font-bold tabular-nums text-slate-900 dark:text-white outline-none"
                                />
                            </span>
                        </label>
                    </div>
                </div>
            )}

            {/* Dynamic quick-pick slabs calculated between the rack's real min & max prices */}
            {slabs.length > 0 && (
                <div className="flex flex-col gap-2">
                    {slabs.map((slab) => {
                        const active = Boolean(
                            parsed &&
                            parsed.min === slab.min &&
                            (parsed.max === slab.max || (slab.isLast && parsed.max == null)),
                        );
                        const empty = slab.count === 0;
                        return (
                            <button
                                key={slab.id}
                                data-price-slab={slab.id}
                                onClick={() => onChangePrice(active ? "" : slab.id)}
                                type="button"
                                aria-pressed={active}
                                disabled={!active && empty}
                                className={`w-full flex items-center text-left px-3.5 min-h-[42px] text-[13.5px] font-bold ${chip(active, empty)}`}
                            >
                                <span className="truncate">{slab.label}</span>
                                <Count n={slab.count} />
                            </button>
                        );
                    })}
                </div>
            )}

            {priceParam && (
                <button
                    type="button"
                    onClick={() => onChangePrice("")}
                    className="self-start min-h-[36px] text-[13px] font-semibold text-primary dark:text-sign underline underline-offset-4 hover:no-underline cursor-pointer"
                >
                    Reset price
                </button>
            )}
        </div>
    );
}

/**
 * Controlled filter panel. The parent owns the state (see EMPTY_FILTERS) and fetches `facets`
 * from /products/facets, so every option shows how many products it would leave on the rack.
 */
export default function FilterSidebar({ category, value = EMPTY_FILTERS, onChange, facets }) {
    const toggle = (key, item) => {
        const list = value[key];
        onChange({ ...value, [key]: list.includes(item) ? list.filter((i) => i !== item) : [...list, item] });
    };

    const styleLabel = category === "shirt" ? "Style" : "Type";
    const activeCount = (value.brand?.length || 0) + (value.fit?.length || 0) + (value.pattern?.length || 0)
        + (value.collar?.length || 0) + (value.sleeve?.length || 0)
        + value.fabric.length + value.style.length + value.size.length + value.color.length
        + (value.price ? 1 : 0) + (value.sale ? 1 : 0) + (value.stock ? 1 : 0);

    const sizes = withSelected(facets?.size, value.size).sort((a, b) => sizeRank(a.value) - sizeRank(b.value));
    const colors = withSelected(facets?.color, value.color);
    const brands = withSelected(facets?.brand, value.brand || []);
    const fits = withSelected(facets?.fit, value.fit || []);
    const patterns = withSelected(facets?.pattern, value.pattern || []);
    const collars = withSelected(facets?.collar, value.collar || []);
    const sleeves = withSelected(facets?.sleeve, value.sleeve || []);
    const fabrics = withSelected(facets?.fabric, value.fabric);
    const styles = withSelected(facets?.style, value.style);

    const listOf = (key, options) => (
        <div className="flex flex-col gap-2">
            {options.map(({ value: item, count }) => {
                const checked = value[key].includes(item);
                return (
                    <label key={item} className={`flex items-center gap-3 min-h-[44px] group ${!checked && count === 0 ? "opacity-40 cursor-not-allowed" : "cursor-pointer"}`}>
                        <input
                            type="checkbox"
                            checked={checked}
                            disabled={!checked && count === 0}
                            onChange={() => toggle(key, item)}
                            className="w-5 h-5 accent-primary dark:accent-[#ffffff] cursor-pointer disabled:cursor-not-allowed"
                        />
                        <span className="flex flex-1 text-[15px] text-slate-700 dark:text-slate-300 group-hover:text-slate-900 dark:group-hover:text-white font-semibold">
                            {item}<Count n={count} />
                        </span>
                    </label>
                );
            })}
        </div>
    );

    const toggleRow = (key, label, n) => (
        <label className={`flex items-center gap-3 min-h-[44px] ${!value[key] && n === 0 ? "opacity-40 cursor-not-allowed" : "cursor-pointer"}`}>
            <input
                type="checkbox"
                role="switch"
                checked={value[key]}
                disabled={!value[key] && n === 0}
                onChange={() => onChange({ ...value, [key]: !value[key] })}
                className="w-5 h-5 accent-primary dark:accent-[#ffffff] cursor-pointer disabled:cursor-not-allowed"
            />
            <span className="flex flex-1 text-[15px] font-bold text-slate-800 dark:text-slate-200">{label}<Count n={n} /></span>
        </label>
    );

    return (
        <aside className="w-full lg:w-[250px] shrink-0" aria-label="Product filters">
            <div className="bg-white dark:bg-slate-900">
                <div className="flex items-center justify-between px-5 min-h-[56px] py-1.5 bg-sign text-ink border-b border-line">
                    <div className="flex items-center gap-2">
                        <h2 className="text-[17px] font-medium">Filters</h2>
                        {activeCount > 0 && (
                            <span className="text-[14px] font-medium text-sign bg-ink min-w-6 h-6 px-1 flex items-center justify-center" aria-label={`${activeCount} active`}>
                                {activeCount}
                            </span>
                        )}
                    </div>
                    {activeCount > 0 && (
                        <button
                            onClick={() => onChange(EMPTY_FILTERS)}
                            type="button"
                            className="min-h-[44px] text-[14px] font-bold text-ink underline underline-offset-4 hover:no-underline"
                        >
                            Clear all
                        </button>
                    )}
                </div>

                <div className="px-5">
                    <div className="py-2 border-b border-line">
                        {toggleRow("sale", "On sale", facets?.onSale ?? 0)}
                        {toggleRow("stock", "In stock only", facets?.inStock ?? 0)}
                    </div>

                    <FilterSection title="Price" defaultOpen count={value.price ? 1 : 0}>
                        <PriceFilterControl
                            priceParam={value.price}
                            priceRange={facets?.priceRange}
                            priceSlabs={facets?.priceSlabs}
                            priceHistogram={facets?.priceHistogram}
                            facetsLoaded={facets !== null}
                            onChangePrice={(nextPrice) => onChange({ ...value, price: nextPrice })}
                        />
                    </FilterSection>

                    {sizes.length > 0 && (
                        <FilterSection title="Size" defaultOpen count={value.size.length}>
                            <p className="text-[14px] text-slate-600 dark:text-slate-400 mb-2">Only sizes in stock right now.</p>
                            <div className="flex flex-wrap gap-2">
                                {sizes.map(({ value: size, count }) => {
                                    const active = value.size.includes(size);
                                    return (
                                        <button
                                            key={size}
                                            onClick={() => toggle("size", size)}
                                            type="button"
                                            aria-pressed={active}
                                            disabled={!active && count === 0}
                                            aria-label={`Size ${size}, ${count} ${count === 1 ? "product" : "products"}`}
                                            className={`min-w-[48px] h-[44px] px-3 text-[14px] font-medium ${chip(active, count === 0)}`}
                                        >
                                            {size}
                                        </button>
                                    );
                                })}
                            </div>
                        </FilterSection>
                    )}

                    {colors.length > 0 && (
                        <FilterSection title="Colour" defaultOpen count={value.color.length}>
                            <div className="grid grid-cols-2 lg:grid-cols-1 gap-2">
                                {colors.map(({ value: name, count }) => {
                                    const active = value.color.includes(name);
                                    const hex = swatchFor(name);
                                    return (
                                        <button
                                            key={name}
                                            onClick={() => toggle("color", name)}
                                            type="button"
                                            aria-pressed={active}
                                            disabled={!active && count === 0}
                                            className={`flex items-center gap-2.5 min-h-[44px] px-2.5 text-[14px] font-bold text-left ${chip(active, count === 0)}`}
                                        >
                                            <span
                                                className="relative shrink-0 w-6 h-6 ring-1 ring-inset ring-black/15 dark:ring-white/25 flex items-center justify-center text-[13px] font-medium text-ink"
                                                style={{ background: hex || "repeating-linear-gradient(45deg,#ebebeb 0 4px,#dcdcdc 4px 8px)" }}
                                                aria-hidden="true"
                                            >
                                                {active ? <HiCheck className="w-4 h-4" style={{ color: isDarkSwatch(hex) ? "#fff" : "#111111" }} /> : !hex && name[0]}
                                            </span>
                                            <span className="truncate">{name}</span>
                                            <span className="ml-auto text-[14px] tabular-nums opacity-70">{count}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </FilterSection>
                    )}

                    {brands.length > 0 && (
                        <FilterSection title="Brand" count={value.brand?.length || 0}>{listOf("brand", brands)}</FilterSection>
                    )}

                    {fits.length > 0 && (
                        <FilterSection title="Fit" count={value.fit?.length || 0}>{listOf("fit", fits)}</FilterSection>
                    )}

                    {patterns.length > 0 && (
                        <FilterSection title="Pattern" count={value.pattern?.length || 0}>{listOf("pattern", patterns)}</FilterSection>
                    )}

                    {category === "shirt" && collars.length > 0 && (
                        <FilterSection title="Collar" count={value.collar?.length || 0}>{listOf("collar", collars)}</FilterSection>
                    )}

                    {category === "shirt" && sleeves.length > 0 && (
                        <FilterSection title="Sleeve" count={value.sleeve?.length || 0}>{listOf("sleeve", sleeves)}</FilterSection>
                    )}

                    {fabrics.length > 0 && (
                        <FilterSection title="Fabric" count={value.fabric.length}>{listOf("fabric", fabrics)}</FilterSection>
                    )}

                    {styles.length > 0 && (
                        <FilterSection title={styleLabel} count={value.style.length}>{listOf("style", styles)}</FilterSection>
                    )}
                </div>
            </div>
        </aside>
    );
}
