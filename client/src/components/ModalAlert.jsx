import { useEffect } from "react";
import { useSelector, useDispatch } from "react-redux";
import { hideAlert } from "../redux/alertSlice";
import { motion, AnimatePresence } from "framer-motion";
import { HiOutlineX, HiOutlineExclamation } from "react-icons/hi";

export default function ModalAlert() {
    const dispatch = useDispatch();
    const { isOpen, title, message } = useSelector((s) => s.alert);

    useEffect(() => {
        if (!isOpen) return;
        const timer = setTimeout(() => {
            dispatch(hideAlert());
        }, 8000); // 8s: long enough for slower readers to finish the message
        const onKey = (e) => {
            if (e.key === "Escape") dispatch(hideAlert());
        };
        window.addEventListener("keydown", onKey);
        return () => {
            clearTimeout(timer);
            window.removeEventListener("keydown", onKey);
        };
    }, [isOpen, title, message, dispatch]);

    const handleClose = () => {
        dispatch(hideAlert());
    };

    return (
        <AnimatePresence>
            {isOpen && (
                <div
                    role="alert"
                    aria-live="assertive"
                    aria-atomic="true"
                    className="fixed bottom-[max(1.5rem,calc(env(safe-area-inset-bottom)+0.75rem))] left-1/2 -translate-x-1/2 max-lg:mb-[var(--buy-bar,0px)] z-[9999] w-full max-w-[380px] px-4 pointer-events-none"
                >
                    <motion.div
                        initial={{ opacity: 0, y: 50, scale: 0.9 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 20, scale: 0.95 }}
                        transition={{ type: "spring", stiffness: 300, damping: 25 }}
                        className="pointer-events-auto relative w-full bg-slate-900 dark:bg-slate-800 text-white rounded-[14px] border border-line shadow-2xl p-4.5 flex gap-3.5 items-start overflow-hidden"
                    >
                        <div className="flex-shrink-0 w-10 h-10 rounded-[10px] bg-white/10 flex items-center justify-center border border-white/25">
                            <HiOutlineExclamation className="w-5.5 h-5.5 text-white" />
                        </div>

                        {/* Content */}
                        <div className="flex-1 min-w-0 pr-4">
                            <h4 className="text-[14px] font-medium uppercase tracking-wider text-white">
                                {title}
                            </h4>
                            <p className="text-[15px] text-slate-200 leading-snug mt-1 font-medium">
                                {message}
                            </p>
                        </div>

                        {/* Close button */}
                        <button
                            type="button"
                            onClick={handleClose}
                            className="flex-shrink-0 -m-2 w-11 h-11 flex items-center justify-center text-slate-300 hover:text-white transition-colors rounded-[10px] hover:bg-slate-800 dark:hover:bg-slate-700 cursor-pointer self-start"
                            aria-label="Close notification"
                        >
                            <HiOutlineX className="w-5 h-5" />
                        </button>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    );
}
