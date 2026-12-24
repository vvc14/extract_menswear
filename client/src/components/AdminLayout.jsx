import { useState, useEffect, useRef, useCallback } from "react";
import { Link, Outlet, useNavigate, useLocation } from "react-router-dom";
import { useSelector, useDispatch } from "react-redux";
import { logout } from "../redux/authSlice";
import { resetCart } from "../redux/cartSlice";
import { resetWishlist } from "../redux/wishlistSlice";
import { ADMIN_PATH } from "../config/adminPath";
import useDialog from "../hooks/useDialog";
import usePageTitle from "../hooks/usePageTitle";
import { lockBodyScroll } from "../utils/scrollLock";
import {
    HiOutlineViewGrid, HiOutlineCollection, HiOutlineUsers,
    HiOutlineLogout, HiOutlineExternalLink, HiOutlineMenu, HiOutlineX,
    HiOutlineClipboardList, HiOutlineAdjustments, HiOutlineTag, HiOutlineSpeakerphone, HiOutlineMail
} from "react-icons/hi";
import Logo from "./brand/Logo";

// Grouped by the job: running the shop day to day, then customers, then setup.
const NAV_GROUPS = [
    {
        label: "Shop",
        items: [
            { to: `/${ADMIN_PATH}/dashboard`, label: "Dashboard", icon: HiOutlineViewGrid },
            { to: `/${ADMIN_PATH}/orders`, label: "Orders", icon: HiOutlineClipboardList },
            { to: `/${ADMIN_PATH}/products`, label: "Products", icon: HiOutlineCollection },
        ],
    },
    {
        label: "Customers",
        items: [
            { to: `/${ADMIN_PATH}/users`, label: "Users", icon: HiOutlineUsers },
            { to: `/${ADMIN_PATH}/messages`, label: "Messages", icon: HiOutlineMail },
            { to: `/${ADMIN_PATH}/coupons`, label: "Coupons", icon: HiOutlineTag },
            { to: `/${ADMIN_PATH}/popups`, label: "Pop-ups", icon: HiOutlineSpeakerphone },
        ],
    },
    {
        label: "Setup",
        items: [{ to: `/${ADMIN_PATH}/settings`, label: "Settings", icon: HiOutlineAdjustments }],
    },
];
const ALL_NAV = NAV_GROUPS.flatMap((g) => g.items);

