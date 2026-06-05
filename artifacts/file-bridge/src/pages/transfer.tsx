import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { useCreateSession, useGetSession, getGetSessionQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { QRCodeSVG } from "qrcode.react";
import { Loader2, MonitorSmartphone, UploadCloud, XCircle, File as FileIcon, Download, Sparkles, ArrowDownToLine, Video } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useDropzone } from "react-dropzone";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { setPendingVideoFile } from "@/lib/video-transfer";

type TransferStatus = {
  fileName: string;
  progress: number;
  status: "uploading" | "completed" | "error";
  isImage?: boolean;
  isVideo?: boolean;
  objectUrl?: string;
  mimeType?: string;
  direction: "sent" | "received";
};

type EnhanceResult = {
  id: string;
  originalWidth: number;
  originalHeight: number;
  enhancedWidth: number;
  enhancedHeight: number;
  originalSize: number;
  enhancedSize: number;
  url: string;
};

type EnhanceState = {
  status: "idle" | "loading" | "done" | "error";
  result?: EnhanceResult;
  error?: string;
};

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isImageType(name: string, mimeType?: string) {
  if (mimeType && mimeType.startsWith("image/")) return true;
  return /\.(jpe?g|png|webp|gif|bmp|tiff?)$/i.test(name);
}

function isVideoType(name: string, mimeType?: string) {
  if (mimeType && mimeType.startsWith("video/")) return true;
  return /\.(mp4|mov|avi|mkv|webm)$/i.test(name);
}

