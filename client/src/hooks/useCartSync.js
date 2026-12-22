import { useEffect, useRef } from "react";
import { useSelector, useDispatch } from "react-redux";
import { fetchCart, syncCartToDB } from "../redux/cartSlice";
import { isOffline } from "../utils/network";

// What the server stores for a cart: product, size and quantity per line.
// Price/stock/name refreshes from the server must not trigger another save.
const cartSignature = (items) =>
    items.map((i) => `${i._id}:${i.size || ""}:${i.quantity}`).sort().join(",");

// Hook: fetch cart on login, save it to the DB when its contents change, and recover on reconnect
export default function useCartSync() {
    const dispatch = useDispatch();
    const user = useSelector((s) => s.auth.user);
    const items = useSelector((s) => s.cart.items);
    const synced = useSelector((s) => s.cart.synced);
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
        if (user && user.id !== prevUser.current) {
            lastSaved.current = null;
            if (!isOffline()) dispatch(fetchCart());
        }
        prevUser.current = user?.id || null;
    }, [user, dispatch]);

    // Debounced save, only when product/size/quantity actually changed
    useEffect(() => {
        if (!user || !synced) return;
        // The cart just loaded from the server is already saved
        if (lastSaved.current === null) {
            lastSaved.current = signature;
            return;
        }
        if (signature === lastSaved.current || isOffline()) return;

        if (syncTimeout.current) clearTimeout(syncTimeout.current);
        syncTimeout.current = setTimeout(() => {
            if (isOffline()) return;
            const targetSignature = signature;
            dispatch(syncCartToDB())
                .unwrap()
                .then(() => { lastSaved.current = targetSignature; })
                .catch(() => { /* keep previous lastSaved so next change or reconnect retries */ });
        }, 500);

        return () => { if (syncTimeout.current) clearTimeout(syncTimeout.current); };
    }, [signature, user, synced, dispatch]);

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
                    .then(() => { lastSaved.current = targetSignature; })
                    .catch(() => {});
            }
        };
        window.addEventListener("online", onOnline);
        return () => window.removeEventListener("online", onOnline);
    }, [user, synced, dispatch]);
}
