// Shared setup for the browser checks. Run the storefront (npm run dev) and the API first.
// CHROME_PATH: a local Chrome or Chromium. SHOP_URL: the storefront, default the Vite dev server.
import puppeteer from "puppeteer-core";

export const base = process.env.SHOP_URL || "http://localhost:5173";

// The loading screen covers each page until its logo has appeared, so goto waits for it to clear, as a visitor would
export const launch = async () => {
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
        headless: true,
    });
    const newPage = browser.newPage.bind(browser);
    browser.newPage = async (...args) => {
        const page = await newPage(...args);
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
