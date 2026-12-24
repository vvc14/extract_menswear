import mongoose from "mongoose";

export const TICKET_STATUSES = ["received", "in_progress", "resolved"];

const contactSchema = new mongoose.Schema({
    // Messages sent before tickets existed have no number
    ticketNumber: { type: String },
    status: { type: String, enum: TICKET_STATUSES, default: "received" },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    message: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
});

contactSchema.index(
    { ticketNumber: 1 },
    { unique: true, partialFilterExpression: { ticketNumber: { $type: "string" } } }
);
contactSchema.index({ createdAt: -1, _id: -1 });
contactSchema.index({ email: 1, createdAt: -1 });

export default mongoose.model("Contact", contactSchema);
