import { Router } from "express";
import rateLimit from "express-rate-limit";
import { userRegister, userLogin, getProfile, updateProfile, checkEmail, googleLogin, sendOtp, verifyOtp, sendForgotPasswordOtp, resetPassword } from "../controllers/authController.js";
import { userAuth } from "../middleware/auth.js";

const router = Router();

// Per-IP limit on credential / OTP endpoints (not on profile reads). A sign-up takes about 4 calls
// and shoppers on one mobile or office IP share it, so it is roomy: guessing is capped per OTP code
// (5 tries) and per account (accountLoginLimiter), not by this.
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many attempts, please try again later." },
});

// Tighter per-IP limit on OTP email dispatch to prevent email bombing
const otpSendLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: process.env.NODE_ENV === "test" ? 100 : 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many verification codes requested. Please try again in 15 minutes." },
});

// Failed sign-ins per account, whatever IP they come from (successful logins don't count)
const accountLoginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `acct:${String(req.body?.email || req.body?.username || "").toLowerCase().trim().slice(0, 254) || "unknown"}`,
    message: { message: "Too many failed sign-in attempts for this account. Try again in 15 minutes or reset your password." },
});

router.post("/check-email", authLimiter, checkEmail);
router.post("/send-otp", authLimiter, otpSendLimiter, sendOtp);
router.post("/verify-otp", authLimiter, verifyOtp);
router.post("/forgot-password-send-otp", authLimiter, otpSendLimiter, sendForgotPasswordOtp);
router.post("/forgot-password-reset", authLimiter, resetPassword);
router.post("/google", authLimiter, googleLogin);
router.post("/register", authLimiter, userRegister);
router.post("/login", authLimiter, accountLoginLimiter, userLogin);

router.get("/profile", userAuth, getProfile);
router.put("/profile", userAuth, updateProfile);

export default router;
