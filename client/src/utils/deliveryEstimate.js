// Honest Hyderabad-dispatched delivery date estimator by Indian 6-digit PIN code.
// No external courier API needed — computes concrete calendar dates skipping Sunday dispatch
// and respecting a 4:00 PM IST same-day dispatch cutoff.

const PIN_STORAGE_KEY = "extractDeliveryPin";

// Major metro 2-digit PIN prefixes (Delhi NCR, Mumbai, Bengaluru, Chennai, Kolkata, Pune, Ahmedabad)
const METRO_PREFIXES = new Set([
    "11", "12", "20", // Delhi NCR
    "40", "41",       // Mumbai & Pune
    "56",             // Bengaluru
    "60",             // Chennai
    "70",             // Kolkata
    "38",             // Ahmedabad
]);

export function readSavedPin() {
    try {
        const saved = localStorage.getItem(PIN_STORAGE_KEY) || "";
        return /^[1-9]\d{5}$/.test(saved) ? saved : "";
    } catch {
        return "";
    }
}

export function savePin(pin) {
    try {
        if (/^[1-9]\d{5}$/.test(pin)) localStorage.setItem(PIN_STORAGE_KEY, pin);
        else localStorage.removeItem(PIN_STORAGE_KEY);
    } catch {
        /* ignore private-mode storage errors */
    }
}

const istWeekday = (d) =>
    new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "Asia/Kolkata" }).format(d);

function addBusinessDays(startDate, days) {
    const d = new Date(startDate.getTime());
    let added = 0;
    while (added < days) {
        d.setTime(d.getTime() + 24 * 60 * 60 * 1000);
        // Couriers operate Mon–Sat in IST (skip Sunday)
        if (istWeekday(d) !== "Sun") added += 1;
    }
    return d;
}

const fmtShortDate = (d) =>
    new Intl.DateTimeFormat("en-IN", {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: "Asia/Kolkata",
    }).format(d);

export function estimateDeliveryForPin(rawPin, now = new Date()) {
    const pin = String(rawPin || "").trim();
    if (!/^[1-9]\d{5}$/.test(pin)) return null;

    const p3 = pin.slice(0, 3);
    const p2 = pin.slice(0, 2);

    let zone;
    let minDays;
    let maxDays;
    if (p3 === "500" || p3 === "501" || p3 === "502") {
        zone = "Hyderabad & nearby";
        minDays = 1;
        maxDays = 2;
    } else if (p2 === "50" || p2 === "51" || p2 === "52" || p2 === "53") {
        zone = "Telangana & Andhra Pradesh";
        minDays = 2;
        maxDays = 4;
    } else if (METRO_PREFIXES.has(p2)) {
        zone = "Metro delivery";
        minDays = 3;
        maxDays = 5;
    } else {
        zone = "Pan-India delivery";
        minDays = 4;
        maxDays = 7;
    }

    // Current IST hour & weekday: after 4 PM IST or on Sunday, dispatch shifts to the next working day (Mon–Sat)
    const istHour = Number(
        new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }).format(now),
    );
    const todayIst = istWeekday(now);
    const afterCutoff = Number.isFinite(istHour) && istHour >= 16;
    let extraDispatchDay = 0;
    let dispatchNote = "Dispatches today from Hyderabad";
    if (todayIst === "Sun") {
        extraDispatchDay = 1;
        dispatchNote = "Dispatches Monday from Hyderabad";
    } else if (afterCutoff) {
        extraDispatchDay = 1;
        dispatchNote = todayIst === "Sat"
            ? "Dispatches Monday from Hyderabad"
            : "Dispatches tomorrow from Hyderabad";
    }

    const earliest = addBusinessDays(now, minDays + extraDispatchDay);
    const latest = addBusinessDays(now, maxDays + extraDispatchDay);

    return {
        pin,
        zone,
        minDays,
        maxDays,
        earliestText: fmtShortDate(earliest),
        latestText: fmtShortDate(latest),
        rangeLabel: `${fmtShortDate(earliest)} – ${fmtShortDate(latest)}`,
        dispatchNote,
    };
}
