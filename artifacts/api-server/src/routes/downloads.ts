import { Router } from "express";
import { v4 as uuidv4 } from "uuid";
import { spawn } from "child_process";
import path from "path";
import fs from "fs";
import os from "os";

const router = Router();

interface Download {
  id: string;
  url: string;
  platform: string | null;
  title: string | null;
  thumbnail: string | null;
  status: "pending" | "processing" | "ready" | "error";
  progress: number | null;
  error: string | null;
  fileSize: number | null;
  fileName: string | null;
  quality: string | null;
  createdAt: string;
  filePath?: string;
}

const downloads = new Map<string, Download>();
const DOWNLOAD_DIR = path.join(os.tmpdir(), "filebridge-downloads");

if (!fs.existsSync(DOWNLOAD_DIR)) {
  fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
}

function detectPlatform(url: string): string | null {
  if (/youtube\.com|youtu\.be/i.test(url)) return "YouTube";
  if (/instagram\.com/i.test(url)) return "Instagram";
  if (/pinterest\.com|pin\.it/i.test(url)) return "Pinterest";
  if (/tiktok\.com/i.test(url)) return "TikTok";
  if (/twitter\.com|x\.com/i.test(url)) return "Twitter/X";
  return null;
}

function getYtdlpPath(): string {
  const candidates = [
    "/home/runner/workspace/.pythonlibs/bin/yt-dlp",
    "/usr/local/bin/yt-dlp",
    "/usr/bin/yt-dlp",
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return "yt-dlp";
}

function processDownload(download: Download, quality: string) {
  const ytdlp = getYtdlpPath();
  const outputTemplate = path.join(DOWNLOAD_DIR, `${download.id}.%(ext)s`);

  const formatArgs: string[] = [];
  if (quality === "audio") {
    formatArgs.push("-x", "--audio-format", "mp3");
  } else if (quality === "best" || quality === "high") {
    formatArgs.push("-f", "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best");
  } else {
    formatArgs.push("-f", "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best");
  }

  const args = [
    ...formatArgs,
    "--merge-output-format", "mp4",
    "--write-info-json",
    "--no-playlist",
    "--progress",
    "--newline",
    "-o", outputTemplate,
    download.url,
  ];

  download.status = "processing";
  download.progress = 0;

  const proc = spawn(ytdlp, args);

  proc.stdout.on("data", (chunk: Buffer) => {
    const line = chunk.toString();
    const percentMatch = line.match(/(\d+\.?\d*)%/);
    if (percentMatch) {
      download.progress = Math.round(parseFloat(percentMatch[1]));
    }
    const titleMatch = line.match(/\[info\]\s+(.+):\s+Downloading/i);
    if (titleMatch && !download.title) {
      download.title = titleMatch[1].slice(0, 100);
    }
  });

  proc.stderr.on("data", (chunk: Buffer) => {
    const line = chunk.toString();
    const percentMatch = line.match(/(\d+\.?\d*)%/);
    if (percentMatch) {
      download.progress = Math.round(parseFloat(percentMatch[1]));
    }
  });

  proc.on("close", (code) => {
    if (code === 0) {
      const files = fs.readdirSync(DOWNLOAD_DIR).filter((f) =>
        f.startsWith(download.id) && !f.endsWith(".json")
      );
      if (files.length > 0) {
        const filePath = path.join(DOWNLOAD_DIR, files[0]);
        const stat = fs.statSync(filePath);
        download.filePath = filePath;
        download.fileName = files[0];
        download.fileSize = stat.size;
        download.status = "ready";
        download.progress = 100;

        const infoFile = path.join(DOWNLOAD_DIR, `${download.id}.info.json`);
        if (fs.existsSync(infoFile)) {
          try {
            const info = JSON.parse(fs.readFileSync(infoFile, "utf-8"));
            download.title = download.title ?? info.title ?? null;
            download.thumbnail = info.thumbnail ?? null;
          } catch {
          }
        }
      } else {
        download.status = "error";
        download.error = "Output file not found after download";
      }
    } else {
      download.status = "error";
      download.error = `Download failed with exit code ${code}`;
    }
  });

  proc.on("error", (err) => {
    download.status = "error";
    download.error = `Failed to start yt-dlp: ${err.message}`;
  });
}

router.post("/downloads", (req, res) => {
  const { url, quality = "best" } = req.body ?? {};
  if (!url || typeof url !== "string") {
    res.status(400).json({ error: "url is required" });
    return;
  }

  const id = uuidv4();
  const download: Download = {
    id,
    url,
    platform: detectPlatform(url),
    title: null,
    thumbnail: null,
    status: "pending",
    progress: null,
    error: null,
    fileSize: null,
    fileName: null,
    quality: quality as string,
    createdAt: new Date().toISOString(),
  };
  downloads.set(id, download);

  processDownload(download, quality);

  res.status(202).json(toPublic(download));
});

router.get("/downloads", (_req, res) => {
  const list = Array.from(downloads.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 20)
    .map(toPublic);
  res.json(list);
});

router.get("/downloads/:id", (req, res) => {
  const dl = downloads.get(req.params.id);
  if (!dl) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(toPublic(dl));
});

router.get("/downloads/:id/file", (req, res) => {
  const dl = downloads.get(req.params.id);
  if (!dl || dl.status !== "ready" || !dl.filePath) {
    res.status(404).json({ error: "File not ready or not found" });
    return;
  }
  if (!fs.existsSync(dl.filePath)) {
    res.status(404).json({ error: "File not found on disk" });
    return;
  }
  res.download(dl.filePath, dl.fileName ?? "download");
});

function toPublic(dl: Download): Omit<Download, "filePath"> {
  const { filePath: _fp, ...pub } = dl;
  return pub;
}

export default router;
