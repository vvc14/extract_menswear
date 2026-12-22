// Small, bounded in-process TTL cache for read-heavy public storefront endpoints
// (storefront settings, newArrivalsDays, product facets). Safe for single-instance Node;
// invalidated immediately on admin writes.
const store = new Map();
const MAX_ENTRIES = 250;

export function cacheGet(key) {
    const entry = store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
        store.delete(key);
        return undefined;
    }
    return entry.value;
}

export function cacheSet(key, value, ttlMs = 30_000) {
    if (store.size >= MAX_ENTRIES && !store.has(key)) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) store.delete(oldestKey);
    }
    store.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function cacheDel(key) {
    store.delete(key);
}

export function cacheClearPrefix(prefix) {
    for (const key of store.keys()) {
        if (key.startsWith(prefix)) store.delete(key);
    }
}
