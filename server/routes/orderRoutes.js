import { Router } from "express";
import rateLimit from "express-rate-limit";
import authMiddleware, { userAuth, checkoutAuth } from "../middleware/auth.js";
import {
    getUserOrders,
    getOrderById,
    downloadInvoice,
    trackGuestOrder,
    requestReturn,
    getAllOrders,
    getOrderStats,
    updateOrderStatus,
    cancelOrder,
    retryRefund,
} from "../controllers/orderController.js";

const router = Router();

const trackLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: process.env.NODE_ENV === "test" ? 100 : 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many tracking lookups. Please try again in a few minutes." },
});

// Admin routes (must come before /:id). authMiddleware enforces the admin role.
router.get("/admin", authMiddleware, getAllOrders);
router.get("/admin/stats", authMiddleware, getOrderStats);
router.put("/:id/status", authMiddleware, updateOrderStatus);
router.post("/:id/refund", authMiddleware, retryRefund);

// Public order tracker (invoice number + email, non-PII status & tracking link)
router.post("/track", trackLimiter, trackGuestOrder);

// Customer routes (scoped to signed-in user or guest order token where applicable)
router.get("/", userAuth, getUserOrders);
router.get("/:id", checkoutAuth, getOrderById);
router.get("/:id/invoice", checkoutAuth, downloadInvoice);
router.post("/:id/cancel", userAuth, cancelOrder);
router.post("/:id/return", userAuth, requestReturn);

export default router;
