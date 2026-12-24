// EXTRACT Premium Wear — lightweight offline & low-bandwidth service worker.
// Caches the app shell, hashed static assets/fonts, images, and public read-only catalog reads.
// Never caches authenticated account, cart, wishlist, order, payment, or admin requests.

const VERSION = "extract-v5";
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;
const IMAGE_CACHE = `${VERSION}-images`;
const API_CACHE = `${VERSION}-catalog`;

const SHELL_URLS = [
  "/",
  "/index.html",
  "/favicon.svg",
  "/eagle-mark.svg",
  "/manifest.webmanifest",
];

// Strictly public, non-PII, read-only catalog & storefront-settings endpoints
const PUBLIC_CATALOG_PATH = /^\/api\/(products(\/facets|\/[a-f0-9]{24})?|settings\/storefront)$/i;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("extract-") && !k.startsWith(VERSION))
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function trimCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxEntries) {
      await Promise.all(keys.slice(0, keys.length - maxEntries).map((k) => cache.delete(k)));
    }
  } catch {
    /* ignore quota errors */
  }
}

// Race network against a soft fallback timer ONLY when a cached response already exists.
// Never prematurely abort an uncached online request on slow 2G/3G networks.
// When passthrough4xx is true, real 4xx responses (e.g. 404 for deleted products) pass through
// instead of being masked by stale 200 OK cache entries.
function raceWithCacheFallback(networkPromise, cachedResponse, softTimeoutMs, passthrough4xx = false) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res);
    };
    const timer = setTimeout(() => finish(cachedResponse), softTimeoutMs);
    networkPromise.then(
      (res) => {
        if (res && (res.ok || (passthrough4xx && res.status >= 400 && res.status < 500))) {
          finish(res);
        } else {
          finish(cachedResponse);
        }
      },
      () => finish(cachedResponse),
    );
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (!/^https?:$/.test(url.protocol)) return;

  // 1. Navigation requests (HTML shell): Network-first with fast cached fallback on stalled 2G/offline.
  //    Skip /api/* and static/SEO non-HTML files (/sitemap.xml, /robots.txt, manifest, sw.js)
  //    so they never fall back to /index.html or poison the cached app shell.
  const NON_HTML_NAV = /^\/(api\/|sitemap\.xml$|robots\.txt$|manifest\.webmanifest$|sw\.js$)/i;
  if (request.mode === "navigate" && !NON_HTML_NAV.test(url.pathname)) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = (await cache.match("/index.html")) || (await cache.match("/"));
        const networkPromise = fetch(request).then((res) => {
          const ct = (res.headers.get("content-type") || "").toLowerCase();
          if (res.ok && url.origin === self.location.origin && ct.includes("text/html")) {
            cache.put("/index.html", res.clone()).catch(() => {});
          }
          return res;
        });

        if (cached) {
          event.waitUntil(networkPromise.catch(() => {}));
          return raceWithCacheFallback(networkPromise, cached, 4500);
        }

        try {
          return await networkPromise;
        } catch {
          return new Response("Offline — please reconnect to load EXTRACT Premium Wear.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        }
      }),
    );
    return;
  }

  // 2. Hashed build assets & bundled fonts (/assets/*): Cache-first (immutable)
  if (url.origin === self.location.origin && url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(ASSET_CACHE).then((c) => c.put(request, copy)).catch(() => {});
            }
            return res;
          }),
      ),
    );
    return;
  }

  // 3. Images (same-origin /images/*, SVGs, and Cloudinary product photography): Stale-while-revalidate.
  //    Never intercept video/audio range streams (e.g. Cloudinary /video/upload/*).
  const isMediaStream =
    request.destination === "video" ||
    request.destination === "audio" ||
    /\/video\/upload\//i.test(url.pathname);
  const isImage =
    !isMediaStream &&
    (request.destination === "image" ||
      (url.origin === self.location.origin && /^\/(images\/|favicon\.svg|eagle-mark\.svg)/.test(url.pathname)) ||
      url.hostname === "res.cloudinary.com");

  if (isImage) {
    event.respondWith(
      caches.open(IMAGE_CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        const networkPromise = fetch(request)
          .then((res) => {
            if (res.status === 200 || res.type === "opaque") {
              event.waitUntil(
                cache.put(request, res.clone()).then(() => trimCache(IMAGE_CACHE, 80)).catch(() => {}),
              );
            }
            return res;
          })
          .catch(() => null);
        if (hit) {
          event.waitUntil(networkPromise);
          return hit;
        }
        return (await networkPromise) || new Response("", { status: 504 });
      }),
    );
    return;
  }

  // 4. Strictly public read-only catalog endpoints:
  //    Keyed by canonical URL so signed-in shoppers also benefit offline & on slow 2G/3G,
  //    while honoring admin/forced no-cache refreshes and never killing uncached 2G requests early.
  const bypassCache =
    (request.headers.get("Cache-Control") || "").includes("no-cache") ||
    url.searchParams.has("_t");

  if (!bypassCache && PUBLIC_CATALOG_PATH.test(url.pathname)) {
    const cacheKey = url.href;
    event.respondWith(
      caches.open(API_CACHE).then(async (cache) => {
        const cached = await cache.match(cacheKey);
        const networkPromise = fetch(request).then((res) => {
          if (res.ok) {
            event.waitUntil(
              cache.put(cacheKey, res.clone()).then(() => trimCache(API_CACHE, 40)).catch(() => {}),
            );
          } else if (res.status === 404 || res.status === 410) {
            // Evict deleted/gone resources immediately so stale 200 OK entries never resurrect them
            event.waitUntil(cache.delete(cacheKey).catch(() => {}));
          }
          return res;
        });

        if (cached) {
          event.waitUntil(networkPromise.catch(() => {}));
          return raceWithCacheFallback(networkPromise, cached, 6000, true);
        }

        try {
          return await networkPromise;
        } catch {
          return new Response(JSON.stringify({ message: "Offline and no cached data available." }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }
      }),
    );
  }
});
