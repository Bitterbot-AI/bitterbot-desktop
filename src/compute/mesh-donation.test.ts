import { randomBytes, randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { SoapboxClient } from "../infra/soapbox-client.js";
import { DONATED_MODEL } from "./donated-runtime.js";
import { type MeshBridge, peerIdForPublicKey } from "./mesh-protocol.js";
import { ComputeMeshService } from "./mesh-service.js";
import { ComputeMeshStore } from "./mesh-store.js";

function fixture() {
  const store = new ComputeMeshStore(":memory:");
  const admin = new SoapboxClient("http://127.0.0.1:1", "a".repeat(64));
  vi.spyOn(admin, "status").mockResolvedValue({
    enabled: true,
    capabilities: { mesh_admissions: true },
    principal: { id: "admin", roles: ["admin"], pools: ["private"], projects: ["community"] },
    host: {
      version: 1,
      device: "one",
      worker: "local-worker",
      epoch: 1,
      busy: false,
      used_seconds: 0,
      reason: null,
      policy: { name: "GPU", idle_only: false, idle_minutes: 5, daily_minutes: 60 },
    },
  });
  const request = vi
    .spyOn(admin, "request")
    .mockImplementation(async (_method, path, body) =>
      path === "/v1/jobs" ? { id: randomUUID(), spec: body, status: "queued" } : {},
    );
  const backend = { admin, client: () => admin, networkProfile: "one" };
  const service = () => new ComputeMeshService({} as MeshBridge, store, () => backend);
  function discover() {
    const pubkey = randomBytes(32).toString("base64");
    const peerId = peerIdForPublicKey(pubkey);
    store.peer({
      version: 1,
      peerId,
      pubkey,
      issuedAt: Date.now(),
      expiresAt: Date.now() + 120000,
      region: "",
      accepting: false,
      cpuSlots: 0,
      gpuSlots: 0,
      memoryMib: 0,
      models: [],
      signature: "a".repeat(128),
    });
    return peerId;
  }
  const peer = discover();
  const mesh = service();
  const access = () => mesh.handle(peer, "compute/v1/access", {});
  const submit = (overrides: Record<string, unknown> = {}) =>
    mesh.handle(peer, "compute/v1/submit", {
      spec: {
        mode: { kind: "collective", project_id: "community" },
        workload: { kind: "sha256", texts: ["public"] },
        resources: { cpu_threads: 1, memory_mib: 256, require_gpu: false },
        idempotency_key: "mesh-" + randomUUID() + "-0",
        ...overrides,
      },
    });
  return { mesh, peer, access, submit, request, store, discover, service, backend };
}
it("requires opt-in, accepts current mesh identities and only issues community access at submission", async () => {
  const { mesh, peer, access, submit, request, store, service, backend } = fixture();
  try {
    expect(mesh.status().networkDonation).toBe(false);
    expect((await access()).ok).toBe(false);
    await mesh.setDonation(true);
    expect(service().status().networkDonation).toBe(true);
    expect((await mesh.handle("stranger", "compute/v1/access", {})).ok).toBe(false);
    expect((await access()).result).toEqual({
      donated: true,
      maxEmbeddingItems: 16,
      pools: [],
      projects: ["community"],
    });
    for (const payload of [
      { mode: { kind: "private", pool_id: "private" } },
      { mode: { kind: "paid" } },
      { mode: { kind: "collective", project_id: "other" } },
      { target: {} },
      { workload: { kind: "unknown", texts: ["test"] } },
    ])
      expect((await submit(payload)).ok).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect(store.grant(peer)).toBeUndefined();
    expect((await submit()).ok).toBe(true);
    expect(request).toHaveBeenCalledWith(
      "POST",
      "/v1/admissions",
      expect.objectContaining({ pools: [], projects: ["community"] }),
    );
    expect((await submit({ mode: { kind: "private", pool_id: "private" } })).ok).toBe(false);
    backend.networkProfile = "two";
    expect((await access()).ok).toBe(false);
    expect(mesh.status().networkDonation).toBe(false);
  } finally {
    store.close();
  }
});
it("withdraws only the donated grants, including when the coordinator is offline", async () => {
  const { mesh, peer, access, submit, request, store, discover, service } = fixture();
  try {
    const teammate = discover();
    await mesh.grant(teammate, ["private"], []);
    await mesh.setDonation(true);
    expect((await submit()).ok).toBe(true);
    request.mockRejectedValueOnce(Error("offline"));
    await mesh.setDonation(false);
    expect((await access()).ok).toBe(false);
    expect(store.pendingRevocations().map((g) => g.peerId)).toEqual([peer]);
    expect(store.grant(teammate)).toMatchObject({ enabled: true, pools: ["private"] });
    await service().tick();
    expect(store.pendingRevocations()).toEqual([]);
    expect(service().status().networkDonation).toBe(false);
  } finally {
    store.close();
  }
});
it("keeps manually revoked peers excluded across network opt-ins", async () => {
  const { mesh, peer, access, submit, store } = fixture();
  try {
    await mesh.setDonation(true);
    await submit();
    await mesh.revoke(peer);
    await mesh.setDonation(false);
    await mesh.setDonation(true);
    expect((await access()).ok).toBe(false);
    expect((await submit()).ok).toBe(false);
    await mesh.grant(peer, ["private"], []);
    expect((await access()).result).toEqual({ pools: ["private"], projects: [] });
  } finally {
    store.close();
  }
});
it("accepts bundled community embeddings only with a pinned model and GPU requirement", async () => {
  const { mesh, submit, store, request } = fixture();
  try {
    await mesh.setDonation(true);
    const workload = {
      kind: "embeddings",
      texts: ["one", "two", "three", "four"],
      model: DONATED_MODEL.model,
      model_digest: DONATED_MODEL.digest,
    };
    const resources = { cpu_threads: 1, memory_mib: 1024, require_gpu: true };
    expect((await submit({ workload })).ok).toBe(false);
    expect(
      (await submit({ workload: { ...workload, model_digest: "0".repeat(64) }, resources })).ok,
    ).toBe(false);
    expect(
      (
        await submit({
          workload: { ...workload, texts: Array.from({ length: 17 }, () => "public") },
          resources,
        })
      ).ok,
    ).toBe(false);
    expect(request).not.toHaveBeenCalled();
    expect((await submit({ workload, resources })).ok).toBe(true);
    expect(request).toHaveBeenCalledWith(
      "POST",
      "/v1/jobs",
      expect.objectContaining({ workload, resources }),
    );
  } finally {
    store.close();
  }
});
