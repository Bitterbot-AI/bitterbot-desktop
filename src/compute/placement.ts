import type { SoapboxStatus } from "../infra/soapbox-client.js";
import type { ComputeMeshSnapshot, MeshDevice, DeviceTarget } from "./mesh-types.js";

export function privateDevice(status: SoapboxStatus): MeshDevice | undefined {
  const host = status.host;
  if (!status.capabilities?.exact_executor || host?.version !== 1 || host.reason !== null) return;
  const node = status.nodes?.find((n) => n.id === host.worker);
  if (
    !node?.online ||
    node.operator_paused ||
    node.offer.paused ||
    node.offer.isolation !== "docker_v1" ||
    !node.offer.modes.includes("private")
  )
    return;
  const { runtime, gpu_observed, memory_mib, cpu_threads } = node.offer;
  return {
    device: host.device,
    worker: host.worker,
    epoch: host.epoch,
    name: host.policy.name,
    busy: host.busy,
    memoryMib: memory_mib,
    cpuThreads: cpu_threads,
    ...(gpu_observed && runtime
      ? { model: { model: runtime.model, digest: runtime.model_digest } }
      : {}),
  };
}

export function validIdentity(d: Omit<DeviceTarget, "expires">) {
  return (
    typeof d?.device === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(d.device) &&
    d.worker === "local-worker" &&
    Number.isSafeInteger(d.epoch) &&
    d.epoch > 0
  );
}
export function validDeviceName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    !!name.trim() &&
    Array.from(name).length <= 48 &&
    !/[\p{Cc}\p{Cf}]/u.test(name)
  );
}

export function sameDevice(t: DeviceTarget, d?: Omit<DeviceTarget, "expires"> | null) {
  return d?.device === t.device && d.worker === t.worker && d.epoch === t.epoch;
}

type Work = { kind: string; model?: string; digest?: string; scope: string };
export function fitsDevice(d: MeshDevice, w: Work) {
  return (
    d.cpuThreads >= 1 &&
    (w.kind === "sha256"
      ? d.memoryMib >= 256
      : d.memoryMib >= 2048 &&
        d.model !== undefined &&
        d.model.model === w.model &&
        d.model.digest === w.digest)
  );
}

export type Candidate = { peerId: string; device: MeshDevice; pools: string[] };
// Compare observed end-to-end durations only across like work. When a candidate
// has insufficient history use capacity across the whole set, never synthetic timings.
export function chooseDevice(
  candidates: Candidate[],
  peers: ComputeMeshSnapshot["peers"],
  history: ComputeMeshSnapshot["batches"],
  work: Work,
  now: number,
) {
  const eligible = candidates.filter(
    ({ peerId, device: d, pools }) =>
      !d.busy &&
      pools.includes(work.scope) &&
      fitsDevice(d, work) &&
      peers.some(
        (p) =>
          p.peerId === peerId &&
          p.accepting &&
          p.expiresAt > now &&
          p.cpuSlots > 0 &&
          (work.kind === "sha256"
            ? p.memoryMib >= 256
            : p.memoryMib >= 2048 &&
              p.gpuSlots > 0 &&
              p.models.some((m) => m.model === work.model && m.digest === work.digest)),
      ),
  );
  const ranked = eligible.map((c) => {
    const samples = history
      .filter(
        (b) =>
          b.status === "succeeded" &&
          b.mode === "private" &&
          b.scope === work.scope &&
          b.kind === work.kind &&
          b.model === work.model &&
          b.digest === work.digest &&
          b.placement?.target.device === c.device.device &&
          b.shards.length &&
          b.shards.every((s) => s.peerId === c.peerId) &&
          b.items > 0 &&
          b.createdAt &&
          b.finishedAt &&
          b.finishedAt > b.createdAt &&
          b.finishedAt <= now &&
          b.createdAt >= now - 30 * 86400000,
      )
      .map((b) => (b.finishedAt! - b.createdAt!) / b.items)
      .toSorted((a, b) => a - b);
    const mid = Math.floor(samples.length / 2);
    const median =
      samples.length === 0
        ? 0
        : samples.length % 2 === 1
          ? samples[mid]!
          : (samples[mid - 1]! + samples[mid]!) / 2;
    return { ...c, samples: samples.length, median };
  });
  const measured = ranked.length > 1 && ranked.every((c) => c.samples >= 3);
  const best = ranked.toSorted(
    (a, b) =>
      (measured ? a.median - b.median : 0) ||
      b.device.memoryMib - a.device.memoryMib ||
      b.device.cpuThreads - a.device.cpuThreads ||
      (a.peerId === b.peerId ? 0 : a.peerId < b.peerId ? -1 : 1),
  )[0];
  if (!best) return;
  return {
    ...best,
    reason:
      ranked.length === 1
        ? "Only eligible device"
        : measured
          ? "Lowest median time per item across comparable work (" +
            best.samples +
            " batches on this device)."
          : "Most available memory, then CPU threads. Too few comparable runs to predict speed.",
  };
}
