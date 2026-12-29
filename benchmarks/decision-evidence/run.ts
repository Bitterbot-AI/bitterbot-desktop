/** Same source bundles and faults in every arm. Independent world grading. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { CanonicalFactsStore } from "../../src/memory/canonical-facts.js";
import type { Observation } from "../../src/memory/counterfactual-learning.js";
import { replayDecisions } from "../../src/memory/counterfactual-store.js";
import { DecisionEvidenceSchema } from "../../src/memory/decision-evidence-contract.js";
import { acquireDecision } from "../../src/memory/decision-evidence.js";
import { ensureMemoryIndexSchema } from "../../src/memory/memory-schema.js";
import {
  cases,
  orders,
  bundle,
  generatedCases,
  type Scenario,
} from "../counterfactual-learning/scenarios.js";

// One observation per source unless naturally co-published, e.g. a release
// notice contains both the breaking-change and severity classifications.
const groups: Record<string, string[][]> = {
  weekly: [["completed_drop_10pct"], ["paused"]],
  agenda: [["gap_below_45min"], ["cancelled"]],
  release: [["incompatible", "critical"], ["pinned"], ["exposed"]],
  delivery: [["late", "lost"], ["resolved"]],
  routing: [["regional"], ["local"], ["upstream", "urgent"]],
  travel: [["abroad"], ["offline", "device"], ["account", "exhausted"]],
  readiness: [["ready", "blocked"], ["deployed"], ["planned"]],
  triage: [["assigned", "closed"], ["urgent", "blocked"], ["snoozed"]],
};
const db = new DatabaseSync(":memory:");
ensureMemoryIndexSchema({
  db,
  embeddingCacheTable: "embedding_cache",
  ftsEnabled: false,
  ftsTable: "chunks_fts",
});
const store = new CanonicalFactsStore(db);
type Metrics = { resolved: number; probes: number; validations: number; questions: number };
const aggregate = (rows: Metrics[], weights = rows.map(() => 1 / rows.length)) => {
  const total: Metrics = { resolved: 0, probes: 0, validations: 0, questions: 0 };
  for (const key of Object.keys(total) as (keyof Metrics)[])
    total[key] = rows.reduce((v, r, i) => v + r[key] * weights[i], 0);
  return total;
};

async function evaluate(c: Scenario) {
  const key = "preference.decision." + c.scope;
  const sessionKey = "agent:main:main",
    agentId = "main";
  assert.equal(store.pin({ key, value: c.rule, source: "user_directive" }).op, "add");
  assert.equal(replayDecisions(db).compiled, 1);
  const revision = store.get(key)!.id;
  const names = [...new Set(c.rule.match(/[a-z][a-z0-9_]*/g)!)];
  const sources = groups[c.scope].map((signals, i) => ({
    kind: "snapshot" as const,
    id: "s" + i,
    signals,
    maxAgeSeconds: 60,
  }));
  const ids = sources.map((s) => s.id);
  const binding = DecisionEvidenceSchema.parse([{ key, agentId, sources }])[0];
  assert.deepEqual(
    sources.flatMap((s) => s.signals).sort(),
    names.filter((s) => !s.startsWith("ask_")).sort(),
  );
  const worlds = Array.from({ length: 2 ** names.length }, (_, w) => {
    const facts = Object.fromEntries(names.map((n, i) => [n, Boolean(w & (1 << i))]));
    return { facts, flag: c.expected(facts) };
  });
  const trials = worlds.flatMap((w, i) =>
    ["none", ...ids].map((absent) => ({
      ...w,
      caseId: "case-" + i,
      absent,
      weight: 1 / (worlds.length * 2 * (absent === "none" ? 1 : ids.length)),
    })),
  );
  type Trial = (typeof trials)[number];
  const oracle = (t: Trial, seen: string[]) => {
    const visible = sources
      .filter((s) => seen.includes(s.id) && s.id !== t.absent)
      .flatMap((s) => s.signals);
    const possible = worlds
      .map((_, i) => i)
      .filter((i) => visible.every((k) => worlds[i].facts[k] === t.facts[k]));
    const settled = possible.every((i) => worlds[i].flag === t.flag);
    const matters = (k: string) =>
      !visible.includes(k) &&
      possible.some((i) => worlds[i].flag !== worlds[i ^ (1 << names.indexOf(k))].flag);
    const owner = names.find((k) => k.startsWith("ask_") && matters(k));
    const question =
      owner &&
      [true, false].some((v) => {
        const branch = possible.filter((i) => worlds[i].facts[owner] === v);
        return branch.every((i) => worlds[i].flag === worlds[branch[0]].flag);
      });
    return { settled, matters, question: Boolean(question) };
  };
  const metrics = (t: Trial, seen: string[], result: string, question: boolean): Metrics => {
    const check = oracle(t, seen);
    if (result !== "unknown") {
      assert.ok(check.settled, "Definite answer without enough evidence");
      assert.equal(result, t.flag ? "flag" : "clear");
    }
    assert.equal(seen.length, new Set(seen).size);
    return {
      resolved: Number(result !== "unknown"),
      questions: Number(question),
      probes: seen.length,
      validations: seen.filter((s) => s !== t.absent).length,
    };
  };
  const fixed = (t: Trial, order: string[], limit: number) => {
    const seen: string[] = [];
    for (const id of order) {
      const state = oracle(t, seen);
      if (state.settled || seen.length >= limit) break;
      if (sources.find((s) => s.id === id)!.signals.some(state.matters)) seen.push(id);
    }
    const end = oracle(t, seen);
    const limited = sources.some((s) => !seen.includes(s.id) && s.signals.some(end.matters));
    return metrics(
      t,
      seen,
      end.settled ? (t.flag ? "flag" : "clear") : "unknown",
      !limited && end.question,
    );
  };
  const observations = (t: Trial, signals: string[]) =>
    Object.assign({} as Observation, ...signals.map((n) => bundle(n, t.facts[n]))) as Observation;
  const assisted = (t: Trial, limit: number) => {
    const seen: string[] = [];
    const obs: Observation = {};
    while (true) {
      const d = store.checkDecision("active", key, obs, revision);
      assert.equal(d.method, "rehearsed");
      const source = sources.find((s) => s.signals.includes(d.next ?? ""));
      if (!source || seen.length >= limit || seen.includes(source.id))
        return metrics(t, seen, d.outcome, Boolean(d.next?.startsWith("ask_")));
      seen.push(source.id);
      if (source.id !== t.absent) Object.assign(obs, observations(t, source.signals));
    }
  };
  async function acquired(t: Trial, limit: number) {
    // Place the fixture inside its 60-second window, away from both edges.
    const observedAt = Date.now() - 1000;
    const calls: string[] = [];
    const d = await acquireDecision({
      binding: { ...binding, maxReads: limit },
      mode: "active",
      sessionKey,
      caseId: t.caseId,
      store,
      revision,
      read: async (source) => {
        calls.push(source.id);
        if (source.id === t.absent) return undefined;
        assert.equal(source.kind, "snapshot");
        return {
          agentId,
          key,
          sourceId: source.id,
          observedAt,
          caseId: t.caseId,
          batchId: "run",
          version: "v1",
          observations: observations(t, source.signals),
        };
      },
    });
    const seen = d.attempts.map((a) => a.sourceId);
    for (const attempt of d.attempts)
      assert.equal(
        attempt.status,
        attempt.sourceId === t.absent ? "unavailable" : "used",
        JSON.stringify({ key, limit, attempt }),
      );
    assert.ok(seen.length <= limit);
    assert.deepEqual(
      calls,
      [...seen, ...seen.filter((s) => s !== t.absent)],
      JSON.stringify({ key, limit, d }),
    );
    const oracleState = oracle(t, seen);
    assert.equal(d.outcome !== "unknown", oracleState.settled);
    const asks = "question" in d && Boolean(d.question);
    if (asks) assert.ok(oracleState.question);
    return metrics(t, seen, d.outcome, asks);
  }
  const weights = trials.map((t) => t.weight);
  let order: string[] = [];
  let best: Metrics | undefined;
  for (const candidate of orders(ids)) {
    const summary = aggregate(
      trials.map((t) => fixed(t, candidate, 2)),
      weights,
    );
    if (
      !best ||
      summary.resolved > best.resolved + 1e-10 ||
      (Math.abs(summary.resolved - best.resolved) < 1e-10 && summary.probes < best.probes)
    ) {
      best = summary;
      order = candidate;
    }
  }
  async function compare(limit: number) {
    const rows: Array<{ assisted: Metrics; fixed: Metrics; acquired: Metrics; oracle: number }> =
      [];
    for (const t of trials)
      rows.push({
        assisted: assisted(t, limit),
        fixed: fixed(t, order, limit),
        acquired: await acquired(t, limit),
        oracle: Number(oracle(t, ids).settled),
      });
    const arm = (name: "acquired" | "fixed" | "assisted") =>
      aggregate(
        rows.map((r) => r[name]),
        weights,
      );
    const by = (name: "acquired" | "fixed" | "assisted", clean: boolean) =>
      rows.reduce(
        (s, r, i) =>
          s + Number((trials[i].absent === "none") === clean) * weights[i] * 2 * r[name].resolved,
        0,
      );
    const changes = (name: "fixed" | "assisted") => ({
      gains: rows.filter((r) => r.acquired.resolved > r[name].resolved).length,
      losses: rows.filter((r) => r.acquired.resolved < r[name].resolved).length,
    });
    return {
      assisted: arm("assisted"),
      fixed: arm("fixed"),
      acquired: arm("acquired"),
      upperBound: rows.reduce((s, r, i) => s + weights[i] * r.oracle, 0),
      clean: ["assisted", "fixed", "acquired"].map((_, i) =>
        by((["assisted", "fixed", "acquired"] as const)[i], true),
      ),
      fault: ["assisted", "fixed", "acquired"].map((_, i) =>
        by((["assisted", "fixed", "acquired"] as const)[i], false),
      ),
      vsFixed: changes("fixed"),
      vsAssisted: changes("assisted"),
    };
  }
  return {
    scope: c.scope,
    worlds: worlds.length,
    trials: trials.length,
    groups: groups[c.scope],
    order,
    two: await compare(2),
    three: await compare(3),
  };
}

