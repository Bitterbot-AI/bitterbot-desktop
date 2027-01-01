import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { automaticDeadline, DONATED_MODEL } from "./donated-runtime.js";
import type { ComputeMeshService } from "./mesh-service.js";
import type { WorkflowOperation } from "./mesh-types.js";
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

async function donors(
  mesh: ComputeMeshService,
  signal?: AbortSignal,
  workflow?: WorkflowOperation,
) {
  const numeric = workflow === "simulate" || workflow === "allocate";
  const candidates = mesh.store
    .peers()
    .filter((p) =>
      supportsBatch(p, numeric ? { kind: "workflow" } : { kind: "embeddings", ...DONATED_MODEL }),
    )
    .map((p) => ({
      id: p.peerId,
      reliability: mesh.store.reliability(p.peerId),
      slots: numeric ? p.cpuSlots : p.gpuSlots,
    }))
    .toSorted((a, b) => b.reliability - a.reliability || b.slots - a.slots);
  // Avoid stalling a turn on unresponsive peers. Only access metadata goes out here.
  const selected: string[] = [];
  const legacy: string[] = [];
  const deadline = Date.now() + 8000;
  for (let i = 0; i < candidates.length && selected.length < 4 && Date.now() < deadline; i += 8) {
    signal?.throwIfAborted();
    if (!mesh.permitsAutomaticWork(workflow)) break;
    const group = candidates.slice(i, i + 8);
    const admitted = new Map<string, boolean>();
    const probes = group.map(async ({ id }) => {
      const access = await mesh.checkAccess(id);
      if (
        access.donated &&
        access.projects.includes("community") &&
        (!numeric || access.workflowV1)
      )
        admitted.set(id, numeric || access.maxEmbeddingItems === 16);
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
  const response = await runDonated(
    mesh,
    docs.map((d) => d.text),
    signal,
  );
  if (response.rows) {
    try {
      const rows = response.rows;
      const byText = new Map(docs.map((d, i) => [d.text, rows[i]!]));
      const grouped = await groupReadingList(
        sources,
        sources.map((source) => byText.get(source.text)),
      );
      return summary(grouped, "Grouped public sources using free community compute", response.id);
    } catch {
      /* Fall back if vectors cannot be normalized. */
    }
  }
  return summary(local, response.reason, response.id);
}

/** Internal path only. Callers validate provenance and apply operation-specific limits first. */
export async function runDonated(
  mesh: ComputeMeshService,
  inputs: string[],
  signal?: AbortSignal,
  workflow?: WorkflowOperation,
): Promise<{ rows?: number[][]; id?: string; reason: string }> {
  signal?.throwIfAborted();
  if (!mesh.permitsAutomaticWork(workflow)) return { reason: "Automatic use is off" };
  let id: string | undefined;
  let finished = false;
  try {
    const { peers, batched } = await donors(mesh, signal, workflow);
    signal?.throwIfAborted();
    if (!peers.length) return { reason: "No compatible donor available" };
    // Recheck policy after discovery. Serialize automatic batches on this gateway
    // so parallel tool calls cannot saturate the queue or duplicate an analysis.
    if (mesh.store.active().some((b) => b.agentDonation))
      return { reason: "Another agent batch is active" };
    const batch = mesh.submitDonated(
      randomUUID(),
      inputs,
      peers.slice(0, inputs.length),
      batched,
      workflow,
    );
    id = batch.id;
    const deadline = automaticDeadline(batch);
    while (Date.now() < deadline && mesh.permitsAutomaticWork(workflow)) {
      signal?.throwIfAborted();
      const current = mesh.store.batch(id);
      if (!current || current.status !== "running") {
        finished = true;
        if (current?.status === "succeeded" && !current.cleared) {
          const result = current.result as { embeddings?: number[][]; rows?: number[][] } | null;
          if (current.kind === "workflow") {
            if (!result?.rows) throw Error("Missing CPU workflow output");
            return { rows: result.rows, id, reason: "Free community CPU" };
          }
          const rows = result?.embeddings;
          if (
            !Array.isArray(rows) ||
            rows.length !== inputs.length ||
            rows.some(
              (row) =>
                !Array.isArray(row) ||
                row.every((x) => x === 0) ||
                row.length !== 384 ||
                row.some((x) => typeof x !== "number" || !Number.isFinite(x) || Math.abs(x) > 1e6),
            )
          )
            throw Error("Invalid MiniLM output");

          return { rows, id, reason: "Free community GPU" };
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
  return { reason: "Community analysis unavailable or interrupted", id };
}
