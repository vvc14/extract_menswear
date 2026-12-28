import { Router } from "express";
import rateLimit from "express-rate-limit";
import { getProducts, getFacets, getProductById, addReview, deleteReview, subscribeStockAlert } from "../controllers/productController.js";
import { userAuth, optionalAuth } from "../middleware/auth.js";
import { reviewImageUpload } from "../middleware/upload.js";

const router = Router();

const catalogReadLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: process.env.NODE_ENV === "production" ? 90 : 6000,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many catalog requests, please slow down." },
});

const reviewLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many review requests, please slow down." },
});

const stockAlertLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many alert requests. Please wait a few minutes." },
});

router.get("/", catalogReadLimiter, getProducts);
router.get("/facets", catalogReadLimiter, getFacets);
router.get("/:id", catalogReadLimiter, optionalAuth, getProductById);
router.post("/:id/stock-alert", stockAlertLimiter, subscribeStockAlert);
router.post("/:id/reviews", userAuth, reviewLimiter, reviewImageUpload, addReview);
router.delete("/:id/reviews", userAuth, deleteReview);

export default router;
