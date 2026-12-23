import { Link } from "react-router-dom";
import { HiOutlinePhone, HiOutlineMail } from "react-icons/hi";
import { Eagle } from "./brand/Logo";

// Shop details exactly as printed on the Extract signboard.
const PHONES = ["6303087021", "7842244095"];
const GSTIN = "36ANOPH4936K1ZI";

const LINK_GROUPS = [
    {
        title: "Shop",
        links: [
            { to: "/shirts", label: "Shirts" },
            { to: "/trousers", label: "Trousers" },
            { to: "/#new-arrivals", label: "New arrivals" },
            { to: "/wishlist", label: "Wishlist" },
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

export default function Footer() {
    return (
        <footer className="board border-t border-line" role="contentinfo">
            <div className="page-wrap pt-14 pb-10 sm:pt-20">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8">

                    {/* The sign itself */}
                    <div className="lg:col-span-4 min-w-0">
                        <div className="flex items-end gap-3 min-w-0">
                            <Eagle className="h-12 min-[400px]:h-14 sm:h-16 lg:h-12 xl:h-16 w-auto text-white shrink-0" />
                            <div className="min-w-0">
                                <p className="display sign-type text-[32px] min-[400px]:text-[42px] sm:text-[54px] lg:text-[38px] xl:text-[50px] tracking-[0.06em]">EXTRACT</p>
                                <p className="mt-1 text-[13px] sm:text-[14px] font-medium tracking-[0.08em] uppercase text-white">
                                    Wholesale &amp; retail
                                </p>
                            </div>
                        </div>
                        <p className="mt-6 max-w-sm text-[15px] leading-relaxed text-white/80">
                            Shirts and trousers from our shop in Hyderabad, delivered anywhere in India. Buying in bulk for a store or an event? Call us for wholesale rates.
                        </p>
                    </div>

                    {/* Wholesale line; every other question goes through Contact */}
                    <div className="lg:col-span-3">
                        <h2 className="text-[14px] font-medium uppercase tracking-[0.08em] text-sign mb-4">Wholesale enquiries</h2>
                        <ul className="flex flex-col gap-2">
                            {PHONES.map((p) => (
                                <li key={p}>
                                    <a href={`tel:+91${p}`} className="inline-flex items-center gap-3 min-h-[44px] text-[20px] lg:text-[18px] xl:text-[21px] whitespace-nowrap font-medium tabular-nums text-white hover:text-sign transition-colors" >
                                        <HiOutlinePhone className="w-5 h-5 text-sign shrink-0" aria-hidden="true" />
                                        {formatPhone(p)}
                                    </a>
                                </li>
                            ))}
                            <li>
                                <Link to="/contact" className="inline-flex items-center gap-3 min-h-[44px] text-[15px] font-semibold text-white/90 hover:text-sign transition-colors">
                                    <HiOutlineMail className="w-5 h-5 text-sign shrink-0" aria-hidden="true" />
                                    Any other question? Contact us
                                </Link>
                            </li>
                        </ul>
                    </div>

                    {/* Links */}
                    <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-3 gap-6">
                        {LINK_GROUPS.map((group) => (
                            <nav key={group.title} aria-label={`${group.title} links`}>
                                <h2 className="text-[14px] font-medium uppercase tracking-[0.08em] text-sign mb-4">{group.title}</h2>
                                <ul className="flex flex-col">
                                    {group.links.map(({ to, label }) => (
                                        <li key={label}>
                                            <Link to={to} className="inline-flex items-center min-h-[44px] text-[15px] text-white/85 hover:text-sign hover:underline underline-offset-4 transition-colors">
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
                <div className="page-wrap py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pr-16 flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between text-[14px]">
                    <p>© {new Date().getFullYear()} EXTRACT Premium Wear, Hyderabad</p>
                    <p className="tabular-nums">GSTIN {GSTIN}</p>
                </div>
            </div>
        </footer>
    );
}
