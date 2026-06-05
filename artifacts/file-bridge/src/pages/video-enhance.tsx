import { useState, useEffect, useCallback, useRef } from "react";
import { useDropzone } from "react-dropzone";
import { useToast } from "@/hooks/use-toast";
import { 
  UploadCloud, Sparkles, Wand2, Activity, PlaySquare, FileVideo, 
  Trash2, Download, AlertCircle, Maximize, Zap, Loader2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { pendingVideoFile, setPendingVideoFile } from "@/lib/video-transfer";

interface VideoJob {
  id: string;
  status: "queued" | "probing" | "processing" | "ready" | "error";
  progress: number;
  originalFileName: string;
  preset: string;
  scale: string;
  denoise: string;
  sharpen: string;
  interpolate: boolean;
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
}

const PRESETS = [
  { id: "enhance", label: "Enhance AI", icon: Sparkles, desc: "Upscale + Denoise + Sharpen" },
  { id: "upscale", label: "Upscale Only", icon: Maximize, desc: "Resolution scaling without artifact removal" },
  { id: "denoise", label: "Denoise", icon: Zap, desc: "Noise reduction without scaling" },
  { id: "sharpen", label: "Sharpen", icon: Activity, desc: "Edge sharpening and detail recovery" },
  { id: "motion", label: "Motion Smooth", icon: PlaySquare, desc: "Frame interpolation for smoother motion" },
];

function formatBytes(bytes: number | null | undefined) {
  if (!bytes) return "Unknown";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function VideoEnhance() {
  const { toast } = useToast();
  const [file, setFile] = useState<File | null>(null);
  
  const [preset, setPreset] = useState("enhance");
  const [scale, setScale] = useState("2x");
  const [denoise, setDenoise] = useState("medium");
  const [sharpen, setSharpen] = useState("subtle");
  const [interpolate, setInterpolate] = useState(false);
  
  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (pendingVideoFile) {
      setFile(pendingVideoFile);
      setPendingVideoFile(null); // clear after loading
    }
  }, []);

  const fetchJobs = useCallback(async () => {
    try {
      const res = await fetch("/api/video-enhance");
      if (res.ok) {
        const data = await res.json();
        setJobs(data);
      }
    } catch (e) {
      console.error("Failed to fetch jobs", e);
    }
  }, []);

  useEffect(() => {
    fetchJobs();
    const interval = setInterval(fetchJobs, 2000);
    return () => clearInterval(interval);
  }, [fetchJobs]);

  const onDrop = useCallback((acceptedFiles: File[]) => {
    if (acceptedFiles.length > 0) {
      setFile(acceptedFiles[0]);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ 
    onDrop,
    accept: {
      'video/mp4': ['.mp4'],
      'video/quicktime': ['.mov'],
      'video/x-msvideo': ['.avi'],
      'video/x-matroska': ['.mkv'],
      'video/webm': ['.webm']
    },
    maxFiles: 1
  });

  const handleSubmit = async () => {
    if (!file) return;
    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("video", file);
      formData.append("preset", preset);
      formData.append("scale", scale);
      formData.append("denoise", denoise);
      formData.append("sharpen", sharpen);
      formData.append("interpolate", String(interpolate));

      const res = await fetch("/api/video-enhance", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Unknown error" }));
        throw new Error(err.error || "Failed to submit video");
      }

      toast({ title: "Video submitted for enhancement" });
      setFile(null);
      fetchJobs();
    } catch (e) {
      toast({ 
        title: "Submission failed", 
        description: e instanceof Error ? e.message : "Unknown error",
        variant: "destructive" 
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const removeJob = async (id: string) => {
    try {
      const res = await fetch(`/api/video-enhance/${id}`, { method: "DELETE" });
      if (res.ok) {
        fetchJobs();
      }
    } catch (e) {
      toast({ title: "Failed to remove job", variant: "destructive" });
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[450px_1fr] gap-8 max-w-7xl mx-auto w-full py-4 animate-in fade-in zoom-in duration-500">
      
      {/* Settings Panel */}
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight mb-2 flex items-center gap-2">
            <Sparkles className="w-8 h-8 text-primary" />
            Video Enhance
          </h1>
          <p className="text-muted-foreground">Professional AI video upscaling and enhancement pipeline.</p>
        </div>

        <Card className="border-primary/20 bg-muted/10 shadow-lg shadow-primary/5">
          <CardContent className="p-6 space-y-8">
            
            <div
              {...getRootProps()}
              data-testid="dropzone-video"
              className={`border-2 border-dashed rounded-xl p-8 text-center transition-all cursor-pointer ${
                isDragActive
                  ? "border-primary bg-primary/10 scale-[1.01]"
                  : "border-primary/40 bg-background hover:bg-primary/5 hover:border-primary/60"
              }`}
            >
              <input {...getInputProps()} />
              {file ? (
                <div className="flex flex-col items-center gap-3">
                  <div className="w-16 h-16 rounded-full bg-primary/20 flex items-center justify-center border border-primary/30">
                    <FileVideo className="w-8 h-8 text-primary" />
                  </div>
                  <div>
                    <p className="font-semibold truncate max-w-[280px]">{file.name}</p>
                    <p className="text-sm text-muted-foreground">{formatBytes(file.size)}</p>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3">
                  <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center border border-primary/20">
                    <UploadCloud className="w-8 h-8 text-primary" />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold">Select Video</h3>
                    <p className="text-sm text-muted-foreground mt-1">
                      Drag & drop or click to browse<br/>(MP4, MOV, AVI, MKV)
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-4">
              <Label className="text-base">Enhancement Preset</Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {PRESETS.map((p) => {
                  const Icon = p.icon;
                  const isSelected = preset === p.id;
                  return (
                    <div
                      key={p.id}
                      onClick={() => setPreset(p.id)}
                      data-testid={`preset-${p.id}`}
                      className={`relative cursor-pointer rounded-lg p-4 border transition-all ${
                        isSelected 
                          ? "border-primary bg-primary/10 shadow-[0_0_15px_rgba(var(--primary),0.15)]" 
                          : "border-border/50 bg-background hover:border-primary/50"
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <Icon className={`w-4 h-4 ${isSelected ? "text-primary" : "text-muted-foreground"}`} />
                        <span className={`font-medium ${isSelected ? "text-foreground" : "text-muted-foreground"}`}>{p.label}</span>
                      </div>
                      <p className="text-xs text-muted-foreground/80">{p.desc}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-5 pt-4 border-t border-border/40">
              <div className="space-y-3">
                <Label>Resolution Scale</Label>
                <RadioGroup value={scale} onValueChange={setScale} className="flex gap-4">
                  {["1x", "2x", "4x"].map(val => (
                    <div key={val} className="flex items-center space-x-2">
                      <RadioGroupItem value={val} id={`scale-${val}`} />
                      <Label htmlFor={`scale-${val}`} className="font-normal">
                        {val} {val === "4x" && <span className="text-xs text-muted-foreground ml-1">(slow)</span>}
                      </Label>
                    </div>
                  ))}
                </RadioGroup>
              </div>

              <div className="space-y-3">
                <Label>Denoise Strength</Label>
                <RadioGroup value={denoise} onValueChange={setDenoise} className="flex flex-wrap gap-4">
                  {["off", "low", "medium", "high"].map(val => (
                    <div key={val} className="flex items-center space-x-2">
                      <RadioGroupItem value={val} id={`denoise-${val}`} />
                      <Label htmlFor={`denoise-${val}`} className="font-normal capitalize">{val}</Label>
                    </div>
                  ))}
                </RadioGroup>
              </div>

              <div className="space-y-3">
                <Label>Sharpening</Label>
                <RadioGroup value={sharpen} onValueChange={setSharpen} className="flex gap-4">
                  {["off", "subtle", "strong"].map(val => (
                    <div key={val} className="flex items-center space-x-2">
                      <RadioGroupItem value={val} id={`sharpen-${val}`} />
                      <Label htmlFor={`sharpen-${val}`} className="font-normal capitalize">{val}</Label>
                    </div>
                  ))}
                </RadioGroup>
              </div>

              <div className="flex items-start space-x-3 pt-2">
                <Switch 
                  id="interpolate" 
                  checked={interpolate} 
                  onCheckedChange={setInterpolate}
                />
                <div className="space-y-1 -mt-0.5">
                  <Label htmlFor="interpolate" className="font-medium">2× Frame Rate</Label>
                  <p className="text-xs text-muted-foreground">Doubles FPS using AI motion compensation</p>
                </div>
              </div>
            </div>

            <Button 
              className="w-full h-12 text-base font-semibold shadow-lg shadow-primary/20" 
              onClick={handleSubmit}
              disabled={!file || isSubmitting}
              data-testid="button-submit-enhance"
            >
              {isSubmitting ? <Loader2 className="w-5 h-5 mr-2 animate-spin" /> : <Wand2 className="w-5 h-5 mr-2" />}
              Start Enhancement
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Queue Panel */}
      <div className="flex flex-col gap-6 xl:pt-[5.5rem]">
        <h2 className="text-xl font-semibold px-2">Job Queue</h2>
        
        {jobs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 text-center border-2 border-dashed border-border/50 rounded-xl bg-muted/5">
            <div className="w-20 h-20 rounded-full bg-muted flex items-center justify-center mb-6">
              <FileVideo className="w-10 h-10 text-muted-foreground/50" />
            </div>
            <h3 className="text-xl font-medium mb-2">No jobs yet</h3>
            <p className="text-muted-foreground max-w-sm">Drop a video on the left panel to get started with AI enhancement.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {jobs.map(job => (
              <Card key={job.id} className="overflow-hidden border-border/60">
                <CardContent className="p-0">
                  <div className="flex items-stretch">
                    <div className={`w-1.5 shrink-0 ${
                      job.status === 'ready' ? 'bg-green-500' :
                      job.status === 'processing' ? 'bg-primary' :
                      job.status === 'error' ? 'bg-destructive' : 'bg-muted-foreground'
                    }`} />
                    <div className="flex-1 p-5 space-y-4">
                      <div className="flex items-start justify-between">
                        <div className="space-y-1 min-w-0">
                          <h4 className="font-semibold truncate text-lg" title={job.originalFileName}>
                            {job.originalFileName}
                          </h4>
                          <div className="flex items-center gap-2">
                            <Badge variant="outline" className="text-xs font-normal">
                              {PRESETS.find(p => p.id === job.preset)?.label || job.preset}
                            </Badge>
                            <Badge variant="secondary" className="text-xs font-normal capitalize">
                              {job.status}
                            </Badge>
                          </div>
                        </div>
                        <div className="flex gap-2 shrink-0">
                          {job.status === 'ready' && (
                            <a href={`/api/video-enhance/${job.id}/file`} download>
                              <Button size="sm" variant="default" className="gap-2 shadow-md shadow-primary/10">
                                <Download className="w-4 h-4" /> Download
                              </Button>
                            </a>
                          )}
                          <Button 
                            size="sm" 
                            variant="ghost" 
                            className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            onClick={() => removeJob(job.id)}
                            title="Remove job"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>

                      {job.status === 'processing' && (
                        <div className="space-y-2 py-2">
                          <div className="flex justify-between text-sm">
                            <span className="text-primary font-medium flex items-center gap-2">
                              <Loader2 className="w-4 h-4 animate-spin" />
                              Enhancing...
                            </span>
                            <span className="text-muted-foreground">{job.progress}%</span>
                          </div>
                          <Progress value={job.progress} className="h-2 bg-primary/10 [&>div]:bg-primary [&>div]:transition-all" />
                        </div>
                      )}

                      {job.status === 'error' && (
                        <div className="bg-destructive/10 border border-destructive/20 text-destructive text-sm p-3 rounded-md flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <p className="line-clamp-2 break-all" title={job.error || 'Unknown error'}>
                            {job.error || 'Unknown error occurred during processing'}
                          </p>
                        </div>
                      )}

                      {job.status === 'ready' && (
                        <div className="grid grid-cols-2 gap-3 mt-4 text-sm bg-muted/20 p-4 rounded-lg border border-border/50">
                          <div className="space-y-1.5">
                            <p className="text-muted-foreground text-xs uppercase tracking-wider font-semibold">Original</p>
                            <p className="font-medium">{job.originalWidth} × {job.originalHeight}</p>
                            <p className="text-muted-foreground">{job.originalFps} fps</p>
                            <p className="text-muted-foreground">{formatBytes(job.originalSize)}</p>
                          </div>
                          <div className="space-y-1.5 relative">
                            <div className="absolute left-0 top-0 bottom-0 w-px bg-border/60 -ml-1.5" />
                            <p className="text-primary text-xs uppercase tracking-wider font-semibold">Enhanced</p>
                            <p className="font-medium text-foreground">{job.enhancedWidth} × {job.enhancedHeight}</p>
                            <p className="text-muted-foreground">{job.enhancedFps} fps</p>
                            <p className="text-muted-foreground">{formatBytes(job.enhancedSize)}</p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
      
    </div>
  );
}
