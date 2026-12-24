import { Outlet } from "react-router-dom";
import Navbar from "./Navbar";
import OfflineBanner from "./OfflineBanner";
import Footer from "./Footer";
import BackToTop from "./BackToTop";
import OfferPopup from "./OfferPopup";

export default function Layout() {
    return (
        <div className="min-h-dvh flex flex-col max-lg:pb-[var(--buy-bar,0px)] bg-white dark:bg-night transition-colors duration-300">
            <Navbar />
            <OfflineBanner />
            {/* pages render their own <main id="main-content"> landmark */}
            {/* Always at least a screen tall below the header, so the footer never shows on a short page (an empty bag) */}
            <div className="flex-1 min-h-[calc(100dvh-57px)] sm:min-h-[calc(100dvh-65px)] lg:min-h-[calc(100dvh-73px)] [&>main]:min-h-[inherit]">
                <Outlet />
            </div>
            <Footer />
            <BackToTop />
            <OfferPopup />
        </div>
    );
}
