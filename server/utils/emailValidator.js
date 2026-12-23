import dns from "dns/promises";

/**
 * Blocklist of known disposable/temporary email domains.
 * This list covers the most popular temp mail services.
 */
const DISPOSABLE_DOMAINS = new Set([
    // Major disposable email services
    "tempmail.com", "temp-mail.org", "temp-mail.io", "tempmailo.com",
    "guerrillamail.com", "guerrillamail.net", "guerrillamail.org", "guerrillamail.de",
    "guerrillamailblock.com", "grr.la", "sharklasers.com", "guerrillamail.info",
    "mailinator.com", "mailinator.net", "mailinator2.com", "maildrop.cc",
    "yopmail.com", "yopmail.fr", "yopmail.net", "yopmail.gq",
    "throwaway.email", "throwaway.com",
    "10minutemail.com", "10minutemail.net", "10minutemail.org",
    "minutemail.com", "tempail.com",
    "dispostable.com", "trashmail.com", "trashmail.net", "trashmail.org",
    "trashmail.me", "trashmail.io", "trashymail.com", "trashymail.net",
    "mailnesia.com", "mailnator.com", "mailcatch.com",
    "fakeinbox.com", "fakemail.net", "fakemail.fr",
    "getnada.com", "nada.email", "nada.ltd",
    "mohmal.com", "mohmal.im", "mohmal.in", "mohmal.tech",
    "emailondeck.com", "emailfake.com",
    "crazymailing.com", "mytemp.email",
    "harakirimail.com", "mailsac.com",
    "burnermail.io", "inboxbear.com",
    "tempr.email", "tempmailaddress.com",
    "disposableemailaddresses.emailmiser.com",
    "mailtemp.info", "mailtemp.net",
    "tmpmail.net", "tmpmail.org",
    "getairmail.com", "filzmail.com",
    "discard.email", "discardmail.com", "discardmail.de",
    "spamgourmet.com", "spamgourmet.net",
    "mailexpire.com", "tempinbox.com",
    "emkei.cz", "anonymbox.com",
    "mintemail.com", "emailisvalid.com",
    "trash-mail.com", "trash-me.com",
    "mytrashmail.com", "mt2015.com",
    "thankyou2010.com", "binkmail.com",
    "safetymail.info", "bobmail.info",
    "mailzilla.com", "mailzilla.org",
    "klzlk.com", "mvrht.net",
    "tmail.ws", "tempemails.io",
    "emailna.co", "mailpoof.com",
    "jetable.org", "jetable.com", "jetable.net",
    "spambox.us", "spamfree24.org",
    "spaml.com", "spaml.de",
    "bugmenot.com", "notmailinator.com",
    "mailnull.com", "spamhereplease.com",
    "safetypost.de", "devnullmail.com",
    "mailblocks.com", "tempomail.fr",
    "temporaryinbox.com", "temporaryemail.net",
    "temporarymail.org", "temporarymailaddress.com",
    "tempsky.com", "tempemail.co",
    "tempemail.net", "tempemail.com",
    "mailforspam.com", "guerrillamail.biz",
    "incognitomail.org", "incognitomail.com",
    "anonbox.net", "mytempemail.com",
    "disposable.email", "emailsensei.com",
    "armyspy.com", "cuvox.de", "dayrep.com",
    "einrot.com", "fleckens.hu", "gustr.com",
    "jourrapide.com", "rhyta.com", "superrito.com",
    "teleworm.us", "tmail.com",
    // Russian temp mail
    "mailforspam.com", "tempmail.de", "wegwerfmail.de",
    "wegwerfmail.net", "wegwerfmail.org",
    // Additional common ones
    "sharklasers.com", "spam4.me", "grr.la",
    "pokemail.net", "spam.la",
    "bccto.me", "chacuo.net",
    "027168.com", "10mail.org",
    "33mail.com", "maildrop.cc",
    "mailnesia.com", "receiveee.com",
    "tempmailer.com", "tempmails.net",
]);

/**
 * Check if an email domain is disposable/temporary
 */
function isDisposableDomain(domain) {
    return DISPOSABLE_DOMAINS.has(domain.toLowerCase());
}

/**
 * Verify domain has valid MX (mail exchange) records via DNS lookup.
 * This confirms the domain can actually receive email.
 */
// Short timeouts + 10-minute bounded cache so slow DNS lookups never stall repeated sign-ups
const resolver = new dns.Resolver({ timeout: 4000, tries: 2 });
const mxCache = new Map();
const MX_TTL_MS = 10 * 60 * 1000;
const MX_MAX_ENTRIES = 1000;

async function hasMxRecords(domain) {
    const cached = mxCache.get(domain);
    if (cached && Date.now() < cached.expiresAt) return cached.ok;

    const remember = (ok) => {
        if (mxCache.size >= MX_MAX_ENTRIES && !mxCache.has(domain)) {
            const oldest = mxCache.keys().next().value;
            if (oldest !== undefined) mxCache.delete(oldest);
        }
        mxCache.set(domain, { ok, expiresAt: Date.now() + MX_TTL_MS });
        return ok;
    };

    try {
        const records = await resolver.resolveMx(domain);
        if (records && records.length > 0) return remember(true);
    } catch (err) {
        // The domain definitely doesn't exist
        if (err.code === "ENOTFOUND") return remember(false);
        // Any other DNS problem (timeout, server failure) is ours, not the customer's: don't cache transient failures
        if (err.code !== "ENODATA") return true;
    }
    // No MX record: mail can still be delivered to the domain's address record (RFC 5321 implicit MX)
    try {
        const a = await resolver.resolve4(domain);
        return remember(a.length > 0);
    } catch (err) {
        if (["ENOTFOUND", "ENODATA"].includes(err.code)) return remember(false);
        return true;
    }
}

const BASIC_EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/;

/**
 * Full email validator (format + disposable domain + MX check outside tests).
 * Returns { valid: true } or { valid: false, message: "..." }
 */
export async function validateEmail(rawEmail) {
    const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
    if (!email || email.length > 254 || /[\r\n\0]/.test(email) || !BASIC_EMAIL_RE.test(email)) {
        return { valid: false, message: "Please enter a valid email address." };
    }
    const domain = email.split("@")[1];
    if (isDisposableDomain(domain)) {
        return {
            valid: false,
            message: "Temporary or disposable email addresses are not allowed. Please use a permanent email address.",
        };
    }
    if (process.env.NODE_ENV === "test") {
        return { valid: true };
    }
    return validateEmailDomain(email);
}

/**
 * Validate an email domain:
 * 1. Not a disposable/temp mail provider
 * 2. Has valid MX records (domain can receive mail)
 *
 * Returns { valid: true } or { valid: false, message: "..." }
 */
export async function validateEmailDomain(email) {
    const domain = email.split("@")[1]?.toLowerCase()?.trim();

    if (!domain) {
        return { valid: false, message: "Invalid email address" };
    }

    // Check against disposable domain blocklist
    if (isDisposableDomain(domain)) {
        return {
            valid: false,
            message: "Temporary or disposable email addresses are not allowed. Please use a permanent email address (e.g., Gmail, Outlook, Yahoo).",
        };
    }

    // Verify domain has MX records (can actually receive email)
    const hasMx = await hasMxRecords(domain);
    if (!hasMx) {
        return {
            valid: false,
            message: "This email domain does not exist or cannot receive emails. Please use a valid email address.",
        };
    }

    return { valid: true };
}
