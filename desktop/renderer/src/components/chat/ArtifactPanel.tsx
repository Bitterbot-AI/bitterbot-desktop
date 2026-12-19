import { Code, Copy, Download, ExternalLink, X } from "lucide-react";
import { useCallback, useMemo, useEffect, useState } from "react";
import { cn } from "../../lib/utils";
import { artifactUrl as getUrl, readArtifact, useArtifactStore } from "../../stores/artifact-store";
import { useChatStore } from "../../stores/chat-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { CompareText } from "../workspace/FileChanges";
import { ArtifactRenderer } from "./ArtifactRenderer";

interface ArtifactPanelProps {
  onClose?: () => void;
}

/**
 * Right panel artifact viewer with iframe, title bar, and actions.
 */
export function ArtifactPanel({ onClose }: ArtifactPanelProps) {
  const activeArtifactId = useArtifactStore((s) => s.activeArtifactId);
  const artifacts = useArtifactStore((s) => s.artifacts);
  const hello = useGatewayStore((s) => s.hello);

  const pinned = useArtifactStore((s) => s.pinned);
  const latest = activeArtifactId ? artifacts.get(activeArtifactId) : undefined;
  const artifact = pinned ?? latest;
  const prior = useArtifactStore((s) =>
    activeArtifactId ? s.previous?.get(activeArtifactId) : undefined,
  );
  const lastMessage = useChatStore((s) => s.messages.at(-1));
  const unconfirmed =
    artifact &&
    lastMessage?.role === "assistant" &&
    !lastMessage.toolCalls?.some((call) => {
      if (call.isSuccess === false || !["create_artifact", "create-artifact"].includes(call.name))
        return false;
      const proof = readArtifact(call.result);
      return proof?.id === artifact.id;
    });

  // Derive canvas host URL from gateway connection
  const canvasBaseUrl = useMemo(() => {
    // Always derive from the gateway WS URL — the gateway proxies canvas
    // host requests.  The previous localhost shortcut used
    // window.location.origin, which in dev mode points at the Vite dev
    // server (e.g. http://localhost:5173), not the gateway.  The Vite dev
    // server doesn't serve /__bitterbot__/canvas/* so the request falls
    // through to the SPA index.html, rendering the Bitterbot UI inside the
    // artifact iframe instead of the artifact itself.
    const gwUrl = useGatewayStore.getState().client?.url;
    if (gwUrl) {
      try {
        const parsed = new URL(gwUrl.replace("ws://", "http://").replace("wss://", "https://"));
        return `${parsed.protocol}//${parsed.hostname}:${parsed.port}`;
      } catch {
        // fallback
      }
    }
    // Fall back to env-configured gateway URL or default gateway port
    const envUrl = import.meta.env.VITE_GATEWAY_URL;
    if (envUrl) {
      try {
        const parsed = new URL(envUrl.replace("ws://", "http://").replace("wss://", "https://"));
        return `${parsed.protocol}//${parsed.hostname}:${parsed.port}`;
      } catch {
        // fallback
      }
    }
    return "http://127.0.0.1:19001";
  }, [hello?.ts]);

  const artifactUrl = artifact ? getUrl(canvasBaseUrl, artifact) : null;

  const handleCopyLink = useCallback(() => {
    if (artifactUrl) {
      navigator.clipboard.writeText(artifactUrl).catch(() => {});
    }
  }, [artifactUrl]);

  const handleOpenExternal = useCallback(() => {
    if (artifactUrl) {
      window.open(artifactUrl, "_blank", "noopener,noreferrer");
    }
  }, [artifactUrl]);

  const handleDownload = useCallback(() => {
    if (artifactUrl) {
      const a = document.createElement("a");
      a.href = artifactUrl;
      a.download = `${activeArtifactId ?? "artifact"}-v${artifact?.version}.html`;
      a.click();
    }
  }, [artifactUrl, activeArtifactId, artifact?.version]);

  if (!activeArtifactId || !artifact) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="text-center space-y-2 text-muted-foreground">
          <Code className="w-8 h-8 mx-auto opacity-50" />
          <p className="text-sm">No artifact selected</p>
          <p className="text-xs">
            Artifacts will appear here when the agent creates interactive content.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Title bar */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-border/20 flex-shrink-0">
        <Code className="w-3.5 h-3.5 text-brand flex-shrink-0" />
        <span className="text-xs font-medium text-foreground truncate flex-1">
          {artifact.title}
        </span>
        <span className="text-badge text-muted-foreground/60 uppercase tracking-wider">
          {artifact.type}
        </span>
        <span className="text-xs text-ink-secondary">
          {artifact.revision ? `v${artifact.version} · Saved` : "Live preview · version unverified"}
        </span>
        {pinned && latest && latest.version > pinned.version && (
          <button
            className="text-xs"
            onClick={() => useArtifactStore.getState().openArtifact(latest.id)}
          >
            Open latest v{latest.version}
          </button>
        )}
      </div>

      {unconfirmed && (
        <p role="status" className="text-xs text-ink-secondary px-3 py-2">
          No new save for this artifact was confirmed in the last reply.
        </p>
      )}
      {prior?.revision && artifact.revision && prior.version < artifact.version && (
        <CompareArtifact
          key={artifactUrl}
          from={getUrl(canvasBaseUrl, prior)}
          to={artifactUrl!}
          label={"Compare v" + prior.version + " and v" + artifact.version}
        />
      )}
      {/* Artifact iframe */}
      <div className="flex-1 overflow-hidden">
        {artifactUrl && (
          <ArtifactRenderer
            key={artifactUrl}
            artifactId={activeArtifactId}
            src={artifactUrl}
            verified={!!artifact.revision}
          />
        )}
      </div>

      {/* Action bar */}
      <div className="flex items-center gap-1 px-3 py-1.5 border-t border-border/20 flex-shrink-0">
        <ActionButton icon={Copy} label="Copy link" onClick={handleCopyLink} />
        <ActionButton icon={ExternalLink} label="Open in browser" onClick={handleOpenExternal} />
        <ActionButton icon={Download} label="Download" onClick={handleDownload} />
      </div>
    </div>
  );
}

function ActionButton({
  icon: Icon,
  label,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      className={cn(
        "flex items-center gap-1.5 px-2 py-1 rounded-md text-badge text-muted-foreground",
        "hover:bg-accent hover:text-foreground transition-colors",
      )}
    >
      <Icon className="w-3 h-3" />
      <span>{label}</span>
    </button>
  );
}

function CompareArtifact({ from, to, label }: { from: string; to: string; label: string }) {
  const [load, setLoad] = useState(false);
  const [pair, setPair] = useState<string[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    void Promise.all(
      [from, to].map(async (url) => {
        const response = await fetch(url, { redirect: "error", signal: controller.signal });
        if (!response.ok) throw Error("Preview unavailable");
        return response.text();
      }),
    )
      .then((result) => {
        if (!controller.signal.aborted) setPair(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFailed(true);
          setLoad(false);
        }
      });
    return () => controller.abort();
  }, [from, to, load]);
  return (
    <div className="px-3 text-sm max-h-[45%] overflow-auto">
      {pair ? (
        <CompareText before={pair[0]} after={pair[1]} label="View saved HTML differences" />
      ) : (
        <button
          className="underline py-2"
          disabled={load}
          onClick={() => {
            setFailed(false);
            setLoad(true);
          }}
        >
          {load ? "Loading saved versions…" : failed ? "Couldn’t load both versions. Retry" : label}
        </button>
      )}
    </div>
  );
}
