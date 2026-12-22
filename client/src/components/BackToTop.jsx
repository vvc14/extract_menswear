import { useState, useEffect } from "react";
import { HiOutlineChevronUp } from "react-icons/hi";
import { motion, AnimatePresence } from "framer-motion";

export default function BackToTop() {
    const [visible, setVisible] = useState(() => (typeof window !== "undefined" ? window.scrollY > 300 : false));

    useEffect(() => {
        const toggleVisibility = () => {
            setVisible(window.scrollY > 300);
        };
        window.addEventListener("scroll", toggleVisibility, { passive: true });
        return () => window.removeEventListener("scroll", toggleVisibility);
    }, []);

    const scrollToTop = () => {
        const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({
            top: 0,
            behavior: reduced ? "instant" : "smooth",
        });
    };

    return (
        <AnimatePresence>
            {visible && (
                <motion.button
                    type="button"
                    initial={{ opacity: 0, scale: 0.8, y: 16 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.8, y: 16 }}
                    onClick={scrollToTop}
                    className="fixed bottom-[max(1.5rem,calc(env(safe-area-inset-bottom)+0.75rem))] right-[max(1.25rem,env(safe-area-inset-right))] z-40 w-12 h-12 rounded-full bg-slate-900 dark:bg-slate-800 text-white dark:text-gold border border-line flex items-center justify-center shadow-2xl hover:bg-primary dark:hover:bg-slate-700 active:scale-95 transition-all cursor-pointer"
                    aria-label="Back to top"
                >
                    <HiOutlineChevronUp className="w-5 h-5" />
                </motion.button>
            )}
        </AnimatePresence>
    );
}
