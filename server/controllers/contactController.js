import mongoose from "mongoose";
import Contact, { TICKET_STATUSES } from "../models/Contact.js";
import Counter from "../models/Counter.js";
import { handleError, httpError } from "../utils/httpError.js";
import { validateEmail } from "../utils/emailValidator.js";
import { notifyAdmin, safeSend, awaitOnServerless } from "../services/orderService.js";

const MAX_MESSAGES_PER_EMAIL_PER_HOUR = 3;

const nextTicketNumber = async () => {
    const counter = await Counter.findOneAndUpdate(
        { _id: "ticket" },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: "after" }
    );
    return `TKT-${new Date().getFullYear()}-${String(counter.seq).padStart(6, "0")}`;
};

// Fixed wording only: anyone can type a stranger's email here, so never echo the sender's text to it
const emailTicketNumber = ({ email, ticketNumber }) => {
    const siteBase = (process.env.CLIENT_URL || "https://www.extractmenswear.com").trim().replace(/\/+$/, "");
    return safeSend({
        to: email,
        subject: `We received your message (${ticketNumber})`,
        text: [
            "Thank you for writing to EXTRACT Premium Wear.",
            "",
            `Your ticket number is ${ticketNumber}.`,
            "",
            `To check its status, open ${siteBase}/contact and enter this number with the email address you wrote from.`,
            "",
            "We reply within one working day. If you did not write to us, you can ignore this email.",
        ].join("\n"),
    }, "Ticket number");
};

export const submitContact = async (req, res) => {
    try {
        const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
        const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
        const message = typeof req.body.message === "string" ? req.body.message.trim() : "";
        if (!name || !email || !message) {
            return res.status(400).json({ message: "All fields are required" });
        }
        if (name.length > 100 || email.length > 200 || message.length > 5000) {
            return res.status(400).json({ message: "Your message is too long" });
        }
        const emailCheck = await validateEmail(email);
        if (!emailCheck.valid) {
            return res.status(400).json({ message: emailCheck.message });
        }

        // MongoDB-backed per-recipient throttle across all IPs & instances to prevent victim inbox harassment
        const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
        const recentCount = await Contact.countDocuments({ email, createdAt: { $gte: oneHourAgo } });
        if (recentCount >= MAX_MESSAGES_PER_EMAIL_PER_HOUR) {
            return res.status(429).json({ message: "We already received several recent messages from this email. Please wait before sending another." });
        }

        const contact = await Contact.create({ ticketNumber: await nextTicketNumber(), name, email, message });
        await awaitOnServerless(Promise.all([
            notifyAdmin(
                `${contact.ticketNumber}: New Contact Request from ${name.replace(/[\r\n]+/g, " ")}`,
                `You have received a new message from your website contact form.\n\nTicket: ${contact.ticketNumber}\nName: ${name}\nEmail: ${email}\nMessage:\n${message}`,
                email
            ),
            emailTicketNumber(contact),
        ]));
        res.status(201).json({ message: "Message sent successfully", id: contact._id, ticketNumber: contact.ticketNumber });
    } catch (error) {
        handleError(res, error, "Submit contact");
    }
};

// POST /api/contact/track — status of one ticket; needs the email it was sent from
export const trackContact = async (req, res) => {
    try {
        const ticketNumber = typeof req.body.ticketNumber === "string" ? req.body.ticketNumber.trim().slice(0, 40).toUpperCase() : "";
        const email = typeof req.body.email === "string" ? req.body.email.trim().slice(0, 200).toLowerCase() : "";
        if (!ticketNumber || !email) throw httpError(400, "Please enter both your ticket number and email address.");
        const ticket = await Contact.findOne({ ticketNumber, email }).select("ticketNumber status createdAt updatedAt -_id").lean();
        if (!ticket) throw httpError(404, "No ticket matched that number and email.");
        res.json({
            ...ticket,
            status: ticket.status || "received",
            updatedAt: ticket.updatedAt || ticket.createdAt,
        });
    } catch (error) {
        handleError(res, error, "Track contact");
    }
};

// GET /api/admin/messages — newest first
// shortcut: latest 500 only, add paging when the shop gets more than that
export const getMessages = async (_req, res) => {
    try {
        const rows = await Contact.find().sort({ createdAt: -1, _id: -1 }).limit(500).lean();
        res.json(rows.map((m) => ({
            ...m,
            status: m.status || "received",
            updatedAt: m.updatedAt || m.createdAt,
        })));
    } catch (error) {
        handleError(res, error, "Get messages");
    }
};

// PUT /api/admin/messages/:id
export const updateMessageStatus = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) throw httpError(404, "Message not found");
        const { status } = req.body;
        if (!TICKET_STATUSES.includes(status)) throw httpError(400, "Invalid status");
        const message = await Contact.findByIdAndUpdate(
            req.params.id,
            { $set: { status, updatedAt: new Date() } },
            { returnDocument: "after" }
        ).lean();
        if (!message) throw httpError(404, "Message not found");
        res.json(message);
    } catch (error) {
        handleError(res, error, "Update message");
    }
};
