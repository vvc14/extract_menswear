import mongoose from "mongoose";

const stockAlertSchema = new mongoose.Schema({
    productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
    size: { type: String, trim: true, uppercase: true, default: "" },
    email: { type: String, required: true, trim: true, lowercase: true },
    notified: { type: Boolean, default: false },
    claimedUntil: { type: Date, default: null }, // short lease while SMTP send is in flight
    attempts: { type: Number, default: 0 }, // failed sends
    lastFailedAt: Date,
    createdAt: { type: Date, default: Date.now },
});

stockAlertSchema.index({ productId: 1, size: 1, email: 1 }, { unique: true });
stockAlertSchema.index({ productId: 1, notified: 1 });

export default mongoose.model("StockAlert", stockAlertSchema);
