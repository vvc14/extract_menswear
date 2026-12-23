import { Link } from "react-router-dom";
import { HiOutlinePhone } from "react-icons/hi";
import { Eagle } from "../components/brand/Logo";
import Receipt, { ReceiptHead, ReceiptLine, ReceiptRule } from "../components/brand/Receipt";
import useShopStock, { deliveryLine } from "../hooks/useShopStock";
import useStorefrontSettings from "../hooks/useStorefrontSettings";
import usePageTitle, { breadcrumbLd } from "../hooks/usePageTitle";

const ABOUT_LD = breadcrumbLd([{ name: "Home", path: "/" }, { name: "About", path: "/about" }]);

const PHONES = ["6303087021", "7842244095"];
const fmt = (p) => `${p.slice(0, 5)} ${p.slice(5)}`;

/** The shopfront sign, rebuilt in HTML from the banner over the counter. */
function ShopSign({ gstin, address }) {
    return (
        <figure aria-label="The EXTRACT shop sign" className="bolted board border border-line overflow-hidden">
            <div className="grid grid-cols-[auto_1fr] items-center gap-3.5 sm:gap-8 px-4 pt-8 pb-6 sm:px-10 sm:pt-12 sm:pb-8">
                <Eagle className="w-[56px] min-[360px]:w-[72px] sm:w-[150px] lg:w-[190px] h-auto text-white shrink-0" />
                <div className="min-w-0 @container">
                    <p className="logo-word text-[min(44px,11.5cqi)] min-[400px]:text-[min(54px,11.5cqi)] sm:text-[min(96px,11.5cqi)] lg:text-[min(128px,11.5cqi)] leading-[0.9]">EXTRACT</p>
                    <p className="mt-2 sm:mt-3 text-[13px] sm:text-[20px] lg:text-[24px] font-medium uppercase tracking-[0.14em] text-white">
                        Premium Wear
                    </p>
                    <p className="mt-1 text-[12px] sm:text-[15px] lg:text-[17px] font-medium uppercase tracking-[0.16em] sm:tracking-[0.3em] text-sign">
                        Wholesale &amp; retail
                    </p>
                </div>
            </div>
            <div className="bg-white text-ink border-t-[3px] border-line px-5 py-3 sm:px-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-[14px] sm:text-[15px] font-bold">
                <span>{address || "Hyderabad"}</span>
                <span className="tabular-nums">{PHONES.map(fmt).join(" · ")}</span>
            </div>
            {gstin && (
                <figcaption className="bg-ink text-white/85 px-5 sm:px-10 py-1.5 text-[14px] sm:text-[14px] font-bold tracking-[0.08em]">GSTIN {gstin}</figcaption>
            )}
        </figure>
    );
}

