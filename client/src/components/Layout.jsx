import { Outlet } from "react-router-dom";
import Navbar from "./Navbar";
import OfflineBanner from "./OfflineBanner";
import Footer from "./Footer";
import BackToTop from "./BackToTop";
import OfferPopup from "./OfferPopup";

export default function Layout() {
    return (
        <div className="min-h-dvh flex flex-col bg-white dark:bg-night transition-colors duration-300">
            <Navbar />
            <OfflineBanner />
            {/* pages render their own <main id="main-content"> landmark */}
            <div className="flex-1">
                <Outlet />
            </div>
            <Footer />
            <BackToTop />
            <OfferPopup />
        </div>
    );
}
