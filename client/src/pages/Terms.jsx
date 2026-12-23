import { Link } from "react-router-dom";
import PageHero from "../components/PageHero";
import HangTag from "../components/brand/HangTag";
import Receipt, { ReceiptHead, ReceiptLine, ReceiptRule } from "../components/brand/Receipt";
import useStorefrontSettings from "../hooks/useStorefrontSettings";
import usePageTitle, { breadcrumbLd } from "../hooks/usePageTitle";
import { inr } from "../utils/priceBands";

const TERMS_LD = breadcrumbLd([{ name: "Home", path: "/" }, { name: "Terms of Use", path: "/terms" }]);

const EFFECTIVE_DATE = "December 2026";

export default function Terms() {
    usePageTitle("Terms of Use", {
        canonical: "/terms",
        description: "Terms of Use for EXTRACT Premium Wear — online Razorpay & COD orders, GST pricing, pan-India shipping, and 7-day return terms.",
        jsonLd: TERMS_LD,
    });
    const { storeProfile, cod } = useStorefrontSettings();
    const legalName = storeProfile.legalName || "EXTRACT Premium Wear";
    const address = storeProfile.officeAddress || "Hyderabad, Telangana, India";
    const gstin = storeProfile.gstin || "";
    const supportEmail = storeProfile.grievanceOfficerEmail || "support@extractmenswear.com";
    const supportPhone = storeProfile.grievanceOfficerPhone || "+91 63030 87021 / +91 78422 44095";
    const grievanceLine = storeProfile.grievanceOfficerName
        ? `Grievance Officer: ${storeProfile.grievanceOfficerName} (${supportEmail}, ${supportPhone}).`
        : `For retail support or legal notices, email ${supportEmail}; for wholesale enquiries, call ${supportPhone} (Monday to Saturday, 9 AM to 7 PM IST).`;

    const codSentence = cod.enabled
        ? `Cash on Delivery (COD) is also available${cod.maxOrderAmount > 0 ? ` on orders up to ${inr(cod.maxOrderAmount)}` : ""}${cod.fee > 0 ? ` with a ${inr(cod.fee)} COD handling fee` : " with no extra COD fee"}, payable in cash or UPI upon delivery.`
        : "Cash on delivery is currently not offered; all orders are prepaid online before dispatch.";

    const sections = [
        {
            id: "scope",
            title: "Who we are & acceptance",
            body: [
                `This storefront is operated by ${legalName}, ${address}${gstin ? ` (GSTIN ${gstin})` : ""}. By browsing this website, creating an account, or placing an order (signed in or as a guest), you agree to these Terms of Use together with our Privacy Policy, Shipping Policy, and Returns & Refunds Policy.`,
                "If you do not agree with any part of these terms, please do not use the storefront or place an order.",
            ],
        },
        {
            id: "account",
            title: "Accounts, guest checkout & eligibility",
            body: [
                "You must be at least 18 years old—or shopping with the involvement and consent of a parent or legal guardian—to create an account or place an order. You may check out either with an EXTRACT account or directly as a guest using a valid email address and Indian delivery address.",
                "You agree to provide accurate contact details, email address, and Indian delivery information, and to keep your login credentials confidential. You are responsible for activity carried out under your account.",
            ],
        },
        {
            id: "pricing",
            title: "Products, stock & pricing",
            body: [
                "All prices on EXTRACT are listed in Indian Rupees (₹) and are inclusive of applicable GST. Any applicable delivery charge or COD handling fee is displayed clearly before you confirm your order.",
                "We strive to keep product photographs, colour descriptions, size charts, and live stock counts accurate. Slight variations in fabric shade may occur across screens. If a garment becomes unavailable after checkout or is listed at an obvious pricing error, we reserve the right to cancel the affected order and issue a full refund to your original payment method.",
            ],
        },
        {
            id: "payments",
            title: "Orders & payments",
            body: [
                `Prepaid online orders are processed securely through Razorpay (supporting UPI, debit and credit cards, net banking, and eligible wallets). ${codSentence}`,
                "A prepaid order is confirmed after Razorpay confirms payment capture and we assign a tax invoice number. A COD order is confirmed immediately once inventory is reserved. Your GST tax invoice is emailed to you and can be downloaded from your confirmation screen or Orders page.",
            ],
        },
        {
            id: "shipping",
            title: "Shipping & delivery",
            body: [
                `Orders are packed at our shop in ${address} and shipped across India to serviceable 6-digit Indian PIN codes. Once your parcel is handed to the courier, the carrier name and clickable tracking link appear on your Orders page and in your dispatch email.`,
                "Delivery timelines depend on your location and courier operations. Please ensure your address and phone number are complete and reachable to avoid return-to-origin delays.",
            ],
            link: { to: "/shipping", label: "Read full Shipping policy" },
        },
        {
            id: "returns",
            title: "Cancellations, returns & refunds",
            body: [
                "Before dispatch: You may cancel a confirmed order while its status is Paid/Confirmed for a full refund (for prepaid orders) or immediate cancellation without charge (for COD orders).",
                "After delivery: You have 7 days from delivery to request a return from your Orders page (or by writing to us for guest orders) for unused, unwashed garments with original tags intact. Approved prepaid refunds are processed back to your original Razorpay payment method within 5–7 business days; COD refunds are transferred via UPI/bank transfer after verification.",
            ],
            link: { to: "/returns", label: "Read full Returns & Refunds policy" },
        },
        {
            id: "offers",
            title: "Coupons & promotional offers",
            body: [
                "Discount codes and promotional offers are valid only during their active period, subject to minimum bill values, usage limits, and stock availability. Coupons cannot be redeemed for cash or applied retroactively after an order has been placed.",
            ],
        },
        {
            id: "ip",
            title: "Intellectual property & acceptable use",
            body: [
                `All trademarks (including EXTRACT, ${legalName}, and the Eagle emblem), garment photography, copy, and storefront software belong to ${legalName} or its licensors and may not be reproduced or resold without written permission.`,
                "You agree not to misuse the storefront, attempt unauthorised access to accounts or admin routes, scrape catalogue data automatically, or interfere with checkout and inventory systems.",
            ],
        },
        {
            id: "liability",
            title: "Limitation of liability",
            body: [
                `To the fullest extent permitted under Indian law, ${legalName}'s total liability for any claim relating to an order is limited to the amount paid by you for that order.`,
                "We are not responsible for indirect or consequential losses, or for delays caused by events beyond our reasonable control, including courier disruptions, natural events, strikes, or payment-network outages.",
            ],
        },
        {
            id: "law",
            title: "Changes, governing law & contact",
            body: [
                "We may update these Terms of Use from time to time; the effective date at the top of this page will reflect the latest revision. Continued use of the storefront after updates constitutes acceptance of the revised terms.",
                `These Terms are governed by the laws of India, and any dispute shall be subject to the exclusive jurisdiction of the courts at Hyderabad, Telangana. ${grievanceLine}`,
            ],
            link: { to: "/contact", label: `Contact ${legalName}` },
        },
    ];

    return (
        <main id="main-content">
            <PageHero
                title="Terms of Use"
                kicker={`Policies · ${legalName}`}
                aside={
                    <HangTag tone="yellow" className="w-56">
                        <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink/70">Effective</p>
                        <p className="display text-[30px] leading-tight mt-1">{EFFECTIVE_DATE}</p>
                        <p className="mt-2 text-[14px] font-semibold text-ink/80">Governing law: India</p>
                    </HangTag>
                }
            >
                Plain terms covering online &amp; guest orders, Razorpay{cod.enabled ? " & COD" : ""} payments, delivery, 7-day returns, and use of the EXTRACT storefront.
            </PageHero>

            <div className="page-wrap py-14 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
                {/* Summary bill */}
                <aside className="lg:col-span-4 lg:sticky lg:top-28 w-full max-w-[420px]">
                    <Receipt>
                        <ReceiptHead sub="Merchant particulars" />
                        <ReceiptRule />
                        <dl className="flex flex-col gap-2.5">
                            <ReceiptLine label="Merchant" value={legalName} />
                            <ReceiptLine label="Address" value={address} />
                            {gstin && <ReceiptLine label="GSTIN" value={gstin} />}
                            {storeProfile.grievanceOfficerName && (
                                <ReceiptLine label="Grievance Officer" value={storeProfile.grievanceOfficerName} />
                            )}
                            <ReceiptLine label="Pricing" value="INR, incl. GST" />
                            <ReceiptLine label="Payments" value={cod.enabled ? "Razorpay & COD" : "Razorpay (Prepaid)"} />
                            <ReceiptLine label="Jurisdiction" value="Hyderabad, India" />
                        </dl>
                        <ReceiptRule />
                        <ul className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-[14px] font-bold">
                            <li><Link to="/privacy" className="inline-flex min-h-[44px] items-center text-primary dark:text-sign underline underline-offset-4 hover:no-underline">Privacy Policy</Link></li>
                            <li><Link to="/returns" className="inline-flex min-h-[44px] items-center text-primary dark:text-sign underline underline-offset-4 hover:no-underline">Returns</Link></li>
                            <li><Link to="/shipping" className="inline-flex min-h-[44px] items-center text-primary dark:text-sign underline underline-offset-4 hover:no-underline">Shipping</Link></li>
                            <li><Link to="/contact" className="inline-flex min-h-[44px] items-center text-primary dark:text-sign underline underline-offset-4 hover:no-underline">Contact</Link></li>
                        </ul>
                    </Receipt>
                </aside>

                {/* Sections */}
                <div className="lg:col-span-8 divide-y divide-line">
                    {sections.map((sec, idx) => (
                        <section key={sec.id} id={sec.id} aria-labelledby={`terms-${sec.id}`} className={idx === 0 ? "pb-9" : "py-9"}>
                            <div className="flex items-baseline gap-3">
                                <span className="text-[13px] font-semibold tabular-nums tracking-[0.14em] text-slate-500 dark:text-slate-400">
                                    {String(idx + 1).padStart(2, "0")}
                                </span>
                                <h2 id={`terms-${sec.id}`} className="display text-[26px] sm:text-[32px] text-slate-900 dark:text-white">
                                    {sec.title}
                                </h2>
                            </div>
                            <div className="mt-4 space-y-3 text-[15px] sm:text-[16px] leading-relaxed text-slate-600 dark:text-slate-300">
                                {sec.body.map((para, i) => (
                                    <p key={i}>{para}</p>
                                ))}
                            </div>
                            {sec.link && (
                                <p className="mt-4">
                                    <Link to={sec.link.to} className="inline-flex min-h-[44px] items-center text-[15px] font-bold text-primary dark:text-sign underline underline-offset-4 hover:no-underline">
                                        {sec.link.label} →
                                    </Link>
                                </p>
                            )}
                        </section>
                    ))}
                </div>
            </div>
        </main>
    );
}
