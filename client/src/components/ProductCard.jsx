import { memo, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { addToCart } from "../redux/cartSlice";
import { toggleWishlist } from "../redux/wishlistSlice";
import { Link, useNavigate } from "react-router-dom";
import { HiOutlineHeart, HiHeart } from "react-icons/hi";
import { srcSetFor } from "../utils/imageSrcSet";

function ProductCard({ product, compact = false, eager = false }) {
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const [added, setAdded] = useState(false);
    const [imgFailed, setImgFailed] = useState(false);
    const navTimerRef = useRef(null);
    const resetTimerRef = useRef(null);
    const isLoggedIn = useSelector((s) => !!s.auth.user);
    const isWishlisted = useSelector((s) => s.wishlist.items.some((i) => i._id === product._id));

    useEffect(() => () => {
        if (navTimerRef.current) clearTimeout(navTimerRef.current);
        if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    }, []);

    const hasSizes = product.sizes && product.sizes.length > 0;
    const outOfStock = product.stock <= 0;
    const discount = product.discount || 0;
    const originalPrice = product.originalPrice || 0;
    const image = product.images && product.images.length > 0 ? product.images[0] : product.imageUrl;

    const handleAddClick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (outOfStock) return;

        if (hasSizes) {
            // Sized products need a size, so the button opens the product page
            navigate(`/product/${product._id}`);
            return;
        }

        dispatch(addToCart(product));
        setAdded(true);
        if (navTimerRef.current) clearTimeout(navTimerRef.current);
        if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
        navTimerRef.current = setTimeout(() => navigate(`/product/${product._id}`), 600);
        resetTimerRef.current = setTimeout(() => setAdded(false), 2000);
    };

    const handleWishlistToggle = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isLoggedIn) {
            navigate("/login?redirect=" + encodeURIComponent(window.location.pathname));
            return;
        }
        dispatch(toggleWishlist(product));
    };

    return (
        <article className="group relative flex flex-col h-full">
            <Link to={`/product/${product._id}`} className="flex flex-col flex-1">

                {/* Image */}
                <div className="relative overflow-hidden bg-slate-100 dark:bg-slate-800" style={{ aspectRatio: "3/4" }}>
                    {image && !imgFailed ? (
                        <img
                            src={image}
                            srcSet={srcSetFor(image)}
                            sizes="(min-width: 1024px) 25vw, 50vw"
                            alt=""
                            width="600"
                            height="800"
                            loading={eager ? "eager" : "lazy"}
                            decoding="async"
                            onError={() => setImgFailed(true)}
                            className={`w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04] ${outOfStock ? "grayscale opacity-60" : ""}`}
                        />
                    ) : (
                        <div className="w-full h-full flex items-center justify-center text-[13px] font-medium text-slate-500 dark:text-slate-400">
                            No photo
                        </div>
                    )}

                    {discount > 0 && !outOfStock && (
                        <span className="stamp absolute top-2 left-2 !text-[11px] !px-1.5 !py-0.5 !tracking-[0.06em] sm:top-3 sm:left-3 sm:!text-[13px] sm:!px-2 sm:!py-1 sm:!tracking-[0.12em]">
                            {discount}% off
                        </span>
                    )}

                    {outOfStock ? (
                        <span className="absolute bottom-2 left-2 sm:bottom-3 sm:left-3 bg-ink text-white text-[11px] sm:text-[13px] font-medium uppercase px-2 py-0.5 sm:py-1">
                            Sold out
                        </span>
                    ) : product.stock <= 5 ? (
                        <span className="absolute bottom-2 left-2 sm:bottom-3 sm:left-3 bg-white text-hot border border-hot text-[11px] sm:text-[13px] font-medium uppercase px-2 py-0.5">
                            Only {product.stock} left
                        </span>
                    ) : null}
                </div>

                {/* Body */}
                <div className={`${compact ? "pt-2.5 pb-2.5" : "pt-3 pb-3 sm:pt-4 sm:pb-3"} flex-1 flex flex-col`}>
                    <p className="text-[12px] sm:text-[13px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1 truncate">
                        {product.category === "shirt" ? "Shirt" : "Trouser"}{product.fabric ? ` · ${product.fabric}` : ""}
                    </p>
                    <h3 className={`${compact ? "text-[14px]" : "text-[14px] sm:text-[16px]"} font-bold text-slate-900 dark:text-white leading-snug line-clamp-2 mb-2`} style={{ letterSpacing: 0 }}>
                        {product.name}
                    </h3>

                    <div className="mt-auto flex flex-wrap items-end gap-x-2 gap-y-1">
                        <span className={`price-tag ${compact ? "text-[15px]" : "text-[16px] sm:text-[19px]"}`}>
                            ₹{product.price.toLocaleString("en-IN")}
                        </span>
                        {originalPrice > product.price && (
                            <span className="text-[13px] sm:text-[14px] text-slate-500 dark:text-slate-400 line-through">
                                ₹{originalPrice.toLocaleString("en-IN")}
                            </span>
                        )}
                        {/* No star rating here: the list API has no review data to back a count, and the
                            imported numOfReviews disagreed with the product page. Ratings live on the product page. */}
                    </div>
                </div>
            </Link>

            {/* Wishlist: always visible, phones have no hover */}
            <button
                type="button"
                className={`absolute top-2 right-2 z-10 w-11 h-11 flex items-center justify-center rounded-full shadow-sm transition-colors ${isWishlisted ? "bg-hot text-white" : "bg-white/90 text-ink hover:bg-white"}`}
                aria-label={isWishlisted ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
                aria-pressed={isWishlisted}
                onClick={handleWishlistToggle}
            >
                {isWishlisted ? <HiHeart className="w-5 h-5" aria-hidden="true" /> : <HiOutlineHeart className="w-5 h-5" aria-hidden="true" />}
            </button>

            {/* Buy */}
            <div className="pt-1">
                {outOfStock ? (
                    <button type="button" disabled className="w-full min-h-[44px] text-[14px] sm:text-[14px] font-bold border border-line text-slate-500 dark:text-slate-400">
                        Sold out
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={handleAddClick}
                        className={`w-full min-h-[44px] text-[14px] sm:text-[14px] font-medium border border-line  transition-colors ${added
                            ? "bg-emerald text-white dark:text-ink"
                            : "bg-primary text-white hover:bg-primary-dark dark:bg-sign dark:text-ink dark:hover:bg-[#e6e6e6]"
                            }`}
                        
                    >
                        {added ? "Added to bag" : hasSizes ? "Choose size" : "Add to bag"}
                        <span className="sr-only">: {product.name}</span>
                    </button>
                )}
            </div>
        </article>
    );
}

export default memo(ProductCard);
