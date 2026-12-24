import { useEffect, useRef } from "react";
import { useSelector, useDispatch } from "react-redux";
import { fetchCart, syncCartToDB, cartSignature } from "../redux/cartSlice";
import { isOffline } from "../utils/network";

// Hook: fetch cart on login, save it to the DB when its contents change, and recover on reconnect
export default function useCartSync() {
    const dispatch = useDispatch();
    const user = useSelector((s) => s.auth.user);
    const items = useSelector((s) => s.cart.items);
    const synced = useSelector((s) => s.cart.synced);
    const serverSignature = useSelector((s) => s.cart.serverSignature);
    const prevUser = useRef(null);
    const syncTimeout = useRef(null);
    const lastSaved = useRef(null);
    const latestSignatureRef = useRef("");

    const signature = cartSignature(items);
    useEffect(() => {
        latestSignatureRef.current = signature;
    }, [signature]);

    // Fetch cart from DB when user logs in
    useEffect(() => {
        const userId = user?.id || user?._id || null;
        if (!userId) {
            lastSaved.current = null;
        } else if (userId !== prevUser.current) {
            lastSaved.current = null;
            if (!isOffline()) dispatch(fetchCart());
        }
        prevUser.current = userId;
    }, [user, dispatch]);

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

    // Recover failed initial fetches and flush offline cart edits as soon as the connection returns
    useEffect(() => {
        if (!user) return;
        const onOnline = () => {
            if (!synced) {
                dispatch(fetchCart());
            } else if (lastSaved.current !== null && latestSignatureRef.current !== lastSaved.current) {
                const targetSignature = latestSignatureRef.current;
                dispatch(syncCartToDB())
                    .unwrap()
                    .then((res) => { if (res) lastSaved.current = targetSignature; })
                    .catch(() => {});
            }
        };
        window.addEventListener("online", onOnline);
        return () => window.removeEventListener("online", onOnline);
    }, [user, synced, dispatch]);
}
