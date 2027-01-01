import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { automaticDeadline, DONATED_MODEL } from "./donated-runtime.js";
import type { ComputeMeshService } from "./mesh-service.js";
import { supportsBatch } from "./mesh-work.js";
import { groupReadingList, type ReadingList, type ReadingSource } from "./reading-list.js";

const MIN_DOCUMENTS = 4;
const MIN_CHARACTERS = 320;

// Results are hints about relationships between public sources. Never put
// remote text, arbitrary vectors or worker-provided labels in the prompt.
function summary(list: ReadingList, reason: string, batchId?: string) {
  const refs = new Map(list.documents.map((doc) => [doc.id, [doc.name, ...doc.copies]]));
  return {
    method: list.method === "batch" ? "donated_gpu" : "local_keywords",
    reason,
    batch_id: batchId,
    verification: list.method === "batch" ? "shape_and_reported_runtime_only" : "local",
    groups: list.groups.map((g) => g.ids.flatMap((id) => refs.get(id) ?? [])),
    shortlist: list.shortlist.map((id) => refs.get(id)?.[0]),
  };
}

async function donors(mesh: ComputeMeshService, signal?: AbortSignal) {
  const candidates = mesh.store
    .peers()
    .filter((p) => supportsBatch(p, { kind: "embeddings", ...DONATED_MODEL }))
    .map((p) => ({
      id: p.peerId,
      reliability: mesh.store.reliability(p.peerId),
      slots: p.gpuSlots,
    }))
    .toSorted((a, b) => b.reliability - a.reliability || b.slots - a.slots);
  // Avoid stalling a turn on unresponsive peers. Only access metadata goes out here.
  const selected: string[] = [];
  const legacy: string[] = [];
  const deadline = Date.now() + 8000;
  for (let i = 0; i < candidates.length && selected.length < 4 && Date.now() < deadline; i += 8) {
    signal?.throwIfAborted();
    if (!mesh.permitsAutomaticWork()) break;
    const group = candidates.slice(i, i + 8);
    const admitted = new Map<string, boolean>();
    const probes = group.map(async ({ id }) => {
      const access = await mesh.checkAccess(id);
      if (access.donated && access.projects.includes("community"))
        admitted.set(id, access.maxEmbeddingItems === 16);
    });
    const timer = new AbortController();
    try {
      await Promise.race([
        Promise.allSettled(probes),
        wait(Math.max(0, deadline - Date.now()), undefined, { signal: timer.signal }),
      ]);
      for (const { id } of group)
        if (admitted.has(id)) (admitted.get(id) ? selected : legacy).push(id);
    } finally {
      timer.abort();
    }
  }
  return { peers: (selected.length ? selected : legacy).slice(0, 4), batched: selected.length > 0 };
}

/** One owner-run analysis. Only the public-source collector supplies the texts. */
export async function analyzePublicSources(
  mesh: ComputeMeshService,
  sources: ReadingSource[],
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const local = await groupReadingList(sources);
  const docs = local.documents;
  if (docs.length < MIN_DOCUMENTS || docs.reduce((n, d) => n + d.text.length, 0) < MIN_CHARACTERS)
    return summary(local, "Small or duplicate-heavy batch");
  if (!mesh.permitsAutomaticWork()) return summary(local, "Automatic use is off");
  const inputs = docs.map((d) => d.text);
  let id: string | undefined;
  let finished = false;
  try {
    const { peers, batched } = await donors(mesh, signal);
    signal?.throwIfAborted();
    if (!peers.length) return summary(local, "No compatible donor available");
    // Recheck policy after discovery. Serialize automatic batches on this gateway
    // so parallel tool calls cannot saturate the queue or duplicate an analysis.
    if (mesh.store.active().some((b) => b.agentDonation))
      return summary(local, "Another agent batch is active");
    const batch = mesh.submitDonated(randomUUID(), inputs, peers, batched);
    id = batch.id;
    const deadline = automaticDeadline(batch);
    while (Date.now() < deadline && mesh.permitsAutomaticWork()) {
      signal?.throwIfAborted();
      const current = mesh.store.batch(id);
      if (!current || current.status !== "running") {
        finished = true;
        if (current?.status === "succeeded" && !current.cleared) {
          const result = current.result as { embeddings?: unknown[][] } | null;
          const rows = result?.embeddings;
          if (
            !Array.isArray(rows) ||
            rows.length !== docs.length ||
            rows.some(
              (row) =>
                !Array.isArray(row) ||
                row.length !== 384 ||
                row.some((x) => typeof x !== "number" || !Number.isFinite(x) || Math.abs(x) > 1e6),
            )
          )
            throw Error("Invalid MiniLM output");
          const byText = new Map(docs.map((d, i) => [d.text, rows[i]!]));
          const grouped = await groupReadingList(
            sources,
            sources.map((source) => byText.get(source.text)),
          );
          return summary(grouped, "Grouped public sources using free community compute", id);
        }
        break;
      }
      await wait(500, undefined, { signal });
    }
  } catch {
    signal?.throwIfAborted();
  } finally {
    if (id && !finished) {
      try {
        mesh.cancel(id);
      } catch {
        /* A stopped gateway fences interrupted agent batches on the next startup. */
      }
    }
  }
  return summary(local, "Community analysis unavailable or interrupted", id);
}
