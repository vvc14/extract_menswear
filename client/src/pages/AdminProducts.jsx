import { useState, useEffect, useRef, useCallback } from "react";
import { useDispatch } from "react-redux";
import { showAlert } from "../redux/alertSlice";
import API, { apiErrorMessage } from "../services/api";
import { invalidateShopStock } from "../hooks/useShopStock";
import { motion, AnimatePresence } from "framer-motion";
import { HiOutlinePencil, HiOutlineTrash, HiOutlinePlus, HiOutlineX, HiOutlineSearch, HiOutlinePhotograph, HiOutlineCollection, HiOutlineTruck, HiOutlineCog } from "react-icons/hi";
import { useConfirm } from "../context/ConfirmContext";

const PAGE_SIZE = 25;
const isValidImageUrl = (u) => /^https?:\/\/\S+$/i.test(u) || (u.startsWith("/") && !u.startsWith("//") && !u.startsWith("/\\"));

// sizeStock: { [size]: "12" } — per-size stock inputs. legacyStock: shared stock of an older product (null when per-size).
const EMPTY_FORM = {
    name: "", category: "shirt", brand: "", fabric: "", style: "", color: "",
    fit: "", pattern: "", collar: "", sleeve: "", modelInfo: "",
    price: "", originalPrice: "", discount: "", shippingCost: "",
    sizeStock: {}, stockDirty: false, legacyStock: null, originalStock: 0,
    images: [], imageUrl: "", videoFile: null, videoUrl: "", selectedSizes: [], existingImages: [],
};

