import { useCallback, useEffect, useRef } from "react";
import { useSelector, useDispatch } from "react-redux";
import { fetchCart, syncCartToDB, cartSignature } from "../redux/cartSlice";
import { isOffline } from "../utils/network";

const RETRY_DELAYS_MS = [4000, 10000, 20000];

// Hook: fetch cart on login, save it to the DB when its contents change, and recover on reconnect or cold-start blips
export default function useCartSync() {
    const dispatch = useDispatch();
    const user = useSelector((s) => s.auth.user);
    const items = useSelector((s) => s.cart.items);
    const synced = useSelector((s) => s.cart.synced);
    const serverSignature = useSelector((s) => s.cart.serverSignature);
    const prevUser = useRef(null);
    const syncTimeout = useRef(null);
    const retryTimeout = useRef(null);
    const fetchInFlight = useRef(false);
    const lastSaved = useRef(null);
    const latestSignatureRef = useRef("");

    const signature = cartSignature(items);
    useEffect(() => {
        latestSignatureRef.current = signature;
    }, [signature]);

    const runInitialFetch = useCallback(() => {
        const attemptFetch = (attempt) => {
            if (fetchInFlight.current || isOffline()) return;
            fetchInFlight.current = true;
            if (retryTimeout.current) { clearTimeout(retryTimeout.current); retryTimeout.current = null; }
            dispatch(fetchCart())
                .unwrap()
                .catch(() => {
                    if (attempt < RETRY_DELAYS_MS.length && !isOffline()) {
                        retryTimeout.current = setTimeout(() => {
                            retryTimeout.current = null;
                            attemptFetch(attempt + 1);
                        }, RETRY_DELAYS_MS[attempt]);
                    }
                })
                .finally(() => { fetchInFlight.current = false; });
        };
        attemptFetch(0);
    }, [dispatch]);

    // Fetch cart from DB when user logs in
    useEffect(() => {
        const userId = user?.id || user?._id || null;
        if (retryTimeout.current) { clearTimeout(retryTimeout.current); retryTimeout.current = null; }
        if (!userId) {
            lastSaved.current = null;
        } else if (userId !== prevUser.current) {
            lastSaved.current = null;
            runInitialFetch();
        }
        prevUser.current = userId;
        return () => {
            if (retryTimeout.current) { clearTimeout(retryTimeout.current); retryTimeout.current = null; }
        };
    }, [user, runInitialFetch]);

    // Debounced save, only when product/size/quantity actually differs from what the server holds
    useEffect(() => {
        if (!user || !synced) return;
        // Initialize from what the server actually returned so mid-flight local edits still flush
        if (lastSaved.current === null) {
            lastSaved.current = serverSignature ?? signature;
        }
        if (signature === lastSaved.current || isOffline()) return;

        if (syncTimeout.current) clearTimeout(syncTimeout.current);
        syncTimeout.current = setTimeout(() => {
            if (isOffline()) return;
            const targetSignature = signature;
            dispatch(syncCartToDB())
                .unwrap()
                .then((res) => { if (res) lastSaved.current = targetSignature; })
                .catch(() => { /* keep previous lastSaved so next change or reconnect retries */ });
        }, 500);

        return () => { if (syncTimeout.current) clearTimeout(syncTimeout.current); };
    }, [signature, serverSignature, user, synced, dispatch]);

    // Recover failed initial fetches and flush offline cart edits on reconnect or returning to the tab
    useEffect(() => {
        if (!user) return;
        const recover = () => {
            if (isOffline()) return;
            if (document.visibilityState && document.visibilityState !== "visible") return;
            if (!synced) {
                runInitialFetch(0);
            } else if (lastSaved.current !== null && latestSignatureRef.current !== lastSaved.current) {
                const targetSignature = latestSignatureRef.current;
                dispatch(syncCartToDB())
                    .unwrap()
                    .then((res) => { if (res) lastSaved.current = targetSignature; })
                    .catch(() => {});
            }
        };
        window.addEventListener("online", recover);
        window.addEventListener("focus", recover);
        document.addEventListener("visibilitychange", recover);
        return () => {
            window.removeEventListener("online", recover);
            window.removeEventListener("focus", recover);
            document.removeEventListener("visibilitychange", recover);
        };
    }, [user, synced, dispatch, runInitialFetch]);
}
