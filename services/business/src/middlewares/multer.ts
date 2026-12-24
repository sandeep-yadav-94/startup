import multer from 'multer';
import type { RequestHandler } from "express";

const storage = multer.memoryStorage();

const uploadFiles = multer({
	storage,
	limits:{fileSize:5 * 1024 * 1024, files:2},
	fileFilter:(_req, file, callback) => {
		if (!file.mimetype.startsWith("image/")) {
			callback(new Error("Only image files are allowed."));
			return;
		}
		callback(null, true);
	},
}).fields([
	{name:"file", maxCount:1},
	{name:"upiQrCode", maxCount:1},
]);

const uploadFile: RequestHandler = (req, res, next) => {
	uploadFiles(req, res, (error) => {
		if (error) {
			if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
				res.status(413).json({ message: "Each image must be 5 MB or smaller." });
				return;
			}
			if (error instanceof multer.MulterError) {
				res.status(400).json({ message: "Upload only the allowed image files, up to 5 MB each." });
				return;
			}
			if (error instanceof Error && error.message === "Only image files are allowed.") {
				res.status(400).json({ message: error.message });
				return;
			}
			console.error("Business image upload failed:", error);
			res.status(500).json({ message: "Could not process the uploaded files. Please try again." });
			return;
		}
		const files = req.files;
		if (files && !Array.isArray(files)) req.file = files.file?.[0];
		next();
	});
};

export default uploadFile;
