// The invoice font only has Latin letters (same rule as isInvoiceText in server/utils/pdfGenerator.js)
const PRINTABLE = /^[\x20-\x7E\xA0-\xFF\u2018\u2019\u201C\u201D\u2013\u2014\s]*$/;

export const ADDRESS_LETTERS_MESSAGE = "Please write the name and address in English letters, so they print on your invoice.";

export const addressPrints = (a) => [a.name, a.street, a.city, a.state, a.country].every((v) => PRINTABLE.test(v || ""));
