/** Incremental wall time of the optional code paths. No model, disk or I/O. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { DatabaseSync } from "node:sqlite";
import { CanonicalFactsStore } from "../../src/memory/canonical-facts.js";
import { replayDecisions } from "../../src/memory/counterfactual-store.js";
import { ensureMemoryIndexSchema } from "../../src/memory/memory-schema.js";

function summary(samples: number[]) {
  const times = samples.slice().sort((a, b) => a - b);
  const quantile = (q: number) => Number(times[Math.ceil(times.length * q) - 1].toFixed(4));
  return { n: times.length, p50ms: quantile(0.5), p95ms: quantile(0.95) };
}
function time(fn: () => void) {
  const start = performance.now();
  fn();
  return performance.now() - start;
}
const db = new DatabaseSync(":memory:");
try {
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  const store = new CanonicalFactsStore(db);
  const key = "preference.decision.timing";
  const value =
    "ask_priority & assigned & !closed | urgent & !closed | blocked & assigned & !snoozed";
  for (let i = 0; i < 4; i++)
    assert.equal(store.pin({ key: key + i, value, source: "user_directive" }).op, "add");
  const revision = store.get(key + 0)!.id;
  const observations = {
    ask_priority: false,
    assigned: true,
    closed: false,
    urgent: false,
    blocked: true,
    snoozed: false,
  };
  const direct: number[] = [],
    rehearsed: number[] = [],
    idle: number[] = [],
    batch: number[] = [];
  const measure = (mode: "active" | "shadow", samples: number[], keep: boolean) => {
    let method;
    const ms = time(() => {
      method = store.checkDecision(mode, key + 0, observations, revision).method;
    });
    assert.equal(method, mode === "active" ? "rehearsed" : "explicit");
    if (keep) samples.push(ms);
  };
  assert.equal(replayDecisions(db).compiled, 4);
  for (let i = -10; i < 100; i++) {
    db.exec("DELETE FROM dream_decision_checks");
    let compiled;
    const loadMs = time(() => {
      compiled = replayDecisions(db).compiled;
    });
    assert.equal(compiled, 4);
    const emptyMs = time(() => {
      compiled = replayDecisions(db).compiled;
    });
    assert.equal(compiled, 0);
    if (i >= 0) {
      batch.push(loadMs);
      idle.push(emptyMs);
    }
    for (let j = 0; j < 20; j++) {
      if (j % 2 === 0) measure("active", rehearsed, i >= 0);
      measure("shadow", direct, i >= 0);
      if (j % 2 !== 0) measure("active", rehearsed, i >= 0);
    }
  }
  const result = JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      fourSixSignalRules: summary(batch),
      nothingPending: summary(idle),
      directCheck: summary(direct),
      rehearsedCheck: summary(rehearsed),
    },
    null,
    2,
  );
  console.log(result);
  if (process.argv.includes("--save"))
    writeFileSync(new URL("./timing.json", import.meta.url), result + "\n");
} finally {
  db.close();
}
