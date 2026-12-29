import { mkdtemp, mkdir, link, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { BitterbotSchema } from "../config/zod-schema.js";
import { TaskStore } from "../tasks/store.js";
import { CanonicalFactsStore } from "./canonical-facts.js";
import { replayDecisions } from "./counterfactual-store.js";
import { type EvidenceBinding, type EvidenceSource } from "./decision-evidence-contract.js";
import { evidencePlanner } from "./decision-evidence-plan.js";
import { localEvidenceReader, type EvidenceReader } from "./decision-evidence-sources.js";
import { acquireDecision } from "./decision-evidence.js";
import { ensureMemoryIndexSchema } from "./memory-schema.js";

const key = "preference.decision.ship";
const sessionKey = "agent:main:main";
const agentId = "main";
const caseId = "parcel-12";
let db: DatabaseSync;
let store: CanonicalFactsStore;
let now: number;
beforeEach(() => {
  db = new DatabaseSync(":memory:");
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  store = new CanonicalFactsStore(db);
  now = Date.now();
});
afterEach(() => {
  vi.useRealTimers();
  db.close();
});

const snap = (id: string, ...signals: string[]): EvidenceSource => ({
  kind: "snapshot",
  id,
  signals,
  maxAgeSeconds: 60,
});
const binding = (...sources: EvidenceSource[]): EvidenceBinding => ({ agentId, key, sources });
const pin = (value: string) => {
  const result = store.pin({ key, value, source: "user_directive" });
  if (result.op === "rejected") throw new Error(result.reason);
  return result.fact.id;
};
const report = (sourceId: string, observations: Record<string, unknown>) => ({
  key,
  sourceId,
  observations,
  agentId,
  caseId,
  batchId: "export-1",
  version: "v1",
  observedAt: now,
});
function run(
  config: EvidenceBinding,
  read: EvidenceReader,
  overrides: Partial<Parameters<typeof acquireDecision>[0]> = {},
) {
  return acquireDecision({
    binding: config,
    read,
    mode: "active",
    sessionKey,
    caseId,
    store,
    ...overrides,
  });
}

describe("acquire current decision evidence", () => {
  it("shows only a sufficient proof with an opaque source reference", async () => {
    pin("a | b & c");
    const cfg = binding(snap("one", "a", "b", "c"));
    const answer = await run(cfg, async () => report("one", { a: true, b: false, c: true }), {
      mode: "shadow",
    });
    expect(answer).toMatchObject({ outcome: "flag", sufficientSignals: ["a"] });
    if (!("evidence" in answer)) throw new Error("No evidence");
    expect(answer.evidence).toEqual([
      {
        sourceId: "one",
        observedAt: now,
        reference: expect.stringMatching(/^[0-9a-f]{24}$/),
        values: { a: true },
      },
    ]);
    expect(JSON.stringify(answer)).not.toContain("export-1");
  });
  it("distinguishes a zero baseline from missing fields and never asks for the same values", async () => {
    pin("completed_drop_10pct");
    const cfg = binding(snap("sales", "completed_drop_10pct"));
    expect(
      await run(cfg, async () =>
        report("sales", {
          previousTotal: 1,
          previousCancelled: 1,
          currentTotal: 3,
          currentCancelled: 0,
        }),
      ),
    ).toMatchObject({ outcome: "unknown", reason: "zero-baseline", needs: [] });
    expect(
      await run(cfg, async () => report("sales", { previousTotal: 1, currentTotal: 3 })),
    ).toMatchObject({ outcome: "unknown", attempts: [{ status: "incomplete" }] });
  });
  it("refuses a snapshot that expires during verification", async () => {
    pin("blocked");
    vi.useFakeTimers();
    let count = 0;
    const result = await run(binding(snap("state", "blocked")), async (s) => {
      if (++count === 2) vi.setSystemTime(now + 61000);
      return report(s.id, { blocked: true });
    });
    expect(result.outcome).toBe("unknown");
    expect(result).not.toHaveProperty("evidence");
  });
  it("uses a complete bundle under a single-probe budget, verifies it and skips unnecessary reads", async () => {
    pin("urgent | late & blocked | ask_owner & late");
    replayDecisions(db);
    const cfg = binding(snap("priority", "urgent"), snap("tracking", "late", "blocked"));
    const read = vi.fn(async (s: EvidenceSource) => report(s.id, { late: true, blocked: true }));
    // The highest one-shot chance of resolution is urgent. When a bundle
    // dominates, choose it instead.
    expect(evidencePlanner("urgent | late & blocked").plan({}, cfg.sources, 1).source?.id).toBe(
      "priority",
    );
    pin("urgent & late | late & blocked");
    expect(await run({ ...cfg, maxReads: 1 }, read)).toMatchObject({
      outcome: "flag",
      reads: 2,
      attempts: [{ sourceId: "tracking", status: "used" }],
    });
    expect(read.mock.calls.map(([s]) => s.id)).toEqual(["tracking", "tracking"]);
  });
  it("replans after an unavailable source, then stops once the other signal decides", async () => {
    pin("blocked | lost | ask_owner");
    const cfg = binding(snap("state", "blocked"), snap("route", "lost"));
    const read: EvidenceReader = async (s) => {
      if (s.id === "state") throw new Error("private provider message");
      return report(s.id, { lost: true });
    };
    const answer = await run(cfg, read);
    expect(answer).toMatchObject({
      outcome: "flag",
      reads: 3,
      attempts: [{ status: "unavailable" }, { status: "used" }],
    });
    expect(JSON.stringify(answer)).not.toContain("private");
    expect(await run({ ...cfg, maxReads: 1 }, read)).toMatchObject({
      outcome: "unknown",
      reason: "read-limit",
      reads: 1,
    });
  });
  it("accepts partial reports and asks a consequential owner question only after machine checks", async () => {
    pin("ask_owner & ready | lost");
    const cfg = binding(snap("status", "ready", "lost"));
    expect(
      await run(cfg, async () => report("status", { ready: true, lost: false })),
    ).toMatchObject({
      outcome: "unknown",
      missing: ["ask_owner"],
      reason: "owner-input",
      question: { signal: "ask_owner", ifTrue: "flag", ifFalse: "clear" },
    });
    expect(await run(cfg, async () => report("status", { lost: true }))).toMatchObject({
      outcome: "flag",
    });
    expect(await run(cfg, async () => report("status", {}))).toMatchObject({
      outcome: "unknown",
      reason: "missing-evidence",
    });
    expect(
      await run(cfg, async () => report("status", { ready: false, lost: false })),
    ).toMatchObject({ outcome: "clear" });
  });
  it.each([
    ["stale", { observedAt: 10 }],
    ["stale", { observedAt: Date.now() + 86_400_000 }],
    ["invalid", { observations: { blocked: "false" } }],
    ["invalid", { observations: { blocked: true, ask_owner: true } }],
    ["invalid", { secret: "private" }],
    ["scope", { sourceId: "other" }],
    ["scope", { key: key + "2" }],
    ["scope", { agentId: "other" }],
    ["scope", { caseId: "parcel-13" }],
    ["scope", { batchId: undefined }],
    ["incomplete", { observations: {} }],
  ] as const)("rejects %s evidence without disclosing the raw record", async (status, patch) => {
    pin("blocked");
    const result = await run(binding(snap("s", "blocked")), async () => ({
      ...report("s", { blocked: true }),
      ...patch,
    }));
    expect(result).toMatchObject({ outcome: "unknown", attempts: [{ status }] });
    expect(JSON.stringify(result)).not.toContain("private");
  });
  it("does not merge periods, reuse an edited report, or answer after revocation", async () => {
    pin("a & b");
    const cfg = binding(snap("one", "a"), snap("two", "b"));
    expect(
      await run(cfg, async (s) => ({
        ...report(s.id, s.id === "one" ? { a: true } : { b: true }),
        batchId: s.id,
      })),
    ).toMatchObject({ outcome: "unknown", reason: "mixed-batches" });
    let seen = false;
    expect(
      await run(cfg, async (s) => {
        const row = report(s.id, { a: seen });
        seen = true;
        return row;
      }),
    ).toMatchObject({ outcome: "unknown", reason: "source-changed" });
    await expect(
      run(cfg, async (s) => {
        db.prepare("DELETE FROM canonical_facts WHERE key=?").run(key);
        return report(s.id, { a: false });
      }),
    ).rejects.toThrow();
  });
  it("rejects a replaced rule during validation and refuses a stale revision before I/O", async () => {
    const rev = pin("a");
    const cfg = binding(snap("one", "a"));
    const read = vi.fn(async (s: EvidenceSource) => report(s.id, { a: true }));
    read
      .mockImplementationOnce(async (s) => report(s.id, { a: true }))
      .mockImplementationOnce(async (s) => {
        pin("!a");
        return report(s.id, { a: true });
      });
    await expect(run(cfg, read)).rejects.toThrow(/revision/);
    await expect(run(cfg, read, { revision: rev })).rejects.toThrow(/revision/);
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("enforces local scope, explicit cases, disabled mode, cancellation and timeout", async () => {
    pin("a");
    const cfg = binding(snap("one", "a"));
    const read = vi.fn(() => new Promise<unknown>(() => {}));
    for (const sessionKey of [
      "agent:other:main",
      "agent:main:telegram:dm:7",
      "agent:main:cron:job",
      "",
    ]) {
      await expect(run(cfg, read, { sessionKey })).rejects.toThrow();
    }
    await expect(run(cfg, read, { mode: "off" })).rejects.toThrow();
    await expect(run(cfg, read, { caseId: undefined })).rejects.toThrow();
    expect(read).toHaveBeenCalledTimes(0);
    const abort = new AbortController();
    const pending = run(cfg, read, { signal: abort.signal });
    abort.abort();
    await expect(pending).rejects.toThrow();
    vi.useFakeTimers();
    const wait = run(cfg, read);
    await vi.advanceTimersByTimeAsync(900);
    expect(await wait).toMatchObject({ outcome: "unknown", attempts: [{ status: "timeout" }] });
  });
  it("reads only explicitly pinned booleans, even across ledger history", async () => {
    pin("paused");
    const cfg = binding({
      id: "p",
      signal: "paused",
      kind: "pin",
      factKey: "project.paused",
      maxAgeSeconds: 20,
    });
    const read = localEvidenceReader({
      binding: cfg,
      store,
      agentDir: "",
      sessionKey,
      tasks: () => null,
    });
    const lookup = () => run(cfg, read, { caseId: undefined });
    store.pin({ key: "project.paused", value: "true", source: "extraction" });
    expect((await lookup()).outcome).toBe("unknown");
    store.pin({ key: "project.paused", value: "false", source: "user_directive" });
    expect((await lookup()).outcome).toBe("clear");
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 21000);
    expect(await lookup()).toMatchObject({ outcome: "unknown", attempts: [{ status: "stale" }] });
    store.retire("project.paused", { reason: "owner" });
    expect((await lookup()).outcome).toBe("unknown");
  });
  it("uses live status and exact task session, with no task text in results", async () => {
    const tasks = new TaskStore(new DatabaseSync(":memory:"));
    try {
      const task = tasks.create({
        goal: "secret details",
        doneCriteria: "done",
        agentSessionKey: sessionKey,
      });
      pin("finished");
      const cfg = binding({
        kind: "task",
        id: "work",
        signal: "finished",
        taskId: task.id,
        status: "completed",
      });
      const read = localEvidenceReader({
        binding: cfg,
        store,
        agentDir: "",
        sessionKey,
        tasks: () => tasks,
      });
      const lookup = () => run(cfg, read, { caseId: undefined });
      expect((await lookup()).outcome).toBe("clear");
      tasks.recordVerification(
        task.id,
        {
          verdict: "pass",
          level: 1,
          checks: [],
          judgeModel: null,
          reasoning: "fixture",
          missing: [],
          round: 1,
          at: now,
          runId: null,
        },
        "completed",
      );
      const complete = await lookup();
      expect(complete.outcome).toBe("flag");
      expect(JSON.stringify(complete)).not.toContain("secret");
      tasks.update(task.id, { agentSessionKey: "agent:main:cli" });
      expect((await lookup()).outcome).toBe("unknown");
    } finally {
      tasks.close();
    }
  });
  it("refuses hardlinks, oversized and malformed local files", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "evidence-"));
    try {
      const root = path.join(dir, "decision-evidence");
      await mkdir(root);
      const file = path.join(root, "orders.json");
      pin("late");
      const cfg = binding(snap("orders", "late"));
      const read = localEvidenceReader({
        binding: cfg,
        store,
        agentDir: dir,
        sessionKey,
        tasks: () => null,
      });
      const valid = JSON.stringify(report("orders", { late: true }));
      for (const raw of ["{", valid + " ".repeat(33000)]) {
        await writeFile(file, raw);
        expect((await run(cfg, read)).outcome).toBe("unknown");
      }
      await writeFile(file, valid);
      expect((await run(cfg, read)).outcome).toBe("flag");
      await link(file, path.join(root, "alias"));
      expect((await run(cfg, read)).outcome).toBe("unknown");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("rejects arbitrary paths, duplicate owners, owner answers and unbounded config", () => {
    const valid = binding(snap("status", "late"));
    const parse = (...decisionEvidence: EvidenceBinding[]) =>
      BitterbotSchema.safeParse({ memory: { decisionEvidence } }).success;
    expect(parse(valid)).toBe(true);
    expect(parse(valid, valid)).toBe(false);
    expect(parse(binding(snap("x", "late"), snap("y", "late")))).toBe(false);
    expect(parse(binding(snap("x", "ask_owner")))).toBe(false);
    expect(parse(binding(snap("../oops", "a")))).toBe(false);
    expect(parse({ ...valid, maxReads: 7 })).toBe(false);
  });
});
