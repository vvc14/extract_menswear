import { Link } from "react-router-dom";
import PageHero from "../components/PageHero";
import HangTag from "../components/brand/HangTag";
import Receipt, { ReceiptHead, ReceiptLine, ReceiptRule } from "../components/brand/Receipt";
import useStorefrontSettings from "../hooks/useStorefrontSettings";
import usePageTitle, { breadcrumbLd } from "../hooks/usePageTitle";

const PRIVACY_LD = breadcrumbLd([{ name: "Home", path: "/" }, { name: "Privacy Policy", path: "/privacy" }]);

const UPDATED_DATE = "December 2026";

export default function Privacy() {
    usePageTitle("Privacy Policy", {
        canonical: "/privacy",
        description: "Privacy Policy for EXTRACT Premium Wear — how we protect your account, orders, Razorpay payment references, and data rights under Indian law.",
        jsonLd: PRIVACY_LD,
    });
    const { storeProfile } = useStorefrontSettings();
    const legalName = storeProfile.legalName || "EXTRACT Premium Wear";
    const address = storeProfile.officeAddress || "Hyderabad, Telangana, India";
    const officerName = storeProfile.grievanceOfficerName || "Grievance Officer";
    const officerEmail = storeProfile.grievanceOfficerEmail || "support@extractmenswear.com";
    const officerPhone = storeProfile.grievanceOfficerPhone || "+91 63030 87021";

    const sections = [
        {
            id: "collect",
            title: "Information we collect",
            body: [
                "We collect only the information needed to run your account, process payments, deliver your orders, and answer your questions:",
            ],
            bullets: [
                "Account details: your name, email address, and encrypted password—or your basic Google account name and email if you choose Continue with Google.",
                "Order & delivery details (signed-in or guest): recipient name, contact email, phone number, Indian shipping address (street, city, state, and 6-digit PIN code), garments ordered, invoice records, and any cancellation or return notes.",
                "Optional notifications: email addresses you voluntarily submit for back-in-stock alerts or our new-stock & offers mailing list.",
                "Support & reviews: messages sent through our Contact page and verified-purchase product reviews you choose to publish.",
                "Security & diagnostic records: minimal request metadata (such as rate-limiting counters and server error logs) used to stop brute-force logins, scraping, and payment fraud.",
            ],
        },
        {
            id: "razorpay",
            title: "Payment security (Razorpay)",
            body: [
                "All online payments are processed directly by Razorpay Software Private Limited over encrypted, PCI-DSS compliant connections.",
                `${legalName} never sees, handles, or stores your credit or debit card number, CVV, UPI PIN, or net-banking password. We retain only Razorpay's order, payment, and refund reference IDs so we can verify your payment, issue your GST tax invoice, and process refunds accurately.`,
            ],
        },
        {
            id: "use",
            title: "How we use your information",
            body: [
                "We use your personal information strictly for legitimate store operations:",
            ],
            bullets: [
                "Creating, authenticating, and securing your account (including sending 6-digit email verification and password-reset codes).",
                "Confirming prepaid and Cash on Delivery orders, reserving stock, generating GST tax invoices, and coordinating shipping and delivery.",
                "Sending transactional emails for order confirmation, dispatch tracking, cancellations, returns, refunds, and requested restock alerts.",
                "Processing refunds and responding to customer-support or wholesale inquiries.",
                "Protecting the storefront against fraud, unauthorised API access, and abuse.",
            ],
        },
        {
            id: "storage",
            title: "Cookies & browser storage",
            body: [
                "We use essential browser storage (localStorage and sessionStorage) to keep you signed in, preserve your shopping bag, wishlist, and PIN code across visits, remember your light/dark theme choice, and let guest shoppers view their receipt right after checkout.",
                "We do not run third-party behavioural advertising pixels or sell browsing profiles to ad networks.",
            ],
        },
        {
            id: "sharing",
            title: "Who we share data with",
            body: [
                "We never sell, rent, or trade your personal information. We share only the minimum details necessary with trusted service providers who help operate the store:",
            ],
            bullets: [
                "Razorpay — to process prepaid online payments and issue refunds.",
                "Courier & logistics partners — your recipient name, shipping address, and phone number so your parcel can be delivered.",
                "Email & cloud infrastructure providers — to host the storefront securely and send transactional OTP, invoice, and tracking emails.",
                "Google — only when you actively choose Continue with Google to sign in.",
                "Government, tax, or law-enforcement authorities — only when required by applicable Indian law.",
            ],
        },
        {
            id: "security",
            title: "Data security & retention",
            body: [
                "We safeguard your account and order information with HTTPS/TLS encryption in transit, salted bcrypt password hashing, signed authentication tokens, and strict server-side ownership checks so only you (and authorised store administrators) can view your orders and tax invoices.",
                "We keep your profile and saved addresses while your account remains active. Completed order and GST tax invoice records are retained for the statutory period required under Indian GST and accounting laws.",
            ],
        },
        {
            id: "rights",
            title: "Your rights & data requests",
            body: [
                "In line with the Digital Personal Data Protection Act, 2023 and the Information Technology (Reasonable Security Practices and Procedures and Sensitive Personal Data or Information) Rules, 2011, you may access and update your name, saved addresses, and password at any time on your Profile page.",
                `To request a copy of your data, withdraw consent, or ask for deletion of your account and non-statutory personal data, write to ${officerEmail} from your registered email address.`,
            ],
            link: { to: "/profile", label: "Manage your Profile" },
        },
        {
            id: "children",
            title: "Children's privacy",
            body: [
                `${legalName} is intended for individuals aged 18 and above, or minors shopping under the supervision of a parent or legal guardian. If you believe a child has submitted personal data without parental consent, please contact us so we can remove it.`,
            ],
        },
        {
            id: "grievance",
            title: "Updates & Grievance Officer",
            body: [
                "We may update this Privacy Policy periodically to reflect operational or regulatory changes, with the updated date displayed at the top of this page.",
                `In accordance with the Consumer Protection (E-Commerce) Rules, 2020 and IT Rules, for any privacy concern, correction request, or grievance, please contact ${storeProfile.grievanceOfficerName ? `${storeProfile.grievanceOfficerName} (Grievance Officer)` : "our Grievance Officer"} at ${legalName}, ${address} — email ${officerEmail}, phone ${officerPhone} (Monday to Saturday, 9 AM to 7 PM IST). We acknowledge complaints within 48 hours and resolve grievances within applicable statutory timelines.`,
            ],
            link: { to: "/contact", label: "Write to our Grievance Officer" },
        },
    ];

    return (
        <main id="main-content">
            <PageHero
                title="Privacy Policy"
                kicker={`Privacy · ${legalName}`}
                aside={
                    <HangTag tone="white" className="w-56">
                        <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink/70">Updated</p>
                        <p className="display text-[30px] leading-tight mt-1">{UPDATED_DATE}</p>
                        <p className="mt-2 text-[14px] font-semibold text-ink/80">No ad trackers. No card storage.</p>
                    </HangTag>
                }
            >
                How {legalName} collects, uses, protects, and deletes your personal data when you shop with us.
            </PageHero>

            <div className="page-wrap py-14 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
                {/* Summary bill */}
                <aside className="lg:col-span-4 lg:sticky lg:top-28 w-full max-w-[420px]">
                    <Receipt>
                        <ReceiptHead sub="Privacy at a glance" />
                        <ReceiptRule />
                        <dl className="flex flex-col gap-2.5">
                            <ReceiptLine label="Card / UPI PINs" value="Never stored by us" />
                            <ReceiptLine label="Checkout partner" value="Razorpay (PCI-DSS)" />
                            <ReceiptLine label="Data selling" value="Never" />
                            <ReceiptLine label="Ad trackers" value="None" />
                            <ReceiptLine label="Grievance officer" value={officerName} />
                            <ReceiptLine label="Reply time" value="1 working day" />
                        </dl>
                        <ReceiptRule />
                        <p className="text-[14px] text-slate-600 dark:text-slate-300 leading-relaxed">
                            Grievance &amp; data requests:{" "}
                            <a href={`mailto:${officerEmail}`} className="font-bold text-primary dark:text-sign underline underline-offset-4 break-all hover:no-underline">
                                {officerEmail}
                            </a>
                        </p>
                        <ReceiptRule />
                        <ul className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-[14px] font-bold">
                            <li><Link to="/terms" className="inline-flex min-h-[44px] items-center text-primary dark:text-sign underline underline-offset-4 hover:no-underline">Terms of Use</Link></li>
                            <li><Link to="/returns" className="inline-flex min-h-[44px] items-center text-primary dark:text-sign underline underline-offset-4 hover:no-underline">Returns</Link></li>
                            <li><Link to="/shipping" className="inline-flex min-h-[44px] items-center text-primary dark:text-sign underline underline-offset-4 hover:no-underline">Shipping</Link></li>
                            <li><Link to="/contact" className="inline-flex min-h-[44px] items-center text-primary dark:text-sign underline underline-offset-4 hover:no-underline">Contact</Link></li>
                        </ul>
                    </Receipt>
                </aside>

                {/* Sections */}
                <div className="lg:col-span-8 divide-y divide-line">
                    {sections.map((sec, idx) => (
                        <section key={sec.id} id={sec.id} aria-labelledby={`privacy-${sec.id}`} className={idx === 0 ? "pb-9" : "py-9"}>
                            <div className="flex items-baseline gap-3">
                                <span className="text-[13px] font-semibold tabular-nums tracking-[0.14em] text-slate-500 dark:text-slate-400">
                                    {String(idx + 1).padStart(2, "0")}
                                </span>
                                <h2 id={`privacy-${sec.id}`} className="display text-[26px] sm:text-[32px] text-slate-900 dark:text-white">
                                    {sec.title}
                                </h2>
                            </div>
                            <div className="mt-4 space-y-3 text-[15px] sm:text-[16px] leading-relaxed text-slate-600 dark:text-slate-300">
                                {sec.body.map((para, i) => (
                                    <p key={i}>{para}</p>
                                ))}
                            </div>
                            {sec.bullets && (
                                <ul className="mt-4 space-y-2.5 pl-5 list-disc text-[15px] sm:text-[16px] leading-relaxed text-slate-600 dark:text-slate-300">
                                    {sec.bullets.map((item, i) => (
                                        <li key={i}>{item}</li>
                                    ))}
                                </ul>
                            )}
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
