import { createHash } from "node:crypto";
import type { ComputeDescriptor } from "./mesh-protocol.js";
import type { ComputeMeshService } from "./mesh-service.js";
import type { MeshBatch } from "./mesh-store.js";
import type { DeviceTarget, MeshAccess } from "./mesh-types.js";
import { validIdentity, validDeviceName, sameDevice, fitsDevice } from "./placement.js";
import { decodeTasks, verifyNumeric } from "./workflow-numeric.js";

export type BatchRequest = Pick<
  MeshBatch,
  "intent" | "mode" | "scope" | "kind" | "model" | "digest" | "inputs" | "peers" | "placement"
>;
export function parseAccess(value: unknown): MeshAccess {
  const access = value as Partial<MeshAccess> | null;
  const scopes = (items: unknown): items is string[] =>
    Array.isArray(items) &&
    items.length <= 128 &&
    items.every((item) => typeof item === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(item));
  if (!scopes(access?.pools) || !scopes(access?.projects)) throw Error("Invalid access response");
  const { device: d } = access;
  if (
    d !== undefined &&
    (!validIdentity(d) ||
      !validDeviceName(d.name) ||
      typeof d.busy !== "boolean" ||
      !Number.isSafeInteger(d.memoryMib) ||
      !Number.isSafeInteger(d.cpuThreads) ||
      d.memoryMib < 1 ||
      d.cpuThreads < 1 ||
      (d.model !== undefined &&
        (!d.model ||
          typeof d.model.model !== "string" ||
          !d.model.model ||
          d.model.model.length > 128 ||
          typeof d.model.digest !== "string" ||
          !/^[a-f0-9]{64}$/.test(d.model.digest))))
  )
    throw Error("Invalid device");
  return {
    pools: access.pools,
    projects: access.projects,
    ...(access.donated === true && access.projects.includes("community")
      ? {
          donated: true,
          ...(access.workflowV1 === true ? { workflowV1: true as const } : {}),
          ...(access.maxEmbeddingItems === 16 ? { maxEmbeddingItems: 16 as const } : {}),
        }
      : {}),
    ...(d ? { device: d } : {}),
  };
}

export function supportsBatch(
  peer: ComputeDescriptor,
  request: Pick<BatchRequest, "kind" | "model" | "digest">,
) {
  if (!peer.accepting || peer.expiresAt <= Date.now() || peer.cpuSlots < 1) return false;
  if (request.kind !== "embeddings") return peer.memoryMib >= 256;
  return (
    peer.gpuSlots > 0 &&
    peer.memoryMib >= 2048 &&
    peer.models.some((m) => m.model === request.model && m.digest === request.digest)
  );
}

