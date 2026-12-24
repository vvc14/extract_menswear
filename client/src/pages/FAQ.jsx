import { useMemo } from "react";
import { Link } from "react-router-dom";
import { HiOutlinePlus } from "react-icons/hi";
import PageHero from "../components/PageHero";
import useStorefrontSettings from "../hooks/useStorefrontSettings";
import usePageTitle, { breadcrumbLd } from "../hooks/usePageTitle";
import { inr } from "../utils/priceBands";

// Build FAQs from live store settings (COD availability/fee, guest checkout, 7-day returns).
function buildFaqs(cod) {
    const codAnswer = cod.enabled
        ? `Yes — Cash on Delivery is available${cod.maxOrderAmount > 0 ? ` on orders up to ${inr(cod.maxOrderAmount)}` : ""}${cod.fee > 0 ? ` (with a ${inr(cod.fee)} COD handling fee)` : " with no extra fee"}. Choose Cash on Delivery at checkout.`
        : "Cash on delivery is currently unavailable. Every order is paid online via Razorpay before it ships.";
    return [
        {
            id: "orders",
            category: "Orders & delivery",
            items: [
                { q: "Do I need an account to order?", a: "No. You can check out directly as a guest with your email and delivery address, or sign in to save addresses and view all orders in one place." },
                { q: "How much is delivery?", plain: "Each piece has its own delivery charge, set by the shop. You see it on the product page and the bag adds it up before you pay.", a: <>Each piece has its own delivery charge, set by the shop. You see it on the product page and the bag adds it up before you pay. Details on the <Link to="/shipping">shipping page</Link>.</> },
                { q: "How long does delivery take?", a: "Enter your 6-digit PIN code on any product page to see the estimated arrival date from our Hyderabad shop. Typically 2–3 business days in Telangana and Andhra Pradesh, 3–5 days for major metros, and 5–7 days elsewhere in India." },
                { q: "How do I track my order?", plain: "Open My orders. Signed-in shoppers see all orders automatically, and guest shoppers can look up any order with their invoice number and email.", a: <>Open <Link to="/orders">My orders</Link>. Signed-in shoppers see all orders automatically, and guest shoppers can look up any order with their invoice number and email. Once shipped, you get a clickable courier tracking link.</> },
                { q: "Can I change or cancel my order?", a: "You can cancel from My orders while it says Paid / Confirmed, and the full amount is refunded (or cancelled with no charge for COD). To change a size or address, write to us straight away. Once it has shipped it cannot be changed." },
                { q: "Do you ship outside India?", a: "Not yet. Checkout takes Indian addresses with a 6-digit pin code." },
            ],
        },
        {
            id: "returns",
            category: "Returns",
            items: [
                { q: "What is your return policy?", plain: "7 days from delivery. Pieces must be unworn, unwashed and still tagged.", a: <>7 days from delivery. Pieces must be unworn, unwashed and still tagged. Full details on the <Link to="/returns">returns page</Link>.</> },
                { q: "How do I start a return?", a: "In My orders, find the delivered order and press Request return. Give a reason and we arrange a pickup from your door." },
                { q: "How long does a refund take?", a: "Once the piece is back at the shop and checked, prepaid refunds are sent within 5 to 7 working days to the UPI, card or wallet you paid with. COD refunds are sent via UPI or bank transfer." },
            ],
        },
        {
            id: "sizing",
            category: "Sizing & fit",
            items: [
                { q: "How do I find my size?", plain: "Use the size guide. It has shirt and trouser charts in inches and centimetres and how to measure yourself.", a: <>Use the <Link to="/size-guide">size guide</Link>. It has shirt and trouser charts in inches and centimetres and how to measure yourself.</> },
                { q: "What if it doesn't fit?", a: "Request a return from My orders within 7 days of delivery, then order the size you need." },
                { q: "Do your sizes run true?", a: "They follow standard Indian sizing. Between two sizes? Go one up for a relaxed fit, one down for a slim fit, and check the customer fit meter on each product page." },
            ],
        },
        {
            id: "care",
            category: "Products & care",
            items: [
                { q: "What fabric is it?", a: "Each product page names its fabric when the shop has entered it, and the racks can be filtered by fabric." },
                { q: "How should I wash it?", a: "Follow the care label inside the garment. As a rule: gentle machine wash or dry clean, no bleach, no hot tumble dry." },
                { q: "Will the colour look like the photo?", a: "Close, but screens and shop lighting vary, so expect slight differences." },
            ],
        },
        {
            id: "payment",
            category: "Payment",
            items: [
                { q: "How can I pay?", a: cod.enabled ? "Online through Razorpay (UPI, debit and credit cards, net banking and wallets) or Cash on Delivery on eligible orders." : "Online through Razorpay: UPI, debit and credit cards, net banking and wallets." },
                { q: "Is cash on delivery available?", a: codAnswer },
                { q: "Is my card safe?", a: "Payments are handled by Razorpay, a PCI DSS compliant gateway. Your card details go to Razorpay and are never stored by us." },
            ],
        },
    ];
}

