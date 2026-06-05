import { useState, useEffect, useRef, useCallback } from "react";
import { useDropzone } from "react-dropzone";
import { useToast } from "@/hooks/use-toast";
import { 
  Mic2, Music, UploadCloud, Loader2, CheckCircle2, 
  XCircle, Download, Play, Pause, Trash2, Activity, Info, FileAudio
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";

interface AudioEnhanceJob {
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
}

interface SeparateJob {
  id: string;
  status: "queued" | "processing" | "ready" | "error";
  progress: number;
  originalFileName: string;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
  originalDuration: number | null;
}

function formatBytes(bytes: number | null | undefined) {
  if (!bytes) return "Unknown";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTime(seconds: number) {
  if (!seconds || isNaN(seconds)) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

const ENHANCE_MODES = [
  { value: "studio", label: "Studio", desc: "Full pipeline: denoise + EQ presence boost + compression + loudness normalize. Broadcast-quality voice" },
  { value: "clean", label: "Clean", desc: "Light denoise + loudnorm only. Quick cleanup, minimal processing" },
  { value: "deep", label: "Deep Clean", desc: "Aggressive dual-pass denoising + heavy compression + EQ. Heavily degraded recordings" }
];

function AudioPlayer({ src, title }: { src: string; title?: string }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const togglePlay = () => {
    if (!audioRef.current) {
      const audio = new Audio(src);
      audio.addEventListener("timeupdate", () => {
        setCurrentTime(audio.currentTime);
        if (audio.duration) {
          setProgress((audio.currentTime / audio.duration) * 100);
        }
      });
      audio.addEventListener("loadedmetadata", () => {
        setDuration(audio.duration);
      });
      audio.addEventListener("ended", () => {
        setIsPlaying(false);
        setProgress(0);
        setCurrentTime(0);
      });
      audioRef.current = audio;
    }

    if (isPlaying) {
      audioRef.current.pause();
    } else {
      audioRef.current.play().catch(console.error);
    }
    setIsPlaying(!isPlaying);
  };

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  return (
    <div className="flex items-center gap-3 bg-background/50 p-2 rounded-md border border-border/50">
      <Button 
        variant="ghost" 
        size="icon" 
        className="h-8 w-8 shrink-0 rounded-full bg-primary/10 text-primary hover:bg-primary/20" 
        onClick={togglePlay}
        data-testid={`player-play-${title || 'audio'}`}
      >
        {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
      </Button>
      
      <div className="flex-1 flex flex-col gap-1 min-w-[100px]">
        {title && <span className="text-xs font-medium text-muted-foreground">{title}</span>}
        <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
          <div className="h-full bg-primary transition-all duration-100 ease-linear" style={{ width: `${progress}%` }} />
        </div>
      </div>
      
      <div className="text-xs text-muted-foreground shrink-0 w-16 text-right tabular-nums">
        {formatTime(currentTime)} / {formatTime(duration)}
      </div>
    </div>
  );
}

export default function AudioStudio() {
  const { toast } = useToast();
  
  // Voice Enhancer State
  const [enhanceFile, setEnhanceFile] = useState<File | null>(null);
  const [enhanceMode, setEnhanceMode] = useState("studio");
  const [enhanceJobs, setEnhanceJobs] = useState<AudioEnhanceJob[]>([]);
  const [isEnhanceSubmitting, setIsEnhanceSubmitting] = useState(false);

  // Vocal Separator State
  const [separateFile, setSeparateFile] = useState<File | null>(null);
  const [separateJobs, setSeparateJobs] = useState<SeparateJob[]>([]);
  const [isSeparateSubmitting, setIsSeparateSubmitting] = useState(false);

  const fetchEnhanceJobs = useCallback(async () => {
    try {
      const res = await fetch("/api/audio-enhance");
      if (res.ok) setEnhanceJobs(await res.json());
    } catch (e) {
      console.error(e);
    }
  }, []);

  const fetchSeparateJobs = useCallback(async () => {
    try {
      const res = await fetch("/api/audio-separate");
      if (res.ok) setSeparateJobs(await res.json());
    } catch (e) {
      console.error(e);
    }
  }, []);

  useEffect(() => {
    fetchEnhanceJobs();
    fetchSeparateJobs();
    
    const interval = setInterval(() => {
      fetchEnhanceJobs();
      fetchSeparateJobs();
    }, 2000);
    
    return () => clearInterval(interval);
  }, [fetchEnhanceJobs, fetchSeparateJobs]);

  const onDropEnhance = useCallback((acceptedFiles: File[]) => {
    if (acceptedFiles.length > 0) setEnhanceFile(acceptedFiles[0]);
  }, []);

  const onDropSeparate = useCallback((acceptedFiles: File[]) => {
    if (acceptedFiles.length > 0) setSeparateFile(acceptedFiles[0]);
  }, []);

  const dropzoneAccept = {
    'audio/*': ['.mp3', '.wav', '.aac', '.flac', '.ogg', '.m4a'],
    'video/*': ['.mp4', '.mov', '.mkv', '.webm']
  };

  const { getRootProps: getRootEnhance, getInputProps: getInputEnhance, isDragActive: isDragActiveEnhance } = useDropzone({ 
    onDrop: onDropEnhance, accept: dropzoneAccept, maxFiles: 1 
  });

  const { getRootProps: getRootSeparate, getInputProps: getInputSeparate, isDragActive: isDragActiveSeparate } = useDropzone({ 
    onDrop: onDropSeparate, accept: dropzoneAccept, maxFiles: 1 
  });

  const submitEnhance = async () => {
    if (!enhanceFile) return;
    setIsEnhanceSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("audio", enhanceFile);
      formData.append("mode", enhanceMode);

      const res = await fetch("/api/audio-enhance", { method: "POST", body: formData });
      if (!res.ok) throw new Error("Failed to submit");
      
      toast({ title: "Audio submitted for enhancement" });
      setEnhanceFile(null);
      fetchEnhanceJobs();
    } catch (e) {
      toast({ title: "Submission failed", variant: "destructive" });
    } finally {
      setIsEnhanceSubmitting(false);
    }
  };

  const submitSeparate = async () => {
    if (!separateFile) return;
    setIsSeparateSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("audio", separateFile);

      const res = await fetch("/api/audio-separate", { method: "POST", body: formData });
      if (!res.ok) throw new Error("Failed to submit");
      
      toast({ title: "Audio submitted for separation" });
      setSeparateFile(null);
      fetchSeparateJobs();
    } catch (e) {
      toast({ title: "Submission failed", variant: "destructive" });
    } finally {
      setIsSeparateSubmitting(false);
    }
  };

  const deleteEnhanceJob = async (id: string) => {
    try {
      await fetch(`/api/audio-enhance/${id}`, { method: "DELETE" });
      fetchEnhanceJobs();
    } catch (e) {
      toast({ title: "Failed to delete", variant: "destructive" });
    }
  };

  const deleteSeparateJob = async (id: string) => {
    try {
      await fetch(`/api/audio-separate/${id}`, { method: "DELETE" });
      fetchSeparateJobs();
    } catch (e) {
      toast({ title: "Failed to delete", variant: "destructive" });
    }
  };

  const StatusChip = ({ status }: { status: string }) => {
    if (status === 'ready') return <Badge className="bg-green-500/10 text-green-500 hover:bg-green-500/20 border-green-500/20">Ready</Badge>;
    if (status === 'processing') return <Badge className="bg-primary/10 text-primary hover:bg-primary/20 border-primary/20 flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" /> Processing</Badge>;
    if (status === 'error') return <Badge variant="destructive">Error</Badge>;
    return <Badge variant="secondary">Queued</Badge>;
  };

  return (
    <div className="max-w-6xl mx-auto w-full py-4 animate-in fade-in zoom-in duration-500">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight mb-2 flex items-center gap-2">
          <Activity className="w-8 h-8 text-primary" />
          Audio Studio
        </h1>
        <p className="text-muted-foreground">Professional audio tools for enhancement and stem separation.</p>
      </div>

      <Tabs defaultValue="enhance" className="w-full">
        <TabsList className="grid w-full grid-cols-2 mb-8 max-w-md">
          <TabsTrigger value="enhance" className="flex items-center gap-2" data-testid="tab-enhance">
            <Mic2 className="w-4 h-4" />
            Voice Enhancer
          </TabsTrigger>
          <TabsTrigger value="separate" className="flex items-center gap-2" data-testid="tab-separate">
            <Music className="w-4 h-4" />
            Vocal Separator
          </TabsTrigger>
        </TabsList>

        <TabsContent value="enhance" className="mt-0">
          <div className="grid grid-cols-1 lg:grid-cols-[450px_1fr] gap-8">
            <div className="flex flex-col gap-6">
              <Card className="border-primary/20 bg-muted/10 shadow-lg shadow-primary/5">
                <CardContent className="p-6 space-y-6">
                  <div
                    {...getRootEnhance()}
                    data-testid="dropzone-audio-enhance"
                    className={`border-2 border-dashed rounded-xl p-8 text-center transition-all cursor-pointer ${
                      isDragActiveEnhance
                        ? "border-primary bg-primary/10 scale-[1.01]"
                        : "border-primary/40 bg-background hover:bg-primary/5 hover:border-primary/60"
                    }`}
                  >
                    <input {...getInputEnhance()} />
                    {enhanceFile ? (
                      <div className="flex flex-col items-center gap-3">
                        <div className="w-16 h-16 rounded-full bg-primary/20 flex items-center justify-center border border-primary/30">
                          <FileAudio className="w-8 h-8 text-primary" />
                        </div>
                        <div>
                          <p className="font-semibold truncate max-w-[280px]">{enhanceFile.name}</p>
                          <p className="text-sm text-muted-foreground">{formatBytes(enhanceFile.size)}</p>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-3">
                        <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center border border-primary/20">
                          <UploadCloud className="w-8 h-8 text-primary" />
                        </div>
                        <div>
                          <h3 className="text-lg font-semibold">Select Audio or Video</h3>
                          <p className="text-sm text-muted-foreground mt-1">
                            Drag & drop or click to browse
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-4">
                    <Label className="text-base">Enhancement Mode</Label>
                    <RadioGroup value={enhanceMode} onValueChange={setEnhanceMode} className="grid gap-3">
                      {ENHANCE_MODES.map((mode) => (
                        <div key={mode.value}>
                          <RadioGroupItem value={mode.value} id={`mode-${mode.value}`} className="peer sr-only" />
                          <Label
                            htmlFor={`mode-${mode.value}`}
                            className="flex flex-col gap-1 rounded-lg border-2 border-muted bg-popover p-4 hover:bg-accent/5 hover:text-accent-foreground peer-data-[state=checked]:border-primary peer-data-[state=checked]:bg-primary/5 cursor-pointer transition-all"
                          >
                            <span className="font-semibold text-foreground flex items-center gap-2">
                              {mode.label}
                              {mode.value === 'studio' && <Badge variant="secondary" className="text-[10px] uppercase px-1.5 py-0">Default</Badge>}
                            </span>
                            <span className="text-sm font-normal text-muted-foreground">{mode.desc}</span>
                          </Label>
                        </div>
                      ))}
                    </RadioGroup>
                  </div>

                  <div className="bg-muted/30 rounded-lg p-4 text-sm text-muted-foreground space-y-2 border border-border/50">
                    <div className="flex items-center gap-2 font-medium text-foreground mb-1">
                      <Info className="w-4 h-4 text-primary" />
                      What it does
                    </div>
                    <ul className="list-disc list-inside pl-4 space-y-1">
                      <li>Removes background noise using FFT + NLMeans denoising</li>
                      <li>Boosts voice presence at 3kHz and clarity at 7kHz</li>
                      <li>Compresses dynamic range for consistent volume</li>
                      <li>Normalizes to -16 LUFS broadcast standard</li>
                      <li>Outputs mono 48kHz MP3 at maximum quality</li>
                    </ul>
                  </div>

                  <Button 
                    className="w-full h-12 text-base font-semibold shadow-lg shadow-primary/20" 
                    onClick={submitEnhance}
                    disabled={!enhanceFile || isEnhanceSubmitting}
                    data-testid="button-submit-enhance"
                  >
                    {isEnhanceSubmitting ? <Loader2 className="w-5 h-5 mr-2 animate-spin" /> : <Mic2 className="w-5 h-5 mr-2" />}
                    Enhance Voice
                  </Button>
                </CardContent>
              </Card>
            </div>

            <div className="flex flex-col gap-4">
              <h2 className="text-xl font-semibold px-2">Job Queue</h2>
              {enhanceJobs.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-center border-2 border-dashed border-border/50 rounded-xl bg-muted/5">
                  <Activity className="w-10 h-10 text-muted-foreground/30 mb-4" />
                  <h3 className="text-lg font-medium mb-1">No jobs</h3>
                  <p className="text-sm text-muted-foreground">Upload a file to start enhancing</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {enhanceJobs.map(job => (
                    <Card key={job.id} className="overflow-hidden border-border/60">
                      <CardContent className="p-0">
                        <div className="flex items-stretch">
                          <div className={`w-1.5 shrink-0 ${
                            job.status === 'ready' ? 'bg-green-500' :
                            job.status === 'processing' ? 'bg-primary' :
                            job.status === 'error' ? 'bg-destructive' : 'bg-muted-foreground'
                          }`} />
                          <div className="flex-1 p-4 space-y-4">
                            <div className="flex items-start justify-between">
                              <div className="space-y-1 min-w-0 pr-4">
                                <h4 className="font-semibold truncate text-base" title={job.originalFileName}>
                                  {job.originalFileName}
                                </h4>
                                <div className="flex items-center gap-2">
                                  <Badge variant="outline" className="text-xs font-normal capitalize">
                                    {job.mode} Mode
                                  </Badge>
                                  <StatusChip status={job.status} />
                                </div>
                              </div>
                              <Button 
                                size="sm" 
                                variant="ghost" 
                                className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
                                onClick={() => deleteEnhanceJob(job.id)}
                                data-testid={`delete-job-${job.id}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </div>

                            {job.status === 'processing' && (
                              <div className="space-y-2">
                                <Progress value={job.progress} className="h-1.5 bg-primary/10 [&>div]:bg-primary" />
                              </div>
                            )}

                            {job.status === 'error' && (
                              <div className="bg-destructive/10 text-destructive text-sm p-3 rounded-md flex items-start gap-2">
                                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                                <p className="line-clamp-2" title={job.error || 'Unknown error'}>{job.error || 'Unknown error'}</p>
                              </div>
                            )}

                            {job.status === 'ready' && (
                              <div className="space-y-3">
                                <div className="flex items-center justify-between text-xs text-muted-foreground px-1">
                                  <span>{formatTime(job.originalDuration || 0)} duration</span>
                                  <span>{formatBytes(job.enhancedSize)}</span>
                                </div>
                                
                                <AudioPlayer src={`/api/audio-enhance/${job.id}/file`} title="Preview Enhanced" />
                                
                                <Button asChild className="w-full gap-2 mt-2" variant="secondary">
                                  <a href={`/api/audio-enhance/${job.id}/file`} download>
                                    <Download className="w-4 h-4" /> Download Enhanced
                                  </a>
                                </Button>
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
        </TabsContent>

        <TabsContent value="separate" className="mt-0">
          <div className="grid grid-cols-1 lg:grid-cols-[450px_1fr] gap-8">
            <div className="flex flex-col gap-6">
              <Card className="border-primary/20 bg-muted/10 shadow-lg shadow-primary/5">
                <CardContent className="p-6 space-y-6">
                  <div
                    {...getRootSeparate()}
                    data-testid="dropzone-audio-separate"
                    className={`border-2 border-dashed rounded-xl p-8 text-center transition-all cursor-pointer ${
                      isDragActiveSeparate
                        ? "border-primary bg-primary/10 scale-[1.01]"
                        : "border-primary/40 bg-background hover:bg-primary/5 hover:border-primary/60"
                    }`}
                  >
                    <input {...getInputSeparate()} />
                    {separateFile ? (
                      <div className="flex flex-col items-center gap-3">
                        <div className="w-16 h-16 rounded-full bg-primary/20 flex items-center justify-center border border-primary/30">
                          <Music className="w-8 h-8 text-primary" />
                        </div>
                        <div>
                          <p className="font-semibold truncate max-w-[280px]">{separateFile.name}</p>
                          <p className="text-sm text-muted-foreground">{formatBytes(separateFile.size)}</p>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-3">
                        <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center border border-primary/20">
                          <UploadCloud className="w-8 h-8 text-primary" />
                        </div>
                        <div>
                          <h3 className="text-lg font-semibold">Select Audio or Video</h3>
                          <p className="text-sm text-muted-foreground mt-1">
                            Drag & drop or click to browse
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="bg-muted/30 rounded-lg p-4 text-sm text-muted-foreground space-y-2 border border-border/50">
                    <div className="flex items-center gap-2 font-medium text-foreground mb-1">
                      <Info className="w-4 h-4 text-primary" />
                      How it works
                    </div>
                    <ul className="list-disc list-inside pl-4 space-y-1">
                      <li>Vocals are extracted from the center channel (where they're typically mixed)</li>
                      <li>Instrumentals are the stereo side information (L-R)</li>
                      <li>Works best on stereo recordings with centered vocals</li>
                    </ul>
                  </div>

                  <Button 
                    className="w-full h-12 text-base font-semibold shadow-lg shadow-primary/20" 
                    onClick={submitSeparate}
                    disabled={!separateFile || isSeparateSubmitting}
                    data-testid="button-submit-separate"
                  >
                    {isSeparateSubmitting ? <Loader2 className="w-5 h-5 mr-2 animate-spin" /> : <Music className="w-5 h-5 mr-2" />}
                    Separate Stems
                  </Button>
                </CardContent>
              </Card>
            </div>

            <div className="flex flex-col gap-4">
              <h2 className="text-xl font-semibold px-2">Job Queue</h2>
              {separateJobs.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-center border-2 border-dashed border-border/50 rounded-xl bg-muted/5">
                  <Music className="w-10 h-10 text-muted-foreground/30 mb-4" />
                  <h3 className="text-lg font-medium mb-1">No jobs</h3>
                  <p className="text-sm text-muted-foreground">Upload a file to separate vocals</p>
                </div>
              ) : (
                <div className="space-y-4">
                  {separateJobs.map(job => (
                    <Card key={job.id} className="overflow-hidden border-border/60">
                      <CardContent className="p-0">
                        <div className="flex items-stretch">
                          <div className={`w-1.5 shrink-0 ${
                            job.status === 'ready' ? 'bg-green-500' :
                            job.status === 'processing' ? 'bg-primary' :
                            job.status === 'error' ? 'bg-destructive' : 'bg-muted-foreground'
                          }`} />
                          <div className="flex-1 p-4 space-y-4">
                            <div className="flex items-start justify-between">
                              <div className="space-y-1 min-w-0 pr-4">
                                <h4 className="font-semibold truncate text-base" title={job.originalFileName}>
                                  {job.originalFileName}
                                </h4>
                                <div className="flex items-center gap-2">
                                  <StatusChip status={job.status} />
                                </div>
                              </div>
                            </div>

                            {job.status === 'processing' && (
                              <div className="space-y-2">
                                <Progress value={job.progress} className="h-1.5 bg-primary/10 [&>div]:bg-primary" />
                              </div>
                            )}

                            {job.status === 'error' && (
                              <div className="bg-destructive/10 text-destructive text-sm p-3 rounded-md flex items-start gap-2">
                                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                                <p className="line-clamp-2" title={job.error || 'Unknown error'}>{job.error || 'Unknown error'}</p>
                              </div>
                            )}

                            {job.status === 'ready' && (
                              <div className="space-y-4">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                  <div className="bg-primary/5 rounded-lg p-3 border border-primary/20 space-y-3">
                                    <div className="flex items-center gap-2 text-primary font-medium text-sm">
                                      <Mic2 className="w-4 h-4" /> Vocals
                                    </div>
                                    <AudioPlayer src={`/api/audio-separate/${job.id}/vocals`} />
                                    <Button asChild className="w-full gap-2 text-xs" size="sm" variant="outline">
                                      <a href={`/api/audio-separate/${job.id}/vocals`} download>
                                        <Download className="w-3.5 h-3.5" /> Download Vocals
                                      </a>
                                    </Button>
                                  </div>

                                  <div className="bg-muted/40 rounded-lg p-3 border border-border/50 space-y-3">
                                    <div className="flex items-center gap-2 text-foreground font-medium text-sm">
                                      <Music className="w-4 h-4" /> Instrumental
                                    </div>
                                    <AudioPlayer src={`/api/audio-separate/${job.id}/instrumental`} />
                                    <Button asChild className="w-full gap-2 text-xs" size="sm" variant="outline">
                                      <a href={`/api/audio-separate/${job.id}/instrumental`} download>
                                        <Download className="w-3.5 h-3.5" /> Download Instrumental
                                      </a>
                                    </Button>
                                  </div>
                                </div>

                                <Button 
                                  size="sm" 
                                  variant="ghost" 
                                  className="w-full text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                  onClick={() => deleteSeparateJob(job.id)}
                                  data-testid={`delete-job-${job.id}`}
                                >
                                  <Trash2 className="w-4 h-4 mr-2" /> Remove Job
                                </Button>
                              </div>
                            )}
                            
                            {job.status !== 'ready' && (
                              <div className="flex justify-end mt-2">
                                <Button 
                                  size="sm" 
                                  variant="ghost" 
                                  className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
                                  onClick={() => deleteSeparateJob(job.id)}
                                  data-testid={`delete-job-${job.id}`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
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
        </TabsContent>
      </Tabs>
    </div>
  );
}