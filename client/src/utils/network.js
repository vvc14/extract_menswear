import { useEffect, useState } from "react";

export function isOffline() {
    return typeof navigator !== "undefined" && navigator.onLine === false;
}

export function isLowBandwidth() {
    if (typeof navigator === "undefined") return false;
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) return false;
    if (conn.saveData) return true;
    return conn.effectiveType === "slow-2g" || conn.effectiveType === "2g";
}

export function useNetworkStatus() {
    const [online, setOnline] = useState(() => !isOffline());
    const [lowBandwidth, setLowBandwidth] = useState(() => isLowBandwidth());

    useEffect(() => {
        const onOnline = () => setOnline(true);
        const onOffline = () => setOnline(false);
        const onConnChange = () => setLowBandwidth(isLowBandwidth());

        window.addEventListener("online", onOnline);
        window.addEventListener("offline", onOffline);
        const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        conn?.addEventListener?.("change", onConnChange);

        return () => {
            window.removeEventListener("online", onOnline);
            window.removeEventListener("offline", onOffline);
            conn?.removeEventListener?.("change", onConnChange);
        };
    }, []);

    return { online, lowBandwidth };
}
