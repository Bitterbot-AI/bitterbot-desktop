import { randomBytes, randomUUID } from "node:crypto";
import { Type } from "@sinclair/typebox";
import { afterEach, expect, it, vi } from "vitest";
import {
  DONATED_MODEL,
  registerAgentMesh,
  unregisterAgentMesh,
} from "../../compute/donated-runtime.js";
import { peerIdForPublicKey, type MeshBridge } from "../../compute/mesh-protocol.js";
import { ComputeMeshService } from "../../compute/mesh-service.js";
import { ComputeMeshStore } from "../../compute/mesh-store.js";
import { advanceBatch } from "../../compute/mesh-work.js";
import { wrapWebContent } from "../../security/external-content.js";
import { wrapToolsWithCache } from "../agent-tools.cache.js";
import { ToolCache } from "../tool-cache.js";
import { type AnyAgentTool, jsonResult } from "./common.js";
import { createDonatedResearch } from "./donated-compute-tool.js";

const options = {
  senderIsOwner: true,
  config: { compute: { autoUseDonated: true } },
  agentSessionKey: "agent:main:main",
};
const texts = [
  "Wild birds depend on wetland ecosystems for food and places to nest, especially during spring migration.",
  "Conservation of wetlands protects migratory birds and other wildlife along rivers and streams.",
  "Renewable energy from solar farms is stored in batteries and distributed overnight to many homes.",
  "Large batteries let electric utilities store energy from wind farms and solar generation systems.",
];
const search: AnyAgentTool = {
  name: "web_search",
  label: "Web Search",
  description: "test",
  parameters: Type.Object({}),
  execute: async () =>
    jsonResult({
      externalContent: { source: "web_search" },
      query: "private question outside result",
      results: [
        ...texts,
        "My phone is personal",
        "Contact user@example.org",
        "API key and passwords",
      ].map((t, i) => ({
        url: "https://example.org/" + i,
        description: wrapWebContent(t),
      })),
    }),
};
const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn();
  vi.useRealTimers();
});
function fixture() {
  let enabled = true;
  const store = new ComputeMeshStore(":memory:");
  const mesh = new ComputeMeshService(
    {} as MeshBridge,
    store,
    () => null,
    true,
    () => enabled,
  );
  registerAgentMesh(mesh);
  cleanup.push(() => {
    unregisterAgentMesh(mesh);
    store.close();
  });
  const pubkey = randomBytes(32).toString("base64");
  const id = peerIdForPublicKey(pubkey);
  const peer = {
    version: 1 as const,
    peerId: id,
    pubkey,
    issuedAt: Date.now(),
    expiresAt: Date.now() + 120000,
    region: "",
    cpuSlots: 1,
    gpuSlots: 1,
    memoryMib: 2048,
    accepting: true,
    models: [DONATED_MODEL],
    signature: "x".repeat(128),
  };
  store.peer(peer);
  const jobId = randomUUID();
  const call = vi.spyOn(mesh, "call").mockImplementation(async (_id, method) => {
    if (method.endsWith("/access")) return { donated: true, projects: ["community"], pools: [] };
    if (method.endsWith("/submit")) return { id: jobId };
    return {
      id: jobId,
      status: "succeeded",
      result: {
        embeddings: [Array.from({ length: 384 }, (_, i) => (i === 0 ? 1 : 0))],
        execution: {
          model: DONATED_MODEL.model,
          model_digest: DONATED_MODEL.digest,
          backend: "ollama",
          fully_gpu_resident: true,
          dimensions: 384,
        },
      },
    };
  });
  const research = createDonatedResearch(options, search)!;
  const run = async () => {
    const result = await research.webSearch.execute("search", {});
    const rows = (result.details as { results: { public_source?: string }[] }).results;
    const sources = rows.flatMap((r) => (r.public_source ? [r.public_source] : []));
    expect(sources).toEqual(["S1", "S2", "S3", "S4"]);
    return research.tool.execute("agent-run", { sources });
  };
  return {
    mesh,
    store,
    call,
    run,
    research,
    peer,
    off: () => {
      enabled = false;
    },
  };
}
it("requires owner opt-in, an enabled mesh, and a non-guest interactive run", () => {
  expect(createDonatedResearch(options, search)).toBeUndefined();
  const { off } = fixture();
  for (const variant of [
    { config: {} },
    { config: { compute: { autoUseDonated: true, enabled: false } } },
    { senderIsOwner: false },
    { memoryGuest: true },
    { agentSessionKey: "agent:main:subagent:abc" },
    { agentSessionKey: "agent:main:cron:test" },
  ]) {
    expect(createDonatedResearch({ ...options, ...variant }, search)).toBeUndefined();
  }
  off();
  expect(createDonatedResearch(options, search)).toBeUndefined();
});
it("binds only this run's search excerpts, bypasses the cross-run cache and rejects model text", async () => {
  const { research, call } = fixture();
  const cache = new ToolCache({ cacheableTools: ["web_search", "donated_compute"] });
  const wrapped = wrapToolsWithCache([research.webSearch, research.tool], cache);
  expect(wrapped[0]).toBe(research.webSearch);
  expect(wrapped[1]).toBe(research.tool);
  await research.webSearch.execute("search", {});
  const other = createDonatedResearch(options, search)!;
  await expect(other.tool.execute("call", { sources: ["S1"] })).rejects.toThrow();
  for (const args of [
    { sources: ["anything"] },
    { sources: ["S1"], inputs: ["private"] },
    { sources: ["S1"], mode: "paid_usdc" },
    { sources: ["S1", "S1"] },
  ])
    await expect(research.tool.execute("call", args)).rejects.toThrow();
  expect((await research.tool.execute("call", { sources: ["S1"] })).details).toMatchObject({
    method: "local_keywords",
  });
  expect(call).not.toHaveBeenCalled();
});

