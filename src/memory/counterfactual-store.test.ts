import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CanonicalFactsStore } from "./canonical-facts.js";
import { replayDecisions } from "./counterfactual-store.js";
import { DreamEngine } from "./dream-engine.js";
import type { DreamEngineConfig } from "./dream-types.js";
import { ensureMemoryIndexSchema } from "./memory-schema.js";

const key = "preference.decision.week";
let db: DatabaseSync;
let store: CanonicalFactsStore;
function open(path: string) {
  db = new DatabaseSync(path);
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  store = new CanonicalFactsStore(db);
}
beforeEach(() => open(":memory:"));
afterEach(() => db.close());

function pin(value: string, scope = key) {
  const result = store.pin({ key: scope, value, source: "user_directive" });
  if (result.op === "rejected") throw new Error(result.reason);
  return result.fact.id;
}

function replay(config: DreamEngineConfig) {
  const settings = { minChunksForDream: 0, skillCurator: { enabled: false }, ...config };
  const engine = new DreamEngine(
    db,
    settings,
    async () => [],
    async () => [],
  );
  return engine.run({ modes: ["replay"] });
}
const rows = () => db.prepare("SELECT * FROM dream_decision_checks").all();

describe("dream rehearsal and explicit corrections", () => {
  it("runs in the real replay lane only, without any embeddings, insights or model calls", async () => {
    const first = pin("ask_owner & ready | urgent");
    await replay({});
    await replay({ counterfactual: "active", modes: { replay: { enabled: false } } });
    expect(() => rows()).toThrow();
    expect(store.checkDecision("active", key, {}).method).toBe("explicit");
    const stats = await replay({ counterfactual: "shadow" });
    expect(stats?.cycle.llmCallsUsed).toBe(0);
    expect(stats?.newInsights).toEqual([]);
    expect(rows()).toHaveLength(1);
    expect(rows()[0].fact_id).toBe(first);
    expect(JSON.stringify(rows())).not.toContain("ask_owner");
    expect(store.checkDecision("shadow", key, {})).toMatchObject({
      method: "explicit",
      next: "ask_owner",
    });
    expect(store.checkDecision("active", key, {})).toMatchObject({
      method: "rehearsed",
      next: "urgent",
    });
    expect(() => store.checkDecision("off", key, {})).toThrow();
    expect(replayDecisions(db)).toEqual({ compiled: 0, rejected: 0 });
    expect(
      db
        .prepare(
          "SELECT metric_value FROM dream_telemetry WHERE phase='counterfactual' AND metric_name='compiled'",
        )
        .get()?.metric_value,
    ).toBe(1);
  });

  it("contrasts corrected and original formulas on identical evidence, rejects stale or missing revisions", () => {
    const first = pin("total_drop_10pct");
    replayDecisions(db);
    const second = pin("completed_drop_10pct");
    expect(rows()).toHaveLength(0);
    const facts = {
      previousTotal: 140,
      previousCancelled: 20,
      currentTotal: 140,
      currentCancelled: 33,
    };
    expect(() => store.checkDecision("active", key, facts, first)).toThrow(/revision/);
    expect(() => store.checkDecision("active", key, facts)).toThrow(/revision/);
    expect(store.checkDecision("active", key, facts, second)).toMatchObject({
      method: "explicit",
      outcome: "flag",
    });
    replayDecisions(db);
    expect(store.checkDecision("active", key, facts, second)).toMatchObject({
      method: "rehearsed",
      outcome: "flag",
      advisoryOnly: true,
      correction: { before: "clear", changed: true },
    });
    expect(
      store.checkDecision("active", key, { ...facts, currentCancelled: 28 }, second),
    ).toMatchObject({
      outcome: "clear",
      correction: { before: "clear", changed: false },
    });
    expect(store.checkDecision("active", key, { previousTotal: 140 }, second)).not.toHaveProperty(
      "correction",
    );
    const other = key + "2";
    pin("urgent", other);
    expect(() => store.checkDecision("active", other, { urgent: true }, second)).toThrow(
      /revision/,
    );
  });

  it("fails closed on lower trust and never reuses forgotten or retired checks", () => {
    store.pin({ key, value: "urgent", source: "extraction", category: "preference" });
    expect(replayDecisions(db).compiled).toBe(0);
    expect(() => store.checkDecision("active", key, {})).toThrow();
    const rev = pin("urgent & !cancelled");
    replayDecisions(db);
    expect(store.pin({ key, value: "unsafe", source: "promotion" }).op).toBe("rejected");
    expect(rows()).toHaveLength(1);
    expect(store.retire(key, { reason: "owner" })).toBe(true);
    expect(rows()).toEqual([]);
    expect(() => store.checkDecision("active", key, {}, rev)).toThrow();
    pin("rescheduled");
    replayDecisions(db);
    expect(rows()).toHaveLength(1);
    db.prepare("DELETE FROM canonical_facts WHERE key=?").run(key);
    expect(rows()).toEqual([]);
    expect(() => store.checkDecision("active", key, {})).toThrow();
    expect(replayDecisions(db).compiled).toBe(0);
    pin("rescheduled");
    expect(store.checkDecision("active", key, {}).method).toBe("explicit");
  });

  it("excludes decisions scoped to a project from global checks and replay", () => {
    expect(store.pin({ key, value: "urgent", source: "owner", scope: "project:private" }).op).toBe(
      "add",
    );
    expect(replayDecisions(db).compiled).toBe(0);
    expect(() => store.checkDecision("active", key, {})).toThrow();
  });

  it("caps work, skips malformed pins, and degrades to explicit checks on corruption", () => {
    pin("free text");
    for (let i = 0; i < 5; i++) pin("a | b", key + i);
    expect(replayDecisions(db)).toEqual({ compiled: 3, rejected: 1 });
    expect(replayDecisions(db)).toEqual({ compiled: 2, rejected: 0 });
    expect(replayDecisions(db)).toEqual({ compiled: 0, rejected: 0 });
    db.exec("UPDATE dream_decision_checks SET policy='---------'");
    expect(store.checkDecision("active", key + 1, {})).toMatchObject({
      method: "explicit",
      outcome: "unknown",
    });
  });

  it("isolates a failed rehearsal from the rest of the dream cycle", async () => {
    pin("ready");
    db.exec("CREATE TABLE dream_decision_checks (incompatible TEXT)");
    const result = await replay({ counterfactual: "active" });
    expect(result?.cycle.error).toBeNull();
    expect(result?.cycle.modesUsed).toEqual(["replay"]);
    expect(store.checkDecision("active", key, {})).toMatchObject({
      method: "explicit",
      next: "ready",
    });
    expect(
      Number(db.prepare("DELETE FROM canonical_facts WHERE key=?").run(key).changes),
    ).toBeGreaterThan(0);
  });

  it("survives restart and transactional rollback without restoring a superseded policy", () => {
    const dir = mkdtempSync(join(tmpdir(), "bitterbot-decision-"));
    try {
      const path = join(dir, "test.sqlite");
      db.close();
      open(path);
      const rev = pin("gap_below_45min & !cancelled");
      replayDecisions(db);
      db.close();
      open(path);
      expect(
        store.checkDecision("active", key, { freeMinutes: 40, cancelled: false }, rev),
      ).toMatchObject({
        method: "rehearsed",
        outcome: "flag",
      });
      db.exec("BEGIN");
      pin("gap_below_90min");
      expect(rows()).toHaveLength(0);
      db.exec("ROLLBACK");
      expect(rows()).toHaveLength(1);
      db.prepare("DELETE FROM canonical_facts WHERE key=?").run(key);
      db.close();
      open(path);
      expect(rows()).toHaveLength(0);
      expect(() => store.checkDecision("active", key, {}, rev)).toThrow();
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
      open(":memory:");
    }
  });
});
