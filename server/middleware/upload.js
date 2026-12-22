import fs from "fs";
import multer from "multer";
import streamifier from "streamifier";
import { httpError } from "../utils/httpError.js";

const storage = multer.memoryStorage();
// Admin media can be ~200 MB per request: write it to temp files instead of holding it in RAM
const diskStorage = multer.diskStorage({});
const removeTemp = (files) => files.forEach((f) => f.path && fs.unlink(f.path, () => {}));
const filesOf = (req) => (req.files ? (Array.isArray(req.files) ? req.files : Object.values(req.files).flat()) : req.file ? [req.file] : []);

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];
const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];

const fileFilter = (allowed) => (req, file, cb) => {
    if (allowed.includes(file.mimetype)) return cb(null, true);
    const err = new Error(`Unsupported file type: ${file.mimetype}`);
    err.status = 400;
    cb(err);
};

// Customer review photos: one small image
const reviewUpload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024, files: 1 }, fileFilter: fileFilter(IMAGE_TYPES) });

// Admin product media: up to 10 images (10 MB each) and one video (100 MB)
const adminUpload = multer({
    storage: diskStorage,
    limits: { fileSize: 100 * 1024 * 1024, files: 11 },
    fileFilter: (req, file, cb) => {
        if (file.fieldname === "video") return fileFilter(VIDEO_TYPES)(req, file, cb);
        return fileFilter(IMAGE_TYPES)(req, file, cb);
    },
});

const IMAGE_FORMATS = ["jpg", "jpeg", "png", "webp", "gif", "avif"];
const VIDEO_FORMATS = ["mp4", "webm", "mov"];

// Wrap a multer middleware so its errors become clean 400 responses and always release temp files
const withUploadErrors = (middleware) => (req, res, next) => {
    middleware(req, res, (err) => {
        if (!err) {
            const images = Object.values(req.files || {}).flat().filter((f) => f.fieldname === "images");
            if (images.some((f) => f.size > 10 * 1024 * 1024)) {
                removeTemp(filesOf(req));
                return res.status(400).json({ message: "Each image must be 10 MB or smaller" });
            }
            return next();
        }
        removeTemp(filesOf(req));
        if (err instanceof multer.MulterError) {
            const message = err.code === "LIMIT_FILE_SIZE" ? "File is too large" : err.code === "LIMIT_FILE_COUNT" ? "Too many files" : "Upload failed";
            return res.status(400).json({ message });
        }
        return res.status(err.status || 400).json({ message: err.message || "Upload failed" });
    });
};

export const reviewImageUpload = withUploadErrors(reviewUpload.single("image"));
export const productMediaUpload = withUploadErrors(adminUpload.fields([{ name: "images", maxCount: 10 }, { name: "video", maxCount: 1 }]));

const cloudinaryConfigured =
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET &&
    process.env.CLOUDINARY_CLOUD_NAME !== "your_cloud_name";

let cloudinary = null;
const cloudinaryReady = (async () => {
    if (!cloudinaryConfigured) return;
    const mod = await import("../config/cloudinary.js");
    cloudinary = mod.default;
})();

const uploadOne = (file) =>
    new Promise((resolve, reject) => {
        const isVideo = file.fieldname === "video";
        const stream = cloudinary.uploader.upload_stream(
            {
                folder: "extract-menswear",
                resource_type: isVideo ? "video" : "image",
                allowed_formats: isVideo ? VIDEO_FORMATS : IMAGE_FORMATS,
            },
            (error, result) => (error ? reject(error) : resolve({ secure_url: result.secure_url, public_id: result.public_id, resource_type: isVideo ? "video" : "image" }))
        );
        const source = file.path ? fs.createReadStream(file.path) : streamifier.createReadStream(file.buffer);
        source.on("error", reject).pipe(stream);
    });

export const destroyCloudinaryAsset = async (publicId, resourceType = "image") => {
    if (!publicId || !cloudinaryConfigured) return;
    try {
        await cloudinaryReady;
        await cloudinary?.uploader.destroy(publicId, { resource_type: resourceType });
    } catch {
        // best-effort cleanup
    }
};

// On-demand single-file upload (e.g. customer review photo uploaded ONLY after validation & purchase check)
export const uploadSingleFile = async (file) => {
    if (!file) return null;
    await cloudinaryReady;
    if (!cloudinaryConfigured || !cloudinary) {
        throw httpError(400, "Image uploads are not configured on the server.");
    }
    return uploadOne(file);
};

export const uploadToCloudinary = async (req, res, next) => {
    const files = filesOf(req);
    try {
        if (files.length === 0) return next();

        await cloudinaryReady;
        if (!cloudinaryConfigured || !cloudinary) {
            return res.status(400).json({ message: "Image uploads are not configured on the server. Paste an image URL instead." });
        }

        const settled = await Promise.allSettled(files.map(uploadOne));
        const failed = settled.find((r) => r.status === "rejected");
        if (failed) {
            // Roll back any files that succeeded before failing the request
            await Promise.all(
                settled
                    .filter((r) => r.status === "fulfilled")
                    .map((r) => destroyCloudinaryAsset(r.value.public_id, r.value.resource_type))
            );
            throw failed.reason;
        }

        const uploaded = settled.map((r) => r.value);
        files.forEach((f, i) => { f.secure_url = uploaded[i].secure_url; });
        req.uploadedAssets = uploaded;

        const imageFiles = files.filter((f) => f.fieldname === "images" || f.fieldname === "image");
        if (imageFiles.length > 0) {
            req.imageUrl = imageFiles[0].secure_url;
            req.additionalImages = imageFiles.slice(1).map((f) => f.secure_url);
        }
        const videoFile = files.find((f) => f.fieldname === "video");
        if (videoFile) req.videoUrl = videoFile.secure_url;
        next();
    } catch (err) {
        console.error("Cloudinary upload error:", err.message);
        res.status(502).json({ message: "File upload failed. Please try again." });
    } finally {
        removeTemp(files);
    }
};
