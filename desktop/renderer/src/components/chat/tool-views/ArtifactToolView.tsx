import { Code, ExternalLink } from "lucide-react";
import { useCallback } from "react";
import { readArtifact, useArtifactStore } from "../../../stores/artifact-store";
import { useUIStore } from "../../../stores/ui-store";
import { artifactIdFor } from "../ArtifactChip";
import type { ToolViewProps } from "./ToolViewRegistry";

/**
 * Tool view for the create_artifact tool call.
 * Shows a preview card and a button to open the full artifact in the panel.
 */
export function ArtifactToolView({ toolCall }: ToolViewProps) {
  const openArtifact = useArtifactStore((s) => s.openArtifact);
  const setToolPanelOpen = useUIStore((s) => s.setToolPanelOpen);

  const args = toolCall.args as Record<string, unknown> | undefined;
  const title = typeof args?.title === "string" ? args.title : "Artifact";
  const type = typeof args?.type === "string" ? args.type : "html";
  const identifier = artifactIdFor(typeof args?.identifier === "string" ? args.identifier : "");

  const saved = toolCall.status === "completed" && readArtifact(toolCall.result);
  const isRunning = toolCall.status === "running";

  const handleOpenArtifact = useCallback(() => {
    if (saved) {
      openArtifact(saved.id, saved);
      setToolPanelOpen(true);
    }
  }, [saved, openArtifact, setToolPanelOpen]);

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-2 bg-card/60 border-b border-border/50">
        <Code className="w-3.5 h-3.5 text-info" />
        <span className="text-xs font-medium text-foreground">Create Artifact</span>
      </div>

      <div className="flex-1 overflow-auto p-3 space-y-3">
        {/* Artifact info */}
        <div className="rounded-lg bg-card/40 border border-border/30 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-foreground">{title}</span>
            <span className="text-badge uppercase tracking-wider text-muted-foreground/60 px-1.5 py-0.5 rounded bg-muted/50">
              {type}
            </span>
          </div>

          {identifier && (
            <div className="text-xs text-muted-foreground/60 font-mono">id: {identifier}</div>
          )}
        </div>

        {isRunning ? (
          <div className="flex items-center gap-2 text-muted-foreground py-4">
            <span className="w-2 h-2 rounded-full bg-ink-muted motion-safe:animate-pulse" />
            <span className="text-sm">Creating artifact...</span>
          </div>
        ) : !saved ? (
          <p role="status">No saved revision confirmed</p>
        ) : (
          <button
            onClick={handleOpenArtifact}
            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-info/10 border border-info/20 text-info hover:bg-info/30 transition-colors text-sm"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open in Artifact Viewer
          </button>
        )}
      </div>
    </div>
  );
}