it("batches compatible embeddings in one isolated launch and rechecks the donor limit", async () => {
  const { call, mesh, run, store } = fixture();
  call.mockResolvedValue({
    donated: true,
    maxEmbeddingItems: 16,
    projects: ["community"],
    pools: [],
  });
  const response = run();
  await vi.waitFor(() => expect(store.active()).toHaveLength(1));
  const batch = store.active()[0]!;
  expect(batch.shards.map((s) => s.count)).toEqual([4]);
  call.mockResolvedValue({ donated: true, projects: ["community"], pools: [] });
  await advanceBatch(mesh, batch);
  expect((await response).details).toMatchObject({ method: "local_keywords" });
  expect(call.mock.calls.every(([, method]) => method === "compute/v1/access")).toBe(true);
});
it("runs a useful public batch on confirmed free GPU donors and returns only derived source references", async () => {
  const { call, mesh, store, run } = fixture();
  const response = run();
  await vi.waitFor(() => expect(store.active()).toHaveLength(1));
  const batch = store.active()[0]!;
  expect(batch).toMatchObject({
    agentDonation: true,
    mode: "collective",
    scope: "community",
    kind: "embeddings",
    ...DONATED_MODEL,
  });
  await advanceBatch(mesh, batch);
  const result = await response;
  expect(result.details).toMatchObject({
    method: "donated_gpu",
    verification: "shape_and_reported_runtime_only",
    batch_id: batch.id,
  });
  expect(JSON.stringify(result.details)).not.toContain("wetland");
  expect(batch.inputs.toSorted()).toEqual(texts.toSorted());
  expect(call.mock.calls.filter(([, method]) => method.endsWith("/submit"))).toHaveLength(4);
  expect(JSON.stringify(call.mock.calls)).not.toMatch(
    /private question|example.org|phone|passwords/,
  );
  expect(store.batch(batch.id)?.status).toBe("succeeded");
});
it("falls back locally for an ordinary grant or an unmatched model", async () => {
  const { call, run, store, peer } = fixture();
  call.mockResolvedValue({ pools: ["private"], projects: ["community"] });
  expect((await run()).details).toMatchObject({ method: "local_keywords" });
  expect(store.active()).toHaveLength(0);
  store.peer({
    ...peer,
    issuedAt: peer.issuedAt + 1,
    models: [{ ...DONATED_MODEL, digest: "a".repeat(64) }],
  });
  const other = createDonatedResearch(options, search)!;
  await other.webSearch.execute("search", {});
  expect(
    (await other.tool.execute("call", { sources: ["S1", "S2", "S3", "S4"] })).details,
  ).toMatchObject({ method: "local_keywords" });
  expect(call).toHaveBeenCalledTimes(1);
});
it.each(["withdraw", "disable"])(
  "stops before data leaves when grants or consent change during discovery (%s)",
  async (change) => {
    const { call, mesh, store, run, off } = fixture();
    const response = run();
    await vi.waitFor(() => expect(store.active()).toHaveLength(1));
    call.mockImplementation(async () => {
      if (change === "disable") off();
      return { donated: change !== "withdraw", projects: ["community"], pools: [] };
    });
    await advanceBatch(mesh, store.active()[0]!);
    expect((await response).details).toMatchObject({ method: "local_keywords" });
    expect(call.mock.calls.every(([, m]) => m === "compute/v1/access")).toBe(true);
    expect(store.batches()[0]?.status).toBe("cancelled");
  },
);

it("cancels queued work if the owner aborts the turn", async () => {
  const { research, store, call } = fixture();
  await research.webSearch.execute("web", {});
  const controller = new AbortController();
  const result = research.tool.execute(
    "call",
    { sources: ["S1", "S2", "S3", "S4"] },
    controller.signal,
  );
  await vi.waitFor(() => expect(store.active()).toHaveLength(1));
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(store.batches()[0]?.status).toBe("cancelled");
  expect(call.mock.calls.every(([, m]) => m === "compute/v1/access")).toBe(true);
});
it("drops invalid GPU rows and groups locally without another dispatch", async () => {
  const { run, store, call } = fixture();
  const response = run();
  await vi.waitFor(() => expect(store.active()).toHaveLength(1));
  const batch = store.active()[0]!;
  store.saveBatch({
    ...batch,
    status: "succeeded",
    result: { embeddings: texts.map(() => [1, 2, 3]) },
  });
  expect((await response).details).toMatchObject({ method: "local_keywords", batch_id: batch.id });
  expect(call.mock.calls.filter(([, m]) => m === "compute/v1/submit")).toHaveLength(0);
});
it("rejects an automatic origin on a manual request and stops stale batches before sending", async () => {
  const { mesh, store, peer, call } = fixture();
  const batch = mesh.submitDonated(randomUUID(), texts, [peer.peerId]);
  expect(() => mesh.submit({ ...batch })).toThrow("Unknown batch fields");
  batch.createdAt -= 60 * 60 * 1000;
  store.saveBatch(batch);
  await advanceBatch(mesh, batch);
  expect(store.batch(batch.id)?.status).toBe("cancelled");
  expect(call).not.toHaveBeenCalled();
});
