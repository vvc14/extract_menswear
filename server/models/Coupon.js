import mongoose from "mongoose";

const couponSchema = new mongoose.Schema(
    {
        code: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            uppercase: true,
        },
        discountType: {
            type: String,
            enum: ["percentage", "fixed"],
            required: true,
        },
        discountValue: {
            type: Number,
            required: true,
            min: 0,
        },
        minOrderValue: {
            type: Number,
            default: 0,
        },
        isActive: {
            type: Boolean,
            default: true,
        },
        usageLimit: {
            type: Number,
            default: null, // null means unlimited
        },
        usedCount: {
            type: Number,
            default: 0,
        },
        expiryDate: {
            type: Date,
            default: null, // null means never expires
        },
        // Listed on the public coupons endpoint / cart suggestions when true
        isPublic: {
            type: Boolean,
            default: true,
        },
        oncePerUser: {
            type: Boolean,
            default: false,
        },
        usedBy: [{
            type: mongoose.Schema.Types.ObjectId,
            ref: "User"
        }],
    },
    { timestamps: true }
);

couponSchema.index({ isActive: 1, isPublic: 1, createdAt: -1 });
couponSchema.index({ createdAt: -1 });

export default mongoose.model("Coupon", couponSchema);