export default function AdminLayout() {
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [isDesktop, setIsDesktop] = useState(() =>
        typeof window !== "undefined" ? window.matchMedia("(min-width: 1024px)").matches : true
    );
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const toggleRef = useRef(null);
    const user = useSelector((s) => s.auth.user);
    const displayName = user?.name || "Admin";

    const closeSidebar = useCallback(() => {
        setSidebarOpen(false);
        toggleRef.current?.focus();
    }, []);
    const mobileDrawerActive = sidebarOpen && !isDesktop;
    const sidebarRef = useDialog(mobileDrawerActive, closeSidebar);

    useEffect(() => {
        if (typeof window === "undefined") return;
        const mq = window.matchMedia("(min-width: 1024px)");
        const onChange = (e) => setIsDesktop(e.matches);
        setIsDesktop(mq.matches);
        mq.addEventListener("change", onChange);
        return () => mq.removeEventListener("change", onChange);
    }, []);

    useEffect(() => {
        if (!mobileDrawerActive) return;
        return lockBodyScroll();
    }, [mobileDrawerActive]);

    const handleLogout = () => {
        dispatch(logout());
        dispatch(resetCart());
        dispatch(resetWishlist());
        navigate("/login");
    };
    const pageTitle = ALL_NAV.find((n) => pathname.startsWith(n.to))?.label || "Admin";
    usePageTitle(`Admin · ${pageTitle}`, { noindex: true });

    // Admin screens are light-only (dense tables and forms); lift the dark theme while here and put it back on exit
    useEffect(() => {
        const root = document.documentElement;
        const wasDark = root.classList.contains("dark");
        root.classList.remove("dark");
        return () => { if (wasDark) root.classList.add("dark"); };
    }, []);

    useEffect(() => { setSidebarOpen(false); }, [pathname]);

    return (
        <div className="min-h-dvh bg-slate-50 text-slate-900">
            {sidebarOpen && (
                <div className="fixed inset-0 bg-ink/60 z-[55] lg:hidden" onClick={closeSidebar} aria-hidden="true" />
            )}

            {/* Sidebar: always visible on desktop, a dialog sheet on phones */}
            <aside
                ref={sidebarRef}
                id="admin-sidebar"
                role={mobileDrawerActive ? "dialog" : undefined}
                aria-modal={mobileDrawerActive ? "true" : undefined}
                aria-label="Admin navigation sidebar"
                inert={!isDesktop && !sidebarOpen}
                className={`board fixed top-0 bottom-0 left-0 z-[60] h-dvh max-h-dvh w-[min(280px,85vw)] lg:w-[240px] flex flex-col border-r border-line overflow-y-auto overscroll-contain transition-transform duration-200 lg:translate-x-0 lg:visible ${sidebarOpen ? "translate-x-0 visible" : "-translate-x-full invisible"}`}
            >
                <div className="min-h-[72px] pt-[env(safe-area-inset-top)] flex items-center justify-between gap-2 px-4 py-2 border-b border-line shrink-0">
                    <Link to={`/${ADMIN_PATH}/dashboard`} aria-label="Admin dashboard" className="min-w-0 overflow-hidden">
                        <Logo size="sm" />
                    </Link>
                    <button
                        type="button"
                        onClick={() => setSidebarOpen(false)}
                        className="lg:hidden shrink-0 w-11 h-11 flex items-center justify-center text-white hover:bg-white/10"
                        aria-label="Close menu"
                    >
                        <HiOutlineX className="w-6 h-6" aria-hidden="true" />
                    </button>
                </div>

                <nav className="flex-1 px-3 py-4" aria-label="Admin navigation">
                    {NAV_GROUPS.map((group) => (
                        <div key={group.label} className="mb-5">
                            <p className="px-3 mb-1.5 text-[14px] font-medium uppercase text-white/80">{group.label}</p>
                            <ul>
                                {group.items.map(({ to, label, icon: Icon }) => {
                                    const active = pathname.startsWith(to);
                                    return (
                                        <li key={to}>
                                            <Link
                                                to={to}
                                                aria-current={active ? "page" : undefined}
                                                className={`flex items-center gap-3 min-h-[44px] px-3 text-[15px] font-medium border transition-colors ${active
                                                    ? "bg-sign text-ink border-line "
                                                    : "text-white border-transparent hover:bg-white/10"
                                                    }`}
                                            >
                                                <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                                                {label}
                                            </Link>
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    ))}
                </nav>

                <div className="border-t border-line px-3 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                    {user && (
                        <div className="flex items-center gap-3 px-3 mb-2">
                            <span className="w-9 h-9 flex items-center justify-center bg-[#ffffff] text-primary border border-line font-medium" aria-hidden="true">
                                {displayName.charAt(0).toUpperCase()}
                            </span>
                            <div className="min-w-0">
                                <p className="text-[15px] font-bold text-white truncate">{displayName}</p>
                                <p className="text-[14px] font-semibold text-white/70">Administrator</p>
                            </div>
                        </div>
                    )}
                    <Link to="/" className="flex items-center gap-3 min-h-[44px] px-3 text-[14px] font-bold text-white/85 hover:text-sign">
                        <HiOutlineExternalLink className="w-5 h-5" aria-hidden="true" /> View storefront
                    </Link>
                    <button type="button" onClick={handleLogout} className="flex items-center gap-3 w-full min-h-[44px] px-3 text-[14px] font-bold text-white/85 hover:text-sign text-left">
                        <HiOutlineLogout className="w-5 h-5" aria-hidden="true" /> Sign out
                    </button>
                </div>
            </aside>

            <div className="flex flex-col min-h-dvh lg:pl-[240px]">
                <header className="sticky top-0 z-30 min-h-[64px] sm:min-h-[72px] pt-[env(safe-area-inset-top)] flex items-center gap-3 px-4 sm:px-6 bg-white border-b border-line">
                    <button
                        ref={toggleRef}
                        type="button"
                        onClick={() => setSidebarOpen(true)}
                        className="lg:hidden shrink-0 w-11 h-11 flex items-center justify-center border border-line text-ink hover:bg-sign"
                        aria-label="Open admin menu"
                        aria-expanded={sidebarOpen}
                        aria-controls="admin-sidebar"
                    >
                        <HiOutlineMenu className="w-6 h-6" aria-hidden="true" />
                    </button>
                    <h1 className="display text-[24px] sm:text-[32px] text-ink truncate">{pageTitle}</h1>
                </header>

                <main id="main-content" className="flex-1 p-4 sm:p-6 lg:p-10 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                    <Outlet />
                </main>
            </div>
        </div>
    );
}
