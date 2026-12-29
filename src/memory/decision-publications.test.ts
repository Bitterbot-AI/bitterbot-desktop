import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { CanonicalFactsStore } from "./canonical-facts.js";
import type { ServiceSource } from "./decision-evidence-contract.js";
import { acquireDecision } from "./decision-evidence.js";
import { ensureMemoryIndexSchema } from "./memory-schema.js";

const key = "preference.decision.watch",
  agentId = "main",
  sessionKey = "agent:main:main";
const source = {
  kind: "github_issue",
  owner: "project",
  repo: "secret",
  number: 4,
  test: "open",
  id: "service",
  signal: "open",
  mirror: { id: "report", maxAgeSeconds: 60, trustSeconds: 10 },
} as const satisfies ServiceSource;
let db: DatabaseSync, store: CanonicalFactsStore;
beforeEach(() => {
  db = new DatabaseSync(":memory:");
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  store = new CanonicalFactsStore(db);
  store.pin({ key, value: "open", source: "owner" });
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  db.close();
  vi.useRealTimers();
});

async function run(
  o: {
    item?: ServiceSource;
    file?: boolean;
    value?: boolean;
    change?: boolean;
    cancel?: boolean;
    age?: number;
    caseId?: string;
    publish?: boolean;
    revoke?: boolean;
  } = {},
) {
  vi.setSystemTime(Date.now() + 50);
  const controller = new AbortController();
  let seen = 0;
  const item = o.item ?? source,
    caseId = o.caseId ?? "fixed";
  return acquireDecision({
    store,
    binding: { key, agentId, sources: [item] },
    mode: "active",
    sessionKey,
    caseId,
    publishVerified: o.publish ?? true,
    signal: controller.signal,
    read: async (s) => {
      if (s.kind === "snapshot") {
        if (o.file === undefined) return;
        return {
          key,
          agentId,
          sourceId: s.id,
          caseId,
          batchId: "operator",
          observedAt: Date.now(),
          version: "same",
          observations: { open: o.file },
        };
      }
      if (++seen === 2) {
        if (o.cancel) controller.abort();
        if (o.revoke) store.retire(key, { reason: "owner" });
      }
      return {
        key,
        agentId,
        sourceId: s.id,
        observedAt: Date.now() - (o.age ?? 0),
        version: "upstream",
        observations: { open: o.change && seen === 2 ? false : (o.value ?? true) },
      };
    },
  });
}
function rows() {
  return db.prepare("SELECT * FROM decision_publications").all();
}
async function earn() {
  for (let n = 0; n < 25; n++) {
    const x = await run();
    expect(x.routing?.serviceReads).toBe(2);
    expect(x.routing?.previews[0]?.learning?.comparison).toBe(n ? "match" : undefined);
  }
}
describe("automatic verified publication", () => {
  it.each([
    { name: "stable", gap: 750, truth: () => true, saved: 120, stale: 0 },
    { name: "sparse", gap: 11000, truth: () => true, saved: 0, stale: 0 },
    { name: "volatile", gap: 750, truth: (i: number) => i % 2 === 0, saved: 0, stale: 0 },
    { name: "abrupt change", gap: 750, truth: (i: number) => i < 25, saved: 82, stale: 4 },
  ])(
    "compares 100 $name requests to the same checks without automatic publishing",
    async ({ gap, truth, saved, stale }) => {
      const replay = async (publish: boolean) => {
        let errors = 0,
          reads = 0;
        for (let index = 0; index < 100; index++) {
          vi.setSystemTime(Date.now() + gap - 50);
          const value = truth(index);
          const result = await run({ publish, value });
          if (result.outcome !== (value ? "flag" : "clear")) errors++;
          reads += result.routing!.serviceReads;
        }
        return { errors, reads };
      };
      const baseline = await replay(false);
      expect(baseline).toEqual({ errors: 0, reads: 200 });
      expect(
        db.prepare("SELECT 1 FROM sqlite_master WHERE name='decision_publications'").get(),
      ).toBeUndefined();
      const learned = await replay(true);
      expect(learned).toEqual({ errors: stale, reads: baseline.reads - saved });
    },
  );
  it("keeps pending approvals and earned trust across a closed SQLite handle", async () => {
    const temp = mkdtempSync(join(tmpdir(), "decision-reindex-"));
    const path = join(temp, "replacement.db");
    try {
      await earn();
      const ask = (text: string) =>
        store.workflows.handle({ agentId, sessionKey, runId: "test", text, bindings: [] });
      const code = ask("Remember check Has acme/widget PR #1 merged?").reply?.match(
        /approve check ([a-f0-9]{10})/,
      )?.[1];
      expect(code).toBeTruthy();
      await backup(db, path);
      db.close();
      db = new DatabaseSync(path);
      store.rebind(db);
      expect(ask("approve check " + code).reply).toMatch(/^Saved/);
      expect((await run()).routing?.serviceReads).toBe(0);
      expect(ask("remove check " + code).reply).toMatch(/^Removed/);
    } finally {
      if (db.isOpen) db.close();
      db = new DatabaseSync(":memory:");
      rmSync(temp, { recursive: true, force: true });
    }
  });
  it("requires a later check, yields four local proofs, then detects drift and revokes", async () => {
    await earn();
    const saved = rows();
    expect(JSON.stringify(saved)).not.toMatch(/secret|project|upstream|fixed/);
    for (let i = 0; i < 4; i++) {
      expect(await run()).toMatchObject({
        outcome: "flag",
        routing: {
          serviceReads: 0,
          previews: [{ origin: "verified", learning: { reason: "local", windowSeconds: 10 } }],
        },
      });
      expect(rows()).toEqual(saved);
    }
    expect(await run({ value: false })).toMatchObject({
      outcome: "clear",
      routing: {
        serviceReads: 2,
        previews: [{ learning: { reason: "audit", comparison: "mismatch" } }],
      },
    });
    expect((await run({ value: false })).routing?.serviceReads).toBe(2);
  });
  it("respects external reports and separates their learning history", async () => {
    await earn();
    expect(await run({ file: true })).toMatchObject({
      routing: {
        serviceReads: 2,
        previews: [{ learning: { reason: "collect", windowSeconds: 0 } }],
      },
    });
    expect((await run({ file: true })).routing?.previews[0].learning?.comparison).toBe("duplicate");
  });
  it("does not publish stale, cancelled, superseded or inconsistent responses", async () => {
    await run({ age: 2000 });
    expect(rows()).toHaveLength(0);
    expect((await run({ change: true })).outcome).toBe("unknown");
    await expect(run({ cancel: true })).rejects.toThrow();
    await expect(run({ revoke: true })).rejects.toThrow();
    expect(rows()).toHaveLength(0);
  });
  it("invalidates snapshots on replacement, cases, account changes, corruption and expiry", async () => {
    await earn();
    for (const option of [
      { item: { ...source, profile: "NEW" } },
      { caseId: "new" },
      { item: { ...source, number: 8 } },
    ]) {
      expect((await run(option)).routing?.serviceReads).toBe(2);
    }
    db.exec("UPDATE decision_publications SET body='{}'");
    expect((await run()).routing?.serviceReads).toBe(2);
    vi.setSystemTime(Date.now() + 11000);
    expect((await run()).routing?.serviceReads).toBe(2);
    store.pin({ key, value: "!open", source: "owner" });
    expect(rows()).toHaveLength(0);
  });
  it("does not cache with a disabled publisher, fixed mirrors, or zero trust", async () => {
    for (const opt of [{ learnTrust: false }, { trustSeconds: 0 }, { autoPublish: false }]) {
      await run({ item: { ...source, mirror: { ...source.mirror, ...opt } } });
    }
    await run({ publish: false });
    expect(() => rows()).toThrow();
  });
  it("fails back to live evidence if optional storage fails", async () => {
    db.exec("CREATE TABLE decision_publications(bad TEXT)");
    expect(await run()).toMatchObject({ outcome: "flag", routing: { serviceReads: 2 } });
  });
});
