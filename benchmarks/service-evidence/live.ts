/** Public GET requests only. No ambient credentials or user configuration. */
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { DatabaseSync } from "node:sqlite";
import { CanonicalFactsStore } from "../../src/memory/canonical-facts.js";
import {
  DecisionEvidenceSchema,
  type ServiceSource,
} from "../../src/memory/decision-evidence-contract.js";
import { localEvidenceReader } from "../../src/memory/decision-evidence-sources.js";
import { acquireDecision } from "../../src/memory/decision-evidence.js";
import { ensureMemoryIndexSchema } from "../../src/memory/memory-schema.js";

const sources: ServiceSource[] = [
  {
    id: "issue",
    kind: "github_issue",
    owner: "microsoft",
    repo: "TypeScript",
    number: 1,
    test: "closed",
    signal: "closed",
  },
  {
    id: "pr",
    kind: "github_pull",
    owner: "microsoft",
    repo: "TypeScript",
    number: 57465,
    test: "merged",
    signal: "merged",
  },
  {
    id: "package",
    kind: "npm_latest",
    package: "is-number",
    version: "7.0.0",
    signal: "published",
    maxAgeSeconds: 300,
  },
  {
    id: "older",
    kind: "npm_latest",
    package: "is-odd",
    version: "1.0.0",
    signal: "previous",
    maxAgeSeconds: 300,
  },
];
const db = new DatabaseSync(":memory:");
try {
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  const store = new CanonicalFactsStore(db);
  const sessionKey = "agent:main:main";
  const results = [];
  for (const source of sources) {
    const key = "preference.decision.public_" + source.id;
    const [binding] = DecisionEvidenceSchema.parse([{ key, agentId: "main", sources: [source] }]);
    store.pin({ key, value: source.signal, source: "user_directive" });
    const status: number[] = [];
    const cache: { age: string | null; control: string | null }[] = [];
    const read = localEvidenceReader({
      binding,
      store,
      sessionKey,
      tasks: () => null,
      agentDir: "",
      services: {
        env: {},
        fetchImpl: async (url, init) => {
          if (init?.method !== "GET" || new Headers(init.headers).has("authorization"))
            throw new Error("Expected anonymous GET");
          const res = await fetch(url, init);
          status.push(res.status);
          cache.push({ age: res.headers.get("age"), control: res.headers.get("cache-control") });
          return res;
        },
      },
    });
    const start = performance.now();
    const result = await acquireDecision({ store, binding, sessionKey, mode: "active", read });
    results.push({
      source,
      expected: source.id === "older" ? "clear" : "flag",
      at: new Date().toISOString(),
      httpStatus: status,
      cache,
      elapsedMs: Math.round(performance.now() - start),
      outcome: result.outcome,
      attempts: result.attempts,
      reads: result.reads,
    });
  }
  const output = JSON.stringify(results, null, 2);
  console.log(output);
  if (process.argv.includes("--save"))
    writeFileSync(new URL("./live.json", import.meta.url), output + "\n");
  if (results.some((r) => r.outcome !== r.expected || r.httpStatus.length !== 2))
    process.exitCode = 1;
} finally {
  db.close();
}
