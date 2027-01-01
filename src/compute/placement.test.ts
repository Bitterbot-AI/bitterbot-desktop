import { createHash, randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import type { MeshBridge } from "./mesh-protocol.js";
import { ComputeMeshService } from "./mesh-service.js";
import { ComputeMeshStore } from "./mesh-store.js";
import type { ComputeMeshSnapshot } from "./mesh-types.js";
import { advanceBatch, parseAccess } from "./mesh-work.js";
import { chooseDevice, privateDevice } from "./placement.js";
const now = Date.now();
const work = { kind: "sha256" as const, scope: "team" };
function candidate(letter: string, memoryMib: number) {
  return {
    peerId: "12D3KooW" + letter.repeat(44),
    pools: ["team"],
    device: {
      device: randomUUID(),
      name: "Desk",
      worker: "local-worker" as const,
      epoch: 1,
      busy: false,
      cpuThreads: 2,
      memoryMib,
    },
  };
}
const a = candidate("A", 1024),
  b = candidate("B", 4096);
const peers = [a, b].map((c) => ({
  version: 1 as const,
  peerId: c.peerId,
  issuedAt: now,
  expiresAt: now + 60000,
  accepting: true,
  pubkey: "",
  region: "",
  cpuSlots: 1,
  memoryMib: c.device.memoryMib,
  gpuSlots: 0,
  models: [],
  signature: "",
  reliability: 1,
  admitted: true,
}));
const placement = (c: typeof a) => ({
  candidates: [c.peerId],
  name: "Desk",
  kind: "automatic" as const,
  target: {
    worker: c.device.worker,
    device: c.device.device,
    epoch: 1,
    expires: Math.floor(now / 1000) + 1000,
  },
});
it("selects by capacity among eligible peers and uses only comparable history for timing", () => {
  expect(chooseDevice([a, b], peers, [], work, now)?.peerId).toBe(b.peerId);
  const history: ComputeMeshSnapshot["batches"] = [a, a, a, b, b, b].map((c, i) => ({
    ...work,
    mode: "private",
    id: String(i),
    status: "succeeded",
    placement: placement(c),
    items: 2,
    createdAt: now - (c === a ? 100 : 1000),
    finishedAt: now,
    shards: [{ status: "succeeded", peerId: c.peerId }],
  }));
  expect(chooseDevice([a, b], peers, history, work, now)?.peerId).toBe(a.peerId);
  history[0]!.scope = "other";
  expect(chooseDevice([a, b], peers, history, work, now)?.peerId).toBe(b.peerId);
  for (const bad of [
    { ...b, pools: ["no"] },
    { ...b, device: { ...b.device, busy: true } },
  ])
    expect(chooseDevice([a, bad], peers, [], work, now)?.peerId).toBe(a.peerId);
  expect(chooseDevice([a], peers, [], work, now + 60000)).toBeUndefined();
  expect(
    chooseDevice(
      [b],
      peers,
      [],
      { ...work, kind: "embeddings", model: "m", digest: "a".repeat(64) },
      now,
    ),
  ).toBeUndefined();
});
it("requires a current isolated worker and rejects malformed peer metadata", () => {
  expect(privateDevice({ enabled: true })).toBeUndefined();
  expect(() =>
    parseAccess({ ...a, projects: [], device: { ...a.device, worker: "other" } }),
  ).toThrow();
  expect(() =>
    parseAccess({ ...a, projects: [], device: { ...a.device, name: "spoof\u202e" } }),
  ).toThrow();
});
it.each(["success", "policy change", "wrong worker"])(
  "checks the actual private executor before trusting a result (%s)",
  async (scenario) => {
    const db = new ComputeMeshStore(":memory:");
    const mesh = new ComputeMeshService({} as MeshBridge, db, () => null);
    db.peer(peers[0]!);
    const req = {
      ...work,
      mode: "private" as const,
      inputs: ["test"],
      intent: randomUUID(),
      peers: [a.peerId],
      placement: placement(a),
    };
    const job = {
      id: randomUUID(),
      target: req.placement.target,
      worker: scenario === "wrong worker" ? "other" : "local-worker",
      status: "succeeded",
      result: { hashes: [createHash("sha256").update("test").digest("hex")] },
    };
    const call = vi.spyOn(mesh, "call").mockImplementation(async (_, method) =>
      method.endsWith("/access")
        ? {
            pools: ["team"],
            projects: [],
            device: { ...a.device, epoch: scenario === "policy change" ? 2 : 1 },
          }
        : job,
    );
    expect(() => mesh.submit(req)).toThrow(/access/);
    call.mockResolvedValueOnce({ pools: ["team"], projects: [], device: a.device });
    await mesh.checkAccess(a.peerId);
    call.mockClear();
    const batch = mesh.submit(req);
    expect(() => mesh.submit({ ...req, placement: placement(b) })).toThrow();
    expect(() => mesh.submit({ ...req, mode: "collective" })).toThrow();
    expect(() => mesh.submit({ ...req, peers: [a.peerId, b.peerId] })).toThrow();
    await advanceBatch(mesh, batch);
    if (scenario === "policy change") expect(call).toHaveBeenCalledTimes(1);
    else
      expect(call).toHaveBeenCalledWith(
        a.peerId,
        "compute/v1/submit",
        expect.objectContaining({
          spec: expect.objectContaining({ target: req.placement.target }),
        }),
      );
    expect(db.batch(batch.id)?.status).toBe(
      scenario === "policy change" ? "cancelled" : scenario === "success" ? "succeeded" : "failed",
    );
    db.close();
  },
);
