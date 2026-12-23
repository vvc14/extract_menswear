import { Link } from "react-router-dom";
import PageHero from "../components/PageHero";
import HangTag from "../components/brand/HangTag";
import Receipt, { ReceiptRule } from "../components/brand/Receipt";
import usePageTitle, { breadcrumbLd } from "../hooks/usePageTitle";

const RETURNS_LD = breadcrumbLd([{ name: "Home", path: "/" }, { name: "Returns", path: "/returns" }]);

// Steps follow what the Orders page actually offers once an order is marked delivered.
const SLIPS = [
    {
        id: "return",
        title: "Return slip",
        lead: "Money back",
        steps: [
            "Open your Orders page and press Request return on the delivered order, within 7 days.",
            "Tell us why: wrong size, a defect, the wrong piece, or you changed your mind.",
            "Our courier partner picks it up from your door, usually within 3 to 5 working days.",
            "Once it is back at the shop and checked, the refund goes to how you paid within 5 to 7 working days.",
        ],
    },
];

const RULES = [
    { title: "What we take back", body: "Unworn, unwashed, with the shop tags still on." },
    { title: "Damaged or wrong piece?", body: "Write to us the day it arrives. We replace it and cover the return." },
    { title: "Bought on discount?", body: "Returns are allowed. The refund is what you paid, not the crossed-out price." },
    { title: "Where the money goes", body: "Prepaid refunds go back to the UPI, card or wallet you paid with. Cash on Delivery refunds are sent via UPI or bank transfer after check." },
];

export default function ReturnsExchange() {
    usePageTitle("Returns & Refunds", {
        canonical: "/returns",
        description: "7-day return policy with doorstep pickup and 5–7 working day refunds to your original payment method at EXTRACT Premium Wear.",
        jsonLd: RETURNS_LD,
    });
    return (
        <main id="main-content">
            <PageHero
                title="Returns"
                kicker="Wrong size? Changed your mind?"
                aside={
                    <HangTag tone="yellow" hole="var(--blue)" className="hang-settle w-[220px]">
                        <p className="display text-[84px] leading-[0.85]">7</p>
                        <p className="display text-[30px]">days</p>
                        <p className="mt-2 text-[14px] font-bold text-ink/80">from delivery to ask</p>
                    </HangTag>
                }
            >
                You have 7 days from delivery to send it back, straight from your Orders page.
            </PageHero>

            <div className="page-wrap py-14 sm:py-20 flex flex-col gap-16">
                <section aria-label="How to return" className="max-w-xl">
                    {SLIPS.map((slip, si) => (
                        <Receipt key={slip.id} className={si === 0 ? "" : " md:mt-10"}>
                            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2">
                                <h2 className="display text-[28px] sm:text-[32px]">{slip.title}</h2>
                                <span className={`text-[14px] font-medium uppercase px-2 py-0.5 border border-line ${si === 0 ? "bg-sign text-ink" : "bg-primary text-white"}`}>{slip.lead}</span>
                            </div>
                            <ReceiptRule />
                            <ol className="flex flex-col gap-4">
                                {slip.steps.map((s, i) => (
                                    <li key={i} className="grid grid-cols-[2rem_1fr] gap-2 text-[15px] leading-relaxed">
                                        <span className="font-medium tabular-nums text-primary dark:text-sign">{String(i + 1).padStart(2, "0")}</span>
                                        <span className="text-slate-700 dark:text-slate-300">{s}</span>
                                    </li>
                                ))}
                            </ol>
                            <ReceiptRule />
                            <Link to="/orders" className="btn-primary w-full">Go to my orders</Link>
                        </Receipt>
                    ))}
                </section>

                <section aria-labelledby="rules-heading" className="grid grid-cols-1 lg:grid-cols-12 gap-10 border-t border-line pt-14">
                    <h2 id="rules-heading" className="lg:col-span-4 display text-[34px] sm:text-[44px] text-slate-900 dark:text-white">The fine print, in big print</h2>
                    <dl className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-8">
                        {RULES.map((r) => (
                            <div key={r.title}>
                                <dt className="text-[18px] font-medium text-slate-900 dark:text-white">{r.title}</dt>
                                <dd className="mt-2 text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">{r.body}</dd>
                            </div>
                        ))}
                    </dl>
                </section>

                <p className="text-[16px] text-slate-700 dark:text-slate-300">
                    Stuck? <Link to="/contact" className="font-bold text-primary dark:text-sign underline underline-offset-4">Write to us</Link>.
                </p>
            </div>
        </main>
    );
}
