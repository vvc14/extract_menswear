import { Router } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { createOrder, createCodOrder, verifyPayment, cancelPendingOrder, razorpayCallback } from "../controllers/paymentController.js";
import { checkoutAuth } from "../middleware/auth.js";

const router = Router();

// Each checkout reserves stock, so cap how often one account or IP can start one.
const checkoutLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    keyGenerator: (req) => (req.user ? `user:${req.user.id}` : `ip:${ipKeyGenerator(req.ip)}`),
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many checkout attempts. Please wait a few minutes." },
});

const codLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: process.env.NODE_ENV === "test" ? 100 : 10,
    keyGenerator: (req) => (req.user ? `cod-user:${req.user.id}` : `cod-ip:${ipKeyGenerator(req.ip)}`),
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many COD orders attempted. Please try again later or pay online." },
});

router.post("/razorpay/order", checkoutAuth, checkoutLimiter, createOrder);
router.post("/cod/order", checkoutAuth, codLimiter, createCodOrder);
router.post("/razorpay/verify", verifyPayment);
router.post("/razorpay/cancel", checkoutAuth, cancelPendingOrder);
// Redirect-mode result from Razorpay (form POST from the browser; verified by signature, no session needed)
router.post("/razorpay/callback", razorpayCallback);
// The webhook is mounted in app.js with a raw body parser

export default router;
