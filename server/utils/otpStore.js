import crypto from "crypto";
import Otp from "../models/Otp.js";

// OTPs live in MongoDB (hashed) so they survive restarts and work across instances.
// Signup and password-reset codes are stored under separate keys.

const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const MAX_ATTEMPTS = 5;
const COOLDOWN_MS = 60 * 1000; // 1 minute between resends

const keyFor = (email, purpose) => `${purpose}:${email.toLowerCase().trim()}`;
const hashOtp = (key, otp) =>
    crypto.createHmac("sha256", process.env.JWT_SECRET).update(`otp:${key}:${String(otp)}`).digest("hex");

export function generateOtp() {
    return String(crypto.randomInt(100000, 1000000)); // 6-digit, CSPRNG
}

export async function saveOtp(email, otp, purpose) {
    const key = keyFor(email, purpose);
    const now = Date.now();
    // Replace only an expired or cooled-down code. A live one makes the upsert hit the unique key,
    // so two requests at the same moment can't both send a code.
    try {
        await Otp.updateOne(
            { key, $or: [{ expiresAt: { $lte: new Date(now) } }, { createdAt: { $lte: new Date(now - COOLDOWN_MS) } }] },
            { $set: { otpHash: hashOtp(key, otp), attempts: 0, createdAt: new Date(now), expiresAt: new Date(now + OTP_EXPIRY_MS) } },
            { upsert: true }
        );
    } catch (err) {
        if (err?.code === 11000) return { error: "Please wait before requesting another code" };
        throw err;
    }
    return { success: true };
}

export async function verifyOtp(email, otp, purpose) {
    const key = keyFor(email, purpose);
    // Claim an attempt and read the code in one step, so parallel guesses can't all see "0 used"
    const entry = await Otp.findOneAndUpdate(
        { key, attempts: { $lt: MAX_ATTEMPTS }, expiresAt: { $gt: new Date() } },
        { $inc: { attempts: 1 } },
        { returnDocument: "after" }
    );

    if (!entry) {
        const stale = await Otp.findOne({ key }).lean();
        if (stale && stale.expiresAt > new Date()) {
            // Keep the locked doc in place until COOLDOWN_MS elapses so brute-forcing cannot bypass the resend cooldown
            return { valid: false, message: "Too many attempts. Please request a new code." };
        }
        return { valid: false, message: "Verification code expired. Please request a new one." };
    }
    const attemptsUsed = entry.attempts;

    const expected = Buffer.from(entry.otpHash, "hex");
    const given = Buffer.from(hashOtp(key, String(otp ?? "").trim()), "hex");
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
        return { valid: false, message: `Invalid code. ${Math.max(0, MAX_ATTEMPTS - attemptsUsed)} attempts remaining.` };
    }

    const deleted = await Otp.deleteOne({ _id: entry._id });
    if (deleted.deletedCount !== 1) {
        return { valid: false, message: "Verification code already used. Please request a new one." };
    }
    return { valid: true };
}

export async function clearOtp(email, purpose) {
    await Otp.deleteOne({ key: keyFor(email, purpose) });
}