export default function FAQ() {
    const { cod } = useStorefrontSettings();
    const { faqs, numbered, faqLd } = useMemo(() => {
        const list = buildFaqs(cod);
        let counter = 0;
        const num = list.map((cat) => ({ ...cat, items: cat.items.map((item) => ({ ...item, n: ++counter })) }));
        const ld = [
            breadcrumbLd([{ name: "Home", path: "/" }, { name: "FAQ", path: "/faq" }]),
            {
                "@context": "https://schema.org",
                "@type": "FAQPage",
                mainEntity: list.flatMap((cat) =>
                    cat.items.map((item) => ({
                        "@type": "Question",
                        name: item.q,
                        acceptedAnswer: {
                            "@type": "Answer",
                            text: item.plain || (typeof item.a === "string" ? item.a : ""),
                        },
                    })),
                ),
            },
        ];
        return { faqs: list, numbered: num, faqLd: ld };
    }, [cod]);

    usePageTitle("Questions & FAQ", {
        canonical: "/faq",
        description: "Frequently asked questions about EXTRACT Premium Wear orders, guest checkout, Cash on Delivery, delivery across India, 7-day returns, and sizing.",
        jsonLd: faqLd,
    });
    return (
        <main id="main-content">
            <PageHero title="Questions, answered" crumb="FAQ" kicker="Asked at the counter">
                Orders, delivery, returns, sizing and payments. If yours is not here, write to us.
            </PageHero>

            <div className="page-wrap py-14 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14">
                {/* Index: jump to a topic */}
                <nav aria-label="FAQ topics" className="lg:col-span-3">
                    <ul className="flex lg:flex-col gap-2 overflow-x-auto pb-2 -mx-4 px-4 lg:mx-0 lg:px-0 lg:sticky lg:top-36">
                        {faqs.map((c) => (
                            <li key={c.id} className="shrink-0">
                                <a href={`#${c.id}`} className="flex items-center min-h-[44px] px-4 border border-line bg-white dark:bg-slate-900 text-[15px] font-medium text-slate-900 dark:text-white hover:bg-sign hover:text-ink dark:hover:text-ink whitespace-nowrap" >
                                    {c.category}
                                </a>
                            </li>
                        ))}
                    </ul>
                </nav>

                <div className="lg:col-span-9 flex flex-col gap-14">
                    {numbered.map((cat) => (
                        <section key={cat.id} id={cat.id} aria-labelledby={`${cat.id}-h`} className="scroll-mt-32">
                            <h2 id={`${cat.id}-h`} className="display text-[30px] sm:text-[40px] text-slate-900 dark:text-white mb-5">{cat.category}</h2>
                            <div className="border-t border-line">
                                {cat.items.map((item) => {
                                    return (
                                        <details key={item.q} className="group border-b border-line">
                                            <summary className="list-none [&::-webkit-details-marker]:hidden flex items-center gap-4 min-h-[60px] py-3 px-1 sm:px-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900 group-open:bg-sign dark:group-open:hover:bg-sign group-open:text-ink">
                                                <span className="w-10 shrink-0 text-[14px] font-medium tabular-nums text-slate-500 dark:text-slate-400 group-open:text-ink dark:group-open:text-ink">Q{String(item.n).padStart(2, "0")}</span>
                                                <span className="flex-1 text-[16px] sm:text-[17px] font-bold text-slate-900 dark:text-white group-open:text-ink dark:group-open:text-ink">{item.q}</span>
                                                <HiOutlinePlus className="w-5 h-5 shrink-0 text-slate-500 dark:text-slate-400 group-open:text-ink dark:group-open:text-ink group-open:rotate-45 transition-transform" aria-hidden="true" />
                                            </summary>
                                            <div className="pl-2 sm:pl-[4.25rem] pr-2 sm:pr-3 pt-3 pb-6 text-[15px] sm:text-[16px] leading-relaxed text-slate-700 dark:text-slate-300 [&_a]:font-bold [&_a]:text-primary dark:[&_a]:text-sign [&_a]:underline [&_a]:underline-offset-4">
                                                {item.a}
                                            </div>
                                        </details>
                                    );
                                })}
                            </div>
                        </section>
                    ))}

                    <div className="board border border-line p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                        <div>
                            <p className="display text-[26px] sm:text-[32px] sign-type">Still stuck?</p>
                            <p className="mt-2 text-[16px] text-white/90">Write to us and we reply within one working day.</p>
                        </div>
                        <div className="flex flex-wrap gap-3">
                            <Link to="/contact" className="btn-buy">Write to us</Link>
                        </div>
                    </div>
                </div>
            </div>
        </main>
    );
}
