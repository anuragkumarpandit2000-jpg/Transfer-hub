import { useState, useEffect, useRef, useCallback } from "react";
import { useCreateSession, useGetSession, getGetSessionQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { QRCodeSVG } from "qrcode.react";
import { Loader2, MonitorSmartphone, UploadCloud, XCircle, File as FileIcon } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useDropzone } from "react-dropzone";
import { Progress } from "@/components/ui/progress";

type TransferStatus = {
  fileName: string;
  progress: number;
  status: 'uploading' | 'completed' | 'error';
};

export default function Transfer() {
  const [sessionCode, setSessionCode] = useState<string | null>(null);
  const [transfers, setTransfers] = useState<Record<string, TransferStatus>>({});
  const createSession = useCreateSession();
  const { toast } = useToast();

  const { data: session, isLoading } = useGetSession(sessionCode || "", {
    query: {
      enabled: !!sessionCode,
      queryKey: getGetSessionQueryKey(sessionCode || ""),
      refetchInterval: (query) => {
        if (query.state.data?.status === "waiting") return 3000;
        return false;
      }
    }
  });

  const handleCreateSession = () => {
    createSession.mutate(
      { data: { deviceName: "Web Client" } },
      {
        onSuccess: (data) => {
          setSessionCode(data.code);
        },
        onError: () => {
          toast({
            title: "Failed to create session",
            variant: "destructive"
          });
        }
      }
    );
  };

  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (session?.status === "connected" && sessionCode) {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: "join", code: sessionCode }));
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === "progress") {
            setTransfers(prev => ({
              ...prev,
              [data.fileName]: {
                fileName: data.fileName,
                progress: data.progress,
                status: data.progress === 100 ? 'completed' : 'uploading'
              }
            }));
          } else if (data.type === "error") {
             setTransfers(prev => ({
              ...prev,
              [data.fileName]: {
                ...prev[data.fileName],
                status: 'error'
              }
            }));
            toast({
              title: "Transfer failed",
              description: data.message,
              variant: "destructive"
            });
          }
        } catch (e) {
          console.error("WS message parse error:", e);
        }
      };

      return () => {
        ws.close();
      };
    }
  }, [session?.status, sessionCode, toast]);

  const onDrop = useCallback((acceptedFiles: File[]) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
       toast({ title: "Not connected", variant: "destructive" });
       return;
    }

    acceptedFiles.forEach(file => {
      setTransfers(prev => ({
        ...prev,
        [file.name]: { fileName: file.name, progress: 0, status: 'uploading' }
      }));
      
      const reader = new FileReader();
      reader.onload = (e) => {
        if (e.target?.result && wsRef.current) {
          const data = (e.target.result as string).split(',')[1]; // get base64
          wsRef.current.send(JSON.stringify({
            type: "file",
            fileName: file.name,
            fileSize: file.size,
            data: data
          }));
          
          setTransfers(prev => ({
            ...prev,
            [file.name]: { fileName: file.name, progress: 100, status: 'completed' }
          }));
        }
      };
      reader.readAsDataURL(file);
    });
  }, [toast]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ onDrop });

  return (
    <div className="flex flex-col items-center justify-center max-w-3xl mx-auto w-full h-full space-y-8 animate-in fade-in zoom-in duration-500">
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
        <Card className="w-full max-w-2xl border-primary/20 shadow-lg shadow-primary/5">
          <CardHeader className="border-b bg-muted/20">
            <div className="flex justify-between items-center">
              <div>
                <CardTitle>Session Active</CardTitle>
                <CardDescription>
                  {session?.status === "waiting" ? "Waiting for device to connect..." : "Device connected!"}
                </CardDescription>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setSessionCode(null)}>
                <XCircle className="h-5 w-5 text-muted-foreground" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-8 flex flex-col items-center justify-center">
            {session?.status === "waiting" || isLoading ? (
              <div className="flex flex-col md:flex-row gap-8 items-center w-full">
                <div className="flex-1 text-center space-y-6">
                  <div className="text-6xl font-mono tracking-widest font-bold text-primary bg-primary/10 py-6 px-4 rounded-xl border border-primary/20">
                    {sessionCode}
                  </div>
                  <p className="text-sm text-muted-foreground">Enter this code on your other device</p>
                </div>
                <div className="hidden md:block w-px h-32 bg-border"></div>
                <div className="flex-1 flex flex-col items-center">
                  <div className="bg-white p-4 rounded-xl shadow-sm">
                    <QRCodeSVG 
                      value={`${window.location.origin}/?code=${sessionCode}`} 
                      size={200}
                      level="H"
                      includeMargin={false}
                    />
                  </div>
                  <p className="text-sm text-muted-foreground mt-4">Or scan with camera</p>
                </div>
              </div>
            ) : (
              <div className="w-full space-y-8">
                <div 
                  {...getRootProps()} 
                  className={`border-2 border-dashed rounded-xl p-12 text-center transition-colors cursor-pointer ${
                    isDragActive ? "border-primary bg-primary/10" : "border-primary/50 bg-primary/5 hover:bg-primary/10"
                  }`}
                >
                  <input {...getInputProps()} />
                  <div className="mx-auto w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center border border-primary/20 mb-6">
                    <UploadCloud className="w-10 h-10 text-primary" />
                  </div>
                  <h3 className="text-2xl font-semibold mb-2">Ready to Transfer</h3>
                  <p className="text-muted-foreground">
                    {isDragActive ? "Drop the files here..." : "Drag and drop files here, or click to select"}
                  </p>
                </div>

                {Object.values(transfers).length > 0 && (
                  <div className="space-y-4 mt-8">
                    <h4 className="font-semibold text-lg">Transfers</h4>
                    <div className="space-y-3">
                      {Object.values(transfers).map(transfer => (
                        <div key={transfer.fileName} className="bg-muted/30 border p-4 rounded-lg flex items-center gap-4">
                          <FileIcon className="w-8 h-8 text-primary shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className="flex justify-between items-center mb-2">
                              <span className="font-medium truncate block" title={transfer.fileName}>{transfer.fileName}</span>
                              <span className="text-xs text-muted-foreground ml-4 capitalize">{transfer.status}</span>
                            </div>
                            <Progress value={transfer.progress} className="h-2" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