export default function About() {
    usePageTitle("About us", {
        canonical: "/about",
        description: "EXTRACT Premium Wear is a Hyderabad menswear store selling retail and wholesale shirts and trousers straight off our racks, shipped across India.",
        jsonLd: ABOUT_LD,
    });
    const { products } = useShopStock();
    const { storeProfile, cod } = useStorefrontSettings();
    const delivery = deliveryLine(products);

    return (
        <main id="main-content">
            {/* Hero: the sign itself */}
            <section className="bg-slate-50 dark:bg-[var(--page-alt)] border-b border-line">
                <div className="page-wrap pt-10 pb-16 sm:pt-14 sm:pb-24">
                    <nav aria-label="Breadcrumb" className="mb-8 text-[14px] font-semibold text-slate-600 dark:text-slate-400">
                        <Link to="/" className="hover:text-primary dark:hover:text-sign underline-offset-4 hover:underline tap">Home</Link>
                        <span className="mx-2" aria-hidden="true">/</span>
                        <span aria-current="page" className="text-slate-900 dark:text-white">About</span>
                    </nav>
                    <div className="max-w-6xl">
                        <ShopSign gstin={storeProfile.gstin} address={storeProfile.officeAddress} />
                    </div>
                    <div className="mt-14 grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
                        <h1 className="lg:col-span-7 display text-[40px] sm:text-[64px] lg:text-[76px] text-slate-900 dark:text-white">
                            This sign hangs in Hyderabad.
                            <span className="block text-primary dark:text-sign mt-1">Now it's on your phone.</span>
                        </h1>
                        <p className="lg:col-span-5 text-[17px] sm:text-[18px] leading-relaxed text-slate-700 dark:text-slate-300">
                            EXTRACT Premium Wear is a menswear store in Hyderabad. We sell shirts and trousers over the counter, in bulk to other shops, and through this website. Same racks, same prices.
                        </p>
                    </div>
                </div>
            </section>

            {/* Retail / Wholesale split */}
            <section aria-labelledby="sell-heading" className="bg-white dark:bg-night">
                <h2 id="sell-heading" className="sr-only">How we sell</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 border-b border-line">
                    <div className="px-4 sm:px-8 lg:px-12 xl:px-16 py-14 sm:py-20 md:border-r border-line border-b md:border-b-0">
                        <p className="section-label">One piece at a time</p>
                        <h3 className="display text-[40px] sm:text-[56px] text-slate-900 dark:text-white">Retail</h3>
                        <p className="mt-5 max-w-md text-[16px] leading-relaxed text-slate-600 dark:text-slate-400">
                            Walk in and try things on, or order here and we ship it. Same racks, same prices, whichever way you buy.
                        </p>
                        <div className="mt-8 flex flex-wrap gap-3">
                            <Link to="/shirts" className="btn-primary">Shop shirts</Link>
                            <Link to="/trousers" className="btn-outline">Shop trousers</Link>
                        </div>
                    </div>
                    <div className="px-4 sm:px-8 lg:px-12 xl:px-16 py-14 sm:py-20 bg-sign text-ink @container">
                        <p className="inline-block text-[14px] font-medium uppercase bg-ink text-sign px-2 py-0.5 mb-4">By the bundle</p>
                        <h3 className="display text-[min(40px,11cqi)] sm:text-[min(56px,11cqi)]">Wholesale</h3>
                        <p className="mt-5 max-w-md text-[16px] leading-relaxed font-medium">
                            Running a store, dressing a wedding party or ordering for a team? We sell in bulk. Rates depend on quantity and fabric, so call and tell us what you need.
                        </p>
                        <div className="mt-8 flex flex-wrap gap-3">
                            {PHONES.map((p) => (
                                <a key={p} href={`tel:+91${p}`} className="inline-flex items-center gap-2 min-h-[48px] px-5 bg-primary text-white border border-line font-medium tabular-nums text-[17px] transition-transform">
                                    <HiOutlinePhone className="w-5 h-5 text-sign" aria-hidden="true" />
                                    {fmt(p)}
                                </a>
                            ))}
                        </div>
                    </div>
                </div>
            </section>

            {/* What every online order comes with, printed as a bill */}
            <section aria-labelledby="promise-heading" className="bg-slate-50 dark:bg-[var(--page-alt)]">
                <div className="page-wrap py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
                    <div className="lg:col-span-5">
                        <p className="section-label">Buying online</p>
                        <h2 id="promise-heading" className="display text-[40px] sm:text-[58px] text-slate-900 dark:text-white">Every order comes with this</h2>
                        <p className="mt-5 max-w-md text-[16px] leading-relaxed text-slate-600 dark:text-slate-400">
                            No small print. Each line links to the page that explains it.
                        </p>
                    </div>
                    <div className="lg:col-span-6 lg:col-start-7 max-w-[480px] w-full mx-auto lg:mx-0">
                        <Receipt>
                            <ReceiptHead sub="Online order: what's included" />
                            <ReceiptRule />
                            <dl className="flex flex-col gap-3">
                                {delivery && <ReceiptLine label="Delivery" value={delivery.free ? "₹0" : "Shown before you pay"} />}
                                <ReceiptLine label="Returns" value="7 days" />
                                <ReceiptLine label="Cancel before dispatch" value="Full refund" />
                                <ReceiptLine label="Tracking" value="On your Orders page" />
                                <ReceiptLine label="Pay by" value={cod.enabled ? "UPI, card, wallet, COD" : "UPI, card, wallet"} />
                            </dl>
                            <ReceiptRule />
                            <ul className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-[14px] font-bold">
                                <li><Link to="/shipping" className="inline-flex min-h-[44px] items-center text-primary dark:text-sign underline underline-offset-4">Shipping</Link></li>
                                <li><Link to="/returns" className="inline-flex min-h-[44px] items-center text-primary dark:text-sign underline underline-offset-4">Returns policy</Link></li>
                                <li><Link to="/faq" className="inline-flex min-h-[44px] items-center text-primary dark:text-sign underline underline-offset-4">Payment questions</Link></li>
                            </ul>
                            <p className="mt-3 text-center text-[14px] font-bold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">Thank you, visit again</p>
                        </Receipt>
                    </div>
                </div>
            </section>

        </main>
    );
}
