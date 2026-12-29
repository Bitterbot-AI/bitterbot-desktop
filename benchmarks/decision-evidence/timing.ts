/** Same two warm local files, successive conventional checks vs acquisition.
 * This isolates host time. Model and tool transport costs are excluded. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { DatabaseSync } from "node:sqlite";
import { CanonicalFactsStore } from "../../src/memory/canonical-facts.js";
import type { Observation } from "../../src/memory/counterfactual-learning.js";
import { replayDecisions } from "../../src/memory/counterfactual-store.js";
import { DecisionEvidenceSchema } from "../../src/memory/decision-evidence-contract.js";
import { localEvidenceReader } from "../../src/memory/decision-evidence-sources.js";
import { acquireDecision } from "../../src/memory/decision-evidence.js";
import { ensureMemoryIndexSchema } from "../../src/memory/memory-schema.js";

const agentDir = await mkdtemp(path.join(tmpdir(), "bitterbot-evidence-"));
const db = new DatabaseSync(":memory:");
try {
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  const store = new CanonicalFactsStore(db);
  const key = "preference.decision.week",
    caseId = "week-02",
    sessionKey = "agent:main:main",
    agentId = "main";
  const pinned = store.pin({
    key,
    value: "completed_drop_10pct & !paused",
    source: "user_directive",
  });
  assert.equal(pinned.op, "add");
  assert.equal(replayDecisions(db).compiled, 1);
  const [binding] = DecisionEvidenceSchema.parse([
    {
      key,
      agentId,
      maxReads: 2,
      sources: [
        { kind: "snapshot", id: "orders", signals: ["completed_drop_10pct"], maxAgeSeconds: 600 },
        { kind: "snapshot", id: "calendar", signals: ["paused"], maxAgeSeconds: 600 },
      ],
    },
  ]);
  const root = path.join(agentDir, "decision-evidence");
  await mkdir(root);
  for (const source of binding.sources) {
    const observations =
      source.id === "orders"
        ? { previousTotal: 140, previousCancelled: 20, currentTotal: 140, currentCancelled: 33 }
        : { paused: false };
    await writeFile(
      path.join(root, source.id + ".json"),
      JSON.stringify({
        caseId,
        agentId,
        key,
        sourceId: source.id,
        observedAt: Date.now(),
        batchId: "batch",
        version: "v1",
        observations,
      }),
    );
  }
  const read = localEvidenceReader({ binding, store, agentDir, sessionKey, tasks: () => null });
  const acquired = async () => {
    const result = await acquireDecision({
      binding,
      store,
      read,
      sessionKey,
      mode: "active",
      caseId,
    });
    assert.equal(result.outcome, "flag");
    assert.equal(result.reads, 4);
  };
  const assisted = async () => {
    const facts: Observation = {};
    const checked = [];
    for (let i = 0; i < 2; i++) {
      const d = store.checkDecision("active", key, facts, pinned.fact.id);
      const source = binding.sources.find((s) => s.kind === "snapshot" && s.signals[0] === d.next)!;
      const report = (await read(source)) as { observations: Observation };
      checked.push({ source, report });
      Object.assign(facts, report.observations);
    }
    for (const { source, report } of checked) assert.deepEqual(await read(source), report);
    assert.equal(store.checkDecision("active", key, facts, pinned.fact.id).outcome, "flag");
  };
  const measured = { assisted: [] as number[], acquired: [] as number[] };
  for (let i = -10; i < 100; i++) {
    const arms: Array<keyof typeof measured> = ["assisted", "acquired"];
    if (i % 2) arms.reverse();
    for (const arm of arms) {
      const start = performance.now();
      await (arm === "assisted" ? assisted : acquired)();
      if (i >= 0) measured[arm].push(performance.now() - start);
    }
  }
  function summary(xs: number[]) {
    xs.sort((a, b) => a - b);
    return {
      n: xs.length,
      medianMs: Number(((xs[49] + xs[50]) / 2).toFixed(3)),
      p95Ms: Number(xs[94].toFixed(3)),
    };
  }
  const result = JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      assisted: summary(measured.assisted),
      acquired: summary(measured.acquired),
    },
    null,
    2,
  );
  console.log(result);
  if (process.argv.includes("--save"))
    writeFileSync(new URL("./timing.json", import.meta.url), result + "\n");
} finally {
  db.close();
  await rm(agentDir, { recursive: true, force: true });
}
