/** Deterministic paired study. Uses actual snapshot files and guarded service
 * requests with synthetic HTTP responses. See live.ts for public networking. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { mkdtemp, mkdir, writeFile, rm, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { LookupFn } from "../../src/infra/net/ssrf.js";
import { CanonicalFactsStore } from "../../src/memory/canonical-facts.js";
import { replayDecisions } from "../../src/memory/counterfactual-store.js";
import {
  DecisionEvidenceSchema,
  requiresEvidenceCase,
} from "../../src/memory/decision-evidence-contract.js";
import { localEvidenceReader } from "../../src/memory/decision-evidence-sources.js";
import { acquireDecision } from "../../src/memory/decision-evidence.js";
import { ensureMemoryIndexSchema } from "../../src/memory/memory-schema.js";
import { cases, host, localFields, payload, type Scenario } from "./fixtures.js";

const db = new DatabaseSync(":memory:");
const agentDir = await mkdtemp(path.join(tmpdir(), "bitterbot-services-"));
const root = path.join(agentDir, "decision-evidence");
const storeSetup = () => {
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  return new CanonicalFactsStore(db);
};
const store = storeSetup();
const conditions = ["current", "missing", "changed", "outage"] as const;
type Condition = (typeof conditions)[number];
type Arm = "existing" | "service" | "fresh";
type Result = {
  correct: number;
  wrong: number;
  unsupported: number;
  unknown: number;
  questions: number;
  reads: number;
};
type Row = {
  workflow: string;
  condition: Condition;
  weight: number;
  existing: Result;
  service: Result;
  fresh: Result;
};

async function run(c: Scenario) {
  const key = "preference.decision." + c.id;
  const agentId = "main",
    sessionKey = "agent:main:main";
  const names = [...c.sources.map((s) => s.signal), ...(c.id === "review" ? ["ask_priority"] : [])];
  const worlds = Array.from({ length: 2 ** names.length }, (_, w) => {
    const facts = Object.fromEntries(names.map((n, i) => [n, Boolean(w & (1 << i))]));
    return { facts, expected: c.grade(facts) ? "flag" : "clear" };
  });
  assert.equal(store.pin({ key, value: c.rule, source: "user_directive" }).op, "add");
  assert.equal(replayDecisions(db).compiled, 1);
  const rows: Row[] = [];
  for (const world of worlds) {
    const { facts, expected } = world;
    for (const condition of conditions) {
      const changes = condition === "current" ? ["none"] : c.sources.map((s) => s.id);
      for (const affected of changes) {
        async function measure(arm: Arm): Promise<Result> {
          const remote = arm === "service";
          const [binding] = DecisionEvidenceSchema.parse([
            {
              key,
              agentId,
              maxReads: 3,
              sources: remote
                ? c.sources
                : c.sources.map((s) => ({
                    id: s.id,
                    kind: "snapshot",
                    signals: [s.signal],
                    maxAgeSeconds: 3600,
                  })),
            },
          ]);
          if (!remote)
            for (const s of c.sources) {
              const file = path.join(root, s.id + ".json");
              const hit = arm === "existing" && s.id === affected;
              if (hit && condition === "missing") {
                try {
                  await unlink(file);
                } catch (error) {
                  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
                }
                continue;
              }
              const yes = hit && condition === "changed" ? !facts[s.signal] : facts[s.signal];
              await writeFile(
                file,
                JSON.stringify({
                  agentId,
                  key,
                  sourceId: s.id,
                  caseId: "week-2",
                  batchId: "export",
                  version: "v1",
                  observedAt: Date.now() - 60_000,
                  observations: localFields(s, yes),
                }),
              );
            }
          let calls = 0;
          const read = localEvidenceReader({
            store,
            sessionKey,
            binding,
            agentDir,
            tasks: () => null,
            services: {
              env: {
                BITTERBOT_EVIDENCE_GOOGLE_TEST_TOKEN: "example",
                BITTERBOT_EVIDENCE_SLACK_TEST_TOKEN: "example",
                BITTERBOT_EVIDENCE_NOTION_TEST_TOKEN: "example",
              },
              lookupFn: (async () => [
                { address: "93.184.216.34", family: 4 },
              ]) as unknown as LookupFn,
              fetchImpl: async (input, init) => {
                calls++;
                const url = new URL(String(input));
                const s = c.sources.find((item) => host[item.kind] === url.hostname)!;
                if (condition === "outage" && s.id === affected)
                  return Response.json({ error: "unavailable" }, { status: 503 });
                return Response.json(payload(s, facts[s.signal], url, init));
              },
            },
          });
          const d = await acquireDecision({
            binding,
            store,
            sessionKey,
            mode: "active",
            read,
            caseId: binding.sources.some(requiresEvidenceCase) ? "week-2" : undefined,
          });
          assert.equal(calls, remote ? d.reads : 0);
          for (const attempt of d.attempts) {
            const hit = attempt.sourceId === affected;
            assert.equal(
              attempt.status,
              hit && remote && condition === "outage"
                ? "provider-unavailable"
                : hit && arm === "existing" && condition === "missing"
                  ? "unavailable"
                  : "used",
            );
          }
          const known = d.attempts.filter((a) => a.status === "used").flatMap((a) => a.signals);
          const supported = worlds
            .filter((w) => known.every((k) => w.facts[k] === facts[k]))
            .every((w) => w.expected === d.outcome);
          if (d.outcome !== "unknown" && arm !== "existing") assert.ok(supported);
          const correct = Number(d.outcome === expected && supported);
          const unknown = Number(d.outcome === "unknown");
          return {
            correct,
            unknown,
            wrong: Number(!unknown && d.outcome !== expected),
            unsupported: 1 - unknown - correct,
            questions: Number("question" in d && !!d.question),
            reads: d.reads,
          };
        }
        rows.push({
          workflow: c.id,
          condition,
          weight: 1 / (worlds.length * changes.length * cases.length * conditions.length),
          existing: await measure("existing"),
          service: await measure("service"),
          fresh: await measure("fresh"),
        });
      }
    }
  }
  return rows;
}

function score(rows: Row[]) {
  const total = rows.reduce((a, r) => a + r.weight, 0);
  const average = (f: (row: Row) => number) =>
    Number((rows.reduce((a, r) => a + r.weight * f(r), 0) / total).toFixed(9));
  const arm = (name: Arm) => {
    const metric = (k: keyof Result) => average((r) => r[name][k]);
    return {
      correct: metric("correct"),
      wrong: metric("wrong"),
      unsupported: metric("unsupported"),
      unknown: metric("unknown"),
      questions: metric("questions"),
      reads: metric("reads"),
    };
  };
  return {
    trials: rows.length,
    existing: arm("existing"),
    service: arm("service"),
    fresh: arm("fresh"),
    gain: average((r) => r.service.correct - r.existing.correct),
    wins: rows.filter((r) => r.service.correct > r.existing.correct).length,
    losses: rows.filter((r) => r.service.correct < r.existing.correct).length,
    unsupportedService: rows.filter((r) => r.service.unsupported).length,
  };
}

try {
  await mkdir(root);
  const rows: Row[] = [];
  for (const c of cases) rows.push(...(await run(c)));
  const all = score(rows);
  const byCondition = Object.fromEntries(
    conditions.map((c) => [c, score(rows.filter((r) => r.condition === c))]),
  );
  const byWorkflow = Object.fromEntries(
    cases.map((c) => [c.id, score(rows.filter((r) => r.workflow === c.id))]),
  );
  const result = {
    all,
    byCondition,
    byWorkflow,
    meetsThreshold: all.gain >= 0.08 && !all.unsupportedService,
  };
  if (process.argv.includes("--save"))
    writeFileSync(
      new URL("./results.json", import.meta.url),
      JSON.stringify(result, null, 2) + "\n",
    );
  console.log(JSON.stringify(all, null, 2));
  for (const [name, r] of Object.entries({ ...byCondition, ...byWorkflow }))
    console.log(
      name,
      r.trials,
      r.existing.correct,
      r.service.correct,
      r.fresh.correct,
      r.existing.wrong,
      r.gain,
      r.wins,
      r.losses,
    );
} finally {
  db.close();
  await rm(agentDir, { recursive: true, force: true });
}
