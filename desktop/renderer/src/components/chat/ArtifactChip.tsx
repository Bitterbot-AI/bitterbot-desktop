import { Code, Image, BarChart3, GitBranch, FileCode } from "lucide-react";
import { useCallback } from "react";
import { useArtifactStore, type Artifact, type ArtifactType } from "../../stores/artifact-store";
import { useUIStore } from "../../stores/ui-store";

interface ArtifactChipProps {
  artifactId: string;
  saved?: Artifact;
  /**
   * What to show for a preview this page never saw being made, such as a turn
   * loaded from history. Without it the chip renders only for known previews.
   */
  fallback?: { type: ArtifactType; title: string };
  /** Text in place of the title, e.g. "Open preview". */
  label?: string;
}

/** The id the gateway stores a preview under: the tool applies the same rule. */
export function artifactIdFor(identifier: string): string {
  return identifier.replace(/[^a-zA-Z0-9_-]/g, "_");
}

const ARTIFACT_TYPES: readonly ArtifactType[] = ["react", "html", "svg", "mermaid", "javascript"];

/** A recorded tool argument as an artifact type; anything else renders as html. */
export function artifactTypeOf(value: unknown): ArtifactType {
  return ARTIFACT_TYPES.find((type) => type === value) ?? "html";
}

function getArtifactIcon(type: string) {
  switch (type) {
    case "react":
      return Code;
    case "svg":
      return Image;
    case "mermaid":
      return GitBranch;
    case "javascript":
      return FileCode;
    default:
      return BarChart3;
  }
}

/**
 * Inline chip displayed in chat messages when an artifact is created or updated.
 * Clicking it opens the artifact in the right panel.
 */
export function ArtifactChip({ artifactId, saved, fallback, label }: ArtifactChipProps) {
  const known = useArtifactStore((s) => s.artifacts.get(artifactId));
  const upsertArtifact = useArtifactStore((s) => s.upsertArtifact);
  const openArtifact = useArtifactStore((s) => s.openArtifact);
  const setToolPanelOpen = useUIStore((s) => s.setToolPanelOpen);
  const artifact = saved ?? known ?? fallback;

  const handleClick = useCallback(() => {
    if (!saved && !known && fallback) {
      const now = Date.now();
      upsertArtifact({ id: artifactId, ...fallback, version: 1, createdAt: now, updatedAt: now });
    }
    openArtifact(artifactId, saved);
    setToolPanelOpen(true);
  }, [artifactId, saved, known, fallback, upsertArtifact, openArtifact, setToolPanelOpen]);

  if (!artifact)
    return <span className="text-xs text-ink-secondary">No saved revision confirmed</span>;

  const Icon = getArtifactIcon(artifact.type);

  return (
    <button
      type="button"
      onClick={handleClick}
      title={label ? `${label}: ${artifact.title}` : undefined}
      className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-md border border-line px-2 text-xs text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
    >
      <Icon className="size-3.5 shrink-0" strokeWidth={1.75} />
      <span className="max-w-[200px] truncate font-medium">{label ?? artifact.title}</span>
      <span className="text-ink-muted">
        {saved ? `v${saved.version} · Saved` : "Live preview · version unverified"}
      </span>
    </button>
  );
}
