import { test } from "node:test";
import assert from "node:assert/strict";
import { applyLocalEdits } from "../src/utils/mergeCart.js";

const line = (productId, quantity, size = "M") => ({ productId, size, quantity });

test("edits made while the merge was in flight keep the saved items", () => {
    const saved = [line("saved", 2), line("guest", 1), line("gone", 1)];
    const before = [line("guest", 1), line("gone", 1)];
    const after = [line("guest", 3), line("new", 1)];
    assert.deepEqual(applyLocalEdits(saved, before, after), [line("saved", 2), line("guest", 3), line("new", 1)]);
});

test("no edits leaves the saved cart alone", () => {
    const saved = [line("saved", 2)];
    assert.deepEqual(applyLocalEdits(saved, [line("g", 1)], [line("g", 1)]), saved);
});
