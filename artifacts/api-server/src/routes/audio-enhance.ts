import { Router } from "express";
import multer from "multer";
import { spawn } from "child_process";
import path from "path";
import fs from "fs";
import os from "os";
import { v4 as uuidv4 } from "uuid";

const router = Router();

const OUT_DIR = path.join(os.tmpdir(), "filebridge-audio-enhanced");
const UP_DIR = path.join(os.tmpdir(), "filebridge-audio-uploads");
for (const d of [OUT_DIR, UP_DIR]) {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
}

const upload = multer({
  dest: UP_DIR,
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok =
      file.mimetype.startsWith("audio/") ||
      file.mimetype.startsWith("video/") ||
      /\.(mp3|wav|aac|flac|ogg|m4a|mp4|mov|webm|mkv|aiff?|wma)$/i.test(
        file.originalname
      );
    if (ok) { cb(null, true); } else { cb(new Error("Audio or video files only")); }
  },
});

export interface AudioEnhanceJob {
  id: string;
  status: "queued" | "processing" | "ready" | "error";
  progress: number;
  originalFileName: string;
  mode: string;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
  originalDuration: number | null;
  originalSize: number | null;
  enhancedSize: number | null;
  outputPath?: string;
  inputPath?: string;
}

const jobs = new Map<string, AudioEnhanceJob>();

function buildVoiceFilterChain(mode: string): string {
  const base = [
    "highpass=f=80:p=2",
    "lowpass=f=16000:p=2",
  ];

  if (mode === "clean") {
    return [
      ...base,
      "afftdn=nf=-30:nt=w",
      "loudnorm=I=-16:TP=-1:LRA=7",
    ].join(",");
  }

  if (mode === "deep") {
    return [
      ...base,
      "afftdn=nf=-35:nt=w",
      "anlmdn=s=7:p=0.0001:r=0.0001:m=15",
      "acompressor=threshold=-30dB:ratio=4:attack=5:release=50:makeup=4dB",
      "equalizer=f=250:t=o:w=200:g=-4",
      "equalizer=f=3000:t=o:w=2500:g=5",
      "equalizer=f=8000:t=o:w=4000:g=3",
      "agate=threshold=-55dB:ratio=100:attack=10:release=100",
      "loudnorm=I=-16:TP=-1:LRA=7",
    ].join(",");
  }

  // Default: "studio" — full Adobe Podcast–style pipeline
  return [
    ...base,
    "afftdn=nf=-30:nt=w",
    "anlmdn=s=5:p=0.0001:r=0.0001:m=15",
    "acompressor=threshold=-24dB:ratio=3:attack=5:release=50:makeup=3dB",
    "equalizer=f=200:t=o:w=150:g=-4",
    "equalizer=f=3000:t=o:w=2000:g=5",
    "equalizer=f=7000:t=o:w=3500:g=3",
    "equalizer=f=12000:t=o:w=3000:g=2",
    "agate=threshold=-50dB:ratio=100:attack=10:release=100",
    "loudnorm=I=-16:TP=-1:LRA=7",
  ].join(",");
}

async function probeAudio(filePath: string): Promise<{ duration: number; size: number }> {
  return new Promise((resolve) => {
    const proc = spawn("ffprobe", [
      "-v", "quiet", "-print_format", "json",
      "-show_format", filePath,
    ]);
    let out = "";
    proc.stdout.on("data", (d: Buffer) => { out += d.toString(); });
    proc.on("close", () => {
      try {
        const fmt = JSON.parse(out).format;
        resolve({ duration: Number(fmt.duration ?? 0), size: Number(fmt.size ?? 0) });
      } catch {
        resolve({ duration: 0, size: 0 });
      }
    });
    proc.on("error", () => resolve({ duration: 0, size: 0 }));
  });
}

async function runAudioEnhance(job: AudioEnhanceJob): Promise<void> {
  job.status = "processing";
  job.progress = 5;

  const probe = await probeAudio(job.inputPath!);
  job.originalDuration = probe.duration;
  job.originalSize = probe.size;

  job.outputPath = path.join(OUT_DIR, `${job.id}.mp3`);
  const af = buildVoiceFilterChain(job.mode);

  const args = [
    "-y", "-i", job.inputPath!,
    "-af", af,
    "-c:a", "libmp3lame",
    "-q:a", "0",
    "-ar", "48000",
    "-ac", "1",
    job.outputPath,
  ];

  return new Promise((resolve) => {
    const proc = spawn("ffmpeg", args);
    const totalMs = probe.duration * 1000;
    let stderr = "";

    proc.stderr.on("data", (chunk: Buffer) => {
      const line = chunk.toString();
      stderr += line;
      const m = line.match(/time=(\d+):(\d+):([\d.]+)/);
      if (m && totalMs > 0) {
        const elapsed = (+m[1] * 3600 + +m[2] * 60 + +m[3]) * 1000;
        job.progress = Math.min(99, Math.round(5 + (elapsed / totalMs) * 94));
      }
    });

    proc.on("close", (code) => {
      if (code === 0 && fs.existsSync(job.outputPath!)) {
        job.enhancedSize = fs.statSync(job.outputPath!).size;
        job.status = "ready";
        job.progress = 100;
        job.completedAt = new Date().toISOString();
      } else {
        job.status = "error";
        job.error = `FFmpeg failed (code ${code}): ${stderr.slice(-300)}`;
      }
      if (job.inputPath && fs.existsSync(job.inputPath)) fs.unlinkSync(job.inputPath);
      resolve();
    });

    proc.on("error", (err) => {
      job.status = "error";
      job.error = `Failed to start FFmpeg: ${err.message}`;
      resolve();
    });
  });
}

function pub(job: AudioEnhanceJob) {
  const { inputPath: _i, outputPath: _o, ...rest } = job;
  return rest;
}

router.post("/audio-enhance", upload.single("audio"), (req, res) => {
  if (!req.file) { res.status(400).json({ error: "No audio file provided" }); return; }
  const mode = String((req.body as Record<string, string>).mode ?? "studio");
  const id = uuidv4();
  const job: AudioEnhanceJob = {
    id, status: "queued", progress: 0,
    originalFileName: req.file.originalname,
    mode, error: null,
    createdAt: new Date().toISOString(), completedAt: null,
    originalDuration: null, originalSize: null, enhancedSize: null,
    inputPath: req.file.path,
  };
  jobs.set(id, job);
  res.status(202).json(pub(job));
  runAudioEnhance(job).catch((e) => { job.status = "error"; job.error = String(e); });
});

router.get("/audio-enhance", (_req, res) => {
  res.json(
    Array.from(jobs.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 30)
      .map(pub)
  );
});

router.get("/audio-enhance/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) { res.status(404).json({ error: "Not found" }); return; }
  res.json(pub(job));
});

router.get("/audio-enhance/:id/file", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job?.outputPath || job.status !== "ready") {
    res.status(404).json({ error: "Not ready" }); return;
  }
  if (!fs.existsSync(job.outputPath)) { res.status(404).json({ error: "File missing" }); return; }
  res.setHeader("Content-Type", "audio/mpeg");
  res.setHeader("Content-Disposition", `attachment; filename="enhanced-${job.originalFileName}.mp3"`);
  fs.createReadStream(job.outputPath).pipe(res);
});

router.delete("/audio-enhance/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (job) {
    if (job.outputPath && fs.existsSync(job.outputPath)) fs.unlinkSync(job.outputPath);
    jobs.delete(req.params.id);
  }
  res.status(204).end();
});

export default router;
