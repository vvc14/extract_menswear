import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useSelector, useDispatch } from "react-redux";
import { motion, AnimatePresence } from "framer-motion";
import {
  HiOutlineShoppingBag,
  HiOutlineMenu,
  HiOutlineX,
  HiOutlineUser,
  HiOutlineChevronDown,
  HiOutlineLogout,
  HiOutlineShieldCheck,
  HiOutlineSun,
  HiOutlineMoon,
  HiOutlineHeart,
  HiOutlineClipboardList,
  HiOutlineSearch,
  HiOutlineTag,
  HiOutlineTruck,
  HiOutlineArrowRight,
  HiOutlinePlus,
  HiOutlineMinus,
  HiPause,
  HiPlay,
} from "react-icons/hi";
import { logout } from "../redux/authSlice";
import { resetCart, updateQuantity, removeFromCart, MAX_QTY_PER_LINE } from "../redux/cartSlice";
import { resetWishlist } from "../redux/wishlistSlice";
import { useTheme } from "../context/ThemeContext";
import { ADMIN_PATH } from "../config/adminPath";
import API from "../services/api";
import Logo, { Eagle } from "./brand/Logo";
import useShopStock, { deliveryLine } from "../hooks/useShopStock";
import useStorefrontSettings from "../hooks/useStorefrontSettings";
import useDialog from "../hooks/useDialog";
import useHoverPill from "../hooks/useHoverPill";
import { buildDynamicPriceBands, inBand, inr } from "../utils/priceBands";
import { optimizeImageUrl, srcSetFor } from "../utils/imageSrcSet";
import { lockBodyScroll } from "../utils/scrollLock";

const PLAIN_LINKS = [
  { to: "/about", label: "About" },
  { to: "/contact", label: "Contact" },
];

const TRENDING = ["Cotton", "Linen", "Formal", "Slim fit"];
const SHIRT_ONLY_FABRICS = new Set(["oxford", "twill"]);

const EASE = "ease-[cubic-bezier(0.22,1,0.36,1)]";
const WELL = "bg-[#efebe3] dark:bg-[#302e2a]";
const HOVER_PILL =
  "pointer-events-none absolute left-0 top-0 rounded-full bg-[#1c1a17]/[0.07] dark:bg-[#dcd6cc]/[0.1] opacity-0";
const ICON_BTN = `relative grid size-9 min-[360px]:size-10 shrink-0 place-items-center rounded-full text-[#1c1a17] dark:text-[#dcd6cc] transition-colors duration-300 ${EASE}`;
const SOFT_SHADOW =
  "shadow-[0_1px_2px_rgb(28_26_23/0.05),0_12px_28px_-20px_rgb(28_26_23/0.24)] dark:shadow-[0_1px_2px_rgb(0_0_0/0.2),0_14px_30px_-18px_rgb(0_0_0/0.45)]";

const rise = (i) => ({ "--i": i });
const imageOf = (p) => (p.images?.length ? p.images[0] : p.imageUrl);
const rackOf = (p) => (p.category?.toLowerCase() === "trouser" ? "trousers" : "shirts");

function uniqueByName(list) {
  const seen = new Set();
  return list.filter((p) => (seen.has(p.name) ? false : (seen.add(p.name), true)));
}

