import { Router } from "express";
import { addProduct, updateProduct, deleteProduct, getUsers, getSubscribers, updateUserRole, deleteUser, updateBulkShipping, getCategoryOptions, updateCategoryOptions, getSettings, updateSetting } from "../controllers/adminController.js";
import { createCoupon, getCoupons, updateCoupon, deleteCoupon } from "../controllers/couponController.js";
import { getMessages, updateMessageStatus } from "../controllers/contactController.js";
import authMiddleware from "../middleware/auth.js";
import { productMediaUpload, uploadToCloudinary } from "../middleware/upload.js";

const router = Router();

router.use(authMiddleware); // admin role required

// Products
router.post("/products", productMediaUpload, uploadToCloudinary, addProduct);
router.put("/products/bulk-shipping", updateBulkShipping);
router.put("/products/:id", productMediaUpload, uploadToCloudinary, updateProduct);
router.delete("/products/:id", deleteProduct);

// User management
router.get("/users", getUsers);
router.get("/subscribers", getSubscribers);
router.put("/users/:id/role", updateUserRole);
router.delete("/users/:id", deleteUser);

// Contact messages (tickets)
router.get("/messages", getMessages);
router.put("/messages/:id", updateMessageStatus);

// Category options (fabrics/styles)
router.get("/category-options", getCategoryOptions);
router.put("/category-options", updateCategoryOptions);

// Store settings
router.get("/settings", getSettings);
router.put("/settings", updateSetting);

// Coupons
router.post("/coupons", createCoupon);
router.get("/coupons", getCoupons);
router.put("/coupons/:id", updateCoupon);
router.delete("/coupons/:id", deleteCoupon);

export default router;
