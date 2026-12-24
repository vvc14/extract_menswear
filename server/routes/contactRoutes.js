import { Router } from "express";
import rateLimit from "express-rate-limit";
import { submitContact, trackContact } from "../controllers/contactController.js";

const router = Router();

const contactLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many messages. Please try again later." },
});

const trackLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many attempts. Please try again later." },
});

router.post("/", contactLimiter, submitContact);
router.post("/track", trackLimiter, trackContact);

export default router;
