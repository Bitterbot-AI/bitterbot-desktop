import { create } from "zustand";

export type ArtifactType = "react" | "html" | "svg" | "mermaid" | "javascript";

export interface Artifact {
  id: string;
  type: ArtifactType;
  title: string;
  version: number;
  revision?: string;
  createdAt: number;
  updatedAt: number;
}

export function readArtifact(result?: string): Artifact | undefined {
  if (!result) return;
  try {
    const { ok, artifactId, type, title, version, revision } = JSON.parse(result);
    if (
      ok !== true ||
      typeof artifactId !== "string" ||
      !/^[\w-]+$/.test(artifactId) ||
      typeof title !== "string" ||
      !["react", "html", "svg", "mermaid", "javascript"].includes(type) ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      typeof revision !== "string" ||
      !/^[a-f0-9]{64}$/.test(revision)
    )
      return;
    return {
      id: artifactId,
      title,
      type,
      version,
      revision,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  } catch {
    return;
  }
}

export function artifactUrl(base: string, artifact: Artifact) {
  const id = encodeURIComponent(artifact.id);
  const path = artifact.revision
    ? `revisions/${id}/${artifact.version}/${artifact.revision}.html`
    : `${id}.html?v=${artifact.version}`;
  return base + "/__bitterbot__/canvas/artifacts/" + path;
}

export type RightPanelMode = "tools" | "browser" | "artifact" | "tasks" | "files" | "activity";

interface ArtifactState {
  /** All known artifacts keyed by id */
  artifacts: Map<string, Artifact>;
  previous: Map<string, Artifact>;
  /** Currently displayed artifact id */
  activeArtifactId: string | null;
  pinned?: Artifact;
  /** Which tab is active in the right panel */
  panelMode: RightPanelMode;

  /** Add or update an artifact */
  upsertArtifact: (artifact: Artifact) => void;
  /** Set the active artifact and switch to artifact panel mode */
  openArtifact: (id: string, pinned?: Artifact) => void;
  /** Switch panel mode */
  setPanelMode: (mode: RightPanelMode) => void;
  /** Clear all artifacts (e.g., on session change) */
  clearArtifacts: () => void;
}

export const useArtifactStore = create<ArtifactState>((set) => ({
  artifacts: new Map(),
  previous: new Map(),
  activeArtifactId: null,
  panelMode: "tools",

  upsertArtifact: (artifact) =>
    set((s) => {
      const next = new Map(s.artifacts);
      const existing = next.get(artifact.id);
      if (
        existing &&
        (existing.version > artifact.version ||
          (existing.revision && (artifact.version === existing.version || !artifact.revision)))
      )
        return s;
      if (existing) {
        next.set(artifact.id, {
          ...existing,
          ...artifact,
          version: Math.max(existing.version, artifact.version),
          updatedAt: Date.now(),
        });
      } else {
        next.set(artifact.id, { ...artifact, createdAt: Date.now(), updatedAt: Date.now() });
      }
      const previous = new Map(s.previous);
      if (existing?.revision && artifact.revision && existing.version < artifact.version)
        previous.set(artifact.id, existing);
      return { artifacts: next, previous };
    }),

  openArtifact: (id, pinned) => set({ activeArtifactId: id, pinned, panelMode: "artifact" }),

  setPanelMode: (mode) => set({ panelMode: mode }),

  clearArtifacts: () =>
    set({
      pinned: undefined,
      previous: new Map(),
      artifacts: new Map(),
      activeArtifactId: null,
      panelMode: "tools",
    }),
}));
