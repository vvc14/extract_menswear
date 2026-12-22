import { useEffect, useRef } from "react";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, video[controls], [tabindex]:not([tabindex="-1"])';

// Modal dialog keyboard behaviour: focus moves in on open, Tab stays inside,
// Escape closes, and focus goes back to whatever opened it. Attach the returned ref to the dialog box.
export default function useDialog(open, onClose) {
    const ref = useRef(null);
    const onCloseRef = useRef(onClose);
    useEffect(() => { onCloseRef.current = onClose; });

    useEffect(() => {
        if (!open) return;
        const opener = document.activeElement;
        const box = ref.current;
        const items = () => [...(box?.querySelectorAll(FOCUSABLE) ?? [])].filter((el) => el.offsetParent !== null);
        if (box && !box.contains(document.activeElement)) (items()[0] ?? box).focus();

        const onKey = (e) => {
            if (e.key === "Escape") { e.stopPropagation(); onCloseRef.current(); return; }
            if (e.key !== "Tab" || !box) return;
            const list = items();
            if (!list.length) { e.preventDefault(); return; }
            const first = list[0], last = list[list.length - 1];
            if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
            else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        };
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("keydown", onKey);
            if (opener?.isConnected) opener.focus();
        };
    }, [open]);

    return ref;
}
