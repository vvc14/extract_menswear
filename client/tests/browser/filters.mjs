// Rack filters, colour swatches, the loading bar and the mobile filter panel.
// Expected numbers come from the live API, so the checks hold for any catalogue.
import { base, launch, settled, until } from "./browser.mjs";

const browser = await launch();
let fail = 0, pass = 0;
const check = (name, ok, info = "") => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${info ? `  (${info})` : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = (q) => fetch(`${base}/api/products?${q}`).then((r) => r.json());
const shownTotal = (page) => page.$eval('[aria-live="polite"] span', (e) => Number(e.textContent));
const chipsOf = (page) => page.$$eval('button[aria-label^="Remove filter"]', (b) => b.map((x) => x.textContent.trim()));
const click = (page, selector, text) => page.evaluate((q, t) => { const b = [...document.querySelectorAll(q)].find((x) => x.textContent.trim().startsWith(t)); b?.click(); return !!b; }, selector, text);
const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"];
const rank = (s) => (SIZE_ORDER.includes(s) ? SIZE_ORDER.indexOf(s) : 100 + (parseFloat(s) || 0));

try {
    const p = await browser.newPage();
    await p.setViewport({ width: 1440, height: 900 });

    // 1. options come from stock, sizes in wearing order
    await p.goto(`${base}/shirts`, { waitUntil: "networkidle0" });
    await until(() => p.$('aside button[aria-label^="Size "]'));
    const sizes = await p.$$eval('aside button[aria-label^="Size "]', (b) => b.map((x) => x.textContent.trim()));
    check("size options come from stock, in wearing order", sizes.length > 0 && sizes.every((s, i) => !i || rank(sizes[i - 1]) <= rank(s)), sizes.join(","));
    const total0 = await shownTotal(p);
    check("rack total matches the API", total0 === (await api("category=shirt&page=1")).total, String(total0));

    // 2. size + dynamic price slab: URL stays clean (hidden history state), total and chips agree with the API
    const size = sizes[sizes.length - 1];
    await p.click(`aside button[aria-label^="Size ${size},"]`);
    await settled(p);
    check("size filter keeps URL clean without query params", p.url().endsWith("/shirts") && !p.url().includes("?"), p.url());
    await until(async () => (await chipsOf(p)).includes(`Size ${size}`));
    const clickedSlab =await p.evaluate(() => {
        const btn = [...document.querySelectorAll("aside button[data-price-slab]:not([disabled])")][0];
        if (!btn) return null;
        const id = btn.getAttribute("data-price-slab");
        btn.click();
        return id;
    });
    await settled(p);
    const [loStr, hiStr] = (clickedSlab || "").split("-");
    const priceQ = `${loStr && Number(loStr) > 0 ? `&minPrice=${loStr}` : ""}${hiStr ? `&maxPrice=${Number(hiStr) + 0.99}` : ""}`;
    const expected = (await api(`category=shirt&size=${size}${priceQ}&page=1`)).total;
    check("filtered total matches the API", Boolean(clickedSlab) && await until(async () => (await shownTotal(p)) === expected), `slab ${clickedSlab}, expected ${expected}`);
    const listed = await until(async () => { const c = await chipsOf(p); return c.includes(`Size ${size}`) && c.some((x) => /₹/.test(x)); });
    check("chips list active filters", listed, (await chipsOf(p)).join(", "));

    // 3. back undoes the last filter while keeping the URL clean
    await p.goBack();
    await settled(p);
    const undone = await until(async () => { const c = await chipsOf(p); return c.includes(`Size ${size}`) && !c.some((x) => /₹/.test(x)) && p.url().endsWith("/shirts"); });
    check("back undoes the price filter", undone, `${(await chipsOf(p)).join(", ")} | ${p.url()}`);

    // 4. rack search: a word from a real product name (URL remains clean)
    // The rack remembers its filters across a reload, so drop the size picked above first
    await p.evaluate(() => history.replaceState(null, ""));
    await p.goto(`${base}/shirts`, { waitUntil: "networkidle0" });
    const word = (await api("category=shirt&limit=1"))[0].name.split(/\s+/)[0].toLowerCase();
    await p.type('input[type="search"]', word);
    await settled(p);
    const searched = (await api(`category=shirt&search=${encodeURIComponent(word)}&page=1`)).total;
    check("search narrows the rack without exposing query params", await until(async () => (await shownTotal(p)) === searched) && p.url().endsWith("/shirts") && !p.url().includes("?"), `"${word}": ${searched}`);

    // each key lands just as the 350ms search delay ends
    await p.evaluate(() => history.replaceState(null, ""));
    await p.goto(`${base}/shirts`, { waitUntil: "networkidle0" });
    await p.type('input[type="search"]', word, { delay: 350 });
    await settled(p);
    const typed = await p.$eval('input[type="search"]', (e) => e.value);
    check("slow typing in rack search keeps every letter", typed === word, typed);

    // 5. an incoming preset link restores toggles and sort, then scrubs query params from the URL
    await p.goto(`${base}/shirts?sale=1&sort=discount`, { waitUntil: "networkidle0" });
    await until(async () => p.url().endsWith("/shirts") && await p.$eval('input[role="switch"]', (e) => e.checked));
    const saleChecked = await p.$eval('input[role="switch"]', (e) => e.checked);
    const sortVal = await p.$eval("main select", (e) => e.value);
    check("incoming preset link restores On sale + sort and scrubs URL", saleChecked && sortVal === "discount" && p.url().endsWith("/shirts"), `${saleChecked} ${sortVal} ${p.url()}`);

    // 6. no results: empty rack with Clear filters
    await p.goto(`${base}/shirts?q=zzzznotathing`, { waitUntil: "networkidle0" });
    check("no results shows the empty rack", await until(() => p.evaluate(() => document.body.innerText.toLowerCase().includes("empty hangers"))));
    await until(() => click(p, "button", "Clear filters"));
    await settled(p);
    check("Clear filters resets the rack and keeps URL clean", await until(async () => (await shownTotal(p)) === total0) && p.url().endsWith("/shirts"), p.url());
    await p.close();

    // 7. colour swatches: the facet answer gets sample colours in this tab only, no data is changed
    const c = await browser.newPage();
    await c.setViewport({ width: 1440, height: 900 });
    await c.setRequestInterception(true);
    c.on("request", async (r) => {
        if (!r.url().includes("/api/products/facets")) return r.continue();
        const real = await fetch(r.url()).then((x) => x.json());
        real.color = [{ value: "Navy", count: 4 }, { value: "White", count: 2 }, { value: "Mauve Haze", count: 1 }];
        r.respond({ status: 200, contentType: "application/json", body: JSON.stringify(real) });
    });
    await c.goto(`${base}/shirts`, { waitUntil: "networkidle0" });
    await until(() => c.evaluate(() => [...document.querySelectorAll("aside button")].some((b) => b.textContent.includes("Navy"))));
    const colourBtns = await c.$$eval("aside button", (b) => b.filter((x) => /Navy|White|Mauve/.test(x.textContent)).length);
    check("colour section lists swatches with counts", colourBtns === 3, String(colourBtns));
    await c.evaluate(() => [...document.querySelectorAll("aside button")].find((b) => b.textContent.includes("Navy")).click());
    await settled(c);
    const navy = await until(async () => (await chipsOf(c)).includes("Navy"));
    check("colour filter applies without exposing URL params", navy && c.url().endsWith("/shirts"), `${(await chipsOf(c)).join(", ")} | ${c.url()}`);
    await c.close();

    // 8. loading bar on a slow request, gone when done
    const s = await browser.newPage();
    await s.setViewport({ width: 390, height: 844 });
    await s.setRequestInterception(true);
    s.on("request", async (r) => {
        if (r.url().includes("/api/products?")) await sleep(1500);
        r.continue();
    });
    await s.goto(`${base}/trousers`, { waitUntil: "domcontentloaded" });
    check("loading bar shows while waiting on the server", await until(() => s.$(".loading-bar")));
    await settled(s);
    check("loading bar hides when done", await until(async () => !(await s.$(".loading-bar"))));

    // 9. mobile filter panel
    await until(() => click(s, "button", "Filters"));
    let showBtn;
    await until(async () => (showBtn = await s.evaluate(() => [...document.querySelectorAll("button")].map((b) => b.textContent.trim()).find((t) => /^Show \d+/.test(t)))));
    check("mobile filter panel offers Show N", !!showBtn, showBtn);
    check("no sideways scroll at 390px", (await s.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
} catch (err) {
    fail++;
    console.log(`ERROR  ${err.message}`);
}

await browser.close();
console.log(`\nfilters: ${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
