import mongoose from "mongoose";

const subscriberSchema = new mongoose.Schema({
    email: { type: String, required: true, trim: true, lowercase: true, unique: true },
    source: { type: String, trim: true, default: "footer" },
    subscribedAt: { type: Date, default: Date.now },
});

subscriberSchema.index({ subscribedAt: -1 });

export default mongoose.model("Subscriber", subscriberSchema);
