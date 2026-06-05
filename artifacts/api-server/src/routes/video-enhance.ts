import { Router } from "express";
import multer from "multer";
import { spawn } from "child_process";
import path from "path";
import fs from "fs";
import os from "os";
import { v4 as uuidv4 } from "uuid";

const router = Router();

const ENHANCE_DIR = path.join(os.tmpdir(), "filebridge-video-enhanced");
const UPLOAD_DIR = path.join(os.tmpdir(), "filebridge-video-uploads");

for (const dir of [ENHANCE_DIR, UPLOAD_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

const upload = multer({
  dest: UPLOAD_DIR,
  limits: { fileSize: 2 * 1024 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      "video/mp4", "video/webm", "video/quicktime", "video/x-msvideo",
      "video/x-matroska", "video/mpeg", "video/ogg", "video/3gpp",
    ];
    if (allowed.includes(file.mimetype) || file.originalname.match(/\.(mp4|mov|avi|mkv|webm|mpeg|mpg|3gp|flv)$/i)) {
      cb(null, true);
    } else {
      cb(new Error("Only video files are supported"));
    }
  },
});

export interface VideoJob {
  id: string;
  status: "queued" | "probing" | "processing" | "ready" | "error";
  progress: number;
  fileName: string;
  originalFileName: string;
  preset: string;
  scale: string;
  denoise: string;
  sharpen: string;
  interpolate: boolean;
  targetFps: number | null;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
  originalWidth: number | null;
  originalHeight: number | null;
  originalFps: number | null;
  originalDuration: number | null;
  originalSize: number | null;
  enhancedWidth: number | null;
  enhancedHeight: number | null;
  enhancedFps: number | null;
  enhancedSize: number | null;
  inputPath?: string;
  outputPath?: string;
}

const jobs = new Map<string, VideoJob>();

function getFfmpegPath(): string {
  const candidates = ["/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg", "ffmpeg"];
  for (const c of candidates) {
    if (c !== "ffmpeg" && fs.existsSync(c)) return c;
  }
  return "ffmpeg";
}

function getFfprobePath(): string {
  return "ffprobe";
}

async function probeVideo(filePath: string): Promise<{
  width: number; height: number; fps: number; duration: number; size: number;
}> {
  return new Promise((resolve, reject) => {
    const ffprobe = getFfprobePath();
    const args = [
      "-v", "quiet", "-print_format", "json", "-show_streams", "-show_format", filePath,
    ];
    const proc = spawn(ffprobe, args);
    let out = "";
    proc.stdout.on("data", (d: Buffer) => { out += d.toString(); });
    proc.on("close", (code) => {
      if (code !== 0) { reject(new Error("ffprobe failed")); return; }
      try {
        const info = JSON.parse(out);
        const vs = (info.streams as Array<Record<string, unknown>>).find((s) => s["codec_type"] === "video");
        const fmt = info.format as Record<string, unknown>;
        const width = vs ? Number(vs["width"]) : 0;
        const height = vs ? Number(vs["height"]) : 0;
        const fpsStr = (vs?.["avg_frame_rate"] as string) ?? "25/1";
        const [n, d] = fpsStr.split("/").map(Number);
        const fps = d ? n / d : 25;
        const duration = Number(fmt["duration"] ?? 0);
        const size = Number(fmt["size"] ?? 0);
        resolve({ width, height, fps, duration, size });
      } catch (e) { reject(e); }
    });
    proc.on("error", reject);
  });
}

function buildFilterChain(job: VideoJob, origWidth: number, origHeight: number, origFps: number): {
  vf: string; targetFps: number | null;
} {
  const filters: string[] = [];

  if (job.scale !== "1x") {
    const factor = job.scale === "4x" ? 4 : 2;
    const w = origWidth * factor;
    const h = origHeight * factor;
    filters.push(`scale=${w}:${h}:flags=lanczos+accurate_rnd`);
  }

  if (job.denoise === "low") {
    filters.push("hqdn3d=1:1:3:3");
  } else if (job.denoise === "medium") {
    filters.push("hqdn3d=2:2:6:6");
  } else if (job.denoise === "high") {
    filters.push("nlmeans=s=3:p=3:pc=2:r=5");
  }

  if (job.sharpen === "subtle") {
    filters.push("unsharp=5:5:0.5:5:5:0.3", "cas=strength=0.3");
  } else if (job.sharpen === "strong") {
    filters.push("unsharp=5:5:1.0:5:5:0.5", "cas=strength=0.6");
  }

  let targetFps: number | null = null;
  if (job.interpolate) {
    targetFps = Math.min(origFps * 2, 120);
    filters.push(`minterpolate=fps=${targetFps}:mi_mode=mci:mc_mode=aobmc:vsbmc=1`);
  }

  if (job.preset === "enhance") {
    filters.push("eq=contrast=1.02:saturation=1.05:brightness=0.01");
  }

  return { vf: filters.join(","), targetFps };
}

async function runEnhancement(job: VideoJob): Promise<void> {
  job.status = "probing";
  try {
    const probe = await probeVideo(job.inputPath!);
    job.originalWidth = probe.width;
    job.originalHeight = probe.height;
    job.originalFps = probe.fps;
    job.originalDuration = probe.duration;
    job.originalSize = probe.size;
  } catch {
    job.status = "error";
    job.error = "Failed to probe video metadata";
    return;
  }

  job.status = "processing";
  job.progress = 0;

  const { vf, targetFps } = buildFilterChain(job, job.originalWidth!, job.originalHeight!, job.originalFps!);
  job.targetFps = targetFps;

  const ext = ".mp4";
  job.outputPath = path.join(ENHANCE_DIR, `${job.id}${ext}`);

  const args: string[] = ["-y", "-i", job.inputPath!];

  if (vf) {
    args.push("-vf", vf);
  }

  args.push(
    "-c:v", "libx264",
    "-crf", "16",
    "-preset", "fast",
    "-c:a", "aac",
    "-b:a", "192k",
    "-movflags", "+faststart",
    job.outputPath,
  );

  const totalFrames = Math.ceil((job.originalDuration ?? 0) * (targetFps ?? job.originalFps ?? 25));

  return new Promise((resolve) => {
    const ffmpeg = getFfmpegPath();
    const proc = spawn(ffmpeg, args);
    let stderr = "";

    proc.stderr.on("data", (chunk: Buffer) => {
      const line = chunk.toString();
      stderr += line;
      const frameMatch = line.match(/frame=\s*(\d+)/);
      if (frameMatch && totalFrames > 0) {
        const frame = parseInt(frameMatch[1], 10);
        job.progress = Math.min(99, Math.round((frame / totalFrames) * 100));
      }
    });

    proc.on("close", (code) => {
      if (code === 0 && fs.existsSync(job.outputPath!)) {
        const stat = fs.statSync(job.outputPath!);
        job.enhancedSize = stat.size;

        const factor = job.scale === "4x" ? 4 : job.scale === "2x" ? 2 : 1;
        job.enhancedWidth = (job.originalWidth ?? 0) * factor;
        job.enhancedHeight = (job.originalHeight ?? 0) * factor;
        job.enhancedFps = targetFps ?? job.originalFps;
        job.status = "ready";
        job.progress = 100;
        job.completedAt = new Date().toISOString();
      } else {
        job.status = "error";
        const lastLines = stderr.split("\n").slice(-8).join("\n");
        job.error = `FFmpeg failed (exit ${code}): ${lastLines.slice(-300)}`;
      }

      if (job.inputPath && fs.existsSync(job.inputPath)) {
        fs.unlinkSync(job.inputPath);
      }

      resolve();
    });

    proc.on("error", (err) => {
      job.status = "error";
      job.error = `Failed to start FFmpeg: ${err.message}`;
      resolve();
    });
  });
}

function toPublic(job: VideoJob): Omit<VideoJob, "inputPath" | "outputPath"> {
  const { inputPath: _i, outputPath: _o, ...pub } = job;
  return pub;
}

router.post("/video-enhance", upload.single("video"), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "No video file provided" });
    return;
  }

  const {
    preset = "enhance",
    scale = "2x",
    denoise = "medium",
    sharpen = "subtle",
    interpolate = "false",
  } = req.body ?? {};

  const id = uuidv4();
  const job: VideoJob = {
    id,
    status: "queued",
    progress: 0,
    fileName: `${id}.mp4`,
    originalFileName: req.file.originalname,
    preset: String(preset),
    scale: String(scale),
    denoise: String(denoise),
    sharpen: String(sharpen),
    interpolate: String(interpolate) === "true",
    targetFps: null,
    error: null,
    createdAt: new Date().toISOString(),
    completedAt: null,
    originalWidth: null,
    originalHeight: null,
    originalFps: null,
    originalDuration: null,
    originalSize: null,
    enhancedWidth: null,
    enhancedHeight: null,
    enhancedFps: null,
    enhancedSize: null,
    inputPath: req.file.path,
    outputPath: undefined,
  };

  jobs.set(id, job);
  res.status(202).json(toPublic(job));

  runEnhancement(job).catch((err) => {
    job.status = "error";
    job.error = String(err);
  });
});

router.get("/video-enhance", (_req, res) => {
  const list = Array.from(jobs.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 20)
    .map(toPublic);
  res.json(list);
});

router.get("/video-enhance/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) { res.status(404).json({ error: "Job not found" }); return; }
  res.json(toPublic(job));
});

router.get("/video-enhance/:id/file", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job || job.status !== "ready" || !job.outputPath) {
    res.status(404).json({ error: "File not ready" }); return;
  }
  if (!fs.existsSync(job.outputPath)) {
    res.status(404).json({ error: "File not found on disk" }); return;
  }
  res.setHeader("Content-Type", "video/mp4");
  res.setHeader("Content-Disposition", `attachment; filename="enhanced-${job.originalFileName}.mp4"`);
  fs.createReadStream(job.outputPath).pipe(res);
});

router.delete("/video-enhance/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (job) {
    if (job.outputPath && fs.existsSync(job.outputPath)) fs.unlinkSync(job.outputPath);
    if (job.inputPath && fs.existsSync(job.inputPath)) fs.unlinkSync(job.inputPath);
    jobs.delete(req.params.id);
  }
  res.status(204).end();
});

export default router;
