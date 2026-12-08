import { useState, useEffect } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { addToCart, MAX_QTY_PER_LINE } from "../redux/cartSlice";
import { toggleWishlist } from "../redux/wishlistSlice";
import { showAlert } from "../redux/alertSlice";
import API, { apiErrorMessage } from "../services/api";
import { stockForSize } from "../utils/stock";
import { motion } from "framer-motion";
import HangTag from "../components/brand/HangTag";
import { HiOutlineShoppingCart, HiStar, HiOutlineStar, HiOutlineTruck, HiOutlineRefresh, HiOutlineShieldCheck, HiOutlineHeart, HiHeart, HiOutlineArrowLeft, HiOutlineChevronLeft, HiOutlineChevronRight, HiOutlineExclamation, HiOutlineChatAlt2, HiOutlinePhotograph, HiOutlineX, HiOutlineTrash } from "react-icons/hi";
import ProductCard from "../components/ProductCard";
import { swatchFor } from "../utils/colors";
import usePageTitle from "../hooks/usePageTitle";
import { srcSetFor } from "../utils/imageSrcSet";

export default function ProductDetail() {
    const { id } = useParams();
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const user = useSelector((s) => s.auth.user);
    const wishlistItems = useSelector((s) => s.wishlist.items);
    const cartItems = useSelector((s) => s.cart.items);
    const [product, setProduct] = useState(null);
    usePageTitle(product?.name);
    const [loading, setLoading] = useState(true);
    const [added, setAdded] = useState(false);
    const [qty, setQty] = useState(1);
    const [activeImg, setActiveImg] = useState(0);
    const [selectedSize, setSelectedSize] = useState("");
    const [similarProducts, setSimilarProducts] = useState([]);
    const [reviewRating, setReviewRating] = useState(5);
    const [reviewComment, setReviewComment] = useState("");
    const [imageFile, setImageFile] = useState(null);
    const [imagePreview, setImagePreview] = useState("");
    const [lightboxImg, setLightboxImg] = useState("");
    const [submittingReview, setSubmittingReview] = useState(false);
    const [reviewSuccess, setReviewSuccess] = useState(false);
    const [showReviewForm, setShowReviewForm] = useState(false);
    const showReviews = true;
    const isWishlisted = wishlistItems.some((i) => i._id === product?._id);

    const [lightboxZoomed, setLightboxZoomed] = useState(false);
    const [lightboxZoomPos, setLightboxZoomPos] = useState({ x: 50, y: 50 });

    const handleLightboxMouseMove = (e) => {
        if (!lightboxZoomed) return;
        const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
        const x = ((e.clientX - left) / width) * 100;
        const y = ((e.clientY - top) / height) * 100;
        setLightboxZoomPos({ x, y });
    };

    useEffect(() => {
        setActiveImg(0);
        setQty(1);
        setSelectedSize("");
        setSimilarProducts([]);
        const fetchProduct = async () => {
            try {
                const { data } = await API.get(`/products/${id}`);
                setProduct(data);
                // Fetch similar products
                if (data) {
                    try {
                        const params = new URLSearchParams();
                        params.set("category", data.category);
                        params.set("limit", "10");
                        const { data: similar } = await API.get(`/products?${params.toString()}`);
                        // Filter out the current product and slice to 4 items
                        setSimilarProducts(
                            (Array.isArray(similar) ? similar : []).filter((p) => p._id !== id).slice(0, 4)
                        );
                    } catch {
                        setSimilarProducts([]);
                    }
                }
            } catch {
                setProduct(null);
            } finally {
                setLoading(false);
            }
        };
        fetchProduct();
    }, [id]);

    // Refresh stock periodically so shoppers see sell-outs without reloading
    useEffect(() => {
        if (!id) return;
        const interval = setInterval(async () => {
            if (document.hidden) return;
            try {
                const { data } = await API.get(`/products/${id}`);
                setProduct((prev) => {
                    if (!prev) return data;
                    const same = prev.stock === data.stock && prev.price === data.price
                        && JSON.stringify(prev.sizeStock || []) === JSON.stringify(data.sizeStock || []);
                    // Keep the same object when nothing changed so the page doesn't re-render
                    return same ? prev : { ...prev, stock: data.stock, sizeStock: data.sizeStock, price: data.price };
                });
            } catch {
                // ignore transient polling errors
            }
        }, 15000);

        return () => clearInterval(interval);
    }, [id]);

    // Units of the selected size the shopper can still add (stock minus what is already in the cart)
    const addableFor = (size) => {
        if (!product) return 0;
        const available = Math.min(stockForSize(product, size), MAX_QTY_PER_LINE);
        const inCart = cartItems.find((i) => i._id === product._id && (i.size || "") === (size || ""))?.quantity || 0;
        return Math.max(0, available - inCart);
    };

    const tryAdd = () => {
        if (!product || product.stock <= 0) return false;
        const sized = product.sizes?.length > 0;
        if (sized && !selectedSize) {
            dispatch(showAlert({ title: "Select Size", message: "Please select a size first" }));
            return false;
        }
        const size = sized ? selectedSize : "";
        const addable = addableFor(size);
        if (addable <= 0) {
            dispatch(showAlert({
                title: "Not Available",
                message: stockForSize(product, size) > 0
                    ? "You already have all available units of this item in your cart."
                    : "This size is out of stock.",
            }));
            return false;
        }
        const quantity = Math.min(qty, addable);
        dispatch(addToCart({ ...product, size, qtyToAdd: quantity, stock: stockForSize(product, size) }));
        setQty(1);
        return true;
    };

    const handleAdd = () => {
        if (!tryAdd()) return;
        setAdded(true);
        setTimeout(() => setAdded(false), 2000);
    };

    const handleBuyNow = () => {
        if (tryAdd()) navigate("/cart");
    };

    const myReview = user ? product?.reviews?.find((r) => String(r.userId) === String(user.id || user._id)) : null;

    const handleDeleteReview = async () => {
        try {
            const { data } = await API.delete(`/products/${id}/reviews`);
            setProduct(data);
        } catch (err) {
            dispatch(showAlert({ title: "Could not delete review", message: apiErrorMessage(err) }));
        }
    };

    const handleReviewSubmit = async (e) => {
        e.preventDefault();
        if (!user) {
            navigate(`/login?redirect=/product/${id}`);
            return;
        }
        if (!reviewComment.trim()) return;
        setSubmittingReview(true);
        try {
            const formData = new FormData();
            formData.append("rating", reviewRating);
            formData.append("comment", reviewComment);
            if (imageFile) {
                formData.append("image", imageFile);
            }

            const { data } = await API.post(`/products/${id}/reviews`, formData, {
                headers: {
                    "Content-Type": "multipart/form-data"
                }
            });
            setProduct(data);
            setReviewComment("");
            setImageFile(null);
            setImagePreview("");
            setReviewRating(5);
            setReviewSuccess(true);
            setTimeout(() => setReviewSuccess(false), 3000);
        } catch (err) {
            dispatch(showAlert({ title: "Could not submit review", message: apiErrorMessage(err, "Failed to submit your review. Please try again.") }));
        } finally {
            setSubmittingReview(false);
        }
    };

    const handleImageChange = (e) => {
        const file = e.target.files[0];
        if (file) {
            setImageFile(file);
            const reader = new FileReader();
            reader.onloadend = () => {
                setImagePreview(reader.result);
            };
            reader.readAsDataURL(file);
        }
    };

    const removeSelectedImage = () => {
        setImageFile(null);
        setImagePreview("");
    };

    if (loading) {
        return (
            <div className="page-wrap py-12">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 animate-pulse">
                    <div className="aspect-square bg-slate-100 dark:bg-slate-800 rounded-2xl" />
                    <div className="space-y-5 py-4">
                        <div className="h-4 bg-slate-100 dark:bg-slate-700 rounded-full w-1/4" />
                        <div className="h-8 bg-slate-100 dark:bg-slate-700 rounded-full w-3/4" />
                        <div className="h-4 bg-slate-100 dark:bg-slate-700 rounded-full w-1/2" />
                        <div className="h-6 bg-slate-100 dark:bg-slate-700 rounded-full w-1/3" />
                        <div className="h-14 bg-slate-100 dark:bg-slate-700 rounded-xl w-full mt-8" />
                    </div>
                </div>
            </div>
        );
    }

    if (!product) {
        return (
            <div className="page-wrap py-28 text-center">
                
                <h2 className="text-[28px] font-medium text-slate-900 dark:text-white mb-3">Product not found</h2>
                <Link to="/" className="text-primary dark:text-gold font-bold hover:underline">Back to Home</Link>
            </div>
        );
    }

    const originalPrice = product.originalPrice || 0;
    const discount = product.discount || 0;
    // Ratings shown on this page come only from reviews left on this site
    const reviewCount = product.reviews?.length || 0;
    const reviewAvg = reviewCount ? product.reviews.reduce((s, r) => s + (Number(r.rating) || 0), 0) / reviewCount : null;
    const isSized = product.sizes?.length > 0;
    const selectedStock = isSized ? (selectedSize ? stockForSize(product, selectedSize) : null) : stockForSize(product, "");
    const maxQty = Math.max(1, addableFor(isSized ? selectedSize : ""));

    return (
        <main id="main-content">
            {/* Breadcrumb bar */}
            <div className="bg-slate-50 dark:bg-night border-b border-line">
                <div className="page-wrap py-[5px]">
                    <nav aria-label="Breadcrumb" className="flex items-center gap-3 sm:gap-4 min-w-0">
                        <button type="button" onClick={() => navigate(-1)} className="flex items-center min-h-[44px] gap-1.5 text-[14px] font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0">
                            <HiOutlineArrowLeft className="w-4 h-4" /> Back
                        </button>
                        <span className="text-slate-400 dark:text-slate-500">|</span>
                        <ol className="flex items-center gap-2 text-[14px] sm:text-[15px] min-w-0">
                            <li className="hidden sm:block shrink-0 tap"><Link to="/" className="text-slate-400 hover:text-primary dark:hover:text-gold transition-colors">Home</Link></li>
                            <li className="hidden sm:block shrink-0 text-slate-400 dark:text-slate-500">/</li>
                            <li className="shrink-0"><Link to={product.category === "shirt" ? "/shirts" : "/trousers"} className="text-slate-400 hover:text-primary dark:hover:text-gold transition-colors capitalize tap">{product.category}s</Link></li>
                            <li className="shrink-0 text-slate-400 dark:text-slate-500">/</li>
                            <li className="text-slate-900 dark:text-white font-semibold truncate min-w-0">{product.name}</li>
                        </ol>
                    </nav>
                </div>
            </div>

            <div className="page-wrap" style={{ paddingTop: "48px", paddingBottom: "80px" }}>
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.3 }}
                    className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-20"
                >
                    {/* Image Gallery */}
                    <div className="relative group">
                        {(() => {
                            const allImages = product.images && product.images.length > 0 ? product.images : [product.imageUrl];
                            const allMedia = [...allImages, ...(product.videoUrl ? [product.videoUrl] : [])];
                            const currentMedia = allMedia[activeImg] || allMedia[0];
                            const isCurrentVideo = product.videoUrl && currentMedia === product.videoUrl;

                            return (
                                <>
                                    <div
                                        className="aspect-[4/5] sm:aspect-square overflow-hidden bg-white border border-line relative flex items-center justify-center cursor-zoom-in"
                                        onClick={() => !isCurrentVideo && setLightboxImg(currentMedia)}
                                        role={isCurrentVideo ? undefined : "button"}
                                        tabIndex={isCurrentVideo ? undefined : 0}
                                        aria-label={isCurrentVideo ? undefined : "Open the full-size photo"}
                                        onKeyDown={(e) => { if (!isCurrentVideo && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setLightboxImg(currentMedia); } }}
                                    >
                                        {isCurrentVideo ? (
                                            product.videoUrl.includes("youtube.com") || product.videoUrl.includes("youtu.be") ? (
                                                <iframe 
                                                    className="w-full h-full" 
                                                    src={product.videoUrl.replace("watch?v=", "embed/").replace("youtu.be/", "youtube.com/embed/")} 
                                                    title="Product Video" 
                                                    frameBorder="0" 
                                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" 
                                                    allowFullScreen 
                                                />
                                            ) : (
                                                <video 
                                                    className="w-full h-full object-contain" 
                                                    src={product.videoUrl} 
                                                    controls 
                                                    muted 
                                                    autoPlay
                                                    playsInline 
                                                    poster={allImages[0]}
                                                />
                                            )
                                        ) : (
                                            <img 
                                                src={currentMedia} 
                                                alt={`${product.name} - Image ${activeImg + 1}`} 
                                                className="w-full h-full object-cover bg-white dark:bg-transparent group-hover:scale-105 transition-transform duration-700" 
                                            />
                                        )}
                                        
                                        {allMedia.length > 1 && (
                                            <>
                                                <button 
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setActiveImg((prev) => (prev - 1 + allMedia.length) % allMedia.length);
                                                    }} 
                                                    className="absolute left-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/90 text-ink shadow-sm flex items-center justify-center hover:bg-white transition-colors z-10 cursor-pointer"
                                                    aria-label="Previous photo"
                                                >
                                                    <HiOutlineChevronLeft className="w-5 h-5" aria-hidden="true" />
                                                </button>
                                                <button 
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setActiveImg((prev) => (prev + 1) % allMedia.length);
                                                    }} 
                                                    className="absolute right-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/90 text-ink shadow-sm flex items-center justify-center hover:bg-white transition-colors z-10 cursor-pointer"
                                                    aria-label="Next photo"
                                                >
                                                    <HiOutlineChevronRight className="w-5 h-5" aria-hidden="true" />
                                                </button>
                                            </>
                                        )}
                                    </div>
                                    {allMedia.length > 1 && (
                                        <div className="flex gap-3 mt-6 overflow-x-auto pt-1 pl-1 pb-2 scrollbar-hide">
                                            {allMedia.map((media, idx) => {
                                                const isVideoThumb = product.videoUrl && media === product.videoUrl;
                                                return (
                                                    <button key={idx} type="button" onClick={() => setActiveImg(idx)} aria-pressed={activeImg === idx} aria-label={isVideoThumb ? "Show the video" : `Show photo ${idx + 1}`} className={`relative shrink-0 w-20 h-20 overflow-hidden border transition-all ${activeImg === idx ? "border-line dark:border-sign   -translate-y-0.5" : "border-line   dark:hover:border-sign"}`}>
                                                        <img src={isVideoThumb ? allImages[0] : media} srcSet={srcSetFor(isVideoThumb ? allImages[0] : media)} sizes="80px" alt="" className="w-full h-full object-cover" />
                                                        {isVideoThumb && (
                                                            <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                                                                <svg className="w-8 h-8 text-white drop-shadow-md" fill="currentColor" viewBox="0 0 24 24">
                                                                    <path d="M8 5v14l11-7z" />
                                                                </svg>
                                                            </div>
                                                        )}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </>
                            );
                        })()}
                        <div className="absolute top-4 left-4 flex gap-2 z-10">
                            {discount > 0 && (
                                <span className="stamp text-[14px]">{discount}% off</span>
                            )}
                            {product.stock <= 5 && product.stock > 0 && (
                                <span className="self-start bg-white text-hot border border-hot text-[14px] font-medium uppercase px-2 py-1">
                                    Only {product.stock} left
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Details */}
                    <div className="py-2">
                        {/* Badges */}
                        <div className="flex flex-wrap items-center gap-2.5 mb-3">
                            {product.fabric && (
                                <span className="text-[14px] font-medium uppercase text-ink bg-sign border border-line px-2.5 py-1">{product.fabric}</span>
                            )}
                            {product.style && (
                                <span className="text-[14px] font-medium uppercase text-slate-700 dark:text-slate-200 border border-line px-2.5 py-1">{product.style}</span>
                            )}
                            {product.color && (
                                <span className="inline-flex items-center gap-2 text-[14px] font-medium uppercase text-slate-700 dark:text-slate-200 border border-line px-2.5 py-1">
                                    {swatchFor(product.color) && <span className="w-3.5 h-3.5 border border-line" style={{ background: swatchFor(product.color) }} aria-hidden="true" />}
                                    {product.color}
                                </span>
                            )}
                            <span className="text-[14px] font-medium uppercase text-slate-700 dark:text-slate-200 border border-line px-2.5 py-1">{product.category}</span>
                        </div>

                        {/* Name */}
                        <h1 className="text-[26px] sm:text-[32px] lg:text-[36px] font-medium text-slate-900 dark:text-white leading-tight mb-3">
                            {product.name}
                        </h1>

                        {/* Ratings: only shown when there are reviews on this site to back them up */}
                        {reviewAvg !== null ? (
                            <button
                                type="button"
                                onClick={() => document.getElementById("reviews-section")?.scrollIntoView({ behavior: "smooth" })}
                                className="flex items-center gap-3 mb-4 min-h-[44px] group"
                                aria-label={`Rated ${reviewAvg.toFixed(1)} out of 5 from ${reviewCount} reviews. Go to reviews`}
                            >
                                <span className="flex items-center gap-1 bg-primary text-white dark:bg-sign dark:text-ink border border-line text-[15px] font-medium px-3 min-h-[36px]">
                                    {reviewAvg.toFixed(1)} <HiStar className="w-3.5 h-3.5" aria-hidden="true" />
                                </span>
                                <span className="flex gap-0.5" aria-hidden="true">
                                    {[...Array(5)].map((_, i) => (
                                        <HiStar key={i} className={`w-4 h-4 ${i < Math.round(reviewAvg) ? "text-primary dark:text-sign" : "text-slate-300 dark:text-slate-600"}`} />
                                    ))}
                                </span>
                                <span className="text-[15px] font-semibold text-slate-600 dark:text-slate-400 group-hover:underline underline-offset-4">
                                    {reviewCount} review{reviewCount !== 1 ? "s" : ""}
                                </span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => document.getElementById("reviews-section")?.scrollIntoView({ behavior: "smooth" })}
                                className="mb-4 min-h-[44px] text-[15px] font-semibold text-slate-600 dark:text-slate-400 underline underline-offset-4 hover:text-primary dark:hover:text-sign"
                            >
                                No reviews yet. Bought it? Be the first.
                            </button>
                        )}

                        {/* Price */}
                        <div className="mb-5">
                            <div className="flex flex-wrap items-center gap-3 mb-2">
                                <span className="price-tag text-[32px] sm:text-[40px]">₹{product.price.toLocaleString("en-IN")}</span>
                                {originalPrice > 0 && (
                                    <span className="text-[20px] text-slate-500 dark:text-slate-400 line-through">₹{originalPrice.toLocaleString("en-IN")}</span>
                                )}
                                {discount > 0 && (
                                    <span className="stamp text-[15px]">{discount}% off</span>
                                )}
                            </div>
                            <p className="text-[15px] text-slate-600 dark:text-slate-400">
                                Inclusive of all taxes
                                {originalPrice > product.price && (
                                    <> · <strong className="font-medium text-hot dark:text-rose-400">You save ₹{(originalPrice - product.price).toLocaleString("en-IN")}</strong></>
                                )}
                            </p>
                        </div>

                        {/* Stock */}
                        {product.stock <= 0 ? (
                            <p className="text-[15px] font-bold text-rose mb-4">Out of Stock</p>
                        ) : selectedStock === null ? (
                            <p className="text-[15px] font-bold text-emerald mb-4 flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full bg-emerald inline-block" aria-hidden="true"></span>
                                In stock: pick a size to see how many
                            </p>
                        ) : selectedStock > 0 ? (
                            <p className="text-[15px] font-bold text-emerald mb-4 flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full bg-emerald inline-block" aria-hidden="true"></span>
                                In stock: {selectedStock} left{isSized ? ` in size ${selectedSize}` : ""}
                            </p>
                        ) : (
                            <p className="text-[15px] font-bold text-rose mb-4">Size {selectedSize} is out of stock</p>
                        )}

                        {/* Size Selection */}
                        {product.sizes && product.sizes.length > 0 && (
                            <div className="mb-6">
                                <div className="flex items-center justify-between mb-2.5">
                                    <p className="text-[15px] font-medium text-slate-900 dark:text-white">Pick a size</p>
                                    <Link to="/size-guide" className="min-h-[44px] inline-flex items-center text-[14px] font-bold text-primary dark:text-sign underline underline-offset-4">Size guide</Link>
                                </div>
                                <div className="flex flex-wrap gap-2.5">
                                    {product.sizes.map((s) => (
                                        <button
                                            key={s}
                                            type="button"
                                            onClick={() => { setSelectedSize(s); setQty(1); }}
                                            title={stockForSize(product, s) <= 0 ? "Out of stock" : undefined}
                                            aria-pressed={selectedSize === s}
                                            className={`min-w-[52px] h-[48px] px-3 text-[15px] font-medium border transition-colors cursor-pointer ${stockForSize(product, s) <= 0 ? "line-through opacity-50 " : ""}${
                                                selectedSize === s
                                                    ? "bg-primary border-line text-white dark:bg-sign  dark:text-ink  "
                                                    : "bg-white border-line text-slate-900 dark:bg-slate-900  dark:text-white  dark:hover:border-sign"
                                            }`}
                                        >
                                            {s}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Quantity */}
                        {selectedStock > 0 && (
                            <div className="flex items-center gap-4 mb-4">
                                <p className="text-[15px] font-medium text-slate-900 dark:text-white" id="qty-label">Quantity</p>
                                <div className="flex items-center border border-line bg-white dark:bg-slate-900" role="group" aria-labelledby="qty-label">
                                    <button
                                        disabled={qty <= 1}
                                        onClick={() => setQty(Math.max(1, qty - 1))}
                                        className="w-11 h-11 text-[18px] font-medium text-slate-900 dark:text-white dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                        aria-label="Decrease quantity"
                                    >−</button>
                                    <span className="px-5 leading-[44px] text-[16px] font-medium tabular-nums text-slate-900 dark:text-white border-x border-line min-w-[52px] text-center" aria-live="polite">
                                        {qty}
                                    </span>
                                    <button
                                        disabled={qty >= maxQty}
                                        onClick={() => setQty(Math.min(maxQty, qty + 1))}
                                        className="w-11 h-11 text-[18px] font-medium text-slate-900 dark:text-white dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                        aria-label="Increase quantity"
                                    >+</button>
                                </div>
                            </div>
                        )}

                        {/* CTA buttons */}
                        <div className="flex flex-col sm:flex-row gap-3 mb-6">
                            <button
                                onClick={handleAdd}
                                disabled={product.stock === 0}
                                className={`btn-primary flex-1 text-[16px] py-4 ${added ? "!bg-emerald !text-white dark:!text-ink" : ""}`}
                                aria-label={`Add ${product.name} to cart`}
                            >
                                {added ? "Added to bag" : (
                                    <>
                                        <HiOutlineShoppingCart className="w-5 h-5" />
                                        Add to bag
                                    </>
                                )}
                            </button>
                            <button
                                onClick={handleBuyNow}
                                disabled={product.stock === 0}
                                className="btn-buy flex-1 text-[16px] py-4"
                                aria-label={`Buy ${product.name} now`}
                            >
                                Buy now
                            </button>
                            <button
                                onClick={() => {
                                    if (!user) {
                                        navigate("/login?redirect=/product/" + id);
                                        return;
                                    }
                                    dispatch(toggleWishlist(product));
                                }}
                                aria-pressed={isWishlisted}
                                className={`flex items-center justify-center min-h-[52px] px-5 border border-line  transition-colors cursor-pointer ${isWishlisted ? "bg-hot text-white" : "bg-white dark:bg-slate-900 text-slate-900 dark:text-white hover:bg-sign hover:text-ink"}`}
                                aria-label={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
                            >
                                {isWishlisted ? <HiHeart className="w-5.5 h-5.5" /> : <HiOutlineHeart className="w-5.5 h-5.5" />}
                            </button>
                        </div>

                        {/* The shop tag tied to every piece: this piece's real delivery charge and the store's policies */}
                        <HangTag tone="white" className="max-w-[440px] mt-2" tagClassName="pt-12">
                            <p className="text-[14px] font-medium uppercase tracking-[0.1em] text-[#474747]" >Shop tag</p>
                            <dl className="mt-2 divide-y divide-line">
                                {[
                                    { icon: HiOutlineTruck, label: "Delivery", value: Number(product.shippingCost) > 0 ? `₹${Number(product.shippingCost).toLocaleString("en-IN")} per piece` : "Free on this piece", to: "/shipping" },
                                    { icon: HiOutlineRefresh, label: "Returns", value: "7 days from delivery, return or swap the size", to: "/returns" },
                                    { icon: HiOutlineShieldCheck, label: "Sold by", value: "EXTRACT Premium Wear, NTR Road, Hyderabad", to: "/about" },
                                ].map((row) => (
                                    <div key={row.label} className="flex items-start gap-3 py-3">
                                        <dt className="flex items-center gap-2 w-[92px] shrink-0 text-[14px] font-medium text-ink">
                                            <row.icon className="w-5 h-5 text-primary" aria-hidden="true" />{row.label}
                                        </dt>
                                        <dd className="text-[15px] font-semibold text-ink">
                                            <Link to={row.to} className="hover:underline underline-offset-4 tap">{row.value}</Link>
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </HangTag>
                    </div>
                </motion.div>

                {/* ════════════════════ SIMILAR PRODUCTS (You Might Also Like) ════════════════════ */}
                {similarProducts.length > 0 && (
                    <div className="mt-16 border-t border-line pt-12">
                        {product.stock <= 0 && (
                            <div className="flex items-center gap-3 mb-6 bg-sign text-ink p-4 border border-line">
                                <HiOutlineExclamation className="w-5 h-5 shrink-0" aria-hidden="true" />
                                <p className="text-[15px] font-bold">This product is currently out of stock, but you might like these similar items.</p>
                            </div>
                        )}
                        <h2 className="display text-[34px] sm:text-[48px] text-slate-900 dark:text-white mb-8">
                            You Might Also Like
                        </h2>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                            {similarProducts.map((p) => (
                                <ProductCard key={p._id} product={p} compact={true} />
                            ))}
                        </div>
                    </div>
                )}

                {/* ════════════════════ RATINGS & REVIEWS ════════════════════ */}
                {showReviews && (
                    <div id="reviews-section" className="mt-16 border-t border-line pt-12">
                        <h2 className="display text-[34px] sm:text-[48px] text-slate-900 dark:text-white mb-8">
                            Customer Ratings & Reviews
                        </h2>

                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">
                            {/* Overall Stats */}
                            <div className="bg-white dark:bg-slate-900 p-6 h-fit">
                                <div className="text-center pb-6 border-b border-line">
                                    {/* Average of the reviews on this site only; nothing shown until someone rates it */}
                                    {reviewAvg !== null ? (
                                        <p className="display text-[56px] text-slate-900 dark:text-white leading-none mb-2">{reviewAvg.toFixed(1)}</p>
                                    ) : (
                                        <p className="text-[20px] font-medium text-slate-900 dark:text-white mb-1">Not rated yet</p>
                                    )}
                                    {reviewAvg !== null && (
                                        <div className="flex justify-center gap-1 mb-2" aria-hidden="true">
                                            {[...Array(5)].map((_, i) => (
                                                <HiStar key={i} className={`w-5 h-5 ${i < Math.round(reviewAvg) ? "text-[var(--accent)]" : "text-slate-300 dark:text-slate-600"}`} />
                                            ))}
                                        </div>
                                    )}
                                    <p className="text-[14px] text-slate-600 dark:text-slate-400 font-semibold">
                                        {reviewCount ? `From ${reviewCount} review${reviewCount !== 1 ? "s" : ""}` : "No ratings on this piece yet"}
                                    </p>
                                </div>

                                {/* Stars breakdown */}
                                <div className="py-6 space-y-3">
                                    {[5, 4, 3, 2, 1].map((stars) => {
                                        const count = product.reviews?.filter((r) => r.rating === stars).length || 0;
                                        const percent = product.reviews?.length ? (count / product.reviews.length) * 100 : 0;
                                        return (
                                            <div key={stars} className="flex items-center gap-3 text-[14px]">
                                                <span className="font-semibold text-slate-600 dark:text-slate-400 w-3">{stars}</span>
                                                <HiStar className="w-4 h-4 text-[var(--accent)] shrink-0" />
                                                <div className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                                    <div className="h-full bg-[var(--accent)] rounded-full" style={{ width: `${percent}%` }} />
                                                </div>
                                                <span className="font-bold text-slate-500 w-6 text-right">{count}</span>
                                            </div>
                                        );
                                    })}
                                </div>

                                {/* Write Review trigger or Login prompt */}
                                {user ? (
                                    <button
                                        onClick={() => setShowReviewForm(!showReviewForm)}
                                        className="w-full bg-slate-900 text-white dark:bg-white dark:text-slate-900 py-3.5 rounded-xl text-[14px] font-bold flex items-center justify-center gap-2 cursor-pointer hover:opacity-90 transition-all"
                                    >
                                        <HiOutlineChatAlt2 className="w-5 h-5" />
                                        {showReviewForm ? "Close Rating Form" : "Rate this Product"}
                                    </button>
                                ) : (
                                    <div className="text-center pt-4 border-t border-line">
                                        <Link to={`/login?redirect=/product/${id}`} className="inline-flex items-center min-h-[44px] text-[14px] font-bold text-[var(--accent)] hover:underline">
                                            Sign in to rate this product
                                        </Link>
                                    </div>
                                )}
                            </div>

                            {/* Review Form & List */}
                            <div className="lg:col-span-2 space-y-8">
                                {user && showReviewForm && (
                                    <motion.div
                                        initial={{ opacity: 0, y: -10 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        className="bg-white dark:bg-slate-800/40 border border-line p-6 rounded-2xl shadow-sm"
                                    >
                                        <h3 className="text-[18px] font-bold text-slate-900 dark:text-white mb-4">Rate this Product</h3>
                                        <form onSubmit={handleReviewSubmit} className="space-y-5">
                                            <div>
                                                <p id="review-stars-label" className="block text-[14px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-2">Select Stars</p>
                                                <div className="flex gap-2" role="group" aria-labelledby="review-stars-label">
                                                    {[1, 2, 3, 4, 5].map((star) => {
                                                        const Star = star <= reviewRating ? HiStar : HiOutlineStar;
                                                        return (
                                                            <button
                                                                key={star}
                                                                type="button"
                                                                onClick={() => setReviewRating(star)}
                                                                aria-label={`${star} star${star > 1 ? "s" : ""}`}
                                                                aria-pressed={star === reviewRating}
                                                                className="p-1 cursor-pointer transition-transform hover:scale-110"
                                                            >
                                                                <Star
                                                                    aria-hidden="true"
                                                                    className={`w-8 h-8 ${star <= reviewRating ? "text-primary dark:text-sign" : "text-slate-500 dark:text-slate-400"}`}
                                                                />
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                            <div>
                                                <label htmlFor="review-comment" className="block text-[14px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-2">Comment</label>
                                                <textarea
                                                    id="review-comment"
                                                    value={reviewComment}
                                                    onChange={(e) => setReviewComment(e.target.value)}
                                                    required
                                                    rows={4}
                                                    placeholder="Share your thoughts about this product's style, fabric, or fit..."
                                                    className="w-full bg-slate-50 dark:bg-slate-900 border border-control rounded-xl p-4 text-[15px] text-slate-900 dark:text-white focus:ring-2 focus:ring-[var(--accent)]/20"
                                                />
                                            </div>
                                            
                                            {/* Review image uploader */}
                                            <div>
                                                <label className="block text-[14px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-2">Attach Photo (Optional)</label>
                                                {imagePreview ? (
                                                    <div className="relative w-32 h-32 rounded-xl overflow-hidden border border-line group mt-1">
                                                        <img src={imagePreview} alt="Review upload preview" className="w-full h-full object-cover" />
                                                        <button
                                                            type="button"
                                                            onClick={removeSelectedImage}
                                                            className="absolute top-1.5 right-1.5 bg-black/60 hover:bg-black/80 text-white p-1.5 rounded-full transition-all opacity-0 group-hover:opacity-100 cursor-pointer shadow-md"
                                                            aria-label="Remove image"
                                                        >
                                                            <HiOutlineTrash className="w-4 h-4" />
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <label className="flex flex-col items-center justify-center w-full h-32 border border-dashed border-line dark:hover:border-slate-600 rounded-xl cursor-pointer bg-slate-50 dark:bg-slate-900 transition-colors py-4 mt-1">
                                                        <div className="flex flex-col items-center justify-center pt-2">
                                                            <HiOutlinePhotograph className="w-8 h-8 text-slate-400 mb-2" />
                                                            <p className="text-[14px] font-semibold text-slate-500 dark:text-slate-400">Click to upload photo</p>
                                                            <p className="text-[14px] text-slate-400 mt-1">PNG, JPG or JPEG (Max 5MB)</p>
                                                        </div>
                                                        <input
                                                            type="file"
                                                            accept="image/*"
                                                            onChange={handleImageChange}
                                                            className="hidden"
                                                        />
                                                    </label>
                                                )}
                                            </div>

                                            {reviewSuccess && (
                                                <p className="text-[14px] font-semibold text-emerald">Thanks, your rating is in.</p>
                                            )}
                                            <button
                                                type="submit"
                                                disabled={submittingReview}
                                                className="bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-[14px] font-bold px-6 py-3 rounded-xl hover:opacity-90 transition-all cursor-pointer"
                                            >
                                                {submittingReview ? "Submitting..." : "Submit Rating"}
                                            </button>
                                        </form>
                                    </motion.div>
                                )}

                                {/* Custom Reviews List */}
                                <div className="space-y-4">
                                    {product.reviews && product.reviews.length > 0 ? (
                                        product.reviews.map((review) => (
                                            <div
                                                key={review._id}
                                                className="bg-white dark:bg-slate-800/10 border border-line p-5 sm:p-6 rounded-2xl shadow-sm"
                                            >
                                                <div className="flex items-center justify-between gap-4 mb-3.5">
                                                    <div>
                                                        <p className="text-[15px] font-bold text-slate-900 dark:text-white">{review.userName}</p>
                                                        <p className="text-[14px] text-slate-400 mt-0.5">
                                                            {new Date(review.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                                                        </p>
                                                    </div>
                                                    <div className="flex items-center gap-3">
                                                        <div className="flex gap-0.5">
                                                            {[...Array(5)].map((_, i) => (
                                                                <HiStar
                                                                    key={i}
                                                                    className={`w-4 h-4 ${i < review.rating ? "text-primary dark:text-sign" : "text-slate-200 dark:text-slate-700"}`}
                                                                />
                                                            ))}
                                                        </div>
                                                        {myReview && String(review.userId) === String(myReview.userId) && (
                                                            <button type="button" onClick={handleDeleteReview} className="text-slate-400 hover:text-rose-500 cursor-pointer" aria-label="Delete your review">
                                                                <HiOutlineTrash className="w-4 h-4" />
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                                {review.verifiedPurchase && (
                                                    <p className="text-[14px] font-bold text-emerald -mt-2 mb-2">Verified purchase</p>
                                                )}
                                                <p className="text-[15px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                                    {review.comment}
                                                </p>
                                                {review.imageUrl && (
                                                    <div className="mt-3">
                                                        <img 
                                                            src={review.imageUrl} 
                                                            alt="Review attachment" 
                                                            onClick={() => setLightboxImg(review.imageUrl)}
                                                            className="w-24 h-24 sm:w-28 sm:h-28 object-cover rounded-xl border border-line hover:opacity-90 transition-opacity cursor-pointer"
                                                        />
                                                    </div>
                                                )}
                                            </div>
                                        ))
                                    ) : (
                                        <div className="text-center py-12 bg-slate-50 dark:bg-slate-800/10 border border-line rounded-2xl">
                                            <HiOutlineChatAlt2 className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                                            <p className="text-[16px] font-bold text-slate-700 dark:text-slate-300">No reviews yet</p>
                                            <p className="text-[14px] text-slate-400 dark:text-slate-500 mt-1">Be the first to share your experience with this product!</p>
                                            {user && !showReviewForm && (
                                                <button
                                                    onClick={() => setShowReviewForm(true)}
                                                    className="mt-4 text-[14px] font-bold text-[var(--accent)] hover:underline cursor-pointer"
                                                >
                                                    Write a Review Now
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                )}
                {/* Image Lightbox Modal */}
                {lightboxImg && (
                    <div 
                        className="fixed inset-0 bg-black/90 z-[999] flex items-center justify-center p-4"
                        onClick={() => {
                            setLightboxImg("");
                            setLightboxZoomed(false);
                        }}
                    >
                        <div className="relative max-w-4xl max-h-[90vh] overflow-hidden" onClick={(e) => e.stopPropagation()}>
                            <div 
                                className="overflow-hidden rounded-lg relative select-none"
                                style={{ cursor: lightboxZoomed ? "zoom-out" : "zoom-in" }}
                                onClick={() => setLightboxZoomed(!lightboxZoomed)}
                                onMouseMove={handleLightboxMouseMove}
                                onMouseLeave={() => {
                                    setLightboxZoomed(false);
                                    setLightboxZoomPos({ x: 50, y: 50 });
                                }}
                            >
                                <img 
                                    src={lightboxImg} 
                                    alt="Product Preview Full Size" 
                                    className="max-w-full max-h-[85vh] object-contain rounded-lg shadow-2xl transition-transform duration-200 ease-out"
                                    style={{
                                        transform: lightboxZoomed ? "scale(2.5)" : "scale(1)",
                                        transformOrigin: `${lightboxZoomPos.x}% ${lightboxZoomPos.y}%`
                                    }}
                                />
                            </div>
                            <button 
                                onClick={() => {
                                    setLightboxImg("");
                                    setLightboxZoomed(false);
                                }}
                                className="absolute top-4 right-4 bg-black/40 hover:bg-black/60 text-white p-2 rounded-full transition-colors cursor-pointer shadow-md z-10"
                                aria-label="Close image"
                            >
                                <HiOutlineX className="w-5 h-5" />
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </main>
    );
}
