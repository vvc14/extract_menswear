import { useState } from "react";
import { Link } from "react-router-dom";
import { HiOutlinePhone, HiOutlineMail, HiOutlineCheck } from "react-icons/hi";
import { FaWhatsapp, FaInstagram, FaFacebookF, FaYoutube } from "react-icons/fa";
import { Eagle } from "./brand/Logo";
import useStorefrontSettings from "../hooks/useStorefrontSettings";
import API, { apiErrorMessage } from "../services/api";

// Shop details exactly as printed on the Extract signboard.
const PHONES = ["6303087021", "7842244095"];

const LINK_GROUPS = [
    {
        title: "Shop",
        links: [
            { to: "/shirts", label: "Shirts" },
            { to: "/trousers", label: "Trousers" },
            { to: "/#new-arrivals", label: "New arrivals" },
            { to: "/wishlist", label: "Wishlist" },
            { to: "/orders", label: "Track order" },
        ],
    },
    {
        title: "Help",
        links: [
            { to: "/size-guide", label: "Size guide" },
            { to: "/faq", label: "FAQ" },
            { to: "/contact", label: "Contact" },
            { to: "/about", label: "About" },
        ],
    },
    {
        title: "Policies",
        links: [
            { to: "/shipping", label: "Shipping" },
            { to: "/returns", label: "Returns & Refunds" },
            { to: "/terms", label: "Terms of Use" },
            { to: "/privacy", label: "Privacy Policy" },
        ],
    },
];

const formatPhone = (p) => `${p.slice(0, 5)} ${p.slice(5)}`;
const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/;

