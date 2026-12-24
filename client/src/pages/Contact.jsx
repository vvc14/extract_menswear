import { useState } from "react";
import { Link } from "react-router-dom";
import { HiOutlineMail, HiOutlineClock, HiOutlinePhone, HiOutlineCheck, HiOutlineLocationMarker } from "react-icons/hi";
import { FaWhatsapp } from "react-icons/fa";
import API, { apiErrorMessage } from "../services/api";
import { Eagle } from "../components/brand/Logo";
import useStorefrontSettings from "../hooks/useStorefrontSettings";
import { TICKET_STATUS } from "../utils/ticketStatus";
import usePageTitle, { breadcrumbLd } from "../hooks/usePageTitle";

const CONTACT_LD = breadcrumbLd([{ name: "Home", path: "/" }, { name: "Contact", path: "/contact" }]);

const PHONES = ["6303087021", "7842244095"];

const inputCls =
    "w-full px-4 py-3.5 border border-line  text-[16px] text-slate-900 dark:text-white placeholder-slate-500 dark:placeholder-slate-400 bg-white dark:bg-slate-900 outline-none focus:border-primary dark:focus:border-sign   transition-shadow";

const formatDate = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

function TicketCheck() {
    const [ticketNumber, setTicketNumber] = useState("");
    const [email, setEmail] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [ticket, setTicket] = useState(null);

    const handleCheck = async (e) => {
        e.preventDefault();
        if (busy) return;
        const trimmedTicket = ticketNumber.trim();
        const trimmedEmail = email.trim();
        if (!trimmedTicket || !trimmedEmail) {
            setError("Please enter both your ticket number and email address.");
            return;
        }
        setBusy(true);
        setError("");
        setTicket(null);
        try {
            const { data } = await API.post("/contact/track", { ticketNumber: trimmedTicket, email: trimmedEmail });
            setTicket(data);
        } catch (err) {
            setError(apiErrorMessage(err, "Could not check that ticket. Please try again."));
        } finally {
            setBusy(false);
        }
    };

    return (
        <section aria-labelledby="ticket-heading" className="mt-10 pt-8 border-t border-line">
            <h2 id="ticket-heading" className="display text-[26px] sm:text-[32px] text-slate-900 dark:text-white mb-2">Check a ticket</h2>
            <p className="text-[15px] text-slate-600 dark:text-slate-400 mb-6">Already wrote to us? See where your message stands.</p>
            <form className="flex flex-col gap-5" onSubmit={handleCheck}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                        <label className="block text-[14px] font-bold text-slate-800 dark:text-slate-200 mb-2" htmlFor="ticket-number">Ticket number</label>
                        <input id="ticket-number" type="text" placeholder="TKT-2026-000001" required maxLength={40} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                            value={ticketNumber} onChange={(e) => setTicketNumber(e.target.value)} className={`${inputCls} uppercase font-mono`} />
                    </div>
                    <div>
                        <label className="block text-[14px] font-bold text-slate-800 dark:text-slate-200 mb-2" htmlFor="ticket-email">Email you wrote from</label>
                        <input id="ticket-email" type="email" placeholder="email@example.com" required maxLength={200} autoComplete="email"
                            value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
                    </div>
                </div>
                <button type="submit" disabled={busy} className="btn-primary w-full sm:w-auto sm:self-start text-[16px]">
                    {busy ? "Checking..." : "Check status"}
                </button>
            </form>
            {error && <p role="alert" className="mt-5 p-3 text-[15px] font-semibold text-rose-600 dark:text-rose-400 border border-rose-500 bg-rose-50 dark:bg-rose-500/10">{error}</p>}
            {ticket && (
                <div role="status" className="mt-5 border border-line p-5 text-[15px] text-slate-700 dark:text-slate-300">
                    <p className="text-[18px] font-medium text-slate-900 dark:text-white">{ticket.ticketNumber}: {TICKET_STATUS[ticket.status] || ticket.status}</p>
                    <p className="mt-1">Sent {formatDate(ticket.createdAt)}. Last updated {formatDate(ticket.updatedAt || ticket.createdAt)}.</p>
                </div>
            )}
        </section>
    );
}

