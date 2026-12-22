import { useState, useEffect } from "react";
import { HiOutlineChevronUp } from "react-icons/hi";
import { motion, AnimatePresence } from "framer-motion";

// Ref-counted suppression so open inline forms (e.g. New Address) are never covered by this floating button
let hideCount = 0;
const hideListeners = new Set();

export function suppressBackToTop() {
    hideCount += 1;
    hideListeners.forEach((fn) => fn(hideCount > 0));
    let released = false;
    return () => {
        if (released) return;
        released = true;
        hideCount = Math.max(0, hideCount - 1);
        hideListeners.forEach((fn) => fn(hideCount > 0));
    };
}

const isFormField = (el) => Boolean(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

export default function BackToTop() {
    const [visible, setVisible] = useState(() => (typeof window !== "undefined" ? window.scrollY > 300 : false));
    const [suppressed, setSuppressed] = useState(() => hideCount > 0);
    const [editingField, setEditingField] = useState(false);

    useEffect(() => {
        hideListeners.add(setSuppressed);
        setSuppressed(hideCount > 0);
        return () => { hideListeners.delete(setSuppressed); };
    }, []);

    useEffect(() => {
        const toggleVisibility = () => {
            setVisible(window.scrollY > 300);
        };
        const onFocusIn = (e) => {
            if (isFormField(e.target)) setEditingField(true);
        };
        const onFocusOut = () => {
            window.requestAnimationFrame(() => {
                setEditingField(isFormField(document.activeElement));
            });
        };
        window.addEventListener("scroll", toggleVisibility, { passive: true });
        document.addEventListener("focusin", onFocusIn);
        document.addEventListener("focusout", onFocusOut);
        return () => {
            window.removeEventListener("scroll", toggleVisibility);
            document.removeEventListener("focusin", onFocusIn);
            document.removeEventListener("focusout", onFocusOut);
        };
    }, []);

    const scrollToTop = () => {
        const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({
            top: 0,
            behavior: reduced ? "instant" : "smooth",
        });
    };

    const show = visible && !suppressed && !editingField;

    return (
        <AnimatePresence>
            {show && (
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