function MegaMenuContent({ category, onNavigate }) {
  const base = Math.min(4, category.products.length) + 2;
  return (
    <div className="mx-auto grid max-w-[1440px] grid-cols-[minmax(0,1fr)_16rem] gap-8 px-6 py-7 lg:px-12 xl:px-16">
      <div className="flex min-w-0 flex-col gap-5">
        <div className="nb-rise flex items-end justify-between gap-4" style={rise(0)}>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#4d4943] dark:text-[#b8b2a8]">
              {category.eyebrow}
            </p>
            <h2 className="display mt-0.5 text-[28px] text-[#1c1a17] dark:text-[#ece8e1]">
              {category.heading}
            </h2>
          </div>
          <Link
            to={category.href}
            onClick={onNavigate}
            className="group inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[14px] font-semibold text-[#1c1a17] dark:text-[#ece8e1] hover:bg-[#efebe3] dark:hover:bg-[#24221e] transition-colors"
          >
            View all
            <HiOutlineArrowRight
              className={`size-4 transition-transform duration-300 group-hover:translate-x-0.5 ${EASE}`}
              aria-hidden="true"
            />
          </Link>
        </div>

        {category.products.length > 0 && (
          <div className="grid grid-cols-4 gap-4">
            {category.products.slice(0, 4).map((p, i) => {
              const pct =
                p.originalPrice && p.originalPrice > p.price
                  ? Math.round((1 - p.price / p.originalPrice) * 100)
                  : p.discount || 0;
              const img = imageOf(p);
              return (
                <Link
                  key={p._id}
                  to={`/product/${p._id}`}
                  onClick={onNavigate}
                  style={rise(i + 2)}
                  className="nb-rise group/card flex flex-col gap-2.5"
                >
                  <span
                    className={`relative block aspect-[3/4] w-full overflow-hidden rounded-[12px] border border-line ${WELL}`}
                  >
                    <img
                      src={optimizeImageUrl(img, 360)}
                      srcSet={srcSetFor(img)}
                      sizes="220px"
                      alt=""
                      width={220}
                      height={293}
                      loading="lazy"
                      decoding="async"
                      className={`size-full object-cover object-top transition-transform duration-500 group-hover/card:scale-105 ${EASE}`}
                    />
                    {pct > 0 && (
                      <span className="absolute left-2 top-2 rounded-full bg-hot px-2 py-0.5 text-[10px] font-semibold text-[#ffffff]">
                        -{pct}%
                      </span>
                    )}
                  </span>
                  <span className="flex flex-col gap-0.5 min-w-0">
                    <span className="truncate text-[14px] font-semibold text-[#1c1a17] dark:text-[#ece8e1] group-hover/card:underline underline-offset-4">
                      {p.name}
                    </span>
                    <span className="truncate text-[12px] text-[#4d4943] dark:text-[#b8b2a8] capitalize">
                      {[p.fabric, p.style].filter(Boolean).join(" · ") || category.name}
                    </span>
                    <span className="mt-0.5 flex items-baseline gap-1.5">
                      <span className="text-[14px] font-bold tabular-nums text-[#1c1a17] dark:text-[#ece8e1]">
                        {inr(p.price)}
                      </span>
                      {p.originalPrice > p.price && (
                        <span className="text-[12px] tabular-nums text-[#4d4943] dark:text-[#b8b2a8] line-through">
                          {inr(p.originalPrice)}
                        </span>
                      )}
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-2 gap-6 pt-1 border-t border-line/70">
          {category.groups.map((group, gi) => (
            <div key={group.title} className="nb-rise flex flex-col gap-2 pt-3" style={rise(base + gi)}>
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#4d4943] dark:text-[#b8b2a8]">
                {group.title}
              </span>
              <div className="flex flex-wrap gap-2">
                {group.links.map((link) => (
                  <Link
                    key={link.name}
                    to={link.href}
                    state={link.state}
                    onClick={onNavigate}
                    className={`rounded-full px-3 py-1.5 text-[12px] font-medium text-[#1c1a17] dark:text-[#ece8e1] transition-colors duration-300 hover:bg-[#1c1a17] hover:text-[#f7f5f0] dark:hover:bg-[#ece8e1] dark:hover:text-[#12110f] ${EASE} ${WELL}`}
                  >
                    {link.name}
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <Link
        to={category.promo.href}
        onClick={onNavigate}
        style={rise(base + 1)}
        className={`nb-rise group relative flex flex-col gap-3.5 overflow-hidden rounded-[18px] border border-line p-3.5 ${WELL}`}
      >
        <span className="relative block aspect-[4/5] w-full overflow-hidden rounded-[12px] bg-[#ffffff] dark:bg-[#12110f]">
          <img
            src={category.promo.image}
            alt=""
            width={240}
            height={300}
            loading="lazy"
            decoding="async"
            className={`size-full object-cover transition-transform duration-700 group-hover:scale-105 ${EASE}`}
          />
          <span className="absolute left-2.5 top-2.5 rounded-full bg-[#1c1a17] px-2.5 py-1 text-[10px] font-semibold text-[#f7f5f0] dark:bg-[#ece8e1] dark:text-[#12110f]">
            {category.promo.tag}
          </span>
        </span>
        <span className="flex flex-col gap-1 px-0.5">
          <span className="display text-[22px] leading-tight text-[#1c1a17] dark:text-[#ece8e1]">
            {category.promo.title}
          </span>
          <span className="line-clamp-2 text-[12px] leading-relaxed text-[#4d4943] dark:text-[#b8b2a8]">
            {category.promo.subtitle}
          </span>
        </span>
        <span className="mt-auto inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1c1a17] py-2.5 text-[12px] font-semibold text-[#f7f5f0] dark:bg-[#ece8e1] dark:text-[#12110f] transition-opacity group-hover:opacity-90">
          {category.promo.cta}
          <HiOutlineArrowRight
            className={`size-3.5 transition-transform duration-300 group-hover:translate-x-0.5 ${EASE}`}
            aria-hidden="true"
          />
        </span>
      </Link>
    </div>
  );
}

export default function Navbar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { isDark, toggleTheme } = useTheme();
  const { products: stockList } = useShopStock();
  const { announcementBar } = useStorefrontSettings();
  const delivery = useMemo(() => deliveryLine(stockList), [stockList]);
  const tickerLines = useMemo(() => {
    const custom = Array.isArray(announcementBar?.items) ? announcementBar.items.filter(Boolean) : [];
    const lines = [];
    if (announcementBar?.includeDeliveryLine !== false && delivery?.text) {
      lines.push(delivery.text);
    }
    lines.push(...custom);
    return lines;
  }, [announcementBar, delivery]);
  const showAnnouncement = Boolean(announcementBar?.enabled) && tickerLines.length > 0;
  const announcementLink = announcementBar?.link || "";

  const cartItems = useSelector((s) => s.cart.items);
  const cartCount = cartItems.reduce((sum, i) => sum + i.quantity, 0);
  const cartSubtotal = cartItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const wishlistCount = useSelector((s) => s.wishlist.items.length);
  const user = useSelector((s) => s.auth.user);
  const isLoggedIn = !!user;
  const isAdmin = user?.role === "admin";
  const displayName = user?.name || "";

  const [tickerPaused, setTickerPaused] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [activeCatId, setActiveCatId] = useState(null);
  const [lastCatId, setLastCatId] = useState("shirts");
  const [expandedMobile, setExpandedMobile] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [searchRetryTick, setSearchRetryTick] = useState(0);

  const closeTimer = useRef(null);
  const panelRef = useRef(null);
  const userMenuRef = useRef(null);
  const userBtnRef = useRef(null);
  const cartMenuRef = useRef(null);
  const cartBtnRef = useRef(null);
  const searchInputRef = useRef(null);
  const searchListRef = useRef(null);

  const actionPill = useHoverPill();
  const categoryPill = useHoverPill();
  const searchPill = useHoverPill();
  const { hide: hideCategoryPill } = categoryPill;
  const { hide: hideSearchPill } = searchPill;

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchQuery("");
  }, []);
  const closeMobileMenu = useCallback(() => setMobileOpen(false), []);
  const searchDialogRef = useDialog(searchOpen, closeSearch);
  const mobileDrawerRef = useDialog(mobileOpen, closeMobileMenu);

  // Build live Shirts & Trousers mega-menu categories from stocked products
  const categories = useMemo(() => {
    const live = uniqueByName(stockList.filter((p) => p.stock > 0));
    const build = ({ id, name, heading, eyebrow, href, image, subtitle, cta }) => {
      const rackProducts = live.filter((p) => rackOf(p) === id);
      const fabrics = [
        ...new Set(
          rackProducts
            .map((p) => p.fabric)
            .filter(Boolean)
            .filter((f) => !(id === "trousers" && SHIRT_ONLY_FABRICS.has(f.toLowerCase()))),
        ),
      ].slice(0, 6);

      const priceLinks = buildDynamicPriceBands(rackProducts)
        .filter((b) => rackProducts.some((p) => inBand(p.price, b)))
        .map((b) => ({
          name: b.label,
          href,
          state: { rackState: { filters: { price: b.id } } },
        }));

      return {
        id,
        name,
        heading,
        eyebrow,
        href,
        products: rackProducts.slice(0, 4),
        groups: [
          ...(fabrics.length
            ? [
                {
                  title: "By fabric",
                  links: fabrics.map((f) => ({
                    name: f,
                    href,
                    state: { rackState: { filters: { fabric: [f] } }, fromFabricLink: true },
                  })),
                },
              ]
            : []),
          ...(priceLinks.length
            ? [
                {
                  title: "By price",
                  links: priceLinks,
                },
              ]
            : []),
        ],
        promo: {
          tag: `${rackProducts.length || "All"} in stock`,
          title: heading,
          subtitle,
          cta,
          href,
          image,
        },
      };
    };

    return [
      build({
        id: "shirts",
        name: "Shirts",
        heading: "Shirts",
        eyebrow: "On the rack",
        href: "/shirts",
        image: "/images/site/category-shirts.jpg",
        subtitle: "Casual, formal and party wear cut for everyday Hyderabad heat.",
        cta: "Shop all shirts",
      }),
      build({
        id: "trousers",
        name: "Trousers",
        heading: "Trousers",
        eyebrow: "On the rack",
        href: "/trousers",
        image: "/images/site/category-trousers.jpg",
        subtitle: "Formal, casual and slim-fit trousers picked straight off our racks.",
        cta: "Shop all trousers",
      }),
    ];
  }, [stockList]);

  const popularProducts = useMemo(
    () => uniqueByName(stockList.filter((p) => p.stock > 0)).slice(0, 5),
    [stockList],
  );

  const cancelClose = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }, []);

  const openMenu = useCallback(
    (id) => {
      cancelClose();
      setActiveCatId(id);
      setLastCatId(id);
      setCartOpen(false);
      setUserMenuOpen(false);
    },
    [cancelClose],
  );

  const closeMenu = useCallback(() => {
    cancelClose();
    setActiveCatId(null);
    hideCategoryPill();
  }, [cancelClose, hideCategoryPill]);

  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimer.current = setTimeout(closeMenu, 180);
  }, [cancelClose, closeMenu]);

  useEffect(() => cancelClose, [cancelClose]);

  const openSearch = useCallback(() => {
    closeMenu();
    setCartOpen(false);
    setUserMenuOpen(false);
    setMobileOpen(false);
    setSearchOpen(true);
  }, [closeMenu]);

  // Close overlays on route change
  useEffect(() => {
    setMobileOpen(false);
    setUserMenuOpen(false);
    setCartOpen(false);
    closeSearch();
    closeMenu();
  }, [pathname, closeMenu, closeSearch]);

  // Add frosted elevation shadow once the announcement strip has scrolled past (never changes height)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Outside click closes account & cart popovers (pointerdown works reliably on iOS Safari)
  useEffect(() => {
    const onDown = (e) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setUserMenuOpen(false);
      }
      if (cartMenuRef.current && !cartMenuRef.current.contains(e.target)) {
        setCartOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  // Escape & Cmd/Ctrl+K shortcuts
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        // Don't hijack Cmd/Ctrl+K when another modal dialog (confirm, lightbox, offer, etc.) is active
        if (!searchOpen && document.querySelector('[role="dialog"][aria-modal="true"]')) return;
        e.preventDefault();
        openSearch();
        return;
      }
      if (e.key !== "Escape") return;
      if (activeCatId) closeMenu();
      if (cartOpen) {
        setCartOpen(false);
        cartBtnRef.current?.focus();
      }
      if (userMenuOpen) {
        setUserMenuOpen(false);
        userBtnRef.current?.focus();
      }
      if (mobileOpen) setMobileOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [activeCatId, cartOpen, userMenuOpen, mobileOpen, searchOpen, closeMenu, openSearch]);

  // Lock page scroll while mobile drawer or search dialog is open
  useEffect(() => {
    if (!mobileOpen && !searchOpen) return;
    return lockBodyScroll();
  }, [mobileOpen, searchOpen]);

  // Focus search input when dialog opens
  useEffect(() => {
    if (!searchOpen) return;
    const t = setTimeout(() => searchInputRef.current?.focus({ preventScroll: true }), 80);
    return () => clearTimeout(t);
  }, [searchOpen]);

  // Live API search (debounced + abortable, sets loading immediately so "No results" never flashes)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearchError(false);
      setSearchLoading(false);
      return;
    }
    const controller = new AbortController();
    setSearchLoading(true);
    setSearchError(false);
    const delayDebounce = setTimeout(async () => {
      try {
        const { data } = await API.get("/products", {
          params: { search: trimmed, limit: 5 },
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setSearchResults(Array.isArray(data) ? data.slice(0, 5) : []);
        }
      } catch (err) {
        if (controller.signal.aborted || err?.code === "ERR_CANCELED") return;
        setSearchResults([]);
        setSearchError(true);
      } finally {
        if (!controller.signal.aborted) setSearchLoading(false);
      }
    }, 260);

    return () => {
      controller.abort();
      clearTimeout(delayDebounce);
    };
  }, [searchQuery, searchRetryTick]);

  useEffect(() => {
    hideSearchPill();
  }, [searchQuery, searchResults, hideSearchPill]);

  const handleLogout = () => {
    dispatch(logout());
    dispatch(resetCart());
    dispatch(resetWishlist());
    setUserMenuOpen(false);
    setMobileOpen(false);
    navigate("/");
  };

  const handleCartStep = (item, nextQty) => {
    if (nextQty <= 0) {
      dispatch(removeFromCart({ id: item._id, size: item.size || "" }));
    } else {
      dispatch(updateQuantity({ id: item._id, size: item.size || "", quantity: nextQty }));
    }
  };

  const searchRows = () =>
    Array.from(searchListRef.current?.querySelectorAll("[data-pill]") ?? []);
  const walkSearch = (e, from) => {
    const list = searchRows();
    if (e.key === "ArrowDown") {
      e.preventDefault();
      list[from + 1]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (from <= 0) searchInputRef.current?.focus();
      else list[from - 1]?.focus();
    }
  };

  const isMegaOpen = activeCatId !== null;
  const shownCategory =
    categories.find((c) => c.id === (activeCatId ?? lastCatId)) ?? categories[0];
  const shownSearchList = searchQuery.trim() ? searchResults : popularProducts;

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* ── Announcement strip (admin-controlled): scrolls away naturally above sticky header ── */}
      {showAnnouncement && (
        <div
          className={`w-full bg-[#1c1a17] text-[#f7f5f0] dark:bg-[#dcd6cc] dark:text-[#22211f] ${
            tickerPaused ? "marquee-paused" : ""
          }`}
        >
          <div className="flex items-center h-8">
            <div className="flex-1 overflow-hidden" role="region" aria-label="Store policies">
              <div className="marquee-track">
                {[0, 1].map((copy) => (
                  <ul
                    key={copy}
                    className="flex items-center shrink-0"
                    aria-hidden={copy === 1 ? true : undefined}
                  >
                    {tickerLines.map((line, idx) => (
                      <li
                        key={`${line}-${idx}`}
                        className="flex items-center gap-4 pr-4 text-[12px] font-medium uppercase tracking-[0.06em] whitespace-nowrap"
                      >
                        {announcementLink ? (
                          /^https?:\/\//i.test(announcementLink) ? (
                            <a
                              href={announcementLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              tabIndex={copy === 1 ? -1 : undefined}
                              className="hover:underline underline-offset-4"
                            >
                              {line}
                            </a>
                          ) : (
                            <Link
                              to={announcementLink}
                              tabIndex={copy === 1 ? -1 : undefined}
                              className="hover:underline underline-offset-4"
                            >
                              {line}
                            </Link>
                          )
                        ) : (
                          line
                        )}
                        <Eagle className="h-3 w-auto opacity-80" />
                      </li>
                    ))}
                  </ul>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTickerPaused((p) => !p)}
              className="tap shrink-0 h-8 w-10 flex items-center justify-center border-l border-current/20 hover:bg-current/15 transition-colors"
              aria-label={tickerPaused ? "Play announcements" : "Pause announcements"}
              aria-pressed={tickerPaused}
            >
              {tickerPaused ? (
                <HiPlay className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <HiPause className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      )}

      <header
        className={`sticky top-0 z-50 w-full border-b bg-[#f7f5f0]/88 dark:bg-[#22211f]/92 text-[#1c1a17] dark:text-[#dcd6cc] backdrop-blur-xl transition-[box-shadow,border-color] duration-300 ${EASE} ${
          scrolled ? `border-transparent ${SOFT_SHADOW}` : "border-line"
        }`}
      >

        {/* ── Unified desktop header: logo centered vertically left · search + nav stacked center (no divider) · actions centered vertically right ── */}
        <div className="page-wrap flex h-14 sm:h-16 items-center gap-1.5 sm:gap-3 lg:h-auto lg:grid lg:grid-cols-[auto_1fr_auto] xl:grid-cols-[1fr_auto_1fr] lg:items-center lg:gap-6 lg:py-2">
          {/* Left: mobile menu trigger + EXTRACT brand lockup (vertically centered across full navbar) */}
          <div className="flex items-center gap-1.5 sm:gap-3 lg:justify-self-start min-w-0">
            <button
              type="button"
              onClick={() => {
                setMobileOpen((o) => !o);
                setCartOpen(false);
                setUserMenuOpen(false);
              }}
              className={`${ICON_BTN} -ml-1.5 sm:-ml-2 lg:hidden hover:bg-[#1c1a17]/[0.07] dark:hover:bg-[#ece8e1]/[0.1]`}
              aria-expanded={mobileOpen}
              aria-controls="mobile-menu"
              aria-label={mobileOpen ? "Close menu" : "Open menu"}
            >
              {mobileOpen ? (
                <HiOutlineX className="size-5" aria-hidden="true" />
              ) : (
                <HiOutlineMenu className="size-5" aria-hidden="true" />
              )}
            </button>

            <Link
              to="/"
              className="shrink-0 flex items-center [&_svg]:text-[#1c1a17] dark:[&_svg]:text-[#ece8e1]"
              aria-label="EXTRACT Premium Wear home"
            >
              <span className="lg:hidden">
                <Logo size="sm" />
              </span>
              <span className="hidden lg:block">
                <Logo size="md" />
              </span>
            </Link>
          </div>

          {/* Center (desktop): pill search bar + category navigation stacked seamlessly with no divider line */}
          <div className="hidden lg:flex flex-col items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={openSearch}
              aria-label="Search products"
              className={`flex h-9 w-full max-w-[460px] xl:w-[460px] cursor-text items-center gap-3 rounded-full border border-line/80 px-4 text-left text-[14px] text-[#4d4943] dark:text-[#b8b2a8] transition-colors duration-300 hover:border-[#8a847a] ${EASE} ${WELL}`}
            >
              <HiOutlineSearch className="size-4 shrink-0 text-[#1c1a17] dark:text-[#ece8e1]" aria-hidden="true" />
              <span className="flex-1 truncate">Search shirts, trousers, fabrics...</span>
              <kbd className="hidden rounded-full border border-line bg-[#ffffff]/80 dark:bg-[#12110f]/80 px-2 py-0.5 text-[10px] font-medium text-[#4d4943] dark:text-[#b8b2a8] xl:inline">
                ⌘K
              </kbd>
            </button>

            <nav
              aria-label="Main navigation"
              {...categoryPill.containerProps}
              onMouseLeave={scheduleClose}
            >
              <ul className="relative flex h-8 w-fit items-center justify-center gap-1">
                <span ref={categoryPill.pillRef} aria-hidden="true" className={HOVER_PILL} />

                <li>
                  <Link
                    to="/shirts"
                    state={{ rackState: { filters: { sale: true } } }}
                    data-pill
                    onMouseEnter={scheduleClose}
                    className="relative z-10 flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-semibold uppercase tracking-[0.06em] text-[#1c1a17] dark:text-[#ece8e1]"
                  >
                    <HiOutlineTag className="size-3.5 text-hot" aria-hidden="true" />
                    Deals
                  </Link>
                </li>

                {categories.map((cat) => {
                  const on = activeCatId === cat.id;
                  const isRoute = pathname === cat.href || pathname.startsWith(cat.href + "/");
                  return (
                    <li key={cat.id} onMouseEnter={() => openMenu(cat.id)}>
                      <div
                        data-pill
                        className="relative z-10 inline-flex items-center rounded-full"
                      >
                        <Link
                          to={cat.href}
                          aria-current={isRoute ? "page" : undefined}
                          onClick={closeMenu}
                          onKeyDown={(e) => {
                            if (e.key !== "ArrowDown") return;
                            e.preventDefault();
                            openMenu(cat.id);
                            requestAnimationFrame(() =>
                              panelRef.current?.querySelector("a, button")?.focus(),
                            );
                          }}
                          className={`relative flex items-center pl-3.5 pr-1 py-1.5 text-[13px] uppercase tracking-[0.06em] transition-colors duration-300 ${EASE} ${
                            isRoute || on
                              ? "font-semibold text-[#1c1a17] dark:text-[#ece8e1]"
                              : "font-medium text-[#1c1a17]/85 dark:text-[#ece8e1]/85"
                          }`}
                        >
                          {cat.name}
                          {isRoute && (
                            <span
                              className="absolute left-3.5 right-1 bottom-0.5 h-[2px] bg-[#1c1a17] dark:bg-[#ece8e1]"
                              aria-hidden="true"
                            />
                          )}
                        </Link>
                        <button
                          type="button"
                          onClick={() => (on ? closeMenu() : openMenu(cat.id))}
                          aria-expanded={on}
                          aria-controls="navbar-mega-panel"
                          aria-label={`${on ? "Close" : "Open"} ${cat.name} menu`}
                          className="grid size-7 place-items-center rounded-full mr-1 text-[#1c1a17]/75 dark:text-[#ece8e1]/75 hover:text-[#1c1a17] dark:hover:text-[#ece8e1] transition-colors"
                        >
                          <HiOutlineChevronDown
                            className={`size-3.5 opacity-70 transition-[transform,opacity] duration-300 ${EASE} ${
                              on ? "rotate-180 opacity-100" : ""
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    </li>
                  );
                })}

                {PLAIN_LINKS.map((l) => {
                  const isRoute = pathname === l.to;
                  return (
                    <li key={l.to}>
                      <Link
                        to={l.to}
                        data-pill
                        aria-current={isRoute ? "page" : undefined}
                        onMouseEnter={scheduleClose}
                        className={`relative z-10 block rounded-full px-3.5 py-1.5 text-[13px] uppercase tracking-[0.06em] ${
                          isRoute
                            ? "font-semibold text-[#1c1a17] dark:text-[#ece8e1]"
                            : "font-medium text-[#1c1a17]/85 dark:text-[#ece8e1]/85"
                        }`}
                      >
                        {l.label}
                        {isRoute && (
                          <span
                            className="absolute left-3.5 right-3.5 bottom-0.5 h-[2px] bg-[#1c1a17] dark:bg-[#ece8e1]"
                            aria-hidden="true"
                          />
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </div>

          {/* Right actions: uniform circular icon buttons vertically centered across full navbar */}
          <div
            {...actionPill.containerProps}
            className="relative z-20 ml-auto flex items-center gap-0.5 lg:ml-0 lg:justify-self-end"
          >
            <span ref={actionPill.pillRef} aria-hidden="true" className={HOVER_PILL} />

            <button
              type="button"
              data-pill
              onClick={openSearch}
              className={`${ICON_BTN} z-10 lg:hidden`}
              aria-label="Search products"
            >
              <HiOutlineSearch className="size-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-pill
              onClick={toggleTheme}
              className={`theme-toggle ${ICON_BTN} z-10 hidden sm:grid !w-10 !h-10 !rounded-full !text-[#1c1a17] dark:!text-[#ece8e1] hover:!bg-transparent hover:!text-[#1c1a17] dark:hover:!text-[#ece8e1]`}
              aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
            >
              {isDark ? (
                <HiOutlineSun className="size-5" aria-hidden="true" />
              ) : (
                <HiOutlineMoon className="size-5" aria-hidden="true" />
              )}
            </button>

            <Link
              to="/wishlist"
              data-pill
              className={`${ICON_BTN} z-10 hidden sm:grid`}
              aria-label={`Wishlist, ${wishlistCount} items`}
            >
              <HiOutlineHeart className="size-5" aria-hidden="true" />
              {wishlistCount > 0 && (
                <span
                  key={wishlistCount}
                  className="nb-pop absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-hot px-1 text-[9px] font-bold leading-none text-[#ffffff]"
                >
                  {wishlistCount}
                </span>
              )}
            </Link>

            {/* Account / Sign in (always visible on iPhone, Android & desktop) */}
            {isLoggedIn ? (
              <div className="relative" ref={userMenuRef}>
                <button
                  ref={userBtnRef}
                  type="button"
                  data-pill
                  onClick={() => {
                    setUserMenuOpen((o) => !o);
                    setCartOpen(false);
                    closeMenu();
                  }}
                  className={`${ICON_BTN} z-10`}
                  aria-expanded={userMenuOpen}
                  aria-label={`Account menu, ${displayName}`}
                >
                  <span
                    className="grid size-7 place-items-center rounded-full border border-[#1c1a17]/30 dark:border-[#ece8e1]/35 text-[12px] font-semibold leading-none"
                    aria-hidden="true"
                  >
                    {displayName.charAt(0).toUpperCase()}
                  </span>
                </button>

                <AnimatePresence>
                  {userMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.98 }}
                      transition={{ duration: 0.16 }}
                      className="absolute right-0 top-full mt-2.5 w-60 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-[16px] border border-line bg-[#ffffff] dark:bg-[#2b2926] shadow-xl z-50"
                    >
                      <div className={`px-4 py-3 border-b border-line ${WELL}`}>
                        <p className="text-[14px] font-semibold text-[#1c1a17] dark:text-[#ece8e1] truncate">
                          {displayName}
                        </p>
                        <p className="text-[12px] text-[#4d4943] dark:text-[#b8b2a8] truncate">
                          {user?.email}
                        </p>
                      </div>
                      <div className="p-1.5">
                        {isAdmin && (
                          <Link
                            to={`/${ADMIN_PATH}/dashboard`}
                            className="flex items-center gap-3 min-h-[44px] rounded-[10px] px-3 py-2 text-[14px] font-medium text-[#1c1a17] dark:text-[#ece8e1] hover:bg-[#efebe3] dark:hover:bg-[#24221e]"
                          >
                            <HiOutlineShieldCheck className="size-4" aria-hidden="true" /> Admin dashboard
                          </Link>
                        )}
                        <Link
                          to="/profile"
                          className="flex items-center gap-3 min-h-[44px] rounded-[10px] px-3 py-2 text-[14px] font-medium text-[#1c1a17] dark:text-[#ece8e1] hover:bg-[#efebe3] dark:hover:bg-[#24221e]"
                        >
                          <HiOutlineUser className="size-4" aria-hidden="true" /> My profile
                        </Link>
                        <Link
                          to="/orders"
                          className="flex items-center gap-3 min-h-[44px] rounded-[10px] px-3 py-2 text-[14px] font-medium text-[#1c1a17] dark:text-[#ece8e1] hover:bg-[#efebe3] dark:hover:bg-[#24221e]"
                        >
                          <HiOutlineClipboardList className="size-4" aria-hidden="true" /> My orders
                        </Link>
                        <button
                          type="button"
                          onClick={handleLogout}
                          className="flex items-center gap-3 min-h-[44px] w-full rounded-[10px] px-3 py-2 text-[14px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                        >
                          <HiOutlineLogout className="size-4" aria-hidden="true" /> Sign out
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ) : (
              <Link
                to="/login"
                data-pill
                className={`${ICON_BTN} z-10`}
                aria-label="Sign in"
              >
                <HiOutlineUser className="size-5" aria-hidden="true" />
              </Link>
            )}

            {/* Cart icon + live Cart Popover */}
            <div className="relative" ref={cartMenuRef}>
              <Link
                to="/cart"
                data-pill
                ref={cartBtnRef}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  e.preventDefault();
                  setCartOpen((o) => !o);
                  setUserMenuOpen(false);
                  closeMenu();
                }}
                aria-expanded={cartOpen}
                aria-label={`Cart, ${cartCount} items`}
                className={`${ICON_BTN} z-10`}
              >
                <HiOutlineShoppingBag className="size-5" aria-hidden="true" />
                {cartCount > 0 && (
                  <span
                    key={cartCount}
                    className="nb-pop absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#1c1a17] dark:bg-[#ece8e1] px-1 text-[9px] font-bold leading-none text-[#f7f5f0] dark:text-[#12110f] tabular-nums"
                  >
                    {cartCount}
                  </span>
                )}
              </Link>

              <AnimatePresence>
                {cartOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -6, scale: 0.98 }}
                    transition={{ duration: 0.16 }}
                    className="absolute right-0 top-full mt-2.5 w-[min(23rem,calc(100vw-1.5rem))] max-h-[calc(100dvh-5rem)] flex flex-col overflow-hidden rounded-[18px] border border-line bg-[#ffffff] dark:bg-[#2b2926] p-4 shadow-2xl z-50"
                  >
                    <div className="shrink-0 flex items-center justify-between pb-3 border-b border-line">
                      <span className="text-[14px] font-semibold text-[#1c1a17] dark:text-[#ece8e1]">
                        Your bag{" "}
                        <span className="font-normal text-[#4d4943] dark:text-[#b8b2a8]">
                          · {cartCount} {cartCount === 1 ? "item" : "items"}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setCartOpen(false)}
                        aria-label="Close bag preview"
                        className="tap grid size-9 place-items-center rounded-full text-[#4d4943] dark:text-[#b8b2a8] hover:bg-[#efebe3] dark:hover:bg-[#24221e]"
                      >
                        <HiOutlineX className="size-4" aria-hidden="true" />
                      </button>
                    </div>

                    {cartItems.length === 0 ? (
                      <div className="flex flex-col items-center gap-2 py-7 text-center">
                        <span className={`grid size-11 place-items-center rounded-full ${WELL}`}>
                          <HiOutlineShoppingBag className="size-5 text-[#4d4943] dark:text-[#b8b2a8]" aria-hidden="true" />
                        </span>
                        <p className="text-[14px] font-semibold text-[#1c1a17] dark:text-[#ece8e1]">
                          Your bag is empty
                        </p>
                        <p className="text-[12px] text-[#4d4943] dark:text-[#b8b2a8]">
                          Explore shirts and trousers to add pieces here.
                        </p>
                        <div className="mt-3 flex gap-2 w-full">
                          <Link
                            to="/shirts"
                            onClick={() => setCartOpen(false)}
                            className="flex flex-1 min-h-[44px] items-center justify-center rounded-full bg-[#1c1a17] dark:bg-[#ece8e1] px-3 text-[13px] font-semibold text-[#f7f5f0] dark:text-[#12110f]"
                          >
                            Shop shirts
                          </Link>
                          <Link
                            to="/trousers"
                            onClick={() => setCartOpen(false)}
                            className={`flex flex-1 min-h-[44px] items-center justify-center rounded-full px-3 text-[13px] font-semibold text-[#1c1a17] dark:text-[#ece8e1] ${WELL}`}
                          >
                            Shop trousers
                          </Link>
                        </div>
                      </div>
                    ) : (
                      <>
                        {delivery && (
                          <div className={`shrink-0 my-3 rounded-[12px] px-3 py-2.5 ${WELL}`}>
                            <p className="flex items-center gap-2 text-[12px] font-medium text-[#1c1a17] dark:text-[#ece8e1]">
                              <HiOutlineTruck className="size-4 shrink-0" aria-hidden="true" />
                              <span>{delivery.text}</span>
                            </p>
                          </div>
                        )}

                        <ul className="flex flex-1 min-h-0 max-h-60 flex-col gap-3 overflow-y-auto overscroll-contain pr-0.5 filter-scroll">
                          {cartItems.map((item) => {
                            const thumb = imageOf(item);
                            const availableStock = Number.isFinite(item.stock) ? item.stock : MAX_QTY_PER_LINE;
                            const maxQty = Math.min(availableStock, MAX_QTY_PER_LINE);
                            const soldOut = availableStock <= 0;
                            const atMax = soldOut || item.quantity >= maxQty;
                            return (
                              <li
                                key={`${item._id}::${item.size || ""}`}
                                className="flex items-center gap-3"
                              >
                                <Link
                                  to={`/product/${item._id}`}
                                  onClick={() => setCartOpen(false)}
                                  className={`size-14 shrink-0 overflow-hidden rounded-[10px] border border-line ${WELL}`}
                                >
                                  <img
                                    src={thumb}
                                    srcSet={srcSetFor(thumb)}
                                    sizes="56px"
                                    alt=""
                                    loading="lazy"
                                    decoding="async"
                                    className="size-full object-cover object-center"
                                  />
                                </Link>
                                <div className="min-w-0 flex-1">
                                  <Link
                                    to={`/product/${item._id}`}
                                    onClick={() => setCartOpen(false)}
                                    className="block truncate text-[13px] font-semibold text-[#1c1a17] dark:text-[#ece8e1] hover:underline"
                                  >
                                    {item.name}
                                  </Link>
                                  <div className="flex flex-wrap items-center gap-x-2">
                                    {item.size && (
                                      <span className="text-[11px] text-[#4d4943] dark:text-[#b8b2a8]">
                                        Size {item.size}
                                      </span>
                                    )}
                                    {soldOut ? (
                                      <span className="text-[11px] font-semibold text-hot dark:text-rose-400">
                                        Sold out
                                      </span>
                                    ) : availableStock <= 5 ? (
                                      <span className="text-[11px] font-medium text-hot dark:text-rose-400">
                                        Only {availableStock} left
                                      </span>
                                    ) : null}
                                  </div>
                                  <span className={`mt-1.5 inline-flex items-center gap-1 rounded-full p-0.5 ${WELL}`}>
                                    <button
                                      type="button"
                                      aria-label={`Remove one ${item.name}`}
                                      onClick={() => handleCartStep(item, item.quantity - 1)}
                                      className="grid size-8 place-items-center rounded-full text-[#1c1a17] dark:text-[#ece8e1] hover:bg-[#1c1a17]/10 dark:hover:bg-[#ece8e1]/15 cursor-pointer"
                                    >
                                      <HiOutlineMinus className="size-3.5" aria-hidden="true" />
                                    </button>
                                    <span className="min-w-5 text-center text-[13px] font-semibold tabular-nums text-[#1c1a17] dark:text-[#ece8e1]">
                                      {item.quantity}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={atMax}
                                      aria-label={`Add one ${item.name}`}
                                      onClick={() => handleCartStep(item, item.quantity + 1)}
                                      className="grid size-8 place-items-center rounded-full text-[#1c1a17] dark:text-[#ece8e1] hover:bg-[#1c1a17]/10 dark:hover:bg-[#ece8e1]/15 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                                    >
                                      <HiOutlinePlus className="size-3.5" aria-hidden="true" />
                                    </button>
                                  </span>
                                </div>
                                <span className="text-[13px] font-semibold tabular-nums text-[#1c1a17] dark:text-[#ece8e1]">
                                  {inr(item.price * item.quantity)}
                                </span>
                              </li>
                            );
                          })}
                        </ul>

                        <div className="mt-4 pt-3 border-t border-line flex items-center justify-between text-[14px]">
                          <span className="text-[#4d4943] dark:text-[#b8b2a8]">Subtotal</span>
                          <span className="font-bold tabular-nums text-[#1c1a17] dark:text-[#ece8e1]">
                            {inr(cartSubtotal)}
                          </span>
                        </div>

                        <Link
                          to="/cart"
                          onClick={() => setCartOpen(false)}
                          className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#1c1a17] dark:bg-[#ece8e1] text-[13px] font-semibold text-[#f7f5f0] dark:text-[#12110f] transition-opacity hover:opacity-90"
                        >
                          View bag &amp; checkout
                          <HiOutlineArrowRight className="size-4" aria-hidden="true" />
                        </Link>
                      </>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* ── Full-width Mega Panel (desktop) ── */}
        {shownCategory && (
          <div
            id="navbar-mega-panel"
            ref={panelRef}
            inert={!isMegaOpen}
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
            className={`hidden lg:grid absolute left-0 right-0 top-full z-50 transition-[grid-template-rows,opacity,filter] duration-500 ${EASE} ${
              isMegaOpen
                ? "grid-rows-[1fr] opacity-100 [filter:none]"
                : "pointer-events-none grid-rows-[0fr] opacity-0 [filter:blur(6px)]"
            }`}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="border-y border-line bg-[#ffffff] dark:bg-[#282623] shadow-[0_32px_64px_-32px_rgb(28_26_23/0.35)]">
                <MegaMenuContent
                  key={shownCategory.id}
                  category={shownCategory}
                  onNavigate={closeMenu}
                />
              </div>
            </div>
          </div>
        )}
      </header>

      {/* ── Slide-in Mobile Drawer (phones & tablets: fast, text-only editorial menu, zero product photos) ── */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-[90] lg:hidden bg-[#181715]/55 backdrop-blur-xs flex"
            onClick={() => setMobileOpen(false)}
          >
            <motion.aside
              ref={mobileDrawerRef}
              id="mobile-menu"
              role="dialog"
              aria-modal="true"
              aria-label="Mobile navigation"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="flex h-dvh max-h-dvh w-[min(21rem,86vw)] flex-col bg-[#f7f5f0] dark:bg-[#252421] text-[#1c1a17] dark:text-[#dcd6cc] shadow-2xl"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-line pt-[max(0.75rem,env(safe-area-inset-top))]">
                <Link
                  to="/"
                  onClick={() => setMobileOpen(false)}
                  className="[&_svg]:text-[#1c1a17] dark:[&_svg]:text-[#dcd6cc]"
                >
                  <Logo size="sm" />
                </Link>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close menu"
                  className="grid size-10 place-items-center rounded-full hover:bg-[#1c1a17]/[0.07] dark:hover:bg-[#dcd6cc]/[0.1]"
                >
                  <HiOutlineX className="size-5" aria-hidden="true" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto overscroll-contain px-3.5 py-3.5 filter-scroll">
                {/* Compact Account / Sign-in section (always visible at top of mobile menu) */}
                <div className={`mb-3 rounded-[14px] border border-line/80 p-3 ${WELL}`}>
                  {isLoggedIn ? (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="grid size-8 shrink-0 place-items-center rounded-full bg-[#1c1a17] text-[#f7f5f0] dark:bg-[#dcd6cc] dark:text-[#22211f] text-[12px] font-bold"
                          aria-hidden="true"
                        >
                          {displayName.charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold truncate">{displayName}</p>
                          <p className="text-[11px] text-[#4d4943] dark:text-[#aea89e] truncate">{user?.email}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {isAdmin && (
                          <Link
                            to={`/${ADMIN_PATH}/dashboard`}
                            onClick={() => setMobileOpen(false)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#1c1a17] text-[#f7f5f0] dark:bg-[#dcd6cc] dark:text-[#22211f] px-3.5 text-[12px] font-semibold"
                          >
                            <HiOutlineShieldCheck className="size-3.5" aria-hidden="true" /> Admin
                          </Link>
                        )}
                        <Link
                          to="/profile"
                          onClick={() => setMobileOpen(false)}
                          className="inline-flex min-h-[40px] items-center rounded-full border border-line bg-[#ffffff]/85 dark:bg-[#292724] px-3.5 text-[12px] font-semibold"
                        >
                          Profile
                        </Link>
                        <Link
                          to="/orders"
                          onClick={() => setMobileOpen(false)}
                          className="inline-flex min-h-[40px] items-center rounded-full border border-line bg-[#ffffff]/85 dark:bg-[#292724] px-3.5 text-[12px] font-semibold"
                        >
                          Orders
                        </Link>
                        <button
                          type="button"
                          onClick={handleLogout}
                          className="inline-flex min-h-[40px] items-center rounded-full border border-rose-500/30 bg-rose-500/10 px-3.5 text-[12px] font-semibold text-rose-600 dark:text-rose-400"
                        >
                          Sign out
                        </button>
                      </div>
                    </div>
                  ) : (
                    <Link
                      to="/login"
                      onClick={() => setMobileOpen(false)}
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#1c1a17] dark:bg-[#dcd6cc] px-4 text-[13px] font-semibold text-[#f7f5f0] dark:text-[#22211f]"
                    >
                      <HiOutlineUser className="size-4 shrink-0" aria-hidden="true" />
                      Sign in / Create account
                    </Link>
                  )}
                </div>

                {/* Quick search trigger */}
                <button
                  type="button"
                  onClick={openSearch}
                  className={`mb-3 flex h-11 w-full items-center gap-2.5 rounded-full border border-line/80 px-3.5 text-left text-[13px] text-[#4d4943] dark:text-[#aea89e] ${WELL}`}
                >
                  <HiOutlineSearch className="size-4 shrink-0 text-[#1c1a17] dark:text-[#dcd6cc]" aria-hidden="true" />
                  <span className="truncate">Search shirts, trousers, fabrics...</span>
                </button>

                {/* Primary Shop Links (clean text-only hierarchy — no thumbnail clutter) */}
                <p className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-[#4d4943] dark:text-[#a29c92]">
                  Shop
                </p>

                <Link
                  to="/shirts"
                  state={{ rackState: { filters: { sale: true } } }}
                  onClick={() => setMobileOpen(false)}
                  className="flex min-h-[46px] items-center justify-between rounded-[12px] px-2.5 py-2.5 text-[15px] font-semibold hover:bg-[#1c1a17]/[0.05] dark:hover:bg-[#dcd6cc]/[0.07] transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <HiOutlineTag className="size-4 text-hot dark:text-rose-400" aria-hidden="true" />
                    Deals &amp; Offers
                  </span>
                  <HiOutlineArrowRight className="size-4 opacity-55" aria-hidden="true" />
                </Link>

                {categories.map((cat) => {
                  const on = expandedMobile === cat.id;
                  const isRoute = pathname === cat.href || pathname.startsWith(cat.href + "/");
                  return (
                    <div key={cat.id} className="border-t border-line/60">
                      <div className="flex items-center">
                        <Link
                          to={cat.href}
                          aria-current={isRoute ? "page" : undefined}
                          onClick={() => setMobileOpen(false)}
                          className="flex-1 min-h-[48px] flex items-center px-2.5 py-3 text-[15px] font-semibold"
                        >
                          {cat.name}
                        </Link>
                        <button
                          type="button"
                          aria-expanded={on}
                          aria-label={`Browse ${cat.name} filters`}
                          onClick={() => setExpandedMobile(on ? null : cat.id)}
                          className="grid size-11 place-items-center rounded-full hover:bg-[#1c1a17]/[0.05] dark:hover:bg-[#dcd6cc]/[0.08] transition-colors"
                        >
                          <HiOutlineChevronDown
                            className={`size-4 opacity-70 transition-transform duration-300 ${EASE} ${
                              on ? "rotate-180" : ""
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      </div>

                      <div
                        className={`grid transition-[grid-template-rows] duration-250 ${EASE} ${
                          on ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                        }`}
                      >
                        <div className="min-h-0 overflow-hidden" inert={!on}>
                          <div className="flex flex-col gap-3 px-2.5 pb-4 pt-0.5">
                            <Link
                              to={cat.href}
                              onClick={() => setMobileOpen(false)}
                              className="inline-flex items-center gap-1.5 text-[13px] font-semibold underline underline-offset-4 text-[#1c1a17] dark:text-[#e0dbd2]"
                            >
                              Shop all {cat.name.toLowerCase()}
                              <HiOutlineArrowRight className="size-3.5" aria-hidden="true" />
                            </Link>

                            {cat.groups.map((g) => (
                              <div key={g.title} className="flex flex-col gap-1.5">
                                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#4d4943] dark:text-[#a29c92]">
                                  {g.title}
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {g.links.map((l) => (
                                    <Link
                                      key={l.name}
                                      to={l.href}
                                      state={l.state}
                                      onClick={() => setMobileOpen(false)}
                                      className={`inline-flex min-h-[36px] items-center rounded-full border border-line/70 px-3 py-1 text-[12.5px] font-medium ${WELL}`}
                                    >
                                      {l.name}
                                    </Link>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Store & Help links */}
                <p className="mt-4 px-2 pb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-[#4d4943] dark:text-[#a29c92]">
                  Store &amp; Help
                </p>

                {PLAIN_LINKS.map((l) => (
                  <Link
                    key={l.to}
                    to={l.to}
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-[46px] items-center justify-between border-t border-line/60 px-2.5 py-2.5 text-[15px] font-medium"
                  >
                    {l.label}
                    <HiOutlineArrowRight className="size-4 opacity-55" aria-hidden="true" />
                  </Link>
                ))}

                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line/60 px-2.5 pt-2.5 text-[13px] font-medium text-[#4d4943] dark:text-[#aea89e]">
                  <Link to="/size-guide" onClick={() => setMobileOpen(false)} className="inline-flex min-h-[40px] items-center hover:underline underline-offset-4">
                    Size guide
                  </Link>
                  <Link to="/shipping" onClick={() => setMobileOpen(false)} className="inline-flex min-h-[40px] items-center hover:underline underline-offset-4">
                    Shipping
                  </Link>
                  <Link to="/returns" onClick={() => setMobileOpen(false)} className="inline-flex min-h-[40px] items-center hover:underline underline-offset-4">
                    Returns
                  </Link>
                </div>
              </div>

              <div className="border-t border-line p-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] flex flex-col gap-2">
                <Link
                  to="/cart"
                  onClick={() => setMobileOpen(false)}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#1c1a17] dark:bg-[#dcd6cc] text-[13px] font-semibold text-[#f7f5f0] dark:text-[#22211f]"
                >
                  <HiOutlineShoppingBag className="size-4" aria-hidden="true" />
                  View bag {cartCount > 0 ? `· ${inr(cartSubtotal)}` : ""}
                </Link>
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    to="/wishlist"
                    onClick={() => setMobileOpen(false)}
                    className={`flex h-11 items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold ${WELL}`}
                  >
                    <HiOutlineHeart className="size-4" aria-hidden="true" />
                    Wishlist ({wishlistCount})
                  </Link>
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className={`flex h-11 items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold ${WELL}`}
                  >
                    {isDark ? (
                      <HiOutlineSun className="size-4" aria-hidden="true" />
                    ) : (
                      <HiOutlineMoon className="size-4" aria-hidden="true" />
                    )}
                    {isDark ? "Light mode" : "Dark mode"}
                  </button>
                </div>
              </div>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Search Dialog (⌘K) ── */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-[100] bg-[#12110f]/60 backdrop-blur-xs flex justify-center items-start pt-[max(1.5rem,env(safe-area-inset-top))] sm:pt-20 pb-4 px-4"
            onClick={closeSearch}
          >
            <motion.div
              initial={{ opacity: 0, y: -12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              ref={searchDialogRef}
              role="dialog"
              aria-modal="true"
              aria-label="Search products"
              className="w-full max-w-xl max-h-[calc(100dvh-2.5rem)] flex flex-col overflow-hidden rounded-[20px] border border-line bg-[#ffffff] dark:bg-[#2b2926] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-center gap-2 px-4 pt-4 pb-2 sm:px-5">
                <label
                  className={`flex h-11 flex-1 items-center gap-3 rounded-full border border-line/80 px-4 focus-within:border-[#1c1a17] dark:focus-within:border-[#ece8e1] ${WELL}`}
                >
                  <HiOutlineSearch className="size-4 shrink-0 text-[#1c1a17] dark:text-[#ece8e1]" aria-hidden="true" />
                  <span className="sr-only">Search shirts and trousers</span>
                  <input
                    ref={searchInputRef}
                    id="site-search"
                    type="search"
                    placeholder="Search shirts, trousers, fabrics..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown") walkSearch(e, -1);
                      if (e.key === "Enter" && !searchLoading && searchQuery.trim()) {
                        searchRows()[0]?.click();
                      }
                    }}
                    autoComplete="off"
                    className="min-w-0 flex-1 bg-transparent border-none outline-none text-[16px] sm:text-[15px] font-medium text-[#1c1a17] dark:text-[#ece8e1] placeholder-[#4d4943] dark:placeholder-[#b8b2a8]"
                  />
                </label>
                <button
                  type="button"
                  onClick={closeSearch}
                  aria-label="Close search"
                  className="grid size-11 shrink-0 place-items-center rounded-full text-[#1c1a17] dark:text-[#ece8e1] hover:bg-[#efebe3] dark:hover:bg-[#24221e]"
                >
                  <HiOutlineX className="size-5" aria-hidden="true" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pb-4 pt-1 sm:px-4 filter-scroll" aria-live="polite">
                {!searchQuery.trim() && (
                  <div className="px-2 pb-3 pt-1">
                    <p className="mb-2 text-[12px] font-medium text-[#4d4943] dark:text-[#b8b2a8]">
                      Trending
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {TRENDING.map((term) => (
                        <button
                          key={term}
                          type="button"
                          onClick={() => {
                            setSearchQuery(term);
                            searchInputRef.current?.focus();
                          }}
                          className={`min-h-[40px] sm:min-h-[36px] inline-flex items-center rounded-full px-3.5 text-[13px] font-medium text-[#1c1a17] dark:text-[#ece8e1] transition-colors hover:bg-[#1c1a17] hover:text-[#f7f5f0] dark:hover:bg-[#ece8e1] dark:hover:text-[#12110f] ${WELL}`}
                        >
                          {term}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <p className="px-2 pb-1.5 pt-1 text-[12px] font-medium text-[#4d4943] dark:text-[#b8b2a8]">
                  {searchLoading
                    ? `Searching for "${searchQuery.trim()}"...`
                    : searchError
                      ? "Search unavailable"
                      : searchQuery.trim()
                        ? searchResults.length
                          ? `${searchResults.length} ${searchResults.length === 1 ? "result" : "results"}`
                          : "No results"
                        : "Popular on the rack"}
                </p>

                {searchError ? (
                  <div className="px-2 py-5 flex flex-col items-start gap-2.5">
                    <p className="text-[14px] text-rose-600 dark:text-rose-400">
                      Search could not reach the store. Check your connection and try again.
                    </p>
                    <button
                      type="button"
                      onClick={() => setSearchRetryTick((t) => t + 1)}
                      className="min-h-[40px] rounded-full border border-line px-4 text-[13px] font-semibold text-[#1c1a17] dark:text-[#ece8e1] hover:bg-[#efebe3] dark:hover:bg-[#35332f]"
                    >
                      Try again
                    </button>
                  </div>
                ) : !searchLoading && searchQuery.trim() && searchResults.length === 0 ? (
                  <p className="px-2 py-5 text-[14px] text-[#4d4943] dark:text-[#b8b2a8]">
                    Nothing matches "{searchQuery.trim()}". Try a colour, a fabric like Cotton, or{" "}
                    <Link
                      to="/shirts"
                      onClick={closeSearch}
                      className="font-semibold underline text-[#1c1a17] dark:text-[#ece8e1]"
                    >
                      browse all shirts
                    </Link>
                    .
                  </p>
                ) : (
                  <div ref={searchListRef} {...searchPill.containerProps} className="relative flex flex-col">
                    <span
                      ref={searchPill.pillRef}
                      aria-hidden="true"
                      className={`${HOVER_PILL} !rounded-[14px]`}
                    />
                    {shownSearchList.map((product, i) => {
                      const thumb = imageOf(product);
                      return (
                        <Link
                          key={product._id}
                          data-pill
                          to={`/product/${product._id}`}
                          onClick={closeSearch}
                          onKeyDown={(e) => walkSearch(e, i)}
                          className="relative z-10 flex items-center gap-3 rounded-[14px] px-2.5 py-2 outline-none"
                        >
                          <span className={`size-12 shrink-0 overflow-hidden rounded-[10px] border border-line ${WELL}`}>
                            <img
                              src={optimizeImageUrl(thumb, 120)}
                              srcSet={srcSetFor(thumb)}
                              sizes="48px"
                              alt=""
                              width={48}
                              height={48}
                              loading="lazy"
                              decoding="async"
                              className="size-full object-cover object-center"
                            />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[14px] font-semibold text-[#1c1a17] dark:text-[#ece8e1]">
                              {product.name}
                            </span>
                            <span className="block truncate text-[12px] text-[#4d4943] dark:text-[#b8b2a8] capitalize">
                              {[product.category, product.fabric].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                          <span className="text-[14px] font-semibold tabular-nums text-[#1c1a17] dark:text-[#ece8e1]">
                            {inr(product.price)}
                          </span>
                        </Link>
                      );
                    })}
                    {searchQuery.trim() && !searchLoading && searchResults.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-line/70 flex flex-wrap items-center gap-2 px-2">
                        <Link
                          to="/shirts"
                          state={{ rackState: { text: searchQuery.trim() } }}
                          onClick={closeSearch}
                          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold text-[#1c1a17] dark:text-[#ece8e1] hover:bg-[#1c1a17] hover:text-[#f7f5f0] dark:hover:bg-[#ece8e1] dark:hover:text-[#12110f] transition-colors ${WELL}`}
                        >
                          All shirts for "{searchQuery.trim()}"
                          <HiOutlineArrowRight className="size-3.5" aria-hidden="true" />
                        </Link>
                        <Link
                          to="/trousers"
                          state={{ rackState: { text: searchQuery.trim() } }}
                          onClick={closeSearch}
                          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold text-[#1c1a17] dark:text-[#ece8e1] hover:bg-[#1c1a17] hover:text-[#f7f5f0] dark:hover:bg-[#ece8e1] dark:hover:text-[#12110f] transition-colors ${WELL}`}
                        >
                          All trousers for "{searchQuery.trim()}"
                          <HiOutlineArrowRight className="size-3.5" aria-hidden="true" />
                        </Link>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
