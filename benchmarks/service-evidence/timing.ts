/** Offline cost of the existing path on the same four predicates as live.ts.
 * A report is already present. This intentionally excludes publication time. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { DatabaseSync } from "node:sqlite";
import { CanonicalFactsStore } from "../../src/memory/canonical-facts.js";
import { DecisionEvidenceSchema } from "../../src/memory/decision-evidence-contract.js";
import { localEvidenceReader } from "../../src/memory/decision-evidence-sources.js";
import { acquireDecision } from "../../src/memory/decision-evidence.js";
import { ensureMemoryIndexSchema } from "../../src/memory/memory-schema.js";

const recorded: {
  source: { id: string; signal: string };
  expected: string;
  elapsedMs: number;
  outcome: string;
}[] = JSON.parse(readFileSync(new URL("./live.json", import.meta.url), "utf8"));
const db = new DatabaseSync(":memory:");
const agentDir = await mkdtemp(path.join(tmpdir(), "bb-service-timing-"));
const root = path.join(agentDir, "decision-evidence");
try {
  await mkdir(root);
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  const store = new CanonicalFactsStore(db);
  const sessionKey = "agent:main:main";
  const results = [];
  for (const {
    source: { id, signal },
    expected,
    elapsedMs,
    outcome,
  } of recorded) {
    const key = "preference.decision.public_" + id;
    const agentId = "main",
      caseId = "public";
    const [binding] = DecisionEvidenceSchema.parse([
      { key, agentId, sources: [{ id, kind: "snapshot", signals: [signal], maxAgeSeconds: 3600 }] },
    ]);
    store.pin({ key, value: signal, source: "user_directive" });
    await writeFile(
      path.join(root, binding.sources[0].id + ".json"),
      JSON.stringify({
        agentId,
        key,
        caseId,
        sourceId: id,
        batchId: "export",
        observedAt: Date.now() - 1000,
        version: "v1",
        observations: { [signal]: expected === "flag" },
      }),
    );
    const samples = [];
    for (let n = 0; n <= 25; n++) {
      const read = localEvidenceReader({ binding, store, sessionKey, agentDir, tasks: () => null });
      const start = performance.now();
      const result = await acquireDecision({
        store,
        binding,
        sessionKey,
        mode: "active",
        read,
        caseId,
      });
      const ms = performance.now() - start;
      assert.equal(result.outcome, expected);
      assert.equal(result.reads, 2);
      if (n !== 0) samples.push(ms);
    }
    samples.sort((a, b) => a - b);
    results.push({
      id,
      localChecks: samples.length,
      localMedianMs: +samples[12].toFixed(2),
      localP95Ms: +samples[23].toFixed(2),
      recordedServiceMs: elapsedMs,
      recordedServiceCorrect: outcome === expected,
    });
  }
  console.table(results);
  if (process.argv.includes("--save"))
    writeFileSync(
      new URL("./timing.json", import.meta.url),
      JSON.stringify(results, null, 2) + "\n",
    );
} finally {
  db.close();
  await rm(agentDir, { recursive: true, force: true });
}
