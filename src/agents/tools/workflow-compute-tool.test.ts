import { randomBytes } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import {
  DONATED_MODEL,
  registerAgentMesh,
  unregisterAgentMesh,
} from "../../compute/donated-runtime.js";
import { type MeshBridge, peerIdForPublicKey } from "../../compute/mesh-protocol.js";
import { ComputeMeshService } from "../../compute/mesh-service.js";
import { ComputeMeshStore } from "../../compute/mesh-store.js";
import { advanceBatch } from "../../compute/mesh-work.js";
import { decodeTasks, solveLocal, verifyNumeric } from "../../compute/workflow-numeric.js";
import { createWorkflowCompute } from "./workflow-compute-tool.js";
const options = {
  config: { compute: { autoUseWorkflows: true } },
  senderIsOwner: true,
  agentSessionKey: "agent:main:main",
};
const plan = {
  operation: "allocate",
  limits: [10, 15],
  rows: [
    [3, 7],
    [2, 4],
    [4, 9],
    [5, 8],
    [6, 12],
    [7, 14],
    [8, 16],
    [1, 3],
  ],
};
const risk = {
  operation: "simulate",
  rows: [
    [1, 3],
    [2, 4],
    [3, 7],
    [0, 2],
  ],
  limits: [11],
};
const match = {
  operation: "match",
  items: [
    "Fix mobile payment checkout",
    "Restore the SQL database backup",
    "Repair the mobile payment form",
    "Recover data from a damaged database",
  ],
  targets: ["Mobile payment interface", "Database administration and backup recovery"],
};
let mesh: ComputeMeshService;
afterEach(() => {
  unregisterAgentMesh(mesh);
  mesh.store.close();
});
function fixture() {
  let enabled = true;
  const store = new ComputeMeshStore(":memory:");
  mesh = new ComputeMeshService(
    {} as MeshBridge,
    store,
    () => null,
    true,
    () => false,
    () => enabled,
  );
  registerAgentMesh(mesh);
  const tool = createWorkflowCompute(options)!;
  const run = (p: unknown, signal?: AbortSignal) => tool.execute("agent", p, signal);
  function add(gpu = false) {
    const pubkey = randomBytes(32).toString("base64");
    const peerId = peerIdForPublicKey(pubkey);
    store.peer({
      version: 1,
      peerId,
      pubkey,
      issuedAt: Date.now(),
      expiresAt: Date.now() + 120000,
      region: "",
      cpuSlots: 1,
      gpuSlots: gpu ? 1 : 0,
      memoryMib: gpu ? 2048 : 256,
      accepting: true,
      models: gpu ? [DONATED_MODEL] : [],
      signature: "a".repeat(128),
    });
    return peerId;
  }
  const access = {
    pools: [],
    projects: ["community"],
    donated: true,
    workflowV1: true,
    maxEmbeddingItems: 16,
  };
  const call = vi.spyOn(mesh, "call").mockResolvedValue(access);
  const next = async () => {
    await vi.waitFor(() => expect(store.active()).toHaveLength(1));
    return store.active()[0]!;
  };
  return {
    store,
    add,
    run,
    next,
    access,
    call,
    disable: () => {
      enabled = false;
    },
  };
}
it("requires separate owner consent and no search provider", () => {
  const { disable } = fixture();
  expect(createWorkflowCompute(options)).toBeDefined();
  for (const overrides of [
    { senderIsOwner: false },
    { memoryGuest: true },
    { config: { compute: { autoUseDonated: true } } },
    { config: { compute: { enabled: false, autoUseWorkflows: true } } },
    { agentSessionKey: "agent:main:cron:test" },
    { agentSessionKey: "agent:main:subagent:test" },
  ]) {
    expect(createWorkflowCompute({ ...options, ...overrides })).toBeUndefined();
  }
  disable();
  expect(createWorkflowCompute(options)).toBeUndefined();
});
it("rejects unrelated keys, commands, identifiers, malformed numbers and unbounded inputs before discovery", async () => {
  const { run, add, call } = fixture();
  add(true);
  for (const p of [
    { ...plan, command: "run" },
    { ...plan, mode: "paid" },
    { ...risk, limits: [1, 2] },
    { ...risk, rows: [[5, 2]] },
    { ...plan, rows: [[1, Infinity]] },
    { ...plan, limits: [100001] },
    { ...plan, rows: Array.from({ length: 65 }, () => [1, 1]) },
    { ...match, targets: ["user@example.com"] },
    { ...match, items: ["private token"] },
    { ...match, items: ["C:/private/data"] },
    { ...match, items: ["execute() ;"] },
    { ...match, items: ["Call 123456789"] },
    { operation: "group", items: match.items, targets: ["private token"] },
    { operation: "group", items: match.items, command: "run" },
    { operation: "group", items: match.items, targets: Array(21).fill("Support") },
    { operation: "eval" },
  ])
    await expect(run(p)).rejects.toThrow();
  expect(call).not.toHaveBeenCalled();
});
it("keeps small work and ordinary grants local, caps calls per run", async () => {
  const { run, add, call } = fixture();
  add(true);
  call.mockResolvedValue({ pools: [], projects: ["community"], workflowV1: true });
  expect(
    (
      await run({
        ...plan,
        limits: [5],
        rows: [
          [3, 4],
          [4, 5],
          [2, 3],
        ],
      })
    ).details,
  ).toMatchObject({ method: "local_cpu", scenarios: [{ value: 7, cost: 5, selected: [1, 3] }] });
  expect(call).not.toHaveBeenCalled();
  expect((await run(plan)).details).toMatchObject({ method: "local_cpu" });
  expect((await run(match)).details).toMatchObject({
    method: "local_keywords",
    matches: [{ target: 1 }, { target: 2 }, { target: 1 }, { target: 2 }],
  });
  await expect(run(plan)).rejects.toThrow("three");
  expect(call.mock.calls.every(([, m]) => m === "compute/v1/access")).toBe(true);
});
it("splits reproducible simulation streams over compatible donors only and combines verified counts", async () => {
  const { store, run, add, next, access, call } = fixture();
  const first = add(),
    second = add(),
    legacy = add();
  call.mockImplementation(async (id) =>
    id === legacy ? { ...access, workflowV1: undefined } : access,
  );
  const result = run(risk);
  const batch = await next();
  expect(new Set(batch.peers)).toEqual(new Set([first, second]));
  expect(batch.shards.map((s) => s.count)).toEqual([2, 2]);
  expect(batch).toMatchObject({
    kind: "workflow",
    agentDonation: true,
    workflow: "simulate",
    scope: "community",
    mode: "collective",
  });
  expect(decodeTasks(batch.inputs)).toEqual(
    [0, 1, 2, 3].map((part) => ({ op: "simulate", rows: risk.rows, limit: 11, part })),
  );
  store.saveBatch({
    ...batch,
    status: "succeeded",
    result: { rows: [[100000], [150000], [125000], [175000]] },
  });
  expect((await result).details).toMatchObject({
    method: "donated_cpu",
    trials: 1000000,
    hits: 550000,
    probability_at_or_below: 0.55,
    probability_above: 0.45,
    summary: "55.00% at or below 11. 45.00% above 11.",
  });
});
it.each(["revoke", "unsupported", "withdraw"])(
  "rechecks workflow permission and capacity before sending (%s)",
  async (change) => {
    const { run, add, next, access, call, disable } = fixture();
    add();
    const result = run(plan);
    const batch = await next();
    call.mockImplementation(async () => {
      if (change === "revoke") disable();
      return { ...access, workflowV1: change !== "unsupported", donated: change !== "withdraw" };
    });
    await advanceBatch(mesh, batch);
    expect((await result).details).toMatchObject({ method: "local_cpu" });
    expect(call.mock.calls.every(([, m]) => m === "compute/v1/access")).toBe(true);
  },
);
it("groups a backlog without transmitting suggested assignment targets", async () => {
  const { run, add, next, store } = fixture();
  add(true);
  const items = [...match.items, ...match.targets];
  const result = run({ operation: "group", items, targets: ["Payments team", "Data team"] });
  const batch = await next();
  expect(batch.workflow).toBe("group");
  expect(batch.inputs).toEqual(items);
  const embeddings = items.map((_, i) =>
    Array.from({ length: 384 }, (_, j) => Number(j === i % 2)),
  );
  store.saveBatch({ ...batch, status: "succeeded", result: { embeddings } });
  const out = (await result).details;
  expect(out).toMatchObject({
    method: "donated_gpu",
    groups: expect.arrayContaining([
      expect.arrayContaining([1, 3, 5]),
      expect.arrayContaining([2, 4, 6]),
    ]),
  });
  expect(JSON.stringify(out)).not.toContain("team");
});
it("uses GPU vectors for matching, returning only indices, and cancels a second step on abort", async () => {
  const { run, add, next, store } = fixture();
  add(true);
  const result = run(match);
  const batch = await next();
  expect(batch).toMatchObject({ workflow: "match", kind: "embeddings", ...DONATED_MODEL });
  const embeddings = [0, 1, 0, 1, 0, 1].map((i) =>
    Array.from({ length: 384 }, (_, j) => Number(j === i)),
  );
  store.saveBatch({ ...batch, status: "succeeded", result: { embeddings } });
  const out = (await result).details;
  expect(out).toMatchObject({
    method: "donated_gpu",
    matches: [{ target: 1 }, { target: 2 }, { target: 1 }, { target: 2 }],
  });
  expect(JSON.stringify(out)).not.toContain("mobile");
  const c = new AbortController();
  const abort = run(plan, c.signal);
  const job = await next();
  c.abort();
  await expect(abort).rejects.toMatchObject({ name: "AbortError" });
  expect(store.batch(job.id)?.status).toBe("cancelled");
});
it("rejects forged results and manual workflow injection, then solves locally", async () => {
  const { run, add, next, store } = fixture();
  add();
  const pending = run(plan);
  const b = await next();
  const { intent, inputs, kind, mode, scope, peers } = b;
  expect(() => mesh.submit({ intent, inputs, kind, mode, scope, peers })).toThrow();
  const tasks = decodeTasks(inputs);
  for (const selection of [
    [10, 5, 1, 1],
    [8, 5, 0],
    [0, 11],
    [999, 3, 1],
  ])
    expect(() => verifyNumeric(tasks, [selection, [0, 0]])).toThrow();
  store.saveBatch({
    ...b,
    status: "succeeded",
    result: {
      rows: [
        [99, 1, 1],
        [99, 1, 1],
      ],
    },
  });
  expect((await pending).details).toMatchObject({
    method: "local_cpu",
    scenarios: [{ limit: 10, value: 23 }, { limit: 15 }],
  });
});
it("keeps exact duplicates together and returns correct results for constant simulations", async () => {
  const { run } = fixture();
  expect(
    (await run({ operation: "group", items: ["Mobile payments", "Mobile payments"] })).details,
  ).toMatchObject({ method: "local_keywords", groups: [[1, 2]] });
  expect(
    await solveLocal({
      op: "simulate",
      rows: [
        [1, 1],
        [3, 3],
      ],
      limit: 4,
      part: 0,
    }),
  ).toEqual([250000]);
  expect(() => decodeTasks(['{"op":"simulate","command":"bad"}'])).toThrow();
});
