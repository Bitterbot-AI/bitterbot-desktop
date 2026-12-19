import { AlertTriangle, Loader2 } from "lucide-react";
import { useEffect, useRef, useState, useCallback } from "react";
import { cn } from "../../lib/utils";

interface ArtifactRendererProps {
  artifactId: string;
  src: string;
  verified: boolean;
  className?: string;
}

/**
 * Sandboxed iframe wrapper for rendering artifacts.
 * The iframe uses `sandbox="allow-scripts allow-forms"` (no allow-same-origin)
 * to prevent the artifact from accessing the parent window.
 */
export function ArtifactRenderer({ artifactId, src, verified, className }: ArtifactRendererProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [attempt, setAttempt] = useState(0);

  const handleMessage = useCallback((event: MessageEvent) => {
    if (
      !iframeRef.current ||
      event.source !== iframeRef.current.contentWindow ||
      !event.data ||
      typeof event.data !== "object"
    )
      return;
    const { type } = event.data;
    if (type === "artifact-ready") setLoading(false);
    if (type === "artifact-error") {
      setLoading(false);
      setError(`${event.data.error} (line ${event.data.line ?? "?"})`);
    }
  }, []);

  useEffect(() => {
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [handleMessage]);

  const handleLoad = useCallback(() => {
    if (!verified) setLoading(false);
  }, [verified]);

  const handleError = useCallback(() => {
    setLoading(false);
    setError("Failed to load artifact");
  }, []);

  useEffect(() => {
    if (!loading) return;
    const timeout = setTimeout(() => {
      setError("Preview unavailable. The saved revision could not be loaded.");
      setLoading(false);
    }, 15000);
    return () => clearTimeout(timeout);
  }, [loading, attempt]);

  return (
    <div className={cn("relative w-full h-full bg-black/90 rounded-lg overflow-hidden", className)}>
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center z-10 bg-black/60">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span className="text-sm">Loading artifact...</span>
          </div>
        </div>
      )}

      {error && (
        <div className="absolute top-2 left-2 right-2 z-20 flex items-center gap-2 px-3 py-2 rounded-lg bg-danger/10 border border-danger/20">
          <AlertTriangle className="w-3.5 h-3.5 text-danger flex-shrink-0" />
          <span role="alert" className="text-xs text-danger">
            {error}
          </span>
          <button
            className="text-xs shrink-0"
            onClick={() => {
              setAttempt((n) => n + 1);
              setLoading(true);
              setError(null);
            }}
          >
            Retry preview
          </button>
        </div>
      )}

      <iframe
        key={attempt}
        ref={iframeRef}
        src={src}
        // No allow-same-origin: artifacts are agent-written HTML served from the
        // gateway's own origin. With it they could read the Control UI's token
        // storage and, in the desktop app, reach the shell's IPC bridge.
        // postMessage (artifact-error) works without it.
        sandbox="allow-scripts allow-forms"
        onLoad={handleLoad}
        onError={handleError}
        className="w-full h-full border-0"
        title={`Artifact: ${artifactId}`}
      />
    </div>
  );
}
