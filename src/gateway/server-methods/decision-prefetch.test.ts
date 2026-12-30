import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import type { BitterbotConfig } from "../../config/config.js";
import { CanonicalFactsStore } from "../../memory/canonical-facts.js";
import { pendingPrefetch, type PrefetchJob } from "../../memory/decision-prefetch.js";
import { ensureMemoryIndexSchema } from "../../memory/memory-schema.js";
import { runPrefetch, PrefetchTimers } from "./decision-prefetch.js";
import { decisionTurn } from "./decision-turn.js";
const guarded = vi.hoisted(() => vi.fn());
vi.mock("../../infra/net/fetch-guard.js", () => ({ fetchWithSsrFGuard: guarded }));
vi.mock("../../memory/index.js", () => ({
  getMemorySearchManager: async () => ({ manager: { canonicalFacts: () => store } }),
}));
const q = "Is npm demo@1.2.3 latest?";
let db: DatabaseSync, store: CanonicalFactsStore;
const response = (version = "1.2.3") => ({
  response: Response.json({ name: "demo", version }),
  release: async () => {},
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  db = new DatabaseSync(":memory:");
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  store = new CanonicalFactsStore(db);
  guarded.mockReset().mockImplementation(async () => response());
});
afterEach(() => {
  db.close();
  vi.useRealTimers();
});
const advance = (ms: number) => vi.setSystemTime(Date.now() + ms);
const ask = async (text: string, cfg: BitterbotConfig = {}, sessionKey = "agent:main:chat-test") =>
  (
    await decisionTurn({
      text,
      cfg,
      agentId: "main",
      sessionKey,
      runId: "request",
      signal: new AbortController().signal,
    })
  ).reply;
async function save() {
  const offer = await ask("Remember check " + q);
  expect(offer).toContain("Approval includes background reads");
  const code = offer?.match(/approve check ([a-f0-9]{10})/)?.[1];
  expect(code).toBeTruthy();
  expect(await ask("approve check " + code)).toMatch(/^Saved.*Prefetch is on/);
  return code!;
}
const fire = (job: PrefetchJob, cfg: BitterbotConfig = {}) =>
  runPrefetch(job, new AbortController().signal, () => cfg);
