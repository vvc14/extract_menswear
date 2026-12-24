// Click-through of the redesigned storefront. Read-only against the API: no orders, sign-ups or messages are sent.
import { base, launch, productPath, settled, until } from "./browser.mjs";

const browser = await launch();
const results = [];
const errors = [];
const ok = (name, pass, note = "") => results.push(`${pass ? "PASS" : "FAIL"}  ${name}${note ? "  (" + note + ")" : ""}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const text = (p, sel) => p.$eval(sel, (e) => e.textContent);
const count = (p, sel) => p.$$eval(sel, (l) => l.length);

async function newPage(w = 1440, h = 900) {
    const p = await browser.newPage();
    p.on("console", (m) => m.type() === "error" && !m.text().includes("GSI_LOGGER") && errors.push(m.text()));
    p.on("pageerror", (e) => errors.push("PAGEERROR " + e.message));
    await p.setViewport({ width: w, height: h });
    return p;
}

try {
    // ── Desktop home ──
    let p = await newPage();
    await p.goto(base + "/", { waitUntil: "networkidle0" });

    await p.click('button[aria-label="Pause announcements"]');
    ok("Ticker pause button stops the strip", await until(() => p.$eval('button[aria-label="Play announcements"]', (b) => b.getAttribute("aria-pressed") === "true")));

    await p.click('button[aria-label="Search products"]');
    await p.waitForSelector("#site-search");
    await p.type("#site-search", "cotton");
    await settled(p);
    await until(() => count(p, '[role="dialog"] a[href^="/product/"]'));
    const hits = await count(p, '[role="dialog"] a[href^="/product/"]');
    ok("Search overlay opens and returns products for 'cotton'", hits > 0, `${hits} results`);
    await p.keyboard.press("Escape");
    // the overlay fades out, so wait for it to leave rather than checking at a fixed moment
    const closed = await p.waitForSelector("#site-search", { hidden: true, timeout: 10_000 }).then(() => true, () => false);
    ok("Escape closes search", closed);

    const darkBefore = await p.evaluate(() => document.documentElement.classList.contains("dark"));
    await p.click("button.theme-toggle");
    const darkAfter = await p.evaluate(() => document.documentElement.classList.contains("dark"));
    ok("Theme toggle switches light/dark", darkBefore !== darkAfter);
    await p.click("button.theme-toggle");


    const telLinks = await p.$$eval('a[href^="tel:"]', (a) => a.map((x) => x.getAttribute("href")));
    ok("Phone numbers are tap-to-call links", telLinks.includes("tel:+916303087021") && telLinks.includes("tel:+917842244095"));

    // ── Shirts rack ──
    await p.goto(base + "/shirts", { waitUntil: "networkidle0" });
    await p.select("#sort-shirt", "price-low");
    await settled(p);
    let prices = [];
    const sorted = await until(async () => {
        prices = await p.$$eval("article .price-tag", (els) => els.slice(0, 4).map((e) => +e.textContent.replace(/[^0-9]/g, "")));
        return prices.length && prices.every((v, i) => !i || prices[i - 1] <= v);
    });
    ok("Sort by price low to high reorders the rack", sorted, prices.join(", "));

    const sizeBtn = await p.$('aside[aria-label="Product filters"] button[aria-label^="Size "]');
    if (sizeBtn) {
        await sizeBtn.click();
        await settled(p);
        ok("Size filter chip toggles on", await until(() => p.evaluate((b) => b.getAttribute("aria-pressed") === "true", sizeBtn)));
        await sizeBtn.click();
        await settled(p);
    }

    const firstCard = await p.$('article a[href^="/product/"]');
    await firstCard.click();
    await settled(p);
    ok("Product card opens the product page", await until(() => p.url().includes("/product/")), p.url().replace(base, ""));
    await p.waitForSelector("main button.btn-primary::-p-text(Add to bag)");

    // ── Product page: add to bag ──
    const sizes = await p.$$("main button[aria-pressed]:not([aria-label])");
    let picked = false;
    for (const s of sizes) {
        const disabled = await p.evaluate((b) => b.className.includes("line-through"), s);
        if (!disabled) { await s.click(); picked = true; break; }
    }
    await wait(300);
    const countBefore = await p.$eval('a[aria-label^="Cart,"]', (a) => +a.textContent.trim());
    await p.click('main button.btn-primary::-p-text(Add to bag)');
    await settled(p);
    await until(async () => +(await text(p, 'a[aria-label^="Cart,"]')).trim() > countBefore);
    const countAfter = +(await text(p, 'a[aria-label^="Cart,"]')).trim();
    ok("Pick a size + Add to bag increases cart count", picked && countAfter > countBefore, `${countBefore} -> ${countAfter}`);

    await p.goto(base + "/cart", { waitUntil: "networkidle0" });
    await settled(p);
    ok("Cart page shows the added item", await until(() => p.$$eval("img", (i) => i.some((x) => x.src.includes("/images/") || x.src.includes("cloudinary")))));

    // ── Contact form validation (no submit to the API) ──
    await p.goto(base + "/contact", { waitUntil: "networkidle0" });
    const valid = await p.$eval("form", (f) => f.checkValidity());
    ok("Empty contact form is blocked by required-field validation", valid === false);

    // ── 404 ──
    await p.goto(base + "/no-such-page", { waitUntil: "networkidle0" });
    ok("Unknown URL shows the 404 sign", (await p.$eval("h1", (h) => h.textContent)).includes("Shutter"));
    // the admin area must look like any missing page to a signed-out visitor
    const adminPath = process.env.VITE_ADMIN_PATH || "store-mgmt-x9k2";
    for (const path of ["/admin", `/${adminPath}`, `/${adminPath}/login`]) {
        await p.goto(base + path, { waitUntil: "networkidle0" });
        ok(`Signed out, ${path === "/admin" ? path : "the admin path" + path.slice(adminPath.length + 1)} is an ordinary 404`, (await p.$eval("h1", (h) => h.textContent)).includes("Shutter") && p.url() === base + path);
    }
    await p.goto(base + "/no-such-page", { waitUntil: "networkidle0" });
    await p.click('main a[href="/"]');
    await settled(p);
    ok("404 'Back to the shop' works", await until(() => p.url() === base + "/"));
    await p.close();

    // ── Mobile: menu ──
    p = await newPage(390, 844);
    await p.goto(base + "/", { waitUntil: "networkidle0" });
    await p.click('button[aria-controls="mobile-menu"]');
    await p.waitForSelector("#mobile-menu");
    ok("Mobile menu opens", true);
    await p.keyboard.press("Escape");
    ok("Escape closes the mobile menu", await until(async () => !(await p.$("#mobile-menu"))));
    await p.click('button[aria-controls="mobile-menu"]');
    await p.waitForSelector("#mobile-menu");
    await p.click('#mobile-menu a[href="/trousers"]');
    await settled(p);
    ok("Mobile menu link navigates", await until(() => p.url().endsWith("/trousers")));
    await p.waitForSelector('button[aria-controls="filters-trouser"]');
    await p.click('button[aria-controls="filters-trouser"]');
    ok("Mobile Filters button reveals the filter panel", await until(() => p.$eval("#filters-trouser", (d) => getComputedStyle(d).display !== "none")));

    // keyboard: first Tab reaches skip link with a visible focus
    await p.goto(base + "/", { waitUntil: "networkidle0" });
    await p.keyboard.press("Tab");
    const focused = await p.evaluate(() => document.activeElement?.className || "");
    ok("First Tab lands on the skip link", focused.includes("skip-link"));
    await p.close();

    // ── v2: shop-floor pieces ──
    p = await newPage();
    await p.goto(base + '/', { waitUntil: 'networkidle0' });
    await settled(p);
    await until(async () => (await count(p, '#new-arrivals [data-card]:not([aria-hidden]) img')) >= 3);
    const wallCards = await p.$$eval('#new-arrivals [data-card]:not([aria-hidden]) img', (i) => i.length);
    ok('Hero shows a New arrivals wall of real products', wallCards >= 3, wallCards + ' cards');
    await p.focus('#new-arrivals [role=region]');
    await p.keyboard.press('Enter');
    await settled(p);
    ok('New arrivals wall opens a product from the keyboard', await until(() => p.url().includes('/product/')), p.url().replace(base, ''));
    await p.goto(base + '/', { waitUntil: 'networkidle0' });
    await settled(p);
    await p.waitForSelector('ul[aria-label="Price bands"] a[data-price-band]');
    const bandTags = await p.$$eval('ul[aria-label="Price bands"] > li', (l) => l.length);
    ok('Price-band tags render from live stock', bandTags > 0, bandTags + ' tags');
    const tagLink = await p.$('ul[aria-label="Price bands"] a[data-price-band]');
    const band = await p.evaluate((a) => a.getAttribute('data-price-band'), tagLink);
    await tagLink.click(); await settled(p);
    await until(() => p.$('button[aria-label^="Remove filter"]'));
    const chip = await p.$('button[aria-label^="Remove filter"]');
    ok('Price tag opens the rack filtered by that band with a clean URL and removable chip', !p.url().includes('?') && !!chip, `${band} -> ${p.url().replace(base, '')}`);
    const allInBand = await p.$$eval('article .price-tag', (els) => els.map((e) => parseFloat(e.textContent.replace(/[^0-9.]/g, ''))));
    const [loStr, hiStr] = (band || '').split('-');
    const lim = [loStr ? Number(loStr) : 0, hiStr ? Number(hiStr) : 1e9];
    ok('Every product shown sits inside the band', allInBand.length > 0 && allInBand.every((v) => v >= lim[0] && v <= lim[1]), allInBand.join(','));
    await chip.click(); await settled(p);
    ok('Removing the chip clears the price filter cleanly', await until(async () => !(await p.$('button[aria-label^="Remove filter"]'))) && !p.url().includes('?'));
    await p.goto(base + '/', { waitUntil: 'networkidle0' });
    await until(() => count(p, '#cuts a[href^="/product/"]'));
    const cutLinks = await count(p, '#cuts a[href^="/product/"]');
    ok('Biggest cuts section links to real products', cutLinks >= 1, cutLinks + ' links');

    await p.goto(base + '/faq', { waitUntil: 'networkidle0' });
    await p.click('details summary'); await wait(300);
    ok('FAQ question opens', await p.$eval('details', (d) => d.open));
    await p.focus('details:nth-of-type(2) summary'); await p.keyboard.press('Enter'); await wait(200);
    ok('FAQ question opens with the keyboard', await p.$eval('details:nth-of-type(2)', (d) => d.open));
    await p.click('nav[aria-label="FAQ topics"] a[href="#payment"]'); await settled(p);
    ok('FAQ topic link jumps to its section', await until(() => p.url().endsWith('#payment')));

    await p.goto(base + '/size-guide', { waitUntil: 'networkidle0' });
    await p.click('main button[aria-pressed="false"]');
    ok('Size guide switches to the trousers chart', await until(async () => (await text(p, '#chart-heading')).includes('Trousers')));

    await p.goto(base + '/shipping', { waitUntil: 'networkidle0' }); await settled(p);
    ok('Shipping page states the live delivery charge', await until(async () => (await text(p, '#label-heading')).length > 5), await p.$eval('#label-heading', (h) => h.textContent));

    await p.goto(base + (await productPath()), { waitUntil: 'networkidle0' });
    await p.waitForSelector('main button.btn-primary::-p-text(Add to bag)');
    const thumbs = await p.$$('button[aria-label^="Show photo"]');
    if (thumbs.length > 1) { await thumbs[1].click(); await wait(300); ok('Product thumbnail switches the photo', await p.evaluate((b) => b.getAttribute('aria-pressed') === 'true', thumbs[1])); }
    await p.focus('[aria-label="Open the full-size photo"]'); await p.keyboard.press('Enter'); await wait(500);
    const lb = await until(() => p.$('.fixed.inset-0 img'));
    ok('Main photo opens the lightbox from the keyboard', lb);
    await p.keyboard.press('Escape');
    const shopTag = await p.$eval('.hang-tag', (t) => t.textContent);
    ok('Product shop tag shows the delivery charge for this piece', /Free on this piece|per piece/.test(shopTag));

    // bag still has the item from earlier in this browser? new page has fresh storage, so add one
    const sz = await p.$$('main button[aria-pressed]:not([aria-label])');
    for (const s of sz) { if (!(await p.evaluate((b) => b.className.includes('line-through'), s))) { await s.click(); break; } }
    await p.click('main button.btn-primary::-p-text(Add to bag)'); await settled(p);
    await p.goto(base + '/cart', { waitUntil: 'networkidle0' }); await settled(p);
    await p.waitForSelector('[role=group][aria-label^="Quantity of"] span');
    const q0 = await p.$eval('[role=group][aria-label^="Quantity of"] span', (s) => +s.textContent);
    await p.click('button[aria-label="Increase quantity"]');
    await until(async () => +(await text(p, '[role=group][aria-label^="Quantity of"] span')) === q0 + 1);
    const q1 = +(await text(p, '[role=group][aria-label^="Quantity of"] span'));
    ok('Bag quantity + works', q1 === q0 + 1, q0 + ' -> ' + q1);
    const payTxt = await p.$eval('aside button.btn-buy', (b) => b.textContent);
    ok('Pay button shows the bill total', /Pay ₹/.test(payTxt), payTxt);
    await p.type('#coupon-code', 'NOTREAL123'); await p.click('aside button.btn-primary'); await settled(p);
    await until(() => p.$('aside [role=alert]'));
    const cErr = await p.$('aside [role=alert]');
    ok('Unknown coupon shows an error on the bill', !!cErr, cErr ? await p.evaluate((e) => e.textContent, cErr) : '');
    await p.close();
} catch (e) {
    results.push("ERROR " + e.message);
}
await browser.close();
console.log(results.join("\n"));
// the made-up coupon above is meant to get a 404 from the API
const unexpected = errors.filter((e) => !e.includes("status of 404"));
console.log(unexpected.length ? "\nConsole errors:\n" + unexpected.join("\n") : "\nNo unexpected console errors.");
const failed = results.filter((r) => !r.startsWith("PASS")).length + unexpected.length;
console.log(`\nclick-through: ${results.length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
