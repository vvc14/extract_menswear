import { useEffect, useRef } from "react";
import { useSelector, useDispatch } from "react-redux";
import { fetchWishlist, syncWishlistToDB, wishlistSignature } from "../redux/wishlistSlice";
import { isOffline } from "../utils/network";

// Hook: fetch wishlist on login, save it to the DB when its contents change, and recover on reconnect
export default function useWishlistSync() {
    const dispatch = useDispatch();
    const user = useSelector((s) => s.auth.user);
    const items = useSelector((s) => s.wishlist.items);
    const synced = useSelector((s) => s.wishlist.synced);
    const serverSignature = useSelector((s) => s.wishlist.serverSignature);
    const prevUser = useRef(null);
    const syncTimeout = useRef(null);
    const lastSaved = useRef(null);
    const latestSignatureRef = useRef("");

    const signature = wishlistSignature(items);
    useEffect(() => {
        latestSignatureRef.current = signature;
    }, [signature]);

    // Fetch wishlist from DB when user logs in
    useEffect(() => {
        const userId = user?.id || user?._id || null;
        if (!userId) {
            lastSaved.current = null;
        } else if (userId !== prevUser.current) {
            lastSaved.current = null;
            if (!isOffline()) dispatch(fetchWishlist());
        }
        prevUser.current = userId;
    }, [user, dispatch]);

    // Debounced save, only when the set of products actually differs from what the server holds
    useEffect(() => {
        if (!user || !synced) return;
        if (lastSaved.current === null) {
            lastSaved.current = serverSignature ?? signature;
        }
        if (signature === lastSaved.current || isOffline()) return;

        if (syncTimeout.current) clearTimeout(syncTimeout.current);
        syncTimeout.current = setTimeout(() => {
            if (isOffline()) return;
            const targetSignature = signature;
            dispatch(syncWishlistToDB())
                .unwrap()
                .then((res) => { if (res) lastSaved.current = res.syncedSignature ?? targetSignature; })
                .catch(() => { /* keep previous lastSaved so next change or reconnect retries */ });
        }, 500);

        return () => { if (syncTimeout.current) clearTimeout(syncTimeout.current); };
    }, [signature, serverSignature, user, synced, dispatch]);

    // Recover failed initial fetches and flush offline wishlist toggles when back online
    useEffect(() => {
        if (!user) return;
        const onOnline = () => {
            if (!synced) {
                dispatch(fetchWishlist());
            } else if (lastSaved.current !== null && latestSignatureRef.current !== lastSaved.current) {
                const targetSignature = latestSignatureRef.current;
                dispatch(syncWishlistToDB())
                    .unwrap()
                    .then((res) => { if (res) lastSaved.current = res.syncedSignature ?? targetSignature; })
                    .catch(() => {});
            }
        };
        window.addEventListener("online", onOnline);
        return () => window.removeEventListener("online", onOnline);
    }, [user, synced, dispatch]);
}
