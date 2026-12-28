// Shared setup for the browser checks. Run the storefront (npm run dev) and the API first.
// CHROME_PATH: a local Chrome or Chromium. SHOP_URL: the storefront, default the Vite dev server.
import puppeteer from "puppeteer-core";

export const base = process.env.SHOP_URL || "http://localhost:5173";

// Use after anything that fetches: a fixed pause fails on a slow first load, this waits until the page stops loading
export const settled = (page) => page.waitForNetworkIdle({ idleTime: 700, timeout: 15_000 }).catch(() => {});

// Retries a check until it holds: a slow machine can still be drawing after the network goes quiet
export const until = async (test, timeout = 20_000) => {
    const end = Date.now() + timeout;
    while (!(await Promise.resolve().then(test).catch(() => false))) {
        if (Date.now() > end) return false;
        await new Promise((r) => setTimeout(r, 200));
    }
    return true;
};

// The loading screen covers each page until its logo has appeared, so goto waits for it to clear, as a visitor would
export const launch = async () => {
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
        headless: true,
    });
    // The offer pop-up covers the page 1.5s in, so mark the current offer as already closed
    // shortcut: an offer set to show "always" ignores this, close it in the page if one is ever used
    const { offerPopup } = await fetch(`${base}/api/settings/storefront`).then((r) => r.json());
    const newPage = browser.newPage.bind(browser);
    browser.newPage = async (...args) => {
        const page = await newPage(...args);
        // The dev server compiles each page on its first visit, which can pass Puppeteer's 30s default
        page.setDefaultTimeout(90_000);
        await page.evaluateOnNewDocument((key) => {
            try { localStorage.setItem(key, "1"); sessionStorage.setItem(key, "1"); } catch { /* about:blank has no storage */ }
        }, `extractOfferDismissed:${offerPopup.version || 0}`);
        const goto = page.goto.bind(page);
        page.goto = async (...to) => {
            const res = await goto(...to);
            await page.waitForFunction(() => !document.getElementById("preloader"));
            return res;
        };
        return page;
    };
    return browser;
};

// Any real product page, so the checks work against whatever catalogue the API serves
export const productPath = async () => {
    const res = await fetch(`${base}/api/products?limit=1`);
    const [first] = await res.json();
    return `/product/${first._id}`;
};
