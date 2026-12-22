import { useEffect } from "react";

const SHOP = "EXTRACT Premium Wear";
const SITE_URL = "https://www.extractmenswear.com";
const DEFAULT_DESC =
    "EXTRACT Premium Wear, Hyderabad. Tailored men's shirts and trousers in cotton, linen, oxford and twill — wholesale and retail, delivered across India.";
const DEFAULT_IMAGE = `${SITE_URL}/images/site/home-hero.jpg`;

function setMeta(attr, key, content) {
    if (!content) return;
    let el = document.head.querySelector(`meta[${attr}="${key}"]`);
    if (!el) {
        el = document.createElement("meta");
        el.setAttribute(attr, key);
        document.head.appendChild(el);
    }
    el.setAttribute("content", content);
}

function setCanonical(href) {
    let link = document.head.querySelector('link[rel="canonical"]');
    if (!link) {
        link = document.createElement("link");
        link.setAttribute("rel", "canonical");
        document.head.appendChild(link);
    }
    link.setAttribute("href", href);
}

export function resolveSiteUrl(pathOrUrl = "/") {
    if (!pathOrUrl) return `${SITE_URL}/`;
    if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
    return `${SITE_URL}${pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`}`;
}

export function breadcrumbLd(items) {
    return {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: items.map((item, idx) => ({
            "@type": "ListItem",
            position: idx + 1,
            name: item.name,
            item: resolveSiteUrl(item.path),
        })),
    };
}

/**
 * Manages route-level document title, meta description, Open Graph / Twitter cards,
 * clean canonical URL, robots directives, and route-specific JSON-LD structured data.
 */
export default function usePageTitle(title, options = {}) {
    const {
        description = DEFAULT_DESC,
        canonical,
        ogImage,
        ogType = "website",
        noindex = false,
        jsonLd,
    } = options;

    const jsonLdText = jsonLd ? JSON.stringify(jsonLd) : "";

    useEffect(() => {
        const fullTitle = title ? `${title} | ${SHOP}` : `${SHOP} | Shirts and Trousers, Hyderabad`;
        document.title = fullTitle;

        const cleanPath = canonical || (typeof window !== "undefined" ? window.location.pathname : "/");
        const canonicalUrl = resolveSiteUrl(cleanPath);
        const imageUrl = ogImage ? resolveSiteUrl(ogImage) : DEFAULT_IMAGE;

        setMeta("name", "description", description);
        setMeta("name", "robots", noindex ? "noindex, nofollow" : "index, follow");
        setCanonical(canonicalUrl);

        setMeta("property", "og:title", fullTitle);
        setMeta("property", "og:description", description);
        setMeta("property", "og:type", ogType);
        setMeta("property", "og:url", canonicalUrl);
        setMeta("property", "og:image", imageUrl);

        setMeta("name", "twitter:title", fullTitle);
        setMeta("name", "twitter:description", description);
        setMeta("name", "twitter:image", imageUrl);

        // Manage route-scoped JSON-LD script element
        const existing = document.head.querySelector('script[data-route-ld="true"]');
        if (jsonLdText) {
            const script = existing || document.createElement("script");
            script.type = "application/ld+json";
            script.setAttribute("data-route-ld", "true");
            script.textContent = jsonLdText;
            if (!existing) document.head.appendChild(script);
        } else if (existing) {
            existing.remove();
        }

        return () => {
            if (jsonLdText) {
                document.head.querySelector('script[data-route-ld="true"]')?.remove();
            }
        };
    }, [title, description, canonical, ogImage, ogType, noindex, jsonLdText]);
}