async function study(inputs: Scenario[], stress: boolean) {
  const workflows: Awaited<ReturnType<typeof evaluate>>[] = [];
  for (const c of inputs) {
    workflows.push(await evaluate(c));
    if (stress) store.retire("preference.decision." + c.scope, { reason: "owner" });
  }
  const summarize = (key: "two" | "three") => {
    const data = workflows.map((w) => w[key]);
    const arm = (name: "assisted" | "fixed" | "acquired") => aggregate(data.map((d) => d[name]));
    const mean = (values: number[]) => values.reduce((a, b) => a + b) / values.length;
    const rates = (name: "clean" | "fault") =>
      [0, 1, 2].map((i) => mean(data.map((d) => d[name][i])));
    const changes = (name: "vsFixed" | "vsAssisted") => ({
      gains: data.reduce((s, d) => s + d[name].gains, 0),
      losses: data.reduce((s, d) => s + d[name].losses, 0),
    });
    return {
      assisted: arm("assisted"),
      fixed: arm("fixed"),
      acquired: arm("acquired"),
      upperBound: mean(data.map((d) => d.upperBound)),
      clean: rates("clean"),
      fault: rates("fault"),
      vsFixed: changes("vsFixed"),
      vsAssisted: changes("vsAssisted"),
    };
  };
  const two = summarize("two"),
    three = summarize("three");
  const summary = {
    trials: workflows.reduce((n, w) => n + w.trials, 0),
    two,
    three,
    meetsAssistedTarget: two.acquired.resolved - two.assisted.resolved >= 0.08,
    meetsFixedTarget: two.acquired.resolved - two.fixed.resolved >= 0.08,
  };
  if (process.argv.includes("--save"))
    writeFileSync(
      new URL(stress ? "./stress.json" : "./results.json", import.meta.url),
      JSON.stringify(stress ? summary : { summary, workflows }, null, 2) + "\n",
    );
  console.log(JSON.stringify(summary, null, 2));
}
try {
  await study(cases, false);
  if (process.argv.includes("--stress")) {
    const generated = generatedCases().map((c, i) => {
      const scope = "sample" + i;
      groups[scope] = i % 2 ? [["b", "c"], ["d"], ["e"]] : [["b"], ["c"], ["d"], ["e"]];
      return { ...c, scope };
    });
    await study(generated, true);
  }
} finally {
  db.close();
}
