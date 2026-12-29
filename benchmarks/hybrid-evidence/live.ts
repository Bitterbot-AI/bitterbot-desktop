/** Public integration check. No ambient tokens, user settings or model. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CanonicalFactsStore } from "../../src/memory/canonical-facts.js";
import {
  DecisionEvidenceSchema,
  needsCallerCase,
} from "../../src/memory/decision-evidence-contract.js";
import { localEvidenceReader } from "../../src/memory/decision-evidence-sources.js";
import { acquireDecision } from "../../src/memory/decision-evidence.js";
import { ensureMemoryIndexSchema } from "../../src/memory/memory-schema.js";

const agentDir = await mkdtemp(path.join(tmpdir(), "bb-public-hybrid-"));
const db = new DatabaseSync(":memory:");
const sessionKey = "agent:main:main",
  key = "preference.decision.public_merge",
  agentId = "main",
  caseId = "typescript-57465";
const service = {
  kind: "github_pull",
  owner: "microsoft",
  repo: "TypeScript",
  number: 57465,
  test: "merged",
  id: "github",
  signal: "merged",
};
const file = { kind: "snapshot", id: "published", signals: ["merged"], maxAgeSeconds: 3600 };
const mirror = { id: file.id, maxAgeSeconds: 3600, trustSeconds: 30, learnTrust: false };
const target = "https://api.github.com/repos/microsoft/TypeScript/pulls/57465";
try {
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  const store = new CanonicalFactsStore(db);
  store.pin({ key, value: "merged", source: "user_directive" });
  const dir = path.join(agentDir, "decision-evidence");
  await mkdir(dir);
  const rows = [];
  for (const age of [60, 5]) {
    // Deliberately outdated at 60s. The newer publication matches the PR.
    await writeFile(
      path.join(dir, file.id + ".json"),
      JSON.stringify({
        key,
        agentId,
        caseId,
        batchId: "release",
        version: "v" + age,
        sourceId: file.id,
        observedAt: Date.now() - 1000 * age,
        observations: { merged: age === 5 },
      }),
    );
    for (const arm of ["local", "direct", "hybrid"]) {
      const [binding] = DecisionEvidenceSchema.parse([
        {
          key,
          agentId,
          ...(arm === "hybrid" ? { mirrorCaseId: caseId } : {}),
          sources: [arm === "local" ? file : arm === "direct" ? service : { ...service, mirror }],
        },
      ]);
      const statuses: number[] = [];
      const read = localEvidenceReader({
        store,
        binding,
        agentDir,
        sessionKey,
        tasks: () => null,
        services: {
          env: {},
          fetchImpl: async (url, init) => {
            assert.equal(String(url), target);
            assert.equal(init?.method, "GET");
            assert.ok(!new Headers(init?.headers).has("authorization"));
            const response = await fetch(url, init);
            statuses.push(response.status);
            return response;
          },
        },
      });
      const start = performance.now();
      const result = await acquireDecision({
        store,
        binding,
        mode: "active",
        sessionKey,
        read,
        caseId: needsCallerCase(binding) ? caseId : undefined,
      });
      rows.push({
        age,
        arm,
        at: new Date().toISOString(),
        statuses,
        ms: Math.round(performance.now() - start),
        reads: result.reads,
        outcome: result.outcome,
        source: "evidence" in result ? result.evidence[0]?.sourceId : undefined,
      });
    }
  }
  console.table(rows);
  for (const row of rows) {
    assert.equal(row.outcome, row.age === 60 && row.arm === "local" ? "clear" : "flag");
    assert.deepEqual(
      row.statuses,
      row.arm === "direct" || (row.arm === "hybrid" && row.age === 60) ? [200, 200] : [],
    );
  }
  if (process.argv.includes("--save"))
    writeFileSync(
      new URL("./live.json", import.meta.url),
      JSON.stringify({ target, rows }, null, 2) + "\n",
    );
} finally {
  db.close();
  await rm(agentDir, { recursive: true, force: true });
}