export function validateBatch(p: BatchRequest, internalWorkflow = false): void {
  const fields = new Set([
    "intent",
    "mode",
    "scope",
    "kind",
    "model",
    "digest",
    "inputs",
    "peers",
    "placement",
  ]);
  if (!p || typeof p !== "object" || Object.keys(p).some((key) => !fields.has(key)))
    throw Error("Unknown batch fields");
  if (p.placement !== undefined) {
    const x = p.placement;
    if (
      !x ||
      (x.kind !== "named" && x.kind !== "automatic") ||
      Object.keys(x).length !== 4 ||
      !Array.isArray(x.candidates) ||
      x.candidates.length > 16 ||
      (x.kind === "named" && x.candidates.length !== 1) ||
      new Set(x.candidates).size !== x.candidates.length ||
      !x.candidates.includes(p.peers?.[0] ?? "") ||
      x.candidates.some(
        (peer) => typeof peer !== "string" || !/^12D3KooW[1-9A-HJ-NP-Za-km-z]{44}$/.test(peer),
      ) ||
      !validDeviceName(x.name) ||
      !validIdentity(x.target) ||
      Object.keys(x.target).length !== 4 ||
      !Number.isSafeInteger(x.target.expires) ||
      p.mode !== "private" ||
      p.peers?.length !== 1
    )
      throw Error("Invalid device placement");
  }
  if (p.kind === "sha256" && (p.model !== undefined || p.digest !== undefined))
    throw Error("CPU batches do not select a model");
  if (
    !p ||
    typeof p !== "object" ||
    typeof p.intent !== "string" ||
    !/^[-a-zA-Z0-9_]{8,80}$/.test(p.intent) ||
    !["private", "collective"].includes(p.mode) ||
    typeof p.scope !== "string" ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(p.scope) ||
    !(["sha256", "embeddings"].includes(p.kind) || (internalWorkflow && p.kind === "workflow")) ||
    !Array.isArray(p.inputs) ||
    p.inputs.length < 1 ||
    p.inputs.length > 512 ||
    p.inputs.some((s) => typeof s !== "string") ||
    Buffer.byteLength(JSON.stringify(p.inputs)) > 32 * 1024 ||
    !Array.isArray(p.peers) ||
    p.peers.length < 1 ||
    p.peers.length > 16 ||
    new Set(p.peers).size !== p.peers.length ||
    p.peers.some((s) => typeof s !== "string" || !/^12D3KooW[1-9A-HJ-NP-Za-km-z]{44}$/.test(s))
  )
    throw Error("Invalid batch: choose peers, a scope and 1–512 inputs (32 KiB maximum)");
  if (p.kind === "workflow") {
    if (
      p.model !== undefined ||
      p.digest !== undefined ||
      p.placement ||
      p.mode !== "collective" ||
      p.scope !== "community"
    )
      throw Error("Invalid workflow scope");
    decodeTasks(p.inputs);
  }
  if (
    p.kind === "embeddings" &&
    (p.inputs.length > 32 ||
      typeof p.model !== "string" ||
      p.model.length < 1 ||
      p.model.length > 128 ||
      typeof p.digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(p.digest))
  )
    throw Error("Choose a pinned model and up to 32 GPU inputs");
}
type RemoteJob = {
  target?: DeviceTarget;
  worker?: string;
  id: string;
  status: string;
  result: unknown;
};
export function verifyShard(
  batch: MeshBatch,
  offset: number,
  count: number,
  value: unknown,
): unknown[] {
  if (!value || typeof value !== "object") throw Error("Missing result");
  const r = value as Record<string, unknown>;
  if (batch.kind === "workflow")
    return verifyNumeric(decodeTasks(batch.inputs.slice(offset, offset + count)), r.rows);
  if (batch.kind === "sha256") {
    const expected = batch.inputs
      .slice(offset, offset + count)
      .map((s) => createHash("sha256").update(s).digest("hex"));
    if (JSON.stringify(expected) !== JSON.stringify(r.hashes)) throw Error("CPU result mismatch");
    return expected;
  }
  const rows = r.embeddings;
  if (
    !Array.isArray(rows) ||
    rows.length !== count ||
    rows.some(
      (row) =>
        !Array.isArray(row) ||
        row.length < 1 ||
        row.length > 8192 ||
        row.some((v) => typeof v !== "number" || !Number.isFinite(v)),
    ) ||
    rows.some((row) => row.length !== rows[0].length)
  )
    throw Error("Invalid embedding shape");
  const e = r.execution as Record<string, unknown> | undefined;
  if (
    !e ||
    e.model !== batch.model ||
    e.model_digest !== batch.digest ||
    e.backend !== "ollama" ||
    e.fully_gpu_resident !== true ||
    e.dimensions !== rows[0].length
  )
    throw Error("Runtime evidence mismatch");
  return rows;
}
function cancellationRequested(mesh: ComputeMeshService, b: MeshBatch): boolean {
  const state = mesh.store.batch(b.id)?.status ?? b.status;
  return state === "cancelling" || state === "cancelled";
}
async function cancelShard(
  mesh: ComputeMeshService,
  b: MeshBatch,
  s: MeshBatch["shards"][number],
): Promise<void> {
  if (s.jobId || s.attempts > 0) {
    const receipt = await mesh.cancelRemote(s.peerId, `mesh-${b.id}-${s.index}`);
    if (s.jobId && receipt.job_id !== s.jobId) throw Error("Cancellation job binding mismatch");
    s.cancelledRemoteStatus = receipt.status;
  }
  s.status = "cancelled";
  s.error = undefined;
}
export async function advanceBatch(mesh: ComputeMeshService, b: MeshBatch): Promise<void> {
  if (b.agentDonation && b.status === "running" && !mesh.automaticBatchAllowed(b)) {
    mesh.cancel(b.id);
    return;
  }
  const pending = b.shards.filter((s) => !["succeeded", "failed", "cancelled"].includes(s.status));
  const selected = pending
    .toSorted((a, c) => (a.lastTriedAt ?? 0) - (c.lastTriedAt ?? 0))
    .slice(0, 4);
  for (const s of selected) {
    s.lastTriedAt = Date.now();
  }
  mesh.store.saveBatch(b);
  await Promise.all(
    selected.map(async (s) => {
      try {
        if (cancellationRequested(mesh, b)) {
          await cancelShard(mesh, b, s);
          return;
        }
        // Retries of active work use the same key. Cancellation never replays a
        // submission: the runtime atomically fences this key instead.
        if (!s.jobId) {
          if (Date.now() - b.createdAt >= 20 * 60_000) {
            if (s.attempts > 0) {
              await cancelShard(mesh, b, s);
            }
            s.status = "failed";
            s.error = "Batch deadline exceeded. No further submissions.";
            return;
          }
          const access = parseAccess(await mesh.call(s.peerId, "compute/v1/access", {}));
          // A previous community grant alone does not establish that this worker is still donating.
          if (
            b.agentDonation &&
            (!access.donated ||
              (b.kind === "workflow"
                ? !access.workflowV1
                : s.count > (access.maxEmbeddingItems ?? 1)) ||
              !mesh.automaticBatchAllowed(b))
          ) {
            mesh.cancel(b.id);
            await cancelShard(mesh, b, s);
            return;
          }
          const placement = b.placement;
          if (
            placement &&
            (!access.pools.includes(b.scope) ||
              !access.device ||
              access.device.name !== placement.name ||
              !sameDevice(placement.target, access.device) ||
              !fitsDevice(access.device, b) ||
              placement.target.expires <= Date.now() / 1000)
          ) {
            mesh.cancel(b.id);
            await cancelShard(mesh, b, s);
            s.error = "Device or approval changed. Review again before sending.";
            return;
          }
          if (!(b.mode === "private" ? access.pools : access.projects).includes(b.scope)) {
            if (!cancellationRequested(mesh, b)) {
              s.error = "The peer has not approved this pool or project.";
              return;
            }
          }
          // Cancel may have arrived while the access RPC was in flight.
          if (cancellationRequested(mesh, b)) {
            await cancelShard(mesh, b, s);
            return;
          }
          if (
            b.policyVersion !== undefined &&
            (b.policyVersion !== 1 ||
              !mesh.store.peers().some((p) => p.peerId === s.peerId && supportsBatch(p, b)))
          ) {
            s.error = "Waiting for a current offer with matching resources and model.";
            return;
          }
          if (Date.now() - b.createdAt >= 20 * 60_000) throw Error("Batch deadline exceeded");
          s.attempts = Math.max(s.attempts, 1);
          // Persist before sending, so a crash/lost response is never mistaken
          // for work that stayed local. No await between the cancel check and this.
          mesh.store.saveBatch(b);
          const job = await mesh.call<RemoteJob>(s.peerId, "compute/v1/submit", {
            spec: {
              ...(b.placement ? { target: b.placement.target } : {}),
              idempotency_key: `mesh-${b.id}-${s.index}`,
              mode:
                b.mode === "private"
                  ? { kind: "private", pool_id: b.scope }
                  : { kind: "collective", project_id: b.scope },
              workload: {
                kind: b.kind,
                texts: b.inputs.slice(s.offset, s.offset + s.count),
                ...(b.kind === "embeddings" ? { model: b.model, model_digest: b.digest } : {}),
              },
              resources: {
                cpu_threads: 1,
                memory_mib: b.kind === "embeddings" ? 2048 : 256,
                require_gpu: b.kind === "embeddings",
              },
            },
          });
          if (!/^[a-f0-9-]{36}$/.test(job.id)) throw Error("Invalid remote job");
          s.jobId = job.id;
          s.status = "queued";
          mesh.store.activity(s.peerId, "shard_dispatched", s.count);
        }
        if (cancellationRequested(mesh, b)) {
          await cancelShard(mesh, b, s);
          return;
        }
        if (!s.jobId) return;
        const job = await mesh.call<RemoteJob>(s.peerId, "compute/v1/job", { id: s.jobId });
        if (job.id !== s.jobId) throw Error("Remote job binding mismatch");
        if (job.status === "succeeded") {
          try {
            const target = b.placement?.target;
            if (
              target &&
              (!sameDevice(target, job.target) ||
                job.target?.expires !== target.expires ||
                job.worker !== target.worker)
            )
              throw Error("Executor mismatch");
            s.result = verifyShard(b, s.offset, s.count, job.result);
          } catch {
            // A terminal but invalid result cannot improve with more status polls.
            s.status = "failed";
            s.error = "Result rejected. The returned data did not match the requested work.";
            mesh.store.activity(s.peerId, "result_rejected", s.count);
            return;
          }
          s.status = "succeeded";
          s.error = undefined;
          if (mesh.store.outcome(`${s.peerId}:${s.jobId}`, s.peerId, true))
            mesh.store.activity(s.peerId, "shard_completed", s.count);
        } else if (["failed", "cancelled"].includes(job.status)) {
          s.status = job.status;
          if (mesh.store.outcome(`${s.peerId}:${s.jobId}`, s.peerId, false))
            mesh.store.activity(s.peerId, "shard_failed", s.count);
        } else {
          s.status = "running";
          s.failures = 0;
          if (Date.now() - b.createdAt > 20 * 60_000 && !cancellationRequested(mesh, b)) {
            mesh.cancel(b.id);
            s.error = "Deadline reached. Waiting for cancellation confirmation.";
          }
        }
      } catch {
        if (cancellationRequested(mesh, b) && !s.jobId && s.attempts === 0) {
          s.status = "cancelled";
          s.error = undefined;
          return;
        }
        s.failures = (s.failures ?? 0) + 1;
        s.error = cancellationRequested(mesh, b)
          ? "Waiting for the operator to confirm cancellation; workload will not be resubmitted"
          : "Peer unavailable, scope refused or result rejected";
        // Free work only. Transport failures are not negative reputation evidence.
        // Do not move ambiguous submissions elsewhere: that could duplicate work.
        if (Date.now() - b.createdAt >= 20 * 60_000 && !cancellationRequested(mesh, b)) {
          if (s.attempts > 0) {
            mesh.cancel(b.id);
            s.error = "Deadline reached. Waiting for cancellation confirmation.";
          } else s.status = "failed";
        }
      }
    }),
  );
  const current = mesh.store.batch(b.id);
  if (current?.status === "cancelling" || current?.status === "cancelled")
    b.status = current.status;
  const done = b.shards.every((s) => ["succeeded", "failed", "cancelled"].includes(s.status));
  if (done) {
    if (b.status === "cancelling" || b.status === "cancelled") b.status = "cancelled";
    else if (b.shards.every((s) => s.status === "succeeded")) {
      const rows = b.shards.flatMap((s) => s.result as unknown[]);
      if (
        b.kind === "embeddings" &&
        rows.some((row) => !Array.isArray(row) || row.length !== (rows[0] as unknown[]).length)
      )
        b.status = "failed";
      else {
        b.status = "succeeded";
        b.result = {
          [b.kind === "sha256" ? "hashes" : b.kind === "workflow" ? "rows" : "embeddings"]: rows,
          verification:
            b.kind === "sha256"
              ? "recomputed"
              : b.kind === "workflow"
                ? "shape_and_feasibility_only"
                : b.agentDonation
                  ? "shape_and_reported_runtime_only"
                  : "shape_and_runtime_only_trusted_operators",
        };
      }
    } else b.status = "failed";
    if (current?.status !== "cancelled")
      mesh.store.activity("", `batch_${b.status}`, b.inputs.length);
  }
  mesh.store.saveBatch(b);
}