export default function AdminProducts() {
    const dispatch = useDispatch();
    const confirm = useConfirm();
    const [products, setProducts] = useState([]);
    const [loadingProducts, setLoadingProducts] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [totalProducts, setTotalProducts] = useState(0);
    const [showForm, setShowForm] = useState(false);
    const [editing, setEditing] = useState(null);
    const [form, setForm] = useState(EMPTY_FORM);
    const [submitting, setSubmitting] = useState(false);
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [filterCat, setFilterCat] = useState("all");
    const [selectedIds, setSelectedIds] = useState([]);
    const [bulkShipping, setBulkShipping] = useState("");
    const [bulkUpdating, setBulkUpdating] = useState(false);
    const [deletingIds, setDeletingIds] = useState(() => new Set());
    const [savingOption, setSavingOption] = useState(false);
    const [catOptions, setCatOptions] = useState({ shirt: { fabrics: [], styles: [], sizes: [] }, trouser: { fabrics: [], styles: [], sizes: [] } });
    // Text boxes of the "Manage options" panel, keyed "shirt:fabrics", "trouser:sizes", ...
    const [optionInputs, setOptionInputs] = useState({});
    const [customSizeInput, setCustomSizeInput] = useState("");
    const [showManage, setShowManage] = useState(false);
    const [objectUrls, setObjectUrls] = useState([]);
    const objectUrlsRef = useRef([]);

    // Revoke old object URLs when images change to prevent memory leaks
    useEffect(() => {
        objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
        const urls = Array.from(form.images || []).map((file) => URL.createObjectURL(file));
        objectUrlsRef.current = urls;
        setObjectUrls(urls);
        return () => urls.forEach((url) => URL.revokeObjectURL(url));
    }, [form.images]);

    // Debounce search so server-side pagination queries don't fire on every keystroke
    useEffect(() => {
        const t = setTimeout(() => {
            setDebouncedSearch(search.trim());
            setPage(1);
        }, 250);
        return () => clearTimeout(t);
    }, [search]);

    const fetchProducts = useCallback(async (signal) => {
        setLoadingProducts(true);
        setLoadError("");
        try {
            const params = { page, limit: PAGE_SIZE, sort: "newest" };
            if (debouncedSearch) params.search = debouncedSearch;
            if (filterCat !== "all") params.category = filterCat;
            const { data } = await API.get("/products", {
                params,
                headers: { "Cache-Control": "no-cache" },
                ...(signal ? { signal } : {}),
            });
            if (signal?.aborted) return;
            if (Array.isArray(data)) {
                setProducts(data);
                setTotalProducts(data.length);
                setTotalPages(1);
            } else {
                const nextPages = Math.max(1, data?.pages ?? 1);
                if (page > nextPages) {
                    setPage(nextPages);
                    return;
                }
                setProducts(Array.isArray(data?.products) ? data.products : []);
                setTotalProducts(data?.total ?? 0);
                setTotalPages(nextPages);
            }
        } catch (err) {
            if (signal?.aborted || err?.code === "ERR_CANCELED") return;
            setLoadError(apiErrorMessage(err, "Failed to load products. Please try again."));
        } finally {
            if (!signal?.aborted) setLoadingProducts(false);
        }
    }, [page, debouncedSearch, filterCat]);

    const fetchCatOptions = useCallback(async (signal) => {
        try {
            const { data } = await API.get("/admin/category-options", signal ? { signal } : undefined);
            if (!signal?.aborted && data) setCatOptions(data);
        } catch (err) {
            if (signal?.aborted || err?.code === "ERR_CANCELED") return;
            console.error("Failed to fetch category options:", err);
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        fetchProducts(controller.signal);
        return () => controller.abort();
    }, [fetchProducts]);

    useEffect(() => {
        const controller = new AbortController();
        fetchCatOptions(controller.signal);
        return () => controller.abort();
    }, [fetchCatOptions]);

    const filtered = products;

    const openAdd = () => {
        setEditing(null);
        setForm(EMPTY_FORM);
        setShowForm(true);
        window.scrollTo({ top: 0, behavior: "smooth" });
    };
    const openEdit = (p) => {
        setEditing(p._id);
        const perSize = Array.isArray(p.sizeStock) && p.sizeStock.length > 0;
        setForm({
            name: p.name, category: p.category, brand: p.brand || "", fabric: p.fabric || "", style: p.style || "", color: p.color || "",
            fit: p.fit || "", pattern: p.pattern || "", collar: p.collar || "", sleeve: p.sleeve || "", modelInfo: p.modelInfo || "",
            price: p.price,
            originalPrice: p.originalPrice || "", discount: p.discount || "", shippingCost: p.shippingCost || "",
            sizeStock: perSize ? Object.fromEntries(p.sizeStock.map((e) => [e.size, String(e.stock)])) : {},
            stockDirty: false,
            legacyStock: perSize ? null : (p.stock || 0),
            originalStock: p.stock || 0,
            originalSizeStock: perSize ? p.sizeStock : null,
            images: [], imageUrl: "", videoFile: null, videoUrl: p.videoUrl || "", selectedSizes: p.sizes || [],
            existingImages: p.images || [p.imageUrl].filter(Boolean),
        });
        setShowForm(true);
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const handleFormChange = (key, value) => {
        let updated = { ...form, [key]: value };
        if (key === "price" || key === "originalPrice") {
            const p = Number(updated.price) || 0;
            const op = Number(updated.originalPrice) || 0;
            if (op > p && p > 0) {
                updated.discount = Math.round(((op - p) / op) * 100);
            } else {
                updated.discount = 0;
            }
        }
        setForm(updated);
    };

    const handleAddCustomSize = () => {
        const val = customSizeInput.trim().toUpperCase();
        if (!val) return;
        const current = form.selectedSizes || [];
        if (current.includes(val)) {
            dispatch(showAlert({ title: "Duplicate Size", message: "This size is already added" }));
            return;
        }
        setForm({ ...form, selectedSizes: [...current, val] });
        setCustomSizeInput("");
    };

    const handleRemoveCustomSize = (sz) => {
        const current = form.selectedSizes || [];
        const nextSizeStock = { ...form.sizeStock };
        delete nextSizeStock[sz];
        setForm({ ...form, selectedSizes: current.filter((x) => x !== sz), sizeStock: nextSizeStock });
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!form.selectedSizes || form.selectedSizes.length === 0) {
            dispatch(showAlert({ title: "Validation Error", message: "At least one size is required" }));
            return;
        }
        if (Number(form.price) < 1) {
            dispatch(showAlert({ title: "Validation Error", message: "Price must be at least ₹1" }));
            return;
        }
        if (form.originalPrice && Number(form.originalPrice) < 0) {
            dispatch(showAlert({ title: "Validation Error", message: "Original price cannot be negative" }));
            return;
        }
        if (form.shippingCost && Number(form.shippingCost) < 0) {
            dispatch(showAlert({ title: "Validation Error", message: "Shipping cost cannot be negative" }));
            return;
        }
        const sizeStockValues = form.selectedSizes.map((sz) => form.sizeStock[sz]);
        if (sizeStockValues.some((v) => v !== undefined && v !== "" && (!Number.isInteger(Number(v)) || Number(v) < 0))) {
            dispatch(showAlert({ title: "Validation Error", message: "Stock for each size must be a whole number of 0 or more" }));
            return;
        }
        if (form.originalPrice && Number(form.originalPrice) > 0 && Number(form.originalPrice) < Number(form.price)) {
            dispatch(showAlert({ title: "Validation Error", message: "Original price (MRP) cannot be lower than the selling price" }));
            return;
        }

        // Flush any URL currently typed in the input box so admins don't lose it if they skip "Add URL"
        const pendingUrl = form.imageUrl.trim();
        const combinedExisting = [
            ...(form.existingImages || []),
            ...(pendingUrl && !(form.existingImages || []).includes(pendingUrl) ? [pendingUrl] : []),
        ];
        if (combinedExisting.some((u) => !isValidImageUrl(u))) {
            dispatch(showAlert({ title: "Invalid Image URL", message: "Each image URL must start with https://, http://, or /." }));
            return;
        }
        const totalImages = combinedExisting.length + (form.images?.length || 0);
        if (totalImages === 0) {
            dispatch(showAlert({ title: "Image Required", message: "Please upload at least one product image or add an image URL." }));
            return;
        }
        if (totalImages > 10) {
            dispatch(showAlert({ title: "Too Many Images", message: "A product can have at most 10 images. Remove some before saving." }));
            return;
        }

        // Send sizeStock on create, or on edit ONLY when stock values were actually changed
        const sendSizeStock = !editing || (form.stockDirty && (form.legacyStock === null || sizeStockValues.some((v) => v !== undefined && v !== "")));
        setSubmitting(true);
        const formData = new FormData();
        formData.append("name", form.name.trim());
        formData.append("category", form.category);
        formData.append("brand", form.brand.trim());
        formData.append("fabric", form.fabric);
        formData.append("style", form.style);
        formData.append("color", form.color);
        formData.append("fit", form.fit.trim());
        formData.append("pattern", form.pattern.trim());
        formData.append("collar", form.collar.trim());
        formData.append("sleeve", form.sleeve.trim());
        formData.append("modelInfo", form.modelInfo.trim());
        formData.append("price", form.price);
        formData.append("originalPrice", form.originalPrice || 0);
        formData.append("discount", form.discount || 0);
        formData.append("shippingCost", form.shippingCost || 0);
        if (sendSizeStock) {
            formData.append("sizeStock", JSON.stringify(Object.fromEntries(form.selectedSizes.map((sz) => [sz, Number(form.sizeStock[sz] || 0)]))));
            if (editing) formData.append("expectedStock", form.originalStock);
            if (editing && form.originalSizeStock) formData.append("expectedSizeStock", JSON.stringify(form.originalSizeStock));
        }
        formData.append("sizes", JSON.stringify(form.selectedSizes || []));
        formData.append("videoUrl", form.videoUrl || "");
        if (form.images && form.images.length > 0) {
            for (let i = 0; i < form.images.length; i++) {
                formData.append("images", form.images[i]);
            }
        }
        if (form.videoFile) {
            formData.append("video", form.videoFile);
        }
        formData.append("existingImages", JSON.stringify(combinedExisting));

        try {
            const reqOpts = { headers: { "Content-Type": "multipart/form-data" }, timeout: 120000 };
            if (editing) {
                await API.put(`/admin/products/${editing}`, formData, reqOpts);
            } else {
                await API.post("/admin/products", formData, reqOpts);
            }
            invalidateShopStock();
            setShowForm(false);
            fetchProducts();
        } catch (err) {
            dispatch(showAlert({ title: "Could not save product", message: apiErrorMessage(err, "Failed to save product. Please try again.") }));
            if (err.response?.status === 409 && editing) {
                try {
                    const { data: latest } = await API.get(`/products/${editing}`, { headers: { "Cache-Control": "no-cache" } });
                    const perSize = Array.isArray(latest.sizeStock) && latest.sizeStock.length > 0;
                    setForm((prev) => ({
                        ...prev,
                        originalStock: latest.stock || 0,
                        originalSizeStock: perSize ? latest.sizeStock : null,
                        legacyStock: perSize ? null : (latest.stock || 0),
                        sizeStock: perSize ? Object.fromEntries(latest.sizeStock.map((s) => [s.size, String(s.stock)])) : prev.sizeStock,
                        stockDirty: false,
                    }));
                } catch { /* fall back to list refresh */ }
                fetchProducts();
            }
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = async (id) => {
        if (deletingIds.has(id)) return;
        if (!(await confirm("Delete this product?"))) return;
        setDeletingIds((prev) => new Set(prev).add(id));
        try {
            await API.delete(`/admin/products/${id}`);
            invalidateShopStock();
            setSelectedIds((prev) => prev.filter((x) => x !== id));
            fetchProducts();
        } catch (err) {
            dispatch(showAlert({ title: "Could not delete product", message: apiErrorMessage(err) }));
        } finally {
            setDeletingIds((prev) => {
                const next = new Set(prev);
                next.delete(id);
                return next;
            });
        }
    };

    // Add/remove a fabric, style or size for a category
    const saveCategoryOption = async (cat, field, values) => {
        if (savingOption) return false;
        setSavingOption(true);
        try {
            await API.put("/admin/category-options", { category: cat, [field]: values });
            await fetchCatOptions();
            return true;
        } catch (err) {
            dispatch(showAlert({ title: "Could not save option", message: apiErrorMessage(err) }));
            return false;
        } finally {
            setSavingOption(false);
        }
    };
    const addCategoryOption = async (cat, field) => {
        const key = `${cat}:${field}`;
        const raw = (optionInputs[key] || "").trim();
        const value = field === "sizes" ? raw.toUpperCase() : raw;
        if (!value) return;
        const current = catOptions[cat]?.[field] || [];
        if (current.some((v) => v.toLowerCase() === value.toLowerCase())) {
            dispatch(showAlert({ title: "Already added", message: `"${value}" is already in the list.` }));
            return;
        }
        if (await saveCategoryOption(cat, field, [...current, value])) {
            setOptionInputs((prev) => ({ ...prev, [key]: "" }));
        }
    };
    const removeCategoryOption = (cat, field, value) =>
        saveCategoryOption(cat, field, (catOptions[cat]?.[field] || []).filter((v) => v !== value));

    const visibleIds = filtered.map((p) => p._id);
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));

    const toggleSelect = (id) => {
        setSelectedIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
    };
    const toggleSelectAll = () => {
        if (allVisibleSelected) {
            const visibleSet = new Set(visibleIds);
            setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
        } else {
            setSelectedIds((prev) => [...new Set([...prev, ...visibleIds])]);
        }
    };
    const handleBulkShipping = async () => {
        if (selectedIds.length === 0 || bulkShipping === "") return;
        const cost = Number(bulkShipping);
        if (!Number.isFinite(cost) || cost < 0) return;
        if (!(await confirm(`Set shipping cost to ₹${cost.toLocaleString("en-IN")} on ${selectedIds.length} selected product${selectedIds.length > 1 ? "s" : ""}?`))) return;
        setBulkUpdating(true);
        try {
            await API.put("/admin/products/bulk-shipping", { productIds: selectedIds, shippingCost: cost });
            invalidateShopStock();
            setSelectedIds([]);
            setBulkShipping("");
            fetchProducts();
        } catch (err) {
            dispatch(showAlert({ title: "Could not update shipping", message: apiErrorMessage(err) }));
        } finally {
            setBulkUpdating(false);
        }
    };

    const inputClass = "w-full bg-white border border-line px-4 py-3.5 text-[16px] text-slate-900 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all placeholder:text-slate-300";

    return (
        <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className={selectedIds.length > 0 ? "pb-28" : ""}
        >
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
                <div>
                    <h2 className="text-[24px] sm:text-[30px] font-extrabold tracking-tight text-slate-900 mb-1.5">Product Catalog</h2>
                    <p style={{ fontSize: "16px", color: "#4a4a4a" }}>{totalProducts} product{totalProducts !== 1 ? "s" : ""} in catalog</p>
                </div>
                <button type="button" onClick={openAdd} className="flex items-center gap-2 min-h-[44px] bg-primary text-white text-[15px] font-bold px-5 sm:px-8 py-3 sm:py-4 rounded-xl hover:shadow-lg hover:shadow-primary/25 transition-all shrink-0">
                    <HiOutlinePlus className="w-5 h-5" aria-hidden="true" /> Add Product
                </button>
            </div>

            {loadError && (
                <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[14px] font-semibold text-rose-700">
                    <span>{loadError}</span>
                    <button type="button" onClick={() => fetchProducts()} className="min-h-[44px] px-4 py-2 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold">
                        Retry
                    </button>
                </div>
            )}

            {/* Search & Filter bar */}
            <div className="flex flex-col sm:flex-row gap-4 mb-8">
                <div className="relative flex-1 min-w-0">
                    <HiOutlineSearch className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                    <input
                        type="text" placeholder="Search products..." value={search} onChange={(e) => setSearch(e.target.value)}
                        className="w-full bg-white border border-control pl-11 pr-4 py-3 text-[16px] text-slate-900 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all placeholder:text-slate-400"
                    />
                </div>
                <div className="flex gap-1.5 bg-white border border-line rounded-xl p-1.5 self-start sm:self-auto">
                    {["all", "shirt", "trouser"].map((cat) => (
                        <button key={cat} type="button" onClick={() => { setFilterCat(cat); setPage(1); }}
                            className={`min-h-[44px] px-4 sm:px-5 py-2.5 text-[14px] font-bold rounded-lg capitalize transition-all ${filterCat === cat ? "bg-primary text-white shadow-sm" : "text-slate-500 hover:text-slate-700 hover:bg-slate-50"}`}>
                            {cat === "all" ? "All" : cat + "s"}
                        </button>
                    ))}
                </div>
            </div>

            {/* Add/Edit Form */}
            <AnimatePresence>
                {showForm && (
                    <motion.div key="product-form" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.25 }} className="overflow-hidden mb-8">
                        <div className="bg-white rounded-2xl border border-line p-4 sm:p-8">
                            <div className="flex items-center justify-between mb-6 sm:mb-7">
                                <h2 className="text-[20px] sm:text-[22px] font-bold text-slate-900">{editing ? "Edit Product" : "New Product"}</h2>
                                <button type="button" aria-label="Close product form" onClick={() => setShowForm(false)} className="w-11 h-11 flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100 transition-colors">
                                    <HiOutlineX className="w-5 h-5" aria-hidden="true" />
                                </button>
                            </div>
                            <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div>
                                    <label className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Name</label>
                                    <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder="Classic Linen Shirt" className={inputClass} />
                                </div>
                                <div>
                                    <label className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Category</label>
                                    <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value, fabric: "", style: "", collar: "", sleeve: "" })} className={inputClass + " bg-white"}>
                                        <option value="shirt">Shirt</option>
                                        <option value="trouser">Trouser</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Fabric</label>
                                    <div className="flex gap-2">
                                        <select value={form.fabric} onChange={(e) => handleFormChange("fabric", e.target.value)} className={inputClass + " bg-white flex-1"}>
                                            <option value="">Select Fabric</option>
                                            {(catOptions[form.category]?.fabrics || []).map((f) => (
                                                <option key={f} value={f}>{f}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Style / Type</label>
                                    <div className="flex gap-2">
                                        <select value={form.style} onChange={(e) => handleFormChange("style", e.target.value)} className={inputClass + " bg-white flex-1"}>
                                            <option value="">Select Style</option>
                                            {(catOptions[form.category]?.styles || []).map((s) => (
                                                <option key={s} value={s}>{s}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                                <div>
                                    <label htmlFor="product-color" className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Colour</label>
                                    <input id="product-color" list="product-colors" maxLength={40} value={form.color} onChange={(e) => handleFormChange("color", e.target.value)} placeholder="Navy, White, Olive..." className={inputClass} />
                                    <datalist id="product-colors">
                                        {[...new Set(products.map((p) => p.color).filter(Boolean))].sort().map((c) => <option key={c} value={c} />)}
                                    </datalist>
                                    <p className="mt-1 text-[14px] text-slate-500">Shoppers filter by this. Use the same name for the same shade.</p>
                                </div>
                                <div>
                                    <label htmlFor="product-brand" className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Brand (optional)</label>
                                    <input id="product-brand" list="product-brands" maxLength={60} value={form.brand} onChange={(e) => handleFormChange("brand", e.target.value)} placeholder="e.g. Louis Philippe, Peter England, EXTRACT" className={inputClass} />
                                    <datalist id="product-brands">
                                        {[...new Set(["EXTRACT", "Louis Philippe", "Peter England", "Van Heusen", "Allen Solly", "Raymond", "Arrow", "Park Avenue", ...products.map((p) => p.brand).filter(Boolean)])].sort().map((b) => <option key={b} value={b} />)}
                                    </datalist>
                                </div>
                                <div>
                                    <label htmlFor="product-fit" className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Fit (optional)</label>
                                    <input id="product-fit" list="product-fits" maxLength={40} value={form.fit} onChange={(e) => handleFormChange("fit", e.target.value)} placeholder="Slim Fit, Regular Fit, Relaxed Fit..." className={inputClass} />
                                    <datalist id="product-fits">
                                        {["Slim Fit", "Regular Fit", "Tailored Fit", "Relaxed Fit", "Tapered Fit"].map((v) => <option key={v} value={v} />)}
                                    </datalist>
                                </div>
                                <div>
                                    <label htmlFor="product-pattern" className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Pattern (optional)</label>
                                    <input id="product-pattern" list="product-patterns" maxLength={40} value={form.pattern} onChange={(e) => handleFormChange("pattern", e.target.value)} placeholder="Solid, Checks, Stripes, Printed..." className={inputClass} />
                                    <datalist id="product-patterns">
                                        {["Solid", "Checks", "Stripes", "Printed", "Textured", "Self-Design"].map((v) => <option key={v} value={v} />)}
                                    </datalist>
                                </div>
                                {form.category === "shirt" && (
                                    <>
                                        <div>
                                            <label htmlFor="product-collar" className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Collar (optional)</label>
                                            <input id="product-collar" list="product-collars" maxLength={40} value={form.collar} onChange={(e) => handleFormChange("collar", e.target.value)} placeholder="Spread, Button-Down, Mandarin..." className={inputClass} />
                                            <datalist id="product-collars">
                                                {["Spread", "Button-Down", "Mandarin", "Cutaway", "Regular Collar"].map((v) => <option key={v} value={v} />)}
                                            </datalist>
                                        </div>
                                        <div>
                                            <label htmlFor="product-sleeve" className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Sleeve (optional)</label>
                                            <input id="product-sleeve" list="product-sleeves" maxLength={40} value={form.sleeve} onChange={(e) => handleFormChange("sleeve", e.target.value)} placeholder="Full Sleeve, Half Sleeve..." className={inputClass} />
                                            <datalist id="product-sleeves">
                                                {["Full Sleeve", "Half Sleeve", "Roll-Up Sleeve"].map((v) => <option key={v} value={v} />)}
                                            </datalist>
                                        </div>
                                    </>
                                )}
                                <div className="md:col-span-2">
                                    <label htmlFor="product-model-info" className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Model height &amp; size worn (optional)</label>
                                    <input id="product-model-info" maxLength={160} value={form.modelInfo} onChange={(e) => handleFormChange("modelInfo", e.target.value)} placeholder="e.g. Model is 6'0&quot; (183 cm) with a 40&quot; chest and wears size L." className={inputClass} />
                                </div>
                                <div>
                                    <label className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Price (₹)</label>
                                    <input type="number" min="1" value={form.price} onChange={(e) => { const v = e.target.value; if (v === '' || Number(v) >= 0) handleFormChange("price", v); }} required placeholder="2499" className={inputClass} />
                                </div>
                                <div>
                                    <label className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                                        Stock per size{form.selectedSizes.length > 0 ? ` (total ${form.selectedSizes.reduce((sum, sz) => sum + (Number(form.sizeStock[sz]) || 0), 0)})` : ""}
                                    </label>
                                    {form.legacyStock !== null && (
                                        <p className="text-[14px] text-amber-600 mb-2">
                                            This product currently shares {form.legacyStock} units across all sizes. Enter stock for each size to track them separately, or leave blank to keep the shared stock.
                                        </p>
                                    )}
                                    {form.selectedSizes.length === 0 ? (
                                        <p className="text-[14px] text-slate-400">Add sizes below, then enter stock for each.</p>
                                    ) : (
                                        <div className="flex flex-wrap gap-2">
                                            {form.selectedSizes.map((sz) => (
                                                <label key={sz} className="flex items-center gap-1.5 text-[14px] font-bold text-slate-600 dark:text-slate-300">
                                                    {sz}
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="1"
                                                        value={form.sizeStock[sz] ?? ""}
                                                        onChange={(e) => {
                                                            const v = e.target.value;
                                                            if (v === "" || (Number(v) >= 0 && Number.isInteger(Number(v)))) {
                                                                setForm({ ...form, stockDirty: true, sizeStock: { ...form.sizeStock, [sz]: v } });
                                                            }
                                                        }}
                                                        placeholder="0"
                                                        className="w-20 min-h-[44px] border border-control rounded-lg px-2.5 py-2 text-[16px] sm:text-[14px] bg-white dark:bg-slate-900"
                                                        aria-label={`Stock for size ${sz}`}
                                                    />
                                                </label>
                                            ))}
                                        </div>
                                    )}
                                </div>
                                <div>
                                    <label className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Original Price / MRP (₹)</label>
                                    <input type="number" min="0" value={form.originalPrice} onChange={(e) => { const v = e.target.value; if (v === '' || Number(v) >= 0) handleFormChange("originalPrice", v); }} placeholder="3999" className={inputClass} />
                                </div>
                                <div>
                                    <label className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Discount (%)</label>
                                    <input type="text" readOnly value={form.discount} placeholder="Auto-calculated" className={inputClass + " bg-slate-50 text-slate-500 cursor-not-allowed"} />
                                </div>
                                <div>
                                    <label className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Shipping Cost (₹)</label>
                                    <input type="number" min="0" value={form.shippingCost} onChange={(e) => { const v = e.target.value; if (v === '' || Number(v) >= 0) handleFormChange("shippingCost", v); }} placeholder="0 or 99" className={inputClass} />
                                </div>
                                <div className="md:col-span-2 border border-line rounded-2xl p-4 bg-slate-50/50 dark:bg-slate-900/30">
                                    <label className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-3">Sizes</label>
                                    
                                    {/* Added sizes list */}
                                    <div className="mb-4">
                                        <span className="block text-[14px] font-bold text-slate-400 mb-2">Added Sizes:</span>
                                        {form.selectedSizes && form.selectedSizes.length > 0 ? (
                                            <div className="flex flex-wrap gap-2">
                                                {form.selectedSizes.map((s) => (
                                                    <span
                                                        key={s}
                                                        className="inline-flex items-center gap-1.5 bg-slate-100 text-slate-700 text-[14px] font-bold px-3 py-1.5 rounded-xl shadow-sm border border-line"
                                                    >
                                                        {s}
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemoveCustomSize(s)}
                                                            className="tap w-7 h-7 rounded-full bg-slate-200 flex items-center justify-center text-[14px] hover:bg-slate-300 font-medium cursor-pointer"
                                                            aria-label={`Remove size ${s}`}
                                                        >
                                                            ×
                                                        </button>
                                                    </span>
                                                ))}
                                            </div>
                                        ) : (
                                            <p className="text-[14px] text-slate-400 italic">No sizes added yet. At least one size is required.</p>
                                        )}
                                    </div>

                                    {/* Custom size input */}
                                    <div className="flex flex-col min-[380px]:flex-row gap-2 mb-4">
                                        <input
                                            type="text"
                                            placeholder="Type a size (e.g. S, M, XL, 30, 32...)"
                                            value={customSizeInput}
                                            onChange={(e) => setCustomSizeInput(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter") {
                                                    e.preventDefault();
                                                    handleAddCustomSize();
                                                }
                                            }}
                                            className="flex-1 min-w-0 min-h-[44px] bg-white border border-control px-4 py-2.5 text-[16px] sm:text-[15px] text-slate-900 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all placeholder:text-slate-300"
                                        />
                                        <button
                                            type="button"
                                            onClick={handleAddCustomSize}
                                            className="min-h-[44px] shrink-0 whitespace-nowrap bg-slate-900 hover:bg-slate-800 text-white text-[14px] font-bold px-4 sm:px-5 py-2.5 rounded-xl transition-colors cursor-pointer"
                                        >
                                            Add Size
                                        </button>
                                    </div>

                                    {/* Size suggestions */}
                                    <div className="flex flex-wrap gap-2 items-center">
                                        <span className="text-[14px] font-bold text-slate-400 uppercase mr-1">Suggestions:</span>
                                        {(catOptions[form.category]?.sizes || []).map((s) => {
                                            const isAdded = (form.selectedSizes || []).includes(s);
                                            return (
                                                <button
                                                    key={s}
                                                    type="button"
                                                    disabled={isAdded}
                                                    onClick={() => {
                                                        const current = form.selectedSizes || [];
                                                        setForm({ ...form, selectedSizes: [...current, s] });
                                                    }}
                                                    className={`min-h-[44px] min-w-[44px] text-[14px] font-bold px-3 py-1.5 rounded-lg border transition-all cursor-pointer ${
                                                        isAdded
                                                            ? "bg-slate-100 text-slate-300 border-line cursor-not-allowed"
                                                            : "bg-white text-slate-600 border-line hover:text-primary"
                                                    }`}
                                                >
                                                    {s}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                                <div className="md:col-span-2">
                                    <label className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Product Images (up to 10)</label>
                                    {/* Existing images preview */}
                                    {form.existingImages && form.existingImages.length > 0 && (
                                        <div className="flex flex-wrap gap-3 mb-3">
                                            {form.existingImages.map((url, idx) => (
                                                <div key={idx} className="relative w-20 h-20 rounded-xl overflow-hidden border border-line group">
                                                    <img src={url} alt={`Existing ${idx + 1}`} className="w-full h-full object-cover" />
                                                    <button
                                                        type="button"
                                                        aria-label={`Remove image ${idx + 1}`}
                                                        onClick={() => {
                                                            const updated = form.existingImages.filter((_, i) => i !== idx);
                                                            setForm({ ...form, existingImages: updated });
                                                        }}
                                                        className="absolute top-0.5 right-0.5 w-8 h-8 bg-rose-500 text-white rounded-full text-[14px] font-bold flex items-center justify-center opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity shadow"
                                                    >×</button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                    {/* New files preview */}
                                    {form.images && form.images.length > 0 && (
                                        <div className="flex flex-wrap gap-3 mb-3">
                                            {objectUrls.map((url, idx) => (
                                                <div key={idx} className="relative w-20 h-20 rounded-xl overflow-hidden border border-line group">
                                                    <img src={url} alt={`New ${idx + 1}`} className="w-full h-full object-cover" />
                                                    <button
                                                        type="button"
                                                        aria-label={`Remove selected file ${idx + 1}`}
                                                        onClick={() => {
                                                            const updated = Array.from(form.images).filter((_, i) => i !== idx);
                                                            setForm({ ...form, images: updated });
                                                        }}
                                                        className="absolute top-0.5 right-0.5 w-8 h-8 bg-rose-500 text-white rounded-full text-[14px] font-bold flex items-center justify-center opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity shadow"
                                                    >×</button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                    <div className="flex gap-3">
                                        <label className="flex items-center gap-3 min-w-0 min-h-[48px] border border-dashed border-line rounded-xl px-4 py-3 cursor-pointer hover:bg-primary/5 transition-all flex-1 focus-within:ring-2 focus-within:ring-primary/30">
                                            <HiOutlinePhotograph className="w-6 h-6 shrink-0 text-slate-400" aria-hidden="true" />
                                            <span className="truncate text-[15px] text-slate-500 font-medium">{form.images && form.images.length > 0 ? `${form.images.length} file(s) selected` : "Choose files..."}</span>
                                            <input type="file" accept="image/*" multiple onChange={(e) => {
                                                const currentFiles = Array.from(form.images || []);
                                                const newFiles = Array.from(e.target.files || []);
                                                const slotsLeft = Math.max(0, 10 - (form.existingImages?.length || 0));
                                                const combined = [...currentFiles, ...newFiles].slice(0, slotsLeft);
                                                setForm({ ...form, images: combined });
                                                e.target.value = "";
                                            }} className="sr-only" />
                                        </label>
                                    </div>
                                    <p className="text-[14px] text-slate-400 mt-2">Or enter image URL below and click Add</p>
                                    <div className="flex flex-col min-[380px]:flex-row gap-2 mt-2">
                                        <input type="text" value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} placeholder="https://... or /images/..." className={inputClass + " flex-1 min-w-0"} />
                                        <button type="button" onClick={() => {
                                            const trimmed = form.imageUrl.trim();
                                            if (!trimmed) return;
                                            if (!isValidImageUrl(trimmed)) {
                                                dispatch(showAlert({ title: "Invalid Image URL", message: "Image URL must start with https://, http://, or /." }));
                                                return;
                                            }
                                            if ((form.existingImages?.length || 0) + (form.images?.length || 0) >= 10) {
                                                dispatch(showAlert({ title: "Image Limit Reached", message: "A product can have at most 10 images." }));
                                                return;
                                            }
                                            if (!(form.existingImages || []).includes(trimmed)) {
                                                setForm({ ...form, existingImages: [...(form.existingImages || []), trimmed], imageUrl: "" });
                                            } else {
                                                setForm({ ...form, imageUrl: "" });
                                            }
                                        }} className="min-h-[44px] bg-slate-900 text-white px-5 py-2.5 rounded-xl font-bold hover:bg-slate-800 transition-colors shrink-0">Add URL</button>
                                    </div>
                                </div>
                                <div className="md:col-span-2">
                                    <label className="block text-[14px] font-bold text-slate-400 uppercase tracking-wider mb-2">Product Video (optional)</label>
                                    <div className="flex flex-col min-[380px]:flex-row gap-2 sm:gap-3 mb-2">
                                        <label className="flex items-center gap-3 min-w-0 min-h-[48px] border border-dashed border-line rounded-xl px-4 py-3 cursor-pointer hover:bg-primary/5 transition-all flex-1 focus-within:ring-2 focus-within:ring-primary/30">
                                            <svg className="w-6 h-6 shrink-0 text-slate-400" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                                            <span className="truncate text-[15px] text-slate-500 font-medium">{form.videoFile ? form.videoFile.name : "Choose video file..."}</span>
                                            <input type="file" accept="video/*" onChange={(e) => {
                                                if (e.target.files && e.target.files[0]) {
                                                    setForm({ ...form, videoFile: e.target.files[0], videoUrl: "" });
                                                }
                                                e.target.value = "";
                                            }} className="sr-only" />
                                        </label>
                                        {form.videoFile && (
                                            <button type="button" onClick={() => setForm({ ...form, videoFile: null })} className="min-h-[44px] px-4 py-2 rounded-xl border border-line text-[13px] font-bold text-rose-600 hover:bg-rose-50 shrink-0">
                                                Remove
                                            </button>
                                        )}
                                    </div>
                                    <p className="text-[14px] text-slate-400 mt-2">Or enter video URL below</p>
                                    <input type="url" value={form.videoUrl} onChange={(e) => setForm({ ...form, videoUrl: e.target.value, videoFile: null })} placeholder="https://youtube.com/... or direct video URL" className={inputClass} />
                                </div>
                                <div className="md:col-span-2 flex flex-col sm:flex-row sm:items-center gap-3 pt-3">
                                    <button type="submit" disabled={submitting}
                                        className="w-full sm:w-auto min-h-[48px] bg-primary text-white text-[16px] font-bold px-8 sm:px-12 py-3.5 rounded-xl whitespace-nowrap hover:shadow-lg hover:shadow-primary/25 transition-all disabled:opacity-50">
                                        {submitting ? "Saving..." : editing ? "Update Product" : "Add Product"}
                                    </button>
                                    <button type="button" onClick={() => setShowForm(false)} className="w-full sm:w-auto min-h-[48px] text-[16px] font-semibold text-slate-500 px-8 py-3.5 rounded-xl hover:bg-slate-100 transition-colors">
                                        Cancel
                                    </button>
                                </div>
                            </form>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Manage Options Panel */}
            <div style={{ marginBottom: "40px" }}>
                <button onClick={() => setShowManage(!showManage)} style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "14px", fontWeight: 700, color: "#4a4a4a", background: "none", border: "none", cursor: "pointer", marginBottom: "16px", padding: 0, minHeight: "44px" }}>
                    <HiOutlineCog className="w-4 h-4" />
                    {showManage ? "Hide" : "Manage"} Fabric, Style & Size Options
                </button>
                <AnimatePresence>
                    {showManage && (
                        <motion.div key="manage-panel" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} style={{ overflow: "hidden", marginTop: "8px" }}>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-10 md:gap-[60px] p-5 sm:p-8" style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: "20px" }}>
                                {["shirt", "trouser"].map((cat) => (
                                    <div key={cat} style={{ display: "flex", flexDirection: "column", gap: "32px" }}>
                                        <h3 style={{ fontSize: "18px", fontWeight: 800, color: "#0f172a", textTransform: "capitalize", borderBottom: "1px solid #f1f5f9", paddingBottom: "16px", margin: 0 }}>{cat} Options</h3>

                                        {[["fabrics", "Fabrics", "New fabric..."], ["styles", "Styles / Types", "New style..."], ["sizes", "Sizes", "New size..."]].map(([field, label, placeholder]) => (
                                            <div key={field} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                                                <p style={{ fontSize: "14px", fontWeight: 700, color: "#4a4a4a", textTransform: "uppercase", letterSpacing: "0.05em", margin: 0 }}>{label}</p>
                                                <div style={{ display: "flex", flexWrap: "wrap", gap: "12px" }}>
                                                    {(catOptions[cat]?.[field] || []).map((v) => (
                                                        <span key={v} style={{ display: "inline-flex", alignItems: "center", gap: "8px", background: "#f1f5f9", color: "#334155", fontSize: "14px", fontWeight: 500, padding: "8px 16px", borderRadius: "12px" }}>
                                                            {v}
                                                            <button type="button" disabled={savingOption} onClick={() => removeCategoryOption(cat, field, v)} aria-label={`Remove ${v}`} style={{ background: "none", border: "none", color: "#4a4a4a", cursor: "pointer", fontSize: "16px", padding: "0 2px", lineHeight: 1 }}>×</button>
                                                        </span>
                                                    ))}
                                                </div>
                                                <div className="flex flex-col min-[380px]:flex-row gap-2.5 mt-1">
                                                    <input
                                                        type="text"
                                                        placeholder={placeholder}
                                                        value={optionInputs[`${cat}:${field}`] || ""}
                                                        onChange={(e) => setOptionInputs((prev) => ({ ...prev, [`${cat}:${field}`]: e.target.value }))}
                                                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCategoryOption(cat, field); } }}
                                                        className="min-w-0 flex-1 bg-slate-50 border border-control px-4 py-3 text-[16px] sm:text-[15px] rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary"
                                                    />
                                                    <button type="button" disabled={savingOption} onClick={() => addCategoryOption(cat, field)} className="min-h-[44px] bg-slate-900 text-white text-[15px] font-bold px-6 py-2.5 rounded-xl shrink-0 disabled:opacity-50">Add</button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ))}
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>

            {/* Products table */}
            <div className="bg-white rounded-2xl border border-line overflow-hidden overflow-x-auto">
                <table className="w-full text-[15px]">
                    <thead>
                        <tr className="border-b border-line">
                            <th className="px-3 sm:px-4 py-4 w-10">
                                <input type="checkbox" aria-label="Select all visible products" checked={allVisibleSelected} onChange={toggleSelectAll}
                                    className="w-4 h-4 rounded border-line text-primary focus:ring-primary/30 cursor-pointer" />
                            </th>
                            <th className="text-left px-3 md:px-5 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider">Product</th>
                            <th className="text-left px-4 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden xl:table-cell">Category</th>
                            <th className="text-left px-4 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden lg:table-cell">Fabric</th>
                            <th className="text-left px-4 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden lg:table-cell">Stock</th>
                            <th className="text-right px-4 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden md:table-cell">Price</th>
                            <th className="text-right px-4 py-4 text-[14px] font-bold text-slate-400 uppercase tracking-wider hidden md:table-cell" style={{ width: 108 }}>Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filtered.map((p) => (
                            <tr key={p._id} className={`border-b border-line last:border-0 hover:bg-slate-50/60 transition-colors ${selectedIds.includes(p._id) ? "bg-primary/5" : ""}`}>
                                <td className="px-3 sm:px-4 py-4">
                                    <input type="checkbox" aria-label={`Select ${p.name}`} checked={selectedIds.includes(p._id)} onChange={() => toggleSelect(p._id)}
                                        className="w-4 h-4 rounded border-control text-primary focus:ring-primary/30 cursor-pointer" />
                                </td>
                                <td className="px-3 md:px-5 py-4 max-w-0 w-full">
                                    <div className="flex items-center gap-3 md:gap-4">
                                        <div className="w-11 h-14 bg-slate-100 rounded-lg overflow-hidden shrink-0 border border-line">
                                            <img src={p.images && p.images.length > 0 ? p.images[0] : p.imageUrl} alt={p.name} className="w-full h-full object-cover" />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <p className="font-semibold text-slate-900 text-[16px] truncate">{p.name}</p>
                                            <p className="text-[14px] text-slate-400 xl:hidden capitalize">{p.category}</p>
                                            {/* Phone layout: price, stock and actions */}
                                            <div className="md:hidden mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="font-bold text-slate-900 text-[15px]">₹{(p.price || 0).toLocaleString("en-IN")}</span>
                                                    <span className={`text-[14px] font-bold px-2 py-0.5 rounded-lg whitespace-nowrap ${(p.stock || 0) > 10 ? "text-emerald-700 bg-emerald-50" : (p.stock || 0) > 0 ? "text-amber-700 bg-amber-50" : "text-rose-700 bg-rose-50"}`}>
                                                        {(p.stock || 0) > 0 ? `Qty ${p.stock}` : "Out"}
                                                    </span>
                                                </div>
                                                <div className="flex items-center shrink-0">
                                                    <button type="button" onClick={() => openEdit(p)} className="p-3 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-primary cursor-pointer" aria-label={`Edit ${p.name}`}>
                                                        <HiOutlinePencil className="w-5 h-5" />
                                                    </button>
                                                    <button type="button" disabled={deletingIds.has(p._id)} onClick={() => handleDelete(p._id)} className="p-3 rounded-lg hover:bg-rose-50 text-slate-500 hover:text-rose-500 cursor-pointer disabled:opacity-40" aria-label={`Delete ${p.name}`}>
                                                        <HiOutlineTrash className="w-5 h-5" />
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </td>
                                <td className="px-4 py-4 hidden xl:table-cell">
                                    <span className="text-[14px] font-bold text-slate-500 bg-slate-100 px-3 py-1.5 rounded-lg capitalize">{p.category}</span>
                                </td>
                                <td className="px-4 py-4 text-slate-500 hidden lg:table-cell text-[14px] whitespace-nowrap">{p.fabric || "Not set"}</td>
                                <td className="px-4 py-4 hidden lg:table-cell">
                                    <span className={`text-[14px] font-bold px-2.5 py-1 rounded-lg whitespace-nowrap ${(p.stock || 0) > 10 ? "text-emerald-700 bg-emerald-50" : (p.stock || 0) > 0 ? "text-amber-700 bg-amber-50" : "text-rose-700 bg-rose-50"
                                        }`}>
                                        {(p.stock || 0) > 0 ? p.stock : "Out"}
                                    </span>
                                </td>
                                <td className="px-4 py-4 text-right hidden md:table-cell whitespace-nowrap">
                                    <span className="font-bold text-slate-900 text-[16px] tabular-nums">₹{(p.price || 0).toLocaleString("en-IN")}</span>
                                    {p.discount > 0 && <span className="ml-1.5 text-[12px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-lg">{p.discount}% OFF</span>}
                                    {p.shippingCost > 0 ? <p className="text-[13px] font-bold text-slate-400 mt-0.5">+₹{p.shippingCost} Ship</p> : <p className="text-[13px] font-bold text-emerald-700 mt-0.5">Free Ship</p>}
                                </td>
                                <td className="px-4 py-4 text-right hidden md:table-cell">
                                    <div className="flex items-center justify-end gap-1">
                                        <button type="button" onClick={() => openEdit(p)} className="p-3 rounded-lg hover:bg-slate-100 transition-colors text-slate-500 hover:text-primary cursor-pointer" aria-label={`Edit ${p.name}`}>
                                            <HiOutlinePencil className="w-5 h-5" />
                                        </button>
                                        <button type="button" disabled={deletingIds.has(p._id)} onClick={() => handleDelete(p._id)} className="p-3 rounded-lg hover:bg-rose-50 transition-colors text-slate-500 hover:text-rose-500 cursor-pointer disabled:opacity-40" aria-label={`Delete ${p.name}`}>
                                            <HiOutlineTrash className="w-5 h-5" />
                                        </button>
                                    </div>
                                </td>
                            </tr>
                        ))}
                        {loadingProducts && filtered.length === 0 && (
                            <tr>
                                <td colSpan={7} className="px-6 py-16 text-center text-slate-400">
                                    Loading products...
                                </td>
                            </tr>
                        )}
                        {!loadingProducts && filtered.length === 0 && (
                            <tr>
                                <td colSpan={7} className="px-6 py-24 text-center">
                                    <HiOutlineCollection className="w-12 h-12 text-slate-200 mx-auto mb-4" aria-hidden="true" />
                                    <p className="text-[18px] font-semibold text-slate-900 mb-2">{search || filterCat !== "all" ? "No matching products" : "No products yet"}</p>
                                    <p className="text-[15px] text-slate-400">{search || filterCat !== "all" ? "Try clearing your search or category filter." : "Click \"Add Product\" to get started."}</p>
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {totalPages > 1 && (
                <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
                    <p className="text-[14px] font-semibold text-slate-500">
                        Page {page} of {totalPages} ({totalProducts} total)
                    </p>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            disabled={page <= 1 || loadingProducts}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                            className="min-h-[44px] px-4 py-2 rounded-xl border border-line bg-white text-[14px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        >
                            Previous
                        </button>
                        <button
                            type="button"
                            disabled={page >= totalPages || loadingProducts}
                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                            className="min-h-[44px] px-4 py-2 rounded-xl border border-line bg-white text-[14px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        >
                            Next
                        </button>
                    </div>
                </div>
            )}

            {/* Bulk Action Bar */}
            <AnimatePresence>
                {selectedIds.length > 0 && (
                    <motion.div
                        key="bulk-bar"
                        initial={{ opacity: 0, y: 40 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 40 }}
                        transition={{ duration: 0.25 }}
                        className="fixed inset-x-3 sm:inset-x-auto sm:left-1/2 lg:left-[calc(50%+120px)] sm:-translate-x-1/2 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 bg-slate-900 text-white rounded-[16px] shadow-2xl shadow-slate-900/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3 max-w-[calc(100vw-1.5rem)]"
                    >
                        <div className="flex items-center gap-2 shrink-0">
                            <span className="bg-white/15 text-white text-[14px] font-bold px-2.5 py-1 rounded-[8px] tabular-nums">{selectedIds.length}</span>
                            <span className="text-[14px] font-semibold text-slate-200">selected</span>
                        </div>
                        <div className="hidden sm:block h-7 w-px bg-slate-700" />
                        <div className="flex items-center gap-2 flex-1 min-w-[140px]">
                            <HiOutlineTruck className="w-5 h-5 text-slate-300 shrink-0" aria-hidden="true" />
                            <input
                                type="number"
                                min="0"
                                value={bulkShipping}
                                onChange={(e) => { const v = e.target.value; if (v === '' || Number(v) >= 0) setBulkShipping(v); }}
                                placeholder="₹ shipping"
                                aria-label="Bulk shipping cost in rupees"
                                className="min-h-[44px] bg-slate-800 border border-slate-600 text-white text-[16px] sm:text-[15px] font-bold px-3 py-2 rounded-[10px] w-full sm:w-32 focus:ring-2 focus:ring-white/30 placeholder:text-slate-400"
                            />
                        </div>
                        <div className="flex items-center gap-2 ml-auto">
                            <button
                                type="button"
                                onClick={handleBulkShipping}
                                disabled={bulkUpdating || bulkShipping === ""}
                                className="min-h-[44px] bg-white text-slate-900 hover:bg-slate-100 text-[14px] font-bold px-4 sm:px-5 py-2 rounded-[10px] transition-colors disabled:opacity-50 shrink-0 whitespace-nowrap"
                            >
                                {bulkUpdating ? "Applying..." : `Apply (${selectedIds.length})`}
                            </button>
                            <button type="button" onClick={() => { setSelectedIds([]); setBulkShipping(""); }} className="w-11 h-11 flex items-center justify-center text-slate-300 hover:text-white rounded-[10px] hover:bg-slate-800 transition-colors shrink-0" aria-label="Clear selection">
                                <HiOutlineX className="w-5 h-5" aria-hidden="true" />
                            </button>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </motion.div>
    );
}
