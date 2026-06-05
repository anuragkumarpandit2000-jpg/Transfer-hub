import { useState } from "react";
import { useCreateDownload, useListDownloads, getListDownloadsQueryKey, useGetDownload, getGetDownloadQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DownloadCloud, Loader2, Link as LinkIcon, PlaySquare, Image as ImageIcon, FileWarning, ExternalLink } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { DownloadStatus } from "@workspace/api-client-react/src/generated/api.schemas";

function DownloadItem({ id }: { id: string }) {
  const { data: download } = useGetDownload(id, {
    query: {
      enabled: !!id,
      queryKey: getGetDownloadQueryKey(id),
      refetchInterval: (query) => {
        const status = query.state.data?.status;
        if (status === "pending" || status === "processing") return 2000;
        return false;
      }
    }
  });

  if (!download) return null;

  const isReady = download.status === "ready";
  const isError = download.status === "error";
  const isProcessing = download.status === "processing" || download.status === "pending";

  return (
    <Card className="overflow-hidden border-border/50 shadow-sm transition-all hover:shadow-md">
      <div className="flex items-stretch h-full">
        {download.thumbnail ? (
          <div className="w-32 md:w-48 bg-muted shrink-0 relative">
            <img src={download.thumbnail} alt={download.title || "Thumbnail"} className="w-full h-full object-cover absolute inset-0" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
            <div className="absolute bottom-2 left-2 text-white text-xs font-medium px-2 py-1 bg-black/40 rounded backdrop-blur-md">
              {download.platform}
            </div>
          </div>
        ) : (
          <div className="w-32 md:w-48 bg-muted/50 shrink-0 flex items-center justify-center">
            <PlaySquare className="w-8 h-8 text-muted-foreground/50" />
          </div>
        )}
        <div className="p-4 flex-1 flex flex-col justify-between">
          <div>
            <h4 className="font-medium line-clamp-1" title={download.title || download.url}>
              {download.title || "Unknown Title"}
            </h4>
            <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground line-clamp-1">
              <LinkIcon className="w-3 h-3" />
              {download.url}
            </div>
          </div>
          
          <div className="mt-4">
            {isProcessing && (
              <div className="space-y-2">
                <div className="flex justify-between text-xs text-muted-foreground mb-1">
                  <span className="capitalize">{download.status}...</span>
                  <span>{download.progress ? `${Math.round(download.progress)}%` : ""}</span>
                </div>
                <Progress value={download.progress || 0} className="h-1.5" />
              </div>
            )}
            
            {isReady && (
              <div className="flex items-center justify-between">
                <div className="text-sm text-green-500 font-medium flex items-center gap-1">
                  Ready to download
                </div>
                <Button size="sm" asChild className="gap-2">
                  <a href={`/api/downloads/${id}/file`} target="_blank" rel="noreferrer">
                    <DownloadCloud className="w-4 h-4" />
                    Download
                  </a>
                </Button>
              </div>
            )}

            {isError && (
              <div className="flex items-center gap-2 text-sm text-destructive">
                <FileWarning className="w-4 h-4" />
                <span>{download.error || "Failed to process media"}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

export default function Downloader() {
  const [url, setUrl] = useState("");
  const [quality, setQuality] = useState<"best" | "high" | "medium" | "audio">("best");
  const { toast } = useToast();
  const createDownload = useCreateDownload();
  const { data: downloads = [], refetch } = useListDownloads({
    query: {
      queryKey: getListDownloadsQueryKey()
    }
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!url) return;

    createDownload.mutate(
      { data: { url, quality } },
      {
        onSuccess: () => {
          setUrl("");
          refetch();
          toast({ title: "Download added to queue" });
        },
        onError: () => {
          toast({ title: "Failed to add download", variant: "destructive" });
        }
      }
    );
  };

  return (
    <div className="max-w-4xl mx-auto w-full space-y-8 animate-in fade-in zoom-in duration-500">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">Media Downloader</h1>
        <p className="text-muted-foreground">Grab high-quality videos and images from any supported platform.</p>
      </div>

      <Card className="border-primary/20 shadow-lg shadow-primary/5">
        <CardContent className="p-6">
          <form onSubmit={handleSubmit} className="flex flex-col md:flex-row gap-4">
            <div className="flex-1 space-y-2">
              <Label htmlFor="url" className="sr-only">URL</Label>
              <Input 
                id="url" 
                placeholder="Paste Instagram, YouTube, or Pinterest URL..." 
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="h-12 text-base bg-muted/20"
              />
            </div>
            <div className="w-full md:w-48 space-y-2">
              <Label htmlFor="quality" className="sr-only">Quality</Label>
              <Select value={quality} onValueChange={(v: any) => setQuality(v)}>
                <SelectTrigger className="h-12 bg-muted/20">
                  <SelectValue placeholder="Quality" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="best">Best Quality</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="audio">Audio Only</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button 
              type="submit" 
              disabled={!url || createDownload.isPending} 
              className="h-12 px-8 text-base shrink-0"
            >
              {createDownload.isPending ? (
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              ) : (
                <DownloadCloud className="mr-2 h-5 w-5" />
              )}
              Get Media
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <h3 className="text-xl font-semibold">Recent Downloads</h3>
        {downloads.length === 0 ? (
          <div className="text-center py-16 border border-dashed rounded-xl bg-muted/10">
            <div className="mx-auto w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
              <DownloadCloud className="w-8 h-8 text-muted-foreground" />
            </div>
            <h4 className="text-lg font-medium">No downloads yet</h4>
            <p className="text-muted-foreground mt-1">Paste a link above to get started</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {downloads.map(d => (
              <DownloadItem key={d.id} id={d.id} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
