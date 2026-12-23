import { escapeHtml as e } from "./httpError.js";
import { trackingUrlFor } from "./storeProfile.js";

const STORE = {
    name: process.env.STORE_NAME || "EXTRACT",
    legalName: process.env.STORE_LEGAL_NAME || "EXTRACT Premium Wear",
    address: process.env.STORE_ADDRESS || "Hyderabad, Telangana",
    gstin: process.env.STORE_GSTIN || "36AN2PL8138D1ZP",
    email: process.env.STORE_EMAIL || "support@extractmenswear.com",
    phones: process.env.STORE_PHONES || "+91 63030 87021 / 78422 44095",
};

const resolveStore = (override) => (override ? {
    ...STORE,
    legalName: override.legalName || STORE.legalName,
    address: override.officeAddress || STORE.address,
    gstin: override.gstin || STORE.gstin,
    email: override.grievanceOfficerEmail || STORE.email,
} : STORE);

const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`;
const rs = (n) => `Rs. ${Number(n || 0).toLocaleString("en-IN")}`;

const formatDateIST = (value) => {
    if (!value) return "—";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "—";
    return new Intl.DateTimeFormat("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Kolkata",
    }).format(d);
};

const formatAddressOneLine = (addr) => {
    if (!addr) return "";
    const parts = [
        addr.street,
        [addr.city, addr.state].filter(Boolean).join(", "),
        addr.pincode,
    ].filter(Boolean);
    return parts.join(" · ");
};

// Tailored warm-ivory and ink shell matching EXTRACT's storefront and tax invoice PDF.
const shell = (inner, storeOverride) => {
    const st = resolveStore(storeOverride);
    return `
    <div style="background:#f7f5f0;padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1c1a17">
        <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e6e1d7;border-top:3px solid #1c1a17">
            <div style="background:#f7f5f0;padding:26px 28px 22px;text-align:center;border-bottom:1px solid #e6e1d7">
                <h1 style="margin:0;color:#1c1a17;font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:400;letter-spacing:0.28em;padding-left:0.28em">${e(st.name)}</h1>
                <p style="margin:6px 0 0;color:#4d4943;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.22em">Premium Wear &middot; Hyderabad</p>
                <p style="margin:4px 0 0;color:#787268;font-size:11px;letter-spacing:0.06em">GSTIN ${e(st.gstin)}</p>
            </div>
            <div style="padding:28px">${inner}</div>
            <div style="background:#f7f5f0;border-top:1px solid #e6e1d7;padding:18px 28px;text-align:center">
                <p style="margin:0;font-size:12px;color:#4d4943">7-day returns from delivery &middot; All prices are inclusive of applicable GST.</p>
                <p style="margin:6px 0 0;font-size:11px;color:#787268">${e(st.legalName)} &middot; ${e(st.address)} &middot; ${e(st.email)} &middot; ${e(st.phones)}</p>
            </div>
        </div>
    </div>`;
};

export const buildOrderConfirmationHtml = (order, storeOverride) => {
    const items = order.items || [];
    const itemRows = items
        .map(
            (i) => `<tr>
                    <td style="padding:11px 12px;border-bottom:1px solid #e6e1d7;font-size:14px;color:#1c1a17;vertical-align:top">
                        <div style="font-weight:600;line-height:1.35">${e(i.name)}</div>
                        <div style="font-size:12px;color:#787268;margin-top:2px">${i.size ? `Size ${e(i.size)} &middot; ` : ""}${inr(i.price)} each</div>
                    </td>
                    <td style="padding:11px 12px;border-bottom:1px solid #e6e1d7;font-size:14px;color:#4d4943;text-align:center;vertical-align:top">${e(i.quantity)}</td>
                    <td style="padding:11px 12px;border-bottom:1px solid #e6e1d7;font-size:14px;font-weight:600;color:#1c1a17;text-align:right;vertical-align:top;white-space:nowrap">${inr(i.price * i.quantity)}</td>
                </tr>`
        )
        .join("");

    const shipping = Number(order.shipping || 0);
    const codFee = Number(order.codFee || 0);
    const discount = Number(order.discountAmount || 0);
    const totalAmount = Number(order.totalAmount || 0);
    const subtotal = totalAmount + discount;
    const grandTotal = totalAmount + shipping + codFee;
    const isCod = order.paymentMethod === "cod";
    const addressLine = formatAddressOneLine(order.shippingAddress);

    return shell(`
            <div style="margin-bottom:24px">
                <p style="margin:0 0 6px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.18em;color:#787268">Order confirmed</p>
                <h2 style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:26px;font-weight:400;color:#1c1a17;line-height:1.2">Thank you, ${e(order.userName || "Customer")}.</h2>
                <p style="margin:8px 0 0;font-size:14px;line-height:1.6;color:#4d4943">${isCod ? "Your Cash on Delivery order is confirmed and being packed. Please keep the payable amount ready at delivery. Your tax invoice PDF is attached." : "We have received your payment and are packing your order. Your tax invoice PDF is attached to this email."}</p>
            </div>
            <div style="background:#f7f5f0;border:1px solid #e6e1d7;padding:14px 16px;margin-bottom:24px">
                <table style="width:100%;border-collapse:collapse">
                    <tr>
                        <td style="font-size:12px;color:#787268;padding:4px 0;text-transform:uppercase;letter-spacing:0.08em">Invoice No.</td>
                        <td style="font-size:13px;font-weight:700;color:#1c1a17;text-align:right;padding:4px 0">${e(order.invoiceNumber || "—")}</td>
                    </tr>
                    <tr>
                        <td style="font-size:12px;color:#787268;padding:4px 0;text-transform:uppercase;letter-spacing:0.08em">Date (IST)</td>
                        <td style="font-size:13px;font-weight:600;color:#1c1a17;text-align:right;padding:4px 0">${e(formatDateIST(order.paidAt || order.createdAt))}</td>
                    </tr>
                    <tr>
                        <td style="font-size:12px;color:#787268;padding:4px 0;text-transform:uppercase;letter-spacing:0.08em">${isCod ? "Payment Mode" : "Payment ID"}</td>
                        <td style="font-size:13px;font-weight:600;color:#1c1a17;text-align:right;padding:4px 0">${e(isCod ? "Cash on Delivery" : (order.razorpayPaymentId || "—"))}</td>
                    </tr>
                    ${addressLine ? `<tr>
                        <td style="font-size:12px;color:#787268;padding:4px 12px 4px 0;text-transform:uppercase;letter-spacing:0.08em;vertical-align:top;white-space:nowrap">Deliver to</td>
                        <td style="font-size:13px;color:#1c1a17;text-align:right;padding:4px 0;line-height:1.45">${e(addressLine)}</td>
                    </tr>` : ""}
                </table>
            </div>
            <table style="width:100%;border-collapse:collapse;margin-bottom:20px">
                <thead>
                    <tr style="background:#f7f5f0;border-top:1px solid #1c1a17;border-bottom:1px solid #1c1a17">
                        <th style="padding:10px 12px;text-align:left;font-size:11px;font-weight:700;color:#1c1a17;text-transform:uppercase;letter-spacing:0.1em">Item</th>
                        <th style="padding:10px 12px;text-align:center;font-size:11px;font-weight:700;color:#1c1a17;text-transform:uppercase;letter-spacing:0.1em">Qty</th>
                        <th style="padding:10px 12px;text-align:right;font-size:11px;font-weight:700;color:#1c1a17;text-transform:uppercase;letter-spacing:0.1em">Amount</th>
                    </tr>
                </thead>
                <tbody>${itemRows}</tbody>
            </table>
            <table style="width:100%;max-width:290px;margin-left:auto;border-collapse:collapse">
                <tr>
                    <td style="padding:4px 0;font-size:14px;color:#4d4943">Items subtotal</td>
                    <td style="padding:4px 0;font-size:14px;font-weight:600;color:#1c1a17;text-align:right;white-space:nowrap">${inr(subtotal)}</td>
                </tr>
                ${discount ? `<tr>
                    <td style="padding:4px 0;font-size:14px;color:#4d4943">Discount${order.couponCode ? ` (${e(order.couponCode)})` : ""}</td>
                    <td style="padding:4px 0;font-size:14px;font-weight:600;color:#9c2a21;text-align:right;white-space:nowrap">-${inr(discount)}</td>
                </tr>` : ""}
                <tr>
                    <td style="padding:4px 0;font-size:14px;color:#4d4943">Delivery</td>
                    <td style="padding:4px 0;font-size:14px;font-weight:600;color:#1c1a17;text-align:right;white-space:nowrap">${shipping === 0 ? "Free" : inr(shipping)}</td>
                </tr>
                ${codFee ? `<tr>
                    <td style="padding:4px 0 10px;font-size:14px;color:#4d4943">COD handling fee</td>
                    <td style="padding:4px 0 10px;font-size:14px;font-weight:600;color:#1c1a17;text-align:right;white-space:nowrap">${inr(codFee)}</td>
                </tr>` : ""}
                <tr style="background:#f7f5f0;border-top:1px solid #1c1a17;border-bottom:2px solid #1c1a17">
                    <td style="padding:10px 10px;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.1em;color:#1c1a17">${isCod ? "Payable on delivery" : "Total paid"}</td>
                    <td style="padding:10px 10px;font-size:17px;font-weight:700;color:#1c1a17;text-align:right;white-space:nowrap">${inr(grandTotal)}</td>
                </tr>
            </table>
            <p style="margin:8px 0 0;text-align:right;font-size:11px;color:#787268">Inclusive of applicable GST</p>`, storeOverride);
};

// `paragraphs` are plain strings; they are escaped here, so callers must not pass HTML.
export const buildStatusEmailHtml = (order, title, paragraphs, storeOverride, extra = {}) => {
    const body = paragraphs
        .filter(Boolean)
        .map((p) => `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#34312c">${e(p).replace(/\n/g, "<br/>")}</p>`)
        .join("");
    const grandTotal = Number(order.totalAmount || 0) + Number(order.shipping || 0) + Number(order.codFee || 0);
    const trackUrl = order.trackingNumber ? trackingUrlFor(order.carrierName, order.trackingNumber) : "";
    const ctaHtml = extra.ctaUrl && extra.ctaLabel
        ? `<div style="margin-top:20px;text-align:center"><a href="${e(extra.ctaUrl)}" style="display:inline-block;background:#1c1a17;color:#f7f5f0;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;padding:12px 24px">${e(extra.ctaLabel)}</a></div>`
        : "";
    return shell(`
            <h2 style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:400;color:#1c1a17;line-height:1.25">${e(title)}</h2>
            ${body}
            <div style="background:#f7f5f0;border:1px solid #e6e1d7;padding:14px 16px;margin-top:18px">
                <table style="width:100%;border-collapse:collapse">
                    <tr>
                        <td style="font-size:12px;color:#787268;padding:3px 0;text-transform:uppercase;letter-spacing:0.08em">Invoice</td>
                        <td style="font-size:13px;font-weight:700;color:#1c1a17;text-align:right;padding:3px 0">${e(order.invoiceNumber || "—")}</td>
                    </tr>
                    <tr>
                        <td style="font-size:12px;color:#787268;padding:3px 0;text-transform:uppercase;letter-spacing:0.08em">Order total</td>
                        <td style="font-size:13px;font-weight:700;color:#1c1a17;text-align:right;padding:3px 0">${inr(grandTotal)}</td>
                    </tr>
                    ${order.trackingNumber ? `<tr>
                        <td style="font-size:12px;color:#787268;padding:3px 0;text-transform:uppercase;letter-spacing:0.08em">Tracking</td>
                        <td style="font-size:13px;font-weight:600;color:#1c1a17;text-align:right;padding:3px 0">${trackUrl ? `<a href="${e(trackUrl)}" style="color:#1c1a17;text-decoration:underline">${e([order.carrierName, order.trackingNumber].filter(Boolean).join(" · "))}</a>` : e([order.carrierName, order.trackingNumber].filter(Boolean).join(" · "))}</td>
                    </tr>` : ""}
                </table>
            </div>${ctaHtml}`, storeOverride);
};

// ─── Plain-text versions (sent alongside the HTML; improves deliverability and accessibility) ───
export const buildOrderConfirmationText = (order, storeOverride) => {
    const st = resolveStore(storeOverride);
    const items = order.items || [];
    const shipping = Number(order.shipping || 0);
    const codFee = Number(order.codFee || 0);
    const discount = Number(order.discountAmount || 0);
    const totalAmount = Number(order.totalAmount || 0);
    const isCod = order.paymentMethod === "cod";
    const addressLine = formatAddressOneLine(order.shippingAddress);
    const lines = items.map((i) => `- ${i.name}${i.size ? ` (Size ${i.size})` : ""} x${i.quantity}: ${rs(i.price * i.quantity)}`);

    return [
        `${st.legalName} — Tax Invoice Confirmation`,
        `GSTIN: ${st.gstin}`,
        "",
        `Hi ${order.userName || "there"},`,
        "",
        isCod
            ? "Thank you for your Cash on Delivery order. Your tax invoice PDF is attached."
            : "Thank you for your order. Your payment was received and your tax invoice PDF is attached.",
        "",
        `Invoice No.: ${order.invoiceNumber || "-"}`,
        `Date (IST): ${formatDateIST(order.paidAt || order.createdAt)}`,
        isCod ? "Payment Mode: Cash on Delivery" : `Payment ID: ${order.razorpayPaymentId || "-"}`,
        addressLine ? `Deliver to: ${addressLine}` : null,
        "",
        ...lines,
        "",
        `Items subtotal: ${rs(totalAmount + discount)}`,
        discount ? `Discount${order.couponCode ? ` (${order.couponCode})` : ""}: -${rs(discount)}` : null,
        `Delivery: ${shipping === 0 ? "Free" : rs(shipping)}`,
        codFee ? `COD handling fee: ${rs(codFee)}` : null,
        `${isCod ? "Payable on delivery" : "Total paid"}: ${rs(totalAmount + shipping + codFee)} (inclusive of applicable GST)`,
        "",
        "Returns are available within 7 days of delivery.",
        `${st.legalName}, ${st.address} | ${st.email} | ${st.phones}`,
    ].filter((l) => l !== null).join("\n");
};

export const buildStatusEmailText = (order, title, paragraphs, storeOverride, extra = {}) => {
    const st = resolveStore(storeOverride);
    const trackUrl = order.trackingNumber ? trackingUrlFor(order.carrierName, order.trackingNumber) : "";
    return [
        title,
        "",
        ...paragraphs.filter(Boolean),
        "",
        `Invoice: ${order.invoiceNumber || "-"}`,
        `Order total: ${rs(Number(order.totalAmount || 0) + Number(order.shipping || 0) + Number(order.codFee || 0))}`,
        order.trackingNumber ? `Tracking: ${[order.carrierName, order.trackingNumber].filter(Boolean).join(" · ")}${trackUrl ? ` (${trackUrl})` : ""}` : null,
        extra.ctaUrl && extra.ctaLabel ? `${extra.ctaLabel}: ${extra.ctaUrl}` : null,
        "",
        `${st.legalName} · GSTIN ${st.gstin}`,
        `${st.email} | ${st.phones}`,
    ].filter((l) => l !== null).join("\n");
};
