import { useEffect, useRef, useState } from "react";
import { HiOutlineWifi, HiOutlineCheckCircle } from "react-icons/hi";
import { useNetworkStatus } from "../utils/network";

export default function OfflineBanner() {
    const { online } = useNetworkStatus();
    const [reconnected, setReconnected] = useState(false);
    const wasOfflineRef = useRef(!online);
    const timerRef = useRef(null);

    useEffect(() => {
        if (!online) {
            wasOfflineRef.current = true;
            setReconnected(false);
            if (timerRef.current) clearTimeout(timerRef.current);
            return;
        }
        if (wasOfflineRef.current) {
            wasOfflineRef.current = false;
            setReconnected(true);
            if (timerRef.current) clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => setReconnected(false), 3200);
        }
    }, [online]);

    useEffect(() => () => {
        if (timerRef.current) clearTimeout(timerRef.current);
    }, []);

    if (online && !reconnected) return null;

    return (
        <div
            role="status"
            aria-live="polite"
            className={`w-full border-b text-center text-[13px] font-medium px-4 py-2 ${
                online
                    ? "bg-emerald-700 text-white border-emerald-800"
                    : "bg-[#2c2a26] text-[#f2eee7] border-line"
            }`}
        >
            <div className="page-wrap flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
                {online ? (
                    <>
                        <HiOutlineCheckCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Back online — live stock and checkout are ready.</span>
                    </>
                ) : (
                    <>
                        <HiOutlineWifi className="w-4 h-4 shrink-0 opacity-80" aria-hidden="true" />
                        <span>You&apos;re offline — browsing cached pages. Checkout and account updates need a connection.</span>
                    </>
                )}
            </div>
        </div>
    );
}
