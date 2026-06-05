import { Router } from "express";
import multer from "multer";
import { spawn } from "child_process";
import path from "path";
import fs from "fs";
import os from "os";
import { v4 as uuidv4 } from "uuid";

const router = Router();

const OUT_DIR = path.join(os.tmpdir(), "filebridge-audio-separated");
const UP_DIR = path.join(os.tmpdir(), "filebridge-audio-sep-uploads");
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

export interface SeparateJob {
  id: string;
  status: "queued" | "processing" | "ready" | "error";
  progress: number;
  originalFileName: string;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
  originalDuration: number | null;
  vocalsPath?: string;
  instrumentalPath?: string;
  bassPath?: string;
  drumsPath?: string;
  stems: number;
}

const jobs = new Map<string, SeparateJob>();

async function probeAudio(filePath: string): Promise<{ duration: number; channels: number }> {
  return new Promise((resolve) => {
    const proc = spawn("ffprobe", [
      "-v", "quiet", "-print_format", "json",
      "-show_streams", "-show_format", filePath,
    ]);
    let out = "";
    proc.stdout.on("data", (d: Buffer) => { out += d.toString(); });
    proc.on("close", () => {
      try {
        const info = JSON.parse(out);
        const as = (info.streams as Array<Record<string, unknown>>).find(
          (s) => s["codec_type"] === "audio"
        );
        resolve({
          duration: Number(info.format?.duration ?? 0),
          channels: Number(as?.["channels"] ?? 2),
        });
      } catch { resolve({ duration: 0, channels: 2 }); }
    });
    proc.on("error", () => resolve({ duration: 0, channels: 2 }));
  });
}

function spawnFfmpeg(args: string[], totalMs: number, onProgress: (p: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn("ffmpeg", args);
    let stderr = "";
    proc.stderr.on("data", (chunk: Buffer) => {
      const line = chunk.toString();
      stderr += line;
      const m = line.match(/time=(\d+):(\d+):([\d.]+)/);
      if (m && totalMs > 0) {
        const elapsed = (+m[1] * 3600 + +m[2] * 60 + +m[3]) * 1000;
        onProgress(Math.min(99, Math.round((elapsed / totalMs) * 100)));
      }
    });
    proc.on("close", (code) => resolve(code === 0));
    proc.on("error", () => resolve(false));
  });
}

async function runSeparation(job: SeparateJob, inputPath: string): Promise<void> {
  job.status = "processing";
  job.progress = 5;

  const probe = await probeAudio(inputPath);
  job.originalDuration = probe.duration;
  const totalMs = probe.duration * 1000;
  const isStereo = probe.channels >= 2;

  const vocalsOut = path.join(OUT_DIR, `${job.id}-vocals.mp3`);
  const instrOut = path.join(OUT_DIR, `${job.id}-instrumental.mp3`);

  job.vocalsPath = vocalsOut;
  job.instrumentalPath = instrOut;

  // Vocals: center channel (L+R)/2 — where vocals are typically panned
  // Apply voice processing on top: highpass, de-noise, normalize
  const vocalsFilter = isStereo
    ? [
        "pan=mono|c0=0.5*c0+0.5*c1",
        "highpass=f=120:p=2",
        "lowpass=f=14000:p=2",
        "afftdn=nf=-25:nt=w",
        "acompressor=threshold=-20dB:ratio=2.5:attack=5:release=50:makeup=3dB",
        "loudnorm=I=-14:TP=-1:LRA=9",
      ].join(",")
    : [
        "highpass=f=120:p=2",
        "afftdn=nf=-25:nt=w",
        "loudnorm=I=-14:TP=-1:LRA=9",
      ].join(",");

  // Instrumental: side channels (L-R) — removes center-panned content
  // For mono input, use low-frequency (bass/drums dominate)
  const instrFilter = isStereo
    ? [
        "pan=stereo|c0=c0-c1|c1=c1-c0",
        "highpass=f=40:p=2",
        "loudnorm=I=-14:TP=-1:LRA=9",
      ].join(",")
    : [
        "lowpass=f=500:p=2",
        "loudnorm=I=-14:TP=-1:LRA=9",
      ].join(",");

  const commonArgs = (filter: string, out: string) => [
    "-y", "-i", inputPath,
    "-af", filter,
    "-c:a", "libmp3lame", "-q:a", "0", "-ar", "44100",
    out,
  ];

  const vOk = await spawnFfmpeg(
    commonArgs(vocalsFilter, vocalsOut), totalMs,
    (p) => { job.progress = Math.round(5 + p * 0.47); }
  );

  if (!vOk) {
    job.status = "error"; job.error = "Vocal extraction failed"; return;
  }

  const iOk = await spawnFfmpeg(
    commonArgs(instrFilter, instrOut), totalMs,
    (p) => { job.progress = Math.round(52 + p * 0.47); }
  );

  if (!iOk) {
    job.status = "error"; job.error = "Instrumental extraction failed"; return;
  }

  job.status = "ready";
  job.progress = 100;
  job.completedAt = new Date().toISOString();

  if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
}

function pub(job: SeparateJob) {
  const { vocalsPath: _v, instrumentalPath: _i, bassPath: _b, drumsPath: _d, ...rest } = job;
  return rest;
}

router.post("/audio-separate", upload.single("audio"), (req, res) => {
  if (!req.file) { res.status(400).json({ error: "No audio file provided" }); return; }
  const id = uuidv4();
  const job: SeparateJob = {
    id, status: "queued", progress: 0,
    originalFileName: req.file.originalname,
    error: null,
    createdAt: new Date().toISOString(), completedAt: null,
    originalDuration: null,
    stems: 2,
  };
  jobs.set(id, job);
  res.status(202).json(pub(job));
  runSeparation(job, req.file.path).catch((e) => {
    job.status = "error"; job.error = String(e);
  });
});

router.get("/audio-separate", (_req, res) => {
  res.json(
    Array.from(jobs.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 30)
      .map(pub)
  );
});

router.get("/audio-separate/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) { res.status(404).json({ error: "Not found" }); return; }
  res.json(pub(job));
});

import type { Response } from "express";

function serveFile(filePath: string | undefined, name: string, res: Response) {
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: "File not found" });
    return;
  }
  res.setHeader("Content-Type", "audio/mpeg");
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  fs.createReadStream(filePath).pipe(res);
}

router.get("/audio-separate/:id/vocals", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job || job.status !== "ready") { res.status(404).json({ error: "Not ready" }); return; }
  serveFile(job.vocalsPath, `vocals-${job.originalFileName}.mp3`, res);
});

router.get("/audio-separate/:id/instrumental", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job || job.status !== "ready") { res.status(404).json({ error: "Not ready" }); return; }
  serveFile(job.instrumentalPath, `instrumental-${job.originalFileName}.mp3`, res);
});

router.delete("/audio-separate/:id", (req, res) => {
  const job = jobs.get(req.params.id);
  if (job) {
    for (const p of [job.vocalsPath, job.instrumentalPath]) {
      if (p && fs.existsSync(p)) fs.unlinkSync(p);
    }
    jobs.delete(req.params.id);
  }
  res.status(204).end();
});

export default router;