export default function Contact() {
    usePageTitle("Contact", {
        canonical: "/contact",
        description: "Contact EXTRACT Premium Wear in Hyderabad for order help, returns, sizing questions, or wholesale menswear enquiries.",
        jsonLd: CONTACT_LD,
    });
    const { storeProfile } = useStorefrontSettings();
    const supportEmail = storeProfile.grievanceOfficerEmail || "support@extractmenswear.com";
    const whatsappHref = storeProfile.whatsappNumber
        ? `https://wa.me/${storeProfile.whatsappNumber.length === 10 ? `91${storeProfile.whatsappNumber}` : storeProfile.whatsappNumber}`
        : "";
    const [formData, setFormData] = useState({ name: "", email: "", message: "" });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [sentTicket, setSentTicket] = useState("");

    const emailPattern = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/;

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (loading) return;
        setError("");

        const payload = {
            name: formData.name.trim(),
            email: formData.email.trim(),
            message: formData.message.trim(),
        };
        if (!payload.name) {
            setError("Please enter your name.");
            return;
        }
        if (!emailPattern.test(payload.email)) {
            setError("That email address does not look right. Check it and try again.");
            return;
        }
        if (!payload.message) {
            setError("Please write a short message before sending.");
            return;
        }

        setLoading(true);
        try {
            const { data } = await API.post("/contact", payload);
            setSentTicket(data.ticketNumber);
            setFormData({ name: "", email: "", message: "" });
        } catch (err) {
            setError(apiErrorMessage(err, "Your message did not send. Please try again."));
        } finally {
            setLoading(false);
        }
    };

    return (
        <main id="main-content">
            {/* Hero */}
            <section className="board border-b border-line">
                <div className="page-wrap py-14 sm:py-20">
                    <nav aria-label="Breadcrumb" className="mb-8 text-[14px] font-semibold text-white/80">
                        <Link to="/" className="hover:text-sign underline-offset-4 hover:underline tap">Home</Link>
                        <span className="mx-2" aria-hidden="true">/</span>
                        <span aria-current="page" className="text-white">Contact</span>
                    </nav>
                    <h1 className="display text-[48px] sm:text-[84px]">
                        <span className="text-white">Write </span>
                        <span className="sign-type">to us.</span>
                    </h1>
                    <p className="mt-6 max-w-xl text-[17px] sm:text-[19px] text-white/90">
                        A size question, an order that has not arrived, a return: send it here and we reply within one working day. The phone numbers are for wholesale orders only.
                    </p>
                </div>
            </section>

            <section className="bg-slate-50 dark:bg-[var(--page-alt)]">
                <div className="page-wrap py-14 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14">

                    {/* The shop's visiting card: everything needed to reach the counter */}
                    <div className="lg:col-span-5">
                        <h2 className="sr-only">Shop details</h2>
                        <div className="bolted board @container border border-line px-4 pt-8 pb-6 sm:px-7 sm:pt-9">
                            <div className="flex items-center gap-2.5 sm:gap-3 pb-5 border-b border-white/25 min-w-0">
                                <Eagle className="w-10 min-[360px]:w-12 xl:w-14 h-auto text-white shrink-0" />
                                <div className="leading-none min-w-0">
                                    <p className="logo-word text-[clamp(18px,7.2cqi,32px)] !tracking-[0.22em] !mr-[-0.22em] xl:!tracking-[0.3em] xl:!mr-[-0.3em] whitespace-nowrap">EXTRACT</p>
                                    <p className="logo-tag text-[9px] sm:text-[10px]">PREMIUM WEAR</p>
                                </div>
                            </div>

                            <p className="mt-5 text-[14px] font-medium uppercase tracking-[0.08em] text-sign">Wholesale enquiries</p>
                            <ul className="mt-3 flex flex-col gap-3">
                                {PHONES.map((p) => (
                                    <li key={p}>
                                        <a href={`tel:+91${p}`} className="flex items-center gap-3 min-h-[56px] px-4 bg-sign text-ink border border-line text-[20px] min-[360px]:text-[24px] sm:text-[28px] whitespace-nowrap font-medium tabular-nums transition-transform" >
                                            <HiOutlinePhone className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" aria-hidden="true" />
                                            {p.slice(0, 5)} {p.slice(5)}
                                        </a>
                                    </li>
                                ))}
                            </ul>

                            {whatsappHref && (
                                <a
                                    href={whatsappHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="mt-4 flex items-center justify-center gap-2.5 min-h-[48px] px-4 rounded-[8px] bg-emerald-600 hover:bg-emerald-700 text-[#ffffff] text-[15px] font-bold transition-colors"
                                >
                                    <FaWhatsapp className="w-5 h-5 shrink-0" aria-hidden="true" />
                                    Chat on WhatsApp
                                </a>
                            )}

                            <dl className="mt-6 grid grid-cols-1 gap-5 text-white">
                                <div className="flex gap-3">
                                    <dt><HiOutlineLocationMarker className="w-5 h-5 text-sign mt-0.5" aria-hidden="true" /><span className="sr-only">Shop address</span></dt>
                                    <dd className="text-[15px] font-semibold text-white/95">{storeProfile.officeAddress || "Hyderabad, Telangana, India"}</dd>
                                </div>
                                <div className="flex gap-3">
                                    <dt><HiOutlineClock className="w-5 h-5 text-sign mt-0.5" aria-hidden="true" /><span className="sr-only">Shop hours</span></dt>
                                    <dd className="text-[16px] font-bold">Monday to Saturday, 9 AM to 7 PM</dd>
                                </div>
                                <div className="flex gap-3">
                                    <dt><HiOutlineMail className="w-5 h-5 text-sign mt-0.5" aria-hidden="true" /><span className="sr-only">Email</span></dt>
                                    <dd>
                                        <a href={`mailto:${supportEmail}`} className="tap text-[16px] font-bold underline underline-offset-4 break-all hover:text-sign">{supportEmail}</a>
                                        <p className="mt-1 text-[14px] text-white/85">Replies within one working day.</p>
                                        {storeProfile.grievanceOfficerName && (
                                            <p className="mt-1.5 text-[13px] text-white/75">
                                                Grievance Officer: {storeProfile.grievanceOfficerName}
                                            </p>
                                        )}
                                    </dd>
                                </div>
                            </dl>
                        </div>
                    </div>

                    {/* Form */}
                    <div id="write" className="scroll-mt-24 lg:col-span-7 bg-white dark:bg-slate-900 p-6 sm:p-10">
                        <h2 className="display text-[32px] sm:text-[40px] text-slate-900 dark:text-white mb-2">Send a note</h2>
                        <p className="text-[15px] text-slate-600 dark:text-slate-400 mb-8">Goes straight to the shop inbox.</p>

                        {sentTicket ? (
                            <div className="border border-emerald bg-emerald/10 p-6" role="status">
                                <p className="flex items-center gap-2 text-[18px] font-medium text-slate-900 dark:text-white">
                                    <HiOutlineCheck className="w-6 h-6 text-emerald" aria-hidden="true" /> Message sent
                                </p>
                                <p className="mt-3 text-[15px] text-slate-700 dark:text-slate-300">Your ticket number</p>
                                <p className="text-[22px] font-bold tabular-nums text-slate-900 dark:text-white">{sentTicket}</p>
                                <p className="mt-3 text-[15px] text-slate-700 dark:text-slate-300">We are also emailing you this number. Use it to check the status below. We will reply to your email within one working day.</p>
                                <button type="button" onClick={() => setSentTicket("")} className="mt-4 text-[15px] font-bold underline underline-offset-4 text-primary dark:text-sign min-h-[44px]">Write another</button>
                            </div>
                        ) : (
                            <form className="flex flex-col gap-6" onSubmit={handleSubmit} noValidate={false}>
                                {error && (
                                    <p role="alert" className="p-3 text-[15px] font-semibold text-rose-600 dark:text-rose-400 border border-rose-500 bg-rose-50 dark:bg-rose-500/10">{error}</p>
                                )}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                                    <div>
                                        <label className="block text-[14px] font-bold text-slate-800 dark:text-slate-200 mb-2" htmlFor="name">Your name</label>
                                        <input id="name" type="text" placeholder="Your name" required maxLength={100} autoComplete="name"
                                            value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                            className={inputCls} />
                                    </div>
                                    <div>
                                        <label className="block text-[14px] font-bold text-slate-800 dark:text-slate-200 mb-2" htmlFor="email">Email</label>
                                        <input id="email" type="email" placeholder="email@example.com" required maxLength={200} autoComplete="email"
                                            value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                                            className={inputCls} />
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-[14px] font-bold text-slate-800 dark:text-slate-200 mb-2" htmlFor="message">Message</label>
                                    <textarea id="message" rows={6} placeholder="Order number, size question, bulk enquiry..." required maxLength={5000}
                                        value={formData.message} onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                                        className={`${inputCls} resize-y`} />
                                </div>
                                <button type="submit" disabled={loading} className="btn-primary w-full sm:w-auto sm:self-start text-[16px]">
                                    {loading ? "Sending..." : "Send message"}
                                </button>
                            </form>
                        )}
                        <TicketCheck />
                    </div>
                </div>
            </section>
        </main>
    );
}