export default function Transfer() {
  const [, setLocation] = useLocation();
  const [sessionCode, setSessionCode] = useState<string | null>(null);
  const [transfers, setTransfers] = useState<Record<string, TransferStatus>>({});
  const [enhanceDialog, setEnhanceDialog] = useState<{ key: string; transfer: TransferStatus } | null>(null);
  const [enhanceState, setEnhanceState] = useState<EnhanceState>({ status: "idle" });
  const [compareSlider, setCompareSlider] = useState(50);
  const createSession = useCreateSession();
  const { toast } = useToast();
  const wsRef = useRef<WebSocket | null>(null);

  const { data: session, isLoading } = useGetSession(sessionCode ?? "", {
    query: {
      enabled: !!sessionCode,
      queryKey: getGetSessionQueryKey(sessionCode ?? ""),
      refetchInterval: (query) => {
        if (query.state.data?.status === "waiting") return 3000;
        return false;
      },
    },
  });

  const handleCreateSession = () => {
    createSession.mutate(
      { data: { deviceName: "Web Client" } },
      {
        onSuccess: (data) => setSessionCode(data.code),
        onError: () =>
          toast({ title: "Failed to create session", variant: "destructive" }),
      }
    );
  };

  useEffect(() => {
    if (!sessionCode) return;
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "join", code: sessionCode, deviceName: "Web Client" }));
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string);

        if (msg.type === "file") {
          const { fileName, data, mimeType } = msg as { fileName: string; data: string; mimeType?: string };
          const binary = atob(data);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          const blob = new Blob([bytes], { type: mimeType ?? "application/octet-stream" });
          const objectUrl = URL.createObjectURL(blob);
          const imgFlag = isImageType(fileName, mimeType);
          const vidFlag = isVideoType(fileName, mimeType);

          setTransfers((prev) => ({
            ...prev,
            [`recv-${fileName}`]: {
              fileName,
              progress: 100,
              status: "completed",
              isImage: imgFlag,
              isVideo: vidFlag,
              objectUrl,
              mimeType,
              direction: "received",
            },
          }));

          toast({ title: "File received", description: fileName });
        }
      } catch {
      }
    };

    return () => {
      ws.close();
    };
  }, [sessionCode, toast]);

  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        toast({ title: "Not connected yet", variant: "destructive" });
        return;
      }

      acceptedFiles.forEach((file) => {
        const key = `sent-${file.name}-${Date.now()}`;
        setTransfers((prev) => ({
          ...prev,
          [key]: { fileName: file.name, progress: 0, status: "uploading", direction: "sent" },
        }));

        const reader = new FileReader();
        reader.onload = (e) => {
          const dataUrl = e.target?.result as string;
          const base64 = dataUrl.split(",")[1];
          ws.send(
            JSON.stringify({ type: "file", fileName: file.name, fileSize: file.size, mimeType: file.type, data: base64 })
          );
          const imgFlag = isImageType(file.name, file.type);
          const vidFlag = isVideoType(file.name, file.type);
          const objectUrl = URL.createObjectURL(file);
          setTransfers((prev) => ({
            ...prev,
            [key]: { fileName: file.name, progress: 100, status: "completed", isImage: imgFlag, isVideo: vidFlag, objectUrl, mimeType: file.type, direction: "sent" },
          }));
        };
        reader.onerror = () => {
          setTransfers((prev) => ({
            ...prev,
            [key]: { ...prev[key], status: "error" },
          }));
        };
        reader.readAsDataURL(file);
      });
    },
    [toast]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ onDrop });

  const openEnhance = (key: string, transfer: TransferStatus) => {
    setEnhanceDialog({ key, transfer });
    setEnhanceState({ status: "idle" });
    setCompareSlider(50);
  };

  const runEnhance = async () => {
    if (!enhanceDialog) return;
    const { transfer } = enhanceDialog;
    if (!transfer.objectUrl) return;

    setEnhanceState({ status: "loading" });
    try {
      const blob = await fetch(transfer.objectUrl).then((r) => r.blob());
      const form = new FormData();
      form.append("image", blob, transfer.fileName);
      const res = await fetch("/api/enhance", { method: "POST", body: form });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Unknown error" }));
        throw new Error((err as { error: string }).error);
      }
      const result = (await res.json()) as EnhanceResult;
      setEnhanceState({ status: "done", result });
    } catch (err) {
      setEnhanceState({ status: "error", error: err instanceof Error ? err.message : "Enhancement failed" });
    }
  };

  const downloadEnhanced = () => {
    if (!enhanceState.result) return;
    const a = document.createElement("a");
    a.href = enhanceState.result.url;
    a.download = `enhanced-${enhanceDialog?.transfer.fileName ?? "image"}.jpg`;
    a.click();
  };

  const transferList = Object.entries(transfers);

  return (
    <div className="flex flex-col items-center max-w-3xl mx-auto w-full space-y-8 py-4 animate-in fade-in zoom-in duration-500">
      <div className="text-center space-y-2">
        <h1 className="text-4xl font-bold tracking-tight">Send Files Instantly</h1>
        <p className="text-muted-foreground text-lg">No cables, no limits. Scan to connect.</p>
      </div>

      {!sessionCode ? (
        <Card className="w-full max-w-md border-primary/20 shadow-lg shadow-primary/5">
          <CardHeader className="text-center pb-2">
            <MonitorSmartphone className="w-12 h-12 mx-auto text-primary mb-4" />
            <CardTitle>Start a Session</CardTitle>
            <CardDescription>Generate a code and QR to connect from another device</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center pt-6">
            <Button
              data-testid="button-create-session"
              size="lg"
              className="w-full text-lg h-14"
              onClick={handleCreateSession}
              disabled={createSession.isPending}
            >
              {createSession.isPending && <Loader2 className="mr-2 h-5 w-5 animate-spin" />}
              Create Session
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="w-full border-primary/20 shadow-lg shadow-primary/5">
          <CardHeader className="border-b bg-muted/20">
            <div className="flex justify-between items-center">
              <div>
                <CardTitle>Session Active</CardTitle>
                <CardDescription>
                  {session?.status === "waiting" || isLoading
                    ? "Waiting for device to connect..."
                    : "Device connected — ready to transfer"}
                </CardDescription>
              </div>
              <Button variant="ghost" size="icon" data-testid="button-close-session" onClick={() => setSessionCode(null)}>
                <XCircle className="h-5 w-5 text-muted-foreground" />
              </Button>
            </div>
          </CardHeader>

          <CardContent className="p-8 flex flex-col items-center gap-8">
            {session?.status === "waiting" || isLoading ? (
              <div className="flex flex-col md:flex-row gap-8 items-center w-full">
                <div className="flex-1 text-center space-y-4">
                  <div
                    data-testid="text-session-code"
                    className="text-6xl font-mono tracking-widest font-bold text-primary bg-primary/10 py-6 px-4 rounded-xl border border-primary/20"
                  >
                    {sessionCode}
                  </div>
                  <p className="text-sm text-muted-foreground">Enter this code on your other device</p>
                  <div className="flex items-center justify-center gap-2 text-muted-foreground text-sm">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Waiting for peer...
                  </div>
                </div>
                <div className="hidden md:block w-px h-36 bg-border" />
                <div className="flex-1 flex flex-col items-center gap-4">
                  <div className="bg-white p-4 rounded-xl shadow-sm">
                    <QRCodeSVG value={`${window.location.origin}/?code=${sessionCode}`} size={200} level="H" />
                  </div>
                  <p className="text-sm text-muted-foreground">Scan with camera to join</p>
                </div>
              </div>
            ) : (
              <div className="w-full space-y-6">
                <div
                  {...getRootProps()}
                  data-testid="dropzone-files"
                  className={`border-2 border-dashed rounded-xl p-12 text-center transition-all cursor-pointer ${
                    isDragActive
                      ? "border-primary bg-primary/10 scale-[1.01]"
                      : "border-primary/40 bg-primary/5 hover:bg-primary/10 hover:border-primary/60"
                  }`}
                >
                  <input {...getInputProps()} data-testid="input-file-upload" />
                  <div className="mx-auto w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center border border-primary/20 mb-6">
                    <UploadCloud className="w-10 h-10 text-primary" />
                  </div>
                  <h3 className="text-2xl font-semibold mb-2">Drop Files to Send</h3>
                  <p className="text-muted-foreground">
                    {isDragActive ? "Release to send..." : "Drag & drop or click to select any file"}
                  </p>
                </div>

                {transferList.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="font-semibold text-sm text-muted-foreground uppercase tracking-wider">Transfer Queue</h4>
                    {transferList.map(([key, transfer]) => (
                      <div
                        key={key}
                        data-testid={`card-transfer-${key}`}
                        className="bg-muted/30 border border-border/50 p-4 rounded-lg flex items-center gap-4"
                      >
                        {transfer.isImage && transfer.objectUrl ? (
                          <img
                            src={transfer.objectUrl}
                            alt={transfer.fileName}
                            className="w-12 h-12 rounded object-cover border border-border/50 shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded bg-primary/10 flex items-center justify-center border border-primary/20 shrink-0">
                            <FileIcon className="w-6 h-6 text-primary" />
                          </div>
                        )}

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1.5">
                            <span className="font-medium truncate text-sm">{transfer.fileName}</span>
                            <Badge
                              variant={transfer.direction === "received" ? "secondary" : "outline"}
                              className="text-xs shrink-0"
                            >
                              {transfer.direction}
                            </Badge>
                          </div>
                          <Progress value={transfer.progress} className="h-1.5" />
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {transfer.status === "completed" && transfer.objectUrl && (
                            <a href={transfer.objectUrl} download={transfer.fileName}>
                              <Button variant="ghost" size="icon" data-testid={`button-download-${key}`} title="Download file">
                                <ArrowDownToLine className="h-4 w-4" />
                              </Button>
                            </a>
                          )}
                          {transfer.status === "completed" && transfer.isImage && transfer.objectUrl && (
                            <Button
                              variant="ghost"
                              size="icon"
                              data-testid={`button-enhance-${key}`}
                              title="Enhance image"
                              onClick={() => openEnhance(key, transfer)}
                            >
                              <Sparkles className="h-4 w-4 text-primary" />
                            </Button>
                          )}
                          {transfer.status === "completed" && transfer.isVideo && transfer.objectUrl && (
                            <Button
                              variant="ghost"
                              size="icon"
                              data-testid={`button-enhance-video-${key}`}
                              title="Enhance video"
                              onClick={async () => {
                                try {
                                  const blob = await fetch(transfer.objectUrl!).then(r => r.blob());
                                  const file = new File([blob], transfer.fileName, { type: transfer.mimeType || 'video/mp4' });
                                  setPendingVideoFile(file);
                                  setLocation("/video-enhance");
                                } catch (e) {
                                  toast({ title: "Failed to load video", variant: "destructive" });
                                }
                              }}
                            >
                              <Video className="h-4 w-4 text-primary" />
                            </Button>
                          )}
                          {transfer.status === "uploading" && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                          {transfer.status === "error" && <XCircle className="h-4 w-4 text-destructive" />}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Dialog open={!!enhanceDialog} onOpenChange={(open) => { if (!open) setEnhanceDialog(null); }}>
        <DialogContent className="max-w-3xl w-full">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-primary" />
              AI Image Enhancement
            </DialogTitle>
          </DialogHeader>

          {enhanceDialog && (
            <div className="space-y-6">
              {enhanceState.status === "idle" && (
                <div className="space-y-4">
                  <div className="rounded-lg overflow-hidden border border-border/50 bg-muted/20">
                    <img
                      src={enhanceDialog.transfer.objectUrl}
                      alt="Original"
                      className="w-full max-h-80 object-contain"
                    />
                  </div>
                  <div className="flex items-center justify-between text-sm text-muted-foreground">
                    <span>Original: <strong className="text-foreground">{enhanceDialog.transfer.fileName}</strong></span>
                    <span>Will upscale 2x · sharpen · boost colors</span>
                  </div>
                  <Button data-testid="button-run-enhance" className="w-full h-12 text-base" onClick={runEnhance}>
                    <Sparkles className="mr-2 h-5 w-5" />
                    Enhance Image
                  </Button>
                </div>
              )}

              {enhanceState.status === "loading" && (
                <div className="flex flex-col items-center justify-center py-16 gap-4">
                  <div className="relative">
                    <Loader2 className="h-12 w-12 animate-spin text-primary" />
                    <Sparkles className="h-5 w-5 text-primary absolute -top-1 -right-1" />
                  </div>
                  <p className="text-muted-foreground">Enhancing image — upscaling to 2x...</p>
                </div>
              )}

              {enhanceState.status === "error" && (
                <div className="flex flex-col items-center gap-4 py-8">
                  <XCircle className="h-12 w-12 text-destructive" />
                  <p className="text-destructive text-center">{enhanceState.error}</p>
                  <Button variant="outline" onClick={() => setEnhanceState({ status: "idle" })}>Try Again</Button>
                </div>
              )}

              {enhanceState.status === "done" && enhanceState.result && (
                <div className="space-y-4">
                  <div className="relative rounded-lg overflow-hidden border border-border/50 select-none" style={{ height: 320 }}>
                    <img
                      src={enhanceState.result.url}
                      alt="Enhanced"
                      className="absolute inset-0 w-full h-full object-contain"
                    />
                    <div
                      className="absolute inset-0 overflow-hidden"
                      style={{ width: `${compareSlider}%` }}
                    >
                      <img
                        src={enhanceDialog.transfer.objectUrl}
                        alt="Original"
                        className="w-full h-full object-contain"
                        style={{ width: `${10000 / compareSlider}%`, maxWidth: "none" }}
                      />
                    </div>
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-white shadow-lg"
                      style={{ left: `${compareSlider}%` }}
                    >
                      <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-8 h-8 rounded-full bg-white shadow-lg border border-border flex items-center justify-center">
                        <span className="text-xs font-bold text-foreground select-none">⇔</span>
                      </div>
                    </div>
                    <div className="absolute top-2 left-2 bg-black/60 text-white text-xs px-2 py-1 rounded">Before</div>
                    <div className="absolute top-2 right-2 bg-primary/80 text-white text-xs px-2 py-1 rounded">After</div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={compareSlider}
                      onChange={(e) => setCompareSlider(Number(e.target.value))}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-col-resize"
                      data-testid="slider-compare"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div className="bg-muted/30 rounded-lg p-3 space-y-1">
                      <p className="text-muted-foreground text-xs uppercase tracking-wider">Original</p>
                      <p className="font-medium">{enhanceState.result.originalWidth} × {enhanceState.result.originalHeight}px</p>
                      <p className="text-muted-foreground">{formatBytes(enhanceState.result.originalSize)}</p>
                    </div>
                    <div className="bg-primary/10 border border-primary/20 rounded-lg p-3 space-y-1">
                      <p className="text-primary text-xs uppercase tracking-wider">Enhanced</p>
                      <p className="font-medium">{enhanceState.result.enhancedWidth} × {enhanceState.result.enhancedHeight}px</p>
                      <p className="text-muted-foreground">{formatBytes(enhanceState.result.enhancedSize)}</p>
                    </div>
                  </div>

                  <Button data-testid="button-download-enhanced" className="w-full h-12" onClick={downloadEnhanced}>
                    <Download className="mr-2 h-5 w-5" />
                    Download Enhanced Image
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
