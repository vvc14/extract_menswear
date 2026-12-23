// Replay what the shopper changed (before → after) on top of the cart the server saved.
// Lines are { productId, size, quantity }.
export const applyLocalEdits = (saved, before, after) => {
    const key = (l) => `${l.productId}::${l.size}`;
    const index = (lines) => new Map(lines.map((l) => [key(l), l]));
    const was = index(before);
    const now = index(after);
    const result = index(saved);

    for (const k of new Set([...was.keys(), ...now.keys()])) {
        const from = was.get(k)?.quantity || 0;
        const to = now.get(k)?.quantity || 0;
        if (from === to) continue;
        if (!to) result.delete(k);
        else result.set(k, { ...now.get(k), quantity: Math.max(1, (result.get(k)?.quantity || 0) + to - from) });
    }
    return [...result.values()];
};