export default function Footer() {
    const { storeProfile } = useStorefrontSettings();
    const [newsletterEmail, setNewsletterEmail] = useState("");
    const [newsletterState, setNewsletterState] = useState({ status: "idle", message: "" });

    const socials = [
        storeProfile.instagramUrl && { href: storeProfile.instagramUrl, label: "EXTRACT on Instagram", icon: FaInstagram },
        storeProfile.facebookUrl && { href: storeProfile.facebookUrl, label: "EXTRACT on Facebook", icon: FaFacebookF },
        storeProfile.youtubeUrl && { href: storeProfile.youtubeUrl, label: "EXTRACT on YouTube", icon: FaYoutube },
    ].filter(Boolean);

    const whatsappHref = storeProfile.whatsappNumber
        ? `https://wa.me/${storeProfile.whatsappNumber.length === 10 ? `91${storeProfile.whatsappNumber}` : storeProfile.whatsappNumber}`
        : "";

    const handleSubscribe = async (e) => {
        e.preventDefault();
        const email = newsletterEmail.trim().toLowerCase();
        if (!EMAIL_RE.test(email)) {
            setNewsletterState({ status: "error", message: "Enter a valid email address." });
            return;
        }
        setNewsletterState({ status: "submitting", message: "" });
        try {
            const { data } = await API.post("/newsletter/subscribe", { email, source: "footer" });
            setNewsletterEmail("");
            setNewsletterState({ status: "done", message: data?.message || "You're on the list for new stock and offers." });
        } catch (err) {
            setNewsletterState({ status: "error", message: apiErrorMessage(err, "Could not subscribe right now.") });
        }
    };

    return (
        <footer className="board border-t border-line" role="contentinfo">
            <div className="page-wrap pt-10 pb-6 sm:pt-12">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-8">

                    {/* The sign itself + Newsletter */}
                    <div className="lg:col-span-4 min-w-0">
                        <div className="flex items-center gap-3 min-w-0">
                            <Eagle className="h-12 min-[400px]:h-14 sm:h-16 md:h-12 xl:h-16 w-auto text-white shrink-0" />
                            <div className="min-w-0 translate-y-[2px]">
                                <p className="display sign-type text-[32px] min-[400px]:text-[42px] sm:text-[54px] md:text-[38px] xl:text-[50px] tracking-[0.06em]">EXTRACT</p>
                                <p className="mt-1 text-[13px] sm:text-[14px] font-medium tracking-[0.08em] uppercase text-white">
                                    Wholesale &amp; retail
                                </p>
                            </div>
                        </div>
                        <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-white/80">
                            Shirts and trousers from our shop in {storeProfile.officeAddress || "Hyderabad, Telangana"}, delivered anywhere in India. Buying in bulk for a store or an event? Call us for wholesale rates.
                        </p>

                        {/* Newsletter signup */}
                        <form onSubmit={handleSubscribe} className="mt-4 max-w-sm" noValidate>
                            <label htmlFor="footer-newsletter" className="block text-[12px] font-semibold uppercase tracking-[0.12em] text-sign mb-2">
                                New stock &amp; festival offers
                            </label>
                            <div className="flex items-stretch gap-2">
                                <input
                                    id="footer-newsletter"
                                    type="email"
                                    inputMode="email"
                                    autoComplete="email"
                                    placeholder="you@example.com"
                                    value={newsletterEmail}
                                    onChange={(e) => {
                                        setNewsletterEmail(e.target.value);
                                        if (newsletterState.status !== "idle") setNewsletterState({ status: "idle", message: "" });
                                    }}
                                    className="flex-1 min-w-0 min-h-[44px] px-3.5 text-[14px] bg-white/10 text-white placeholder-white/75 border border-control rounded-[8px] outline-none focus:border-sign transition-colors"
                                />
                                <button
                                    type="submit"
                                    disabled={newsletterState.status === "submitting"}
                                    className="min-h-[44px] px-4 rounded-[8px] bg-sign text-ink text-[13px] font-bold uppercase tracking-[0.06em] hover:bg-white transition-colors shrink-0 disabled:opacity-60"
                                >
                                    {newsletterState.status === "submitting" ? "..." : "Join"}
                                </button>
                            </div>
                            {newsletterState.status === "done" && (
                                <p role="status" className="mt-2 flex items-center gap-1.5 text-[13px] text-emerald-700 dark:text-emerald-300 font-medium">
                                    <HiOutlineCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                                    {newsletterState.message}
                                </p>
                            )}
                            {newsletterState.status === "error" && (
                                <p role="alert" className="mt-2 text-[13px] text-rose-600 dark:text-rose-300 font-medium">
                                    {newsletterState.message}
                                </p>
                            )}
                        </form>

                        {socials.length > 0 && (
                            <div className="mt-4 flex items-center gap-2.5" aria-label="Social media links">
                                {socials.map(({ href, label, icon }) => {
                                    const Icon = icon;
                                    return (
                                        <a
                                            key={label}
                                            href={href}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            aria-label={label}
                                            className="w-10 h-10 inline-flex items-center justify-center rounded-full border border-white/25 text-white/85 hover:text-ink hover:bg-sign hover:border-sign transition-colors"
                                        >
                                            <Icon className="w-4 h-4" aria-hidden="true" />
                                        </a>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Wholesale line; every other question goes through Contact */}
                    <div className="lg:col-span-3">
                        <h2 className="text-[14px] font-medium uppercase tracking-[0.08em] text-sign mb-2">Wholesale enquiries</h2>
                        <ul className="flex flex-col">
                            {PHONES.map((p) => (
                                <li key={p}>
                                    <a href={`tel:+91${p}`} className="inline-flex items-center gap-3 min-h-[44px] text-[20px] lg:text-[18px] xl:text-[21px] whitespace-nowrap font-medium tabular-nums text-white hover:text-sign transition-colors" >
                                        <HiOutlinePhone className="w-5 h-5 text-sign shrink-0" aria-hidden="true" />
                                        {formatPhone(p)}
                                    </a>
                                </li>
                            ))}
                            {whatsappHref && (
                                <li>
                                    <a
                                        href={whatsappHref}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-3 min-h-[44px] text-[15px] font-semibold text-emerald-700 dark:text-emerald-300 hover:text-sign transition-colors"
                                    >
                                        <FaWhatsapp className="w-5 h-5 shrink-0" aria-hidden="true" />
                                        WhatsApp shop help
                                    </a>
                                </li>
                            )}
                            <li className="flex items-center gap-3 min-h-[44px] text-[15px] font-semibold text-white/90">
                                <HiOutlineMail className="w-5 h-5 text-sign shrink-0" aria-hidden="true" />
                                <span>
                                    Any other question?{" "}
                                    <Link to="/contact#write" className="tap underline underline-offset-4 hover:text-sign transition-colors">Contact us</Link>
                                </span>
                            </li>
                        </ul>
                    </div>

                    {/* Links */}
                    <div className="md:col-span-2 lg:col-span-5 grid grid-cols-2 sm:grid-cols-3 gap-6">
                        {LINK_GROUPS.map((group) => (
                            <nav key={group.title} aria-label={`${group.title} links`}>
                                <h2 className="text-[14px] font-medium uppercase tracking-[0.08em] text-sign mb-2">{group.title}</h2>
                                <ul className="flex flex-col">
                                    {group.links.map(({ to, label }) => (
                                        <li key={label}>
                                            <Link to={to} className="inline-flex items-center min-h-[44px] lg:min-h-[38px] text-[15px] text-white/85 hover:text-sign hover:underline underline-offset-4 transition-colors">
                                                {label}
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            </nav>
                        ))}
                    </div>
                </div>
            </div>

            <div className="border-t border-line bg-ink dark:bg-[#1c1b19] text-white/75">
                <div className="page-wrap py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pr-16 flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between text-[14px]">
                    <p>© {new Date().getFullYear()} {storeProfile.legalName || "EXTRACT Premium Wear"}, {storeProfile.officeAddress || "Hyderabad"}</p>
                    {storeProfile.gstin && <p className="tabular-nums">GSTIN {storeProfile.gstin}</p>}
                </div>
            </div>
        </footer>
    );
}
