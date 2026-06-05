import { Link, useLocation } from "wouter";
import { Send, DownloadCloud, Sparkles, Mic2 } from "lucide-react";
import { cn } from "@/lib/utils";

export default function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="sticky top-0 z-50 w-full border-b border-border/40 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="container flex h-14 max-w-screen-2xl items-center">
          <div className="mr-4 flex">
            <Link href="/" className="mr-6 flex items-center space-x-2">
              <div className="h-6 w-6 bg-primary rounded-sm flex items-center justify-center">
                <Send className="h-4 w-4 text-white" />
              </div>
              <span className="hidden font-bold sm:inline-block">
                FileBridge
              </span>
            </Link>
            <nav className="flex items-center space-x-6 text-sm font-medium">
              <Link
                href="/"
                className={cn(
                  "transition-colors hover:text-foreground/80",
                  location === "/" ? "text-foreground" : "text-foreground/60"
                )}
              >
                Transfer
              </Link>
              <Link
                href="/downloader"
                className={cn(
                  "transition-colors hover:text-foreground/80",
                  location === "/downloader" ? "text-foreground" : "text-foreground/60"
                )}
              >
                Downloader
              </Link>
              <Link
                href="/video-enhance"
                className={cn(
                  "transition-colors hover:text-foreground/80 flex items-center gap-1.5",
                  location === "/video-enhance" ? "text-primary font-semibold" : "text-foreground/60"
                )}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Video Enhance
              </Link>
              <Link
                href="/audio-studio"
                className={cn(
                  "transition-colors hover:text-foreground/80 flex items-center gap-1.5",
                  location === "/audio-studio" ? "text-primary font-semibold" : "text-foreground/60"
                )}
              >
                <Mic2 className="h-3.5 w-3.5" />
                Audio Studio
              </Link>
            </nav>
          </div>
        </div>
      </header>
      <main className="flex-1 flex flex-col container max-w-screen-2xl mx-auto p-4 md:p-8">
        {children}
      </main>
    </div>
  );
}
