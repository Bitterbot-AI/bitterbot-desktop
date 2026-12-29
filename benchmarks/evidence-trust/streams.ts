/** Paired test-then-train replay at the report boundary. Run separately
 * from other code as this script advances Date.now on a virtual timeline. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { CanonicalFactsStore } from "../../src/memory/canonical-facts.js";
import { replayDecisions } from "../../src/memory/counterfactual-store.js";
import {
  DecisionEvidenceSchema,
  needsCallerCase,
} from "../../src/memory/decision-evidence-contract.js";
import { acquireDecision } from "../../src/memory/decision-evidence.js";
import { ensureMemoryIndexSchema } from "../../src/memory/memory-schema.js";

const arms = ["local", "direct", "hints", "fixed30", "fixed300", "learned"] as const;
type Arm = (typeof arms)[number];
const ages = [4, 18, 58, 140, 255];
const rates = {
  stable: [0.001, 0.001, 0.001, 0.001, 0.001],
  moderate: [0.002, 0.003, 0.006, 0.18, 0.32],
  fast: [0.004, 0.12, 0.22, 0.35, 0.45],
  noisy: [0.18, 0.18, 0.18, 0.18, 0.18],
};
type Profile = keyof typeof rates;
const profiles = Object.keys(rates) as Profile[];
function generator(seed: number) {
  let x = seed;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}
type Sample = {
  correct: number;
  wrong: number;
  unknown: number;
  calls: number;
  reads: number;
  questions: number;
};
type Row = {
  seed: number;
  step: number;
  profile: Profile;
  window?: number;
  compared?: string;
  action?: string;
  metrics: Record<Arm, Sample>;
};
const mean = (values: number[]) => values.reduce((n, v) => n + v, 0) / values.length;
const round = (x: number) => Number(x.toFixed(6));
const metrics = ["correct", "wrong", "unknown", "calls", "reads", "questions"] as const;
function stats(rows: Row[]) {
  const values = Object.fromEntries(
    arms.map((a) => [
      a,
      Object.fromEntries(metrics.map((k) => [k, round(mean(rows.map((r) => r.metrics[a][k])))])),
    ]),
  ) as Record<Arm, Sample>;
  const windows = Object.fromEntries(
    [0, 10, 30, 90, 180, 300].map((n) => [n, rows.filter((r) => r.window === n).length]),
  );
  const count = (f: (r: Row) => boolean) => rows.filter(f).length;
  return {
    cases: rows.length,
    ...values,
    windows,
    liveAudits: count((r) => r.action === "audit"),
    matches: count((r) => r.compared === "match"),
    disagreements: count((r) => r.compared === "mismatch"),
    localUses: count((r) => r.action === "local"),
  };
}
const holdout = process.argv.includes("--holdout");
const seeds = Array.from(
  { length: 10 },
  (_, i) => Math.imul(i + (holdout ? 103 : 3), 0x9e3779b1) >>> 0,
);
function paired(rows: Row[], baseline: Arm, metric: keyof Sample) {
  const deltas = seeds.map((seed) =>
    mean(
      rows
        .filter((r) => r.seed === seed)
        .map((r) => r.metrics.learned[metric] - r.metrics[baseline][metric]),
    ),
  );
  const rng = generator(0x54a7ca34);
  const bootstrap = Array.from({ length: 10000 }, () =>
    mean(seeds.map(() => deltas[Math.floor(rng() * deltas.length)])),
  ).sort((a, b) => a - b);
  return {
    delta: round(mean(deltas)),
    interval: [round(bootstrap[249]), round(bootstrap[9749])],
    seeds: deltas.map(round),
  };
}

const rows: Row[] = [],
  drift: Row[] = [];
const db = new DatabaseSync(":memory:");
const realNow = Date.now;
const sessionKey = "agent:main:main",
  agentId = "main",
  caseId = "fixed",
  key = "preference.decision.stream";
let clock = Date.UTC(2026, 1, 1);
try {
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  const store = new CanonicalFactsStore(db);
  store.pin({ key, value: "open", source: "user_directive" });
  assert.equal(replayDecisions(db).compiled, 1);
  Date.now = () => clock;
  for (const seed of seeds) {
    const random = generator(seed);
    for (const reverse of [false, true])
      for (const profile of profiles) {
        if (reverse && profile !== "stable" && profile !== "noisy") continue;
        const scope = String(seed) + "-" + profile + (reverse ? "-drift" : "");
        const service = {
          kind: "github_issue",
          id: "api",
          signal: "open",
          owner: "test",
          repo: scope,
          number: 8,
          test: "open",
        };
        const configs = arms.map((arm) => {
          const source =
            arm === "local"
              ? { id: "file", kind: "snapshot", signals: ["open"], maxAgeSeconds: 3600 }
              : arm === "direct"
                ? service
                : {
                    ...service,
                    mirror: {
                      id: "file",
                      maxAgeSeconds: 3600,
                      trustSeconds: arm === "hints" ? 0 : arm === "fixed30" ? 30 : 300,
                      ...(arm === "learned" ? {} : { learnTrust: false }),
                    },
                  };
          return {
            arm,
            binding: DecisionEvidenceSchema.parse([{ agentId, key, sources: [source] }])[0],
          };
        });
        for (let step = 0; step < 360; step++) {
          clock += 360_000;
          const which =
            reverse && step >= 180 ? (profile === "stable" ? "noisy" : "stable") : profile;
          const index = Math.floor(random() * ages.length);
          const age = ages[index];
          const truth = random() < 0.5;
          const reported = random() < rates[which][index] ? !truth : truth;
          const missing = random() < 0.04;
          const down = random() < 0.07;
          const version = "report-" + step;
          const row: Row = { seed, profile, step, metrics: {} as Record<Arm, Sample> };
          for (const { arm, binding } of configs) {
            let calls = 0;
            const result = await acquireDecision({
              binding,
              store,
              sessionKey,
              mode: "active",
              caseId: needsCallerCase(binding) ? caseId : undefined,
              read: async (source) => {
                if (source.kind === "snapshot")
                  return missing
                    ? undefined
                    : {
                        key,
                        agentId,
                        caseId,
                        sourceId: source.id,
                        batchId: "batch",
                        observedAt: clock - age * 1000,
                        version,
                        observations: { open: reported },
                      };
                calls++;
                return down
                  ? undefined
                  : {
                      key,
                      agentId,
                      sourceId: source.id,
                      observedAt: clock,
                      version,
                      observations: { open: truth },
                    };
              },
            });
            const ok = result.outcome === (truth ? "flag" : "clear");
            const unknown = result.outcome === "unknown";
            // A single predicate requires the actual signal for a definite answer.
            if (!unknown)
              assert.deepEqual(
                result.attempts.flatMap((a) => a.signals),
                ["open"],
              );
            if (arm === "direct" || arm === "hints") assert.equal(unknown, down);
            if (arm === "learned" && !missing) {
              const learning = result.routing?.previews[0].learning;
              assert.ok(learning && learning.reason !== "unavailable");
              row.window = learning.windowSeconds;
              row.compared = learning.comparison;
              row.action = learning.reason;
              if (learning.reason === "local") assert.equal(calls, 0);
              else if (!down)
                assert.equal(learning.comparison, reported === truth ? "match" : "mismatch");
            }
            row.metrics[arm] = {
              correct: Number(ok),
              wrong: Number(!unknown && !ok),
              unknown: Number(unknown),
              calls,
              reads: result.reads,
              questions: Number("question" in result && !!result.question),
            };
          }
          (reverse ? drift : rows).push(row);
        }
      }
    console.log("Scored seed", seed);
  }
  const summary = stats(rows);
  const groups = (pool: Row[], names: Profile[]) =>
    Object.fromEntries(
      names.map((profile) => {
        const r = pool.filter((x) => x.profile === profile);
        return [
          profile,
          {
            all: stats(r),
            cold: stats(r.filter((x) => x.step < 60)),
            beforeSwitch: stats(r.filter((x) => x.step >= 120 && x.step < 180)),
            afterSwitch: stats(r.filter((x) => x.step >= 180 && x.step < 240)),
            last: stats(r.filter((x) => x.step >= 300)),
          },
        ];
      }),
    );
  const primary = {
    summary,
    first60: stats(rows.filter((r) => r.step < 60)),
    last60: stats(rows.filter((r) => r.step >= 300)),
    profiles: groups(rows, profiles),
    paired: Object.fromEntries(
      arms
        .slice(0, -1)
        .map((a) => [
          a,
          Object.fromEntries(
            ["correct", "wrong", "calls"].map((m) => [m, paired(rows, a, m as keyof Sample)]),
          ),
        ]),
    ),
    passed:
      summary.learned.wrong <= 0.5 * summary.fixed30.wrong &&
      summary.learned.calls <= 0.8 * summary.direct.calls &&
      summary.learned.correct >= summary.direct.correct - 0.01,
  };
  const experiment = { seeds, ages, rates, primary, drift: groups(drift, ["stable", "noisy"]) };
  console.log(JSON.stringify({ summary, passed: primary.passed }, null, 2));
  if (process.argv.includes("--save"))
    writeFileSync(
      new URL(holdout ? "./holdout.json" : "./streams.json", import.meta.url),
      JSON.stringify(experiment, null, 2) + "\n",
    );
} finally {
  Date.now = realNow;
  db.close();
}
