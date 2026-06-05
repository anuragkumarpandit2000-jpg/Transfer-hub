import { Router } from "express";
import multer from "multer";
import sharp from "sharp";
import path from "path";
import fs from "fs";
import os from "os";
import { v4 as uuidv4 } from "uuid";

const router = Router();

const ENHANCE_DIR = path.join(os.tmpdir(), "filebridge-enhanced");
if (!fs.existsSync(ENHANCE_DIR)) {
  fs.mkdirSync(ENHANCE_DIR, { recursive: true });
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are supported for enhancement"));
    }
  },
});

router.post("/enhance", upload.single("image"), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "No image file provided" });
    return;
  }

  try {
    const input = sharp(req.file.buffer);
    const meta = await input.metadata();

    const origWidth = meta.width ?? 800;
    const origHeight = meta.height ?? 600;

    const targetWidth = Math.min(origWidth * 2, 8000);
    const targetHeight = Math.min(origHeight * 2, 8000);

    const enhanced = await input
      .resize(targetWidth, targetHeight, {
        kernel: sharp.kernel.lanczos3,
        withoutEnlargement: false,
        fit: "fill",
      })
      .sharpen({ sigma: 1.2, m1: 0.5, m2: 0.5 })
      .modulate({ saturation: 1.15, brightness: 1.02 })
      .jpeg({ quality: 97, chromaSubsampling: "4:4:4", mozjpeg: true })
      .toBuffer();

    const id = uuidv4();
    const outPath = path.join(ENHANCE_DIR, `${id}.jpg`);
    fs.writeFileSync(outPath, enhanced);

    const origSize = req.file.buffer.length;
    const newSize = enhanced.length;

    res.json({
      id,
      originalWidth: origWidth,
      originalHeight: origHeight,
      enhancedWidth: targetWidth,
      enhancedHeight: targetHeight,
      originalSize: origSize,
      enhancedSize: newSize,
      url: `/api/enhance/${id}/file`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Enhancement failed";
    res.status(500).json({ error: msg });
  }
});

router.get("/enhance/:id/file", (req, res) => {
  const filePath = path.join(ENHANCE_DIR, `${req.params.id}.jpg`);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: "Enhanced image not found" });
    return;
  }
  res.setHeader("Content-Type", "image/jpeg");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="enhanced-${req.params.id}.jpg"`
  );
  fs.createReadStream(filePath).pipe(res);
});

export default router;