async function arm(warm = false) {
  const code = await save();
  if (warm) {
    for (let i = 0; i < 25; i++) {
      advance(100);
      await ask(q);
    }
    advance(12000);
  }
  expect(await ask("saved checks")).toContain("prefetch on");
  for (let i = 0; i < 4; i++) {
    if (i) advance(15000);
    expect(await ask(q)).toContain("(live)");
  }
  const [job] = pendingPrefetch(db);
  expect(job).toBeDefined();
  vi.setSystemTime(job.due);
  guarded.mockClear();
  return { job, code };
}
it.each([
  { pattern: "regular", local: 7, reads: 26, wrong: 0 },
  { pattern: "cold", local: 0, reads: 40, wrong: 0 },
  { pattern: "irregular", local: 0, reads: 24, wrong: 0 },
  { pattern: "one change", local: 7, reads: 26, wrong: 1 },
  { pattern: "repeated changes", local: 4, reads: 32, wrong: 4 },
  { pattern: "outage", local: 7, reads: 26, wrong: 0 },
])(
  "pairs 12 $pattern requests with and without preparation",
  async ({ pattern, local, reads, wrong }) => {
    const code = await save();
    expect(await ask("stop prefetch check " + code)).toContain("Prefetch stopped");
    if (pattern !== "cold")
      for (let i = 0; i < 25; i++) {
        advance(100);
        await ask(q);
      }
    // Control is first. Its reads are far outside the ten-second window,
    // so it cannot add matches or consume uses.
    const simulate = async (enabled: boolean) => {
      if (enabled) await ask("prefetch check " + code);
      guarded.mockClear();
      let value = true,
        unavailable = false;
      guarded.mockImplementation(async () => {
        if (unavailable) throw Error("provider outage");
        return response(value ? "1.2.3" : "3.0.0");
      });
      let errors = 0,
        unknown = 0,
        served = 0;
      for (let n = 0; n < 12; n++) {
        const next = Date.now() + 60000 + (pattern === "irregular" && n % 2 ? 16000 : 0);
        const [job] = pendingPrefetch(db);
        if (job && job.due < next) {
          vi.setSystemTime(job.due);
          await fire(job);
        }
        vi.setSystemTime(next);
        if ((pattern === "one change" && n === 4) || (pattern === "repeated changes" && n >= 4))
          value = !value;
        unavailable = pattern === "outage" && n === 4;
        const text = (await ask(q))!;
        if (text.includes("unknown")) unknown++;
        else if (!text.startsWith(value ? "Yes." : "No.")) errors++;
        if (text.includes("prefetched")) served++;
        unavailable = false;
      }
      return { errors, unknown, served, calls: guarded.mock.calls.length };
    };
    const outage = pattern === "outage";
    expect(await simulate(false)).toEqual({
      errors: 0,
      unknown: outage ? 1 : 0,
      served: 0,
      calls: outage ? 23 : 24,
    });
    expect(await simulate(true)).toEqual({
      errors: wrong,
      unknown: 0,
      served: local,
      calls: reads,
    });
  },
);
it("stops persistently until the owner explicitly resumes prefetch", async () => {
  const code = await save();
  expect(await ask("stop prefetch check " + code)).toContain("Prefetch stopped");
  store = new CanonicalFactsStore(db);
  for (let i = 0; i < 5; i++) {
    advance(15000);
    await ask(q);
  }
  expect(pendingPrefetch(db)).toEqual([]);
  expect(await ask("prefetch check " + code, { memory: { decisionPrefetch: false } })).not.toMatch(
    /^Prefetch enabled/,
  );
  expect(await ask("prefetch check " + code, {}, "agent:main:telegram:direct:1")).not.toMatch(
    /^Prefetch enabled/,
  );
  expect(db.prepare("SELECT * FROM decision_prefetch").all()).toEqual([]);
  expect(await ask("prefetch check " + code)).toMatch(/^Prefetch enabled/);
  expect(await ask("saved checks")).toContain("prefetch on");
});
it("only grants prefetch to an eligible approval, with no read on save or unexpected remote approval", async () => {
  const code = (await ask("Remember check " + q))!.match(/approve check ([a-f0-9]{10})/)![1];
  expect(await ask("saved checks")).toContain("offered with prefetch");
  expect(await ask("approve check " + code, {}, "agent:main:telegram:direct:1")).not.toMatch(
    /^Saved/,
  );
  expect(db.prepare("SELECT * FROM decision_prefetch").all()).toHaveLength(0);
  expect(await ask("approve check " + code)).toContain("Prefetch is on");
  expect(db.prepare("SELECT * FROM decision_prefetch").all()).toHaveLength(1);
  expect(pendingPrefetch(db)).toHaveLength(0);
  expect(guarded).not.toHaveBeenCalled();
});
it.each(["offer", "approval"] as const)(
  "honors a disabled switch at %s without silently enabling later",
  async (stage) => {
    const off = { memory: { decisionPrefetch: false } };
    const offer = await ask("Remember check " + q, stage === "offer" ? off : {});
    if (stage === "offer") expect(offer).toContain("Only when you ask");
    const code = offer!.match(/approve check ([a-f0-9]{10})/)![1];
    expect(await ask("approve check " + code, stage === "approval" ? off : {})).toContain(
      "only when asked",
    );
    expect(await ask("saved checks")).not.toContain("prefetch on");
    expect(db.prepare("SELECT * FROM decision_prefetch").all()).toHaveLength(0);
  },
);
it("communicates on-demand scope for compound rules and keeps them ineligible", async () => {
  const offer = await ask("Remember check Is acme/demo PR #42 merged and issue #3 closed?");
  expect(offer).toContain("Only when you ask");
  const code = offer!.match(/approve check ([a-f0-9]{10})/)![1];
  expect(await ask("approve check " + code)).toContain("only when asked");
  expect(await ask("prefetch check " + code)).not.toMatch(/^Prefetch enabled/);
  expect(db.prepare("SELECT * FROM decision_prefetch").all()).toHaveLength(0);
});
it("publishes before the request, survives timer recovery, prevents duplicate spend, and counts one hit", async () => {
  const { job, code } = await arm(true);
  const before = db.prepare("SELECT * FROM decision_evidence_trust").all();
  const restored = pendingPrefetch(db)[0];
  await Promise.all([fire(job), fire(restored)]);
  expect(guarded).toHaveBeenCalledTimes(2);
  expect(db.prepare("SELECT * FROM decision_evidence_trust").all()).toEqual(before);
  expect(store.workflows.prefetch.state(job.id)).toMatchObject({
    attempts: 1,
    published: 1,
    hits: 0,
  });
  expect(pendingPrefetch(db)).toHaveLength(0);
  vi.setSystemTime(job.expected);
  expect(await ask(q)).toContain("prefetched, verified local");
  expect(guarded).toHaveBeenCalledTimes(2);
  expect(await ask("saved checks")).toContain("1 hit / 1 attempt");
  expect(await ask("saved checks", { memory: { decisionPrefetch: false } })).toContain(
    "prefetch suspended",
  );
  expect(await ask("stop prefetch check " + code)).toContain("Prefetch stopped");
  expect(pendingPrefetch(db)).toHaveLength(0);
  expect(await ask(q)).toContain("Yes.");
});
it("keeps the prediction across a retry but retires it on an early failed request", async () => {
  const { job } = await arm();
  vi.setSystemTime(job.expected - 15000 + 500);
  await ask(q);
  expect(pendingPrefetch(db)).toEqual([job]);
  vi.setSystemTime(job.due - 500);
  guarded.mockRejectedValue(Error("offline"));
  expect(await ask(q)).toContain("unknown");
  expect(pendingPrefetch(db)).toEqual([]);
});
it("requires a live check while cold, does not train on prefetch alone", async () => {
  const { job } = await arm();
  await fire(job);
  expect(guarded).toHaveBeenCalledTimes(2);
  vi.setSystemTime(job.expected);
  await ask(q);
  expect(guarded).toHaveBeenCalledTimes(4);
  expect(store.workflows.prefetch.state(job.id)?.hits).toBe(0);
});
it("recovers a scheduled read across a real database reopen without repeating a claimed job", async () => {
  const dir = mkdtempSync(join(tmpdir(), "prefetch-gateway-"));
  try {
    const { job } = await arm(true);
    const path = join(dir, "agent.sqlite");
    await backup(db, path);
    const reader = new DatabaseSync(path, { readOnly: true });
    try {
      expect(pendingPrefetch(reader)).toEqual([job]);
    } finally {
      reader.close();
    }
    db.close();
    db = new DatabaseSync(path);
    store = new CanonicalFactsStore(db);
    await fire(pendingPrefetch(db)[0]);
    db.close();
    db = new DatabaseSync(path);
    store.rebind(db);
    expect(pendingPrefetch(db)).toEqual([]);
    await fire(job);
    vi.setSystemTime(job.expected);
    expect(await ask(q)).toContain("prefetched");
    expect(guarded).toHaveBeenCalledTimes(2);
  } finally {
    if (db.isOpen) db.close();
    db = new DatabaseSync(":memory:");
    rmSync(dir, { recursive: true, force: true });
  }
});
it("learns from 24 hourly foreground comparisons without seeding trust or renewing a local answer", async () => {
  await save();
  const start = Date.now();
  for (let i = 0; i < 29; i++) {
    const [job] = pendingPrefetch(db);
    if (i < 4) expect(job).toBeUndefined();
    else {
      expect(job.expected).toBe(start + i * 3600000);
      vi.setSystemTime(job.due);
      await fire(job);
    }
    vi.setSystemTime(start + i * 3600000);
    expect(await ask(q)).toContain(i < 28 ? "(live)" : "prefetched");
  }
  const [job] = pendingPrefetch(db);
  expect(store.workflows.prefetch.state(job.id)).toMatchObject({
    attempts: 25,
    published: 25,
    hits: 1,
  });
});
it("keeps every fifth audit live, checks disagreement and revokes the window", async () => {
  const { job } = await arm(true);
  let next = job;
  for (let i = 0; i < 5; i++) {
    vi.setSystemTime(next.due);
    await fire(next);
    vi.setSystemTime(next.expected);
    if (i === 4) guarded.mockImplementation(async () => response("2.0.0"));
    const text = await ask(q);
    if (i < 4) expect(text).toContain("prefetched");
    else expect(text).toMatch(/^No\..*\(live\)/);
    next = pendingPrefetch(db)[0];
  }
  expect(guarded).toHaveBeenCalledTimes(12);
  expect(await ask(q)).toContain("(live)");
});
it("drops expired observations and exposes a service outage instead of manufacturing a result", async () => {
  const { job } = await arm(true);
  await fire(job);
  advance(11000);
  guarded.mockRejectedValue(Error("provider failed"));
  expect(await ask(q)).toContain("unknown");
});
it("rechecks the owner grant between reads and never publishes after revocation", async () => {
  const { job, code } = await arm();
  const old = db.prepare("SELECT * FROM decision_publications").all();
  guarded.mockImplementationOnce(async () => {
    await ask("remove check " + code);
    return response();
  });
  await expect(fire(job)).rejects.toThrow();
  expect(guarded).toHaveBeenCalledTimes(1);
  expect(old).toHaveLength(1);
  expect(db.prepare("SELECT * FROM decision_publications").all()).toHaveLength(0);
  expect(store.workflows.prefetch.state(job.id)).toBeUndefined();
});
it.each(["disabled", "denied", "changed", "retired", "late", "stopped", "session"] as const)(
  "rejects %s background work",
  async (reason) => {
    const { job, code } = await arm();
    const cfg: BitterbotConfig = {};
    if (reason === "disabled") cfg.memory = { decisionPrefetch: false };
    if (reason === "denied") cfg.tools = { deny: ["memory_pin"] };
    if (reason === "changed")
      db.prepare("UPDATE decision_workflows SET phrase=?").run("check unexpected");
    if (reason === "retired") store.retire(store.listActive()[0].key, { reason: "owner" });
    if (reason === "late") vi.setSystemTime(job.expected);
    if (reason === "stopped") await ask("stop prefetch check " + code);
    if (reason === "session") job.session = "agent:main:cron:x";
    await fire(job, cfg);
    expect(guarded).not.toHaveBeenCalled();
  },
);
it("backs off on failed double verification without invalidating the next foreground read", async () => {
  const { job } = await arm(true);
  guarded
    .mockImplementationOnce(async () => response())
    .mockImplementationOnce(async () => response("9.0.0"));
  await fire(job);
  expect(store.workflows.prefetch.state(job.id)).toMatchObject({ published: 0, failures: 1 });
  vi.setSystemTime(job.expected);
  expect(await ask(q)).toContain("(live)");
  expect(pendingPrefetch(db)).toHaveLength(0);
});
it("does not spend service reads when a newer foreground report already covers the prediction", async () => {
  const { job } = await arm(true);
  // Exercise concurrent direct acquisition outside the scheduled chat workflow.
  const { acquireDecision } = await import("../../memory/decision-evidence.js");
  const binding = store.workflows.resolvePrefetch(job, [], false)!;
  await acquireDecision({
    store,
    binding,
    mode: "active",
    sessionKey: job.session,
    publishVerified: true,
    read: async (s) =>
      s.kind === "snapshot"
        ? undefined
        : {
            key: binding.key,
            agentId: "main",
            sourceId: s.id,
            observedAt: Date.now(),
            observations: { condition_1: true },
            version: "newer",
          },
  });
  await fire(job);
  expect(guarded).not.toHaveBeenCalled();
  expect(store.workflows.prefetch.state(job.id)).toMatchObject({
    attempts: 1,
    published: 0,
    failures: 0,
  });
});
it("aborts an in-flight prediction on shutdown and refuses concurrent timers for one agent", async () => {
  const { job } = await arm();
  vi.useFakeTimers();
  vi.setSystemTime(job.due - 50);
  const started: AbortSignal[] = [];
  const timers = new PrefetchTimers(async (_, signal) => {
    started.push(signal);
    await new Promise<void>((resolve) =>
      signal.addEventListener("abort", () => resolve(), { once: true }),
    );
  });
  timers.arm(job);
  timers.arm({ ...job, id: "second" });
  await vi.advanceTimersByTimeAsync(200);
  expect(started).toHaveLength(1);
  timers.stop();
  expect(started[0].aborted).toBe(true);
});
it("never repeats speculative work on its own and cancels pending timers on shutdown", async () => {
  const { job } = await arm();
  vi.useFakeTimers();
  vi.setSystemTime(job.due - 100);
  const run = vi.fn(async () => {});
  const timers = new PrefetchTimers(run);
  timers.arm(job);
  timers.arm(job);
  await vi.advanceTimersByTimeAsync(30000);
  expect(run).toHaveBeenCalledTimes(1);
  vi.setSystemTime(job.due - 100);
  timers.arm(job);
  timers.stop();
  await vi.advanceTimersByTimeAsync(30000);
  expect(run).toHaveBeenCalledTimes(1);
});
