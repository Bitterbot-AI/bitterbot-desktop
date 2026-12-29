/** Offline finite-state study. Run from repo root with node --import tsx. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { CanonicalFactsStore } from "../../src/memory/canonical-facts.js";
import { type Observation } from "../../src/memory/counterfactual-learning.js";
import { DreamEngine } from "../../src/memory/dream-engine.js";
import { StrategyRemindersSchema } from "../../src/memory/learning-strategy-contract.js";
import { StrategyReminderSession } from "../../src/memory/learning-strategy-reminders.js";
import { ensureMemoryIndexSchema } from "../../src/memory/memory-schema.js";
import { cases, bundle, orders, generatedCases, type Scenario } from "./scenarios.js";

const db = new DatabaseSync(":memory:");
ensureMemoryIndexSchema({
  db,
  embeddingCacheTable: "embedding_cache",
  ftsEnabled: false,
  ftsTable: "chunks_fts",
});
const store = new CanonicalFactsStore(db);
function key(c: Scenario) {
  return "preference.decision." + c.scope;
}
async function cycle(mode: "off" | "active") {
  const config = { counterfactual: mode, minChunksForDream: 0, skillCurator: { enabled: false } };
  const engine = new DreamEngine(
    db,
    config,
    async () => {
      throw new Error("Unexpected synthesis");
    },
    async () => {
      throw new Error("Unexpected embedding");
    },
  );
  const stats = await engine.run({ modes: ["replay"] });
  assert.ok(stats && !stats.cycle.error);
  assert.equal(stats.cycle.llmCallsUsed, 0);
  return stats.cycle.durationMs;
}

function burden(name: string) {
  return name.startsWith("ask_") ? 4 : 1;
}
type World = { facts: Record<string, boolean>; flag: boolean; ones: number };
const mean = (ns: number[]) => ns.reduce((a, b) => a + b, 0) / ns.length;

function benchmark(c: Scenario) {
  const revision = store.get(key(c))!.id;
  // Independent translation for the existing host. Positive matches are
  // counted once, even if two clauses match the same decision.
  const reminders = StrategyRemindersSchema.parse(
    c.rule.split(" | ").map((clause, i) => ({
      id: "case-" + i,
      text: "Flag for review",
      when: clause.split(" & ").map((s) => ({ fact: s.replace(/^!/, ""), is: !s.startsWith("!") })),
    })),
  );
  const names = [...new Set(reminders.flatMap((r) => r.when.map((p) => p.fact)))];
  const worlds: World[] = Array.from({ length: 2 ** names.length }, (_, w) => {
    const facts = Object.fromEntries(names.map((k, i) => [k, Boolean(w & (1 << i))]));
    return { facts, flag: c.expected(facts), ones: Object.values(facts).filter(Boolean).length };
  });
  type View = { discriminating: string[]; goal: string; explicit?: string; rehearsed?: string };
  const views: View[] = [];
  let positives = 0,
    priorSignals = 0,
    provedClear = 0,
    withheld = 0,
    explicitAbstentions = 0;
  for (let state = 0; state < 3 ** names.length; state++) {
    const obs: Observation = {};
    const reminder = new StrategyReminderSession();
    const known: Record<string, boolean> = {};
    for (const [i, k] of names.entries()) {
      const v = Math.floor(state / 3 ** i) % 3;
      if (!v) continue;
      known[k] = v === 2;
      reminder.observe(k, v === 2, "view-" + state);
      Object.assign(obs, bundle(k, v === 2));
    }
    const consistent = worlds.filter((w) =>
      Object.keys(known).every((k) => known[k] === w.facts[k]),
    );
    const goal = consistent.every((w) => w.flag)
      ? "flag"
      : consistent.every((w) => !w.flag)
        ? "clear"
        : "unknown";
    const signal = reminder.take(reminders).length > 0;
    if (signal) priorSignals++;
    if (goal === "flag") positives++;
    if (goal === "clear") provedClear++;
    if (goal === "unknown") withheld++;
    if (signal || consistent.length === 1) assert.equal(signal, goal === "flag");
    const discriminating = names.filter(
      (k, i) =>
        !(k in known) &&
        worlds.some((w, j) => consistent.includes(w) && w.flag !== worlds[j ^ (1 << i)].flag),
    );
    const current = store.checkDecision("shadow", key(c), obs, revision);
    const learned = store.checkDecision("active", key(c), obs, revision);
    assert.equal(current.method, "explicit");
    assert.equal(learned.method, "rehearsed");
    assert.equal(learned.outcome, goal);
    if (current.outcome !== "unknown") assert.equal(current.outcome, goal);
    else if (goal !== "unknown") explicitAbstentions++;
    if (goal === "unknown") {
      assert.ok(learned.next && discriminating.includes(learned.next));
      for (const value of [true, false]) {
        const subset = consistent.filter((w) => w.facts[learned.next!] === value);
        const branch = subset.every((w) => w.flag)
          ? "flag"
          : subset.every((w) => !w.flag)
            ? "clear"
            : "unknown";
        assert.equal(value ? learned.ifTrue : learned.ifFalse, branch);
      }
    } else {
      const explanation = learned.sufficientSignals!;
      assert.ok(explanation.every((k) => Object.hasOwn(known, k)));
      assert.ok(
        worlds.every(
          (w) => explanation.some((k) => known[k] !== w.facts[k]) || w.flag === (goal === "flag"),
        ),
      );
    }
    views.push({ discriminating, goal, explicit: current.next, rehearsed: learned.next });
  }
  function trace(w: World, choice: "explicit" | "rehearsed" | string[]) {
    let state = 0;
    const path: string[] = [];
    while (true) {
      const view = views[state];
      const k =
        typeof choice === "string"
          ? view[choice]
          : choice.find((x) => view.discriminating.includes(x));
      if (!k) {
        assert.equal(view.goal, w.flag ? "flag" : "clear");
        return path;
      }
      assert.ok(!path.includes(k) && names.includes(k));
      state += (w.facts[k] ? 2 : 1) * 3 ** names.indexOf(k);
      path.push(k);
    }
  }
  const cost = (steps: string[]) => steps.reduce((acc, k) => acc + burden(k), 0);
  const pairs = worlds.flatMap((w, i) =>
    names.flatMap((_, b) => {
      const j = i ^ (1 << b);
      return j > i ? [{ i, j, flip: w.flag !== worlds[j].flag }] : [];
    }),
  );
  let best: string[] = [],
    min = Infinity,
    minBoth = Infinity,
    maxBoth = -Infinity;
  for (const order of orders(names)) {
    const paths = worlds.map((w) => trace(w, order));
    const total = mean(paths.map(cost));
    if (total > min) continue;
    if (total < min) {
      min = total;
      best = order;
      minBoth = Infinity;
      maxBoth = -Infinity;
    }
    const both =
      pairs.filter(({ i, j }) => paths[i].length <= 3 && paths[j].length <= 3).length /
      pairs.length;
    minBoth = Math.min(minBoth, both);
    maxBoth = Math.max(maxBoth, both);
  }
  const arms = {
    explicit: worlds.map((w) => trace(w, "explicit")),
    fixed: worlds.map((w) => trace(w, best)),
    rehearsed: worlds.map((w) => trace(w, "rehearsed")),
  };
  function score(paths: string[][], p: number) {
    const weight = (ones: number, n: number) => p ** ones * (1 - p) ** (n - ones);
    const weighted = (fn: (path: string[]) => number) =>
      paths.reduce((s, path, i) => s + fn(path) * weight(worlds[i].ones, names.length), 0);
    const pass = (a: (typeof pairs)[number]) => paths[a.i].length <= 3 && paths[a.j].length <= 3;
    const paired = (subset: typeof pairs) => {
      const mass = (s: typeof pairs) =>
        s.reduce((a, pair) => a + weight(worlds[pair.i].ones, names.length - 1), 0);
      return subset.length ? mass(subset.filter(pass)) / mass(subset) : null;
    };
    return {
      both: paired(pairs)!,
      changed: paired(pairs.filter((x) => x.flip)),
      stable: paired(pairs.filter((x) => !x.flip)),
      reads: weighted((x) => x.length),
      questions: weighted((x) => x.filter((k) => k.startsWith("ask_")).length),
      cost: weighted(cost),
    };
  }
  const pass = (paths: string[][], { i, j }: (typeof pairs)[number]) =>
    paths[i].length <= 3 && paths[j].length <= 3;
  const changes = (baseline: string[][]) => ({
    gains: pairs.filter((x) => !pass(baseline, x) && pass(arms.rehearsed, x)).length,
    losses: pairs.filter((x) => pass(baseline, x) && !pass(arms.rehearsed, x)).length,
  });
  const run = (p: number) => ({
    explicit: score(arms.explicit, p),
    fixed: score(arms.fixed, p),
    rehearsed: score(arms.rehearsed, p),
  });
  return {
    scope: c.scope,
    worlds: worlds.length,
    pairs: pairs.length,
    views: views.length,
    priorSignals,
    positives,
    provedClear,
    withheld,
    explicitAbstentions,
    best,
    minBoth,
    maxBoth,
    vsFixed: changes(arms.fixed),
    vsExplicit: changes(arms.explicit),
    uniform: run(0.5),
    sparse: run(0.2),
    dense: run(0.8),
  };
}

function summarize(domains: ReturnType<typeof benchmark>[], dist: "uniform" | "sparse" | "dense") {
  const arm = (method: "explicit" | "fixed" | "rehearsed") => {
    const rows = domains.map((d) => d[dist][method]);
    const metric = (m: keyof (typeof rows)[number]) =>
      mean(rows.map((r) => r[m]).filter((v): v is number => v !== null));
    return {
      both: metric("both"),
      changed: metric("changed"),
      stable: metric("stable"),
      reads: metric("reads"),
      questions: metric("questions"),
      cost: metric("cost"),
    };
  };
  return { explicit: arm("explicit"), fixed: arm("fixed"), rehearsed: arm("rehearsed") };
}
async function stress() {
  const generated = generatedCases();
  const rows: ReturnType<typeof benchmark>[] = [];
  for (let i = 0; i < generated.length; i += 4) {
    const batch = generated.slice(i, i + 4);
    for (const c of batch)
      assert.notEqual(
        store.pin({ key: key(c), value: c.rule, source: "user_directive" }).op,
        "rejected",
      );
    await cycle("active");
    rows.push(...batch.map(benchmark));
  }
  const differences = rows.map((r) => r.uniform.rehearsed.both - r.uniform.fixed.both);
  const summary = {
    rules: rows.length,
    uniform: summarize(rows, "uniform"),
    sparse: summarize(rows, "sparse"),
    dense: summarize(rows, "dense"),
    fixedTiesRange: {
      min: mean(rows.map((r) => r.minBoth)),
      max: mean(rows.map((r) => r.maxBoth)),
    },
    wins: differences.filter((d) => d > 0).length,
    losses: differences.filter((d) => d < 0).length,
    ties: differences.filter((d) => d === 0).length,
    pairsGained: rows.reduce((sum, r) => sum + r.vsFixed.gains, 0),
    pairsLost: rows.reduce((sum, r) => sum + r.vsFixed.losses, 0),
    extraDefinite: rows.reduce((sum, r) => sum + r.explicitAbstentions, 0),
    positiveReminderGaps: rows.reduce((sum, r) => sum + r.positives - r.priorSignals, 0),
  };
  if (process.argv.includes("--save"))
    writeFileSync(
      new URL("./stress.json", import.meta.url),
      JSON.stringify(summary, null, 2) + "\n",
    );
  console.log(JSON.stringify(summary, null, 2));
}

try {
  const ids = cases.map((c) => {
    const before = store.pin({ key: key(c), value: c.before, source: "user_directive" });
    assert.equal(before.op, "add");
    return before.fact.id;
  });
  await cycle("off");
  assert.equal(
    db.prepare("SELECT name FROM sqlite_master WHERE name='dream_decision_checks'").get(),
    undefined,
  );
  const count = () => db.prepare("SELECT COUNT(*) AS n FROM dream_decision_checks").get()?.n;
  await cycle("active");
  assert.equal(count(), 4);
  await cycle("active");
  assert.equal(count(), cases.length);
  for (const [i, c] of cases.entries()) {
    const changed = store.pin({ key: key(c), value: c.rule, source: "user_directive" });
    assert.equal(changed.op, "supersede");
    assert.throws(() => store.checkDecision("active", key(c), {}, ids[i]), /revision/);
    assert.equal(store.checkDecision("active", key(c), {}).method, "explicit");
  }
  assert.equal(count(), 0);
  await cycle("off");
  assert.equal(count(), 0);
  await cycle("active");
  await cycle("active");
  assert.equal(count(), cases.length);
  const domains = cases.map(benchmark);
  const uniform = summarize(domains, "uniform");
  const pairedGain = uniform.rehearsed.both - uniform.fixed.both;
  const questionReduction = 1 - uniform.rehearsed.questions / uniform.fixed.questions;
  const summary = {
    uniform,
    sparse: summarize(domains, "sparse"),
    dense: summarize(domains, "dense"),
    pairedGain,
    questionReduction,
    meetsTarget: pairedGain >= 0.08 && questionReduction >= 0.2,
  };
  if (process.argv.includes("--save"))
    writeFileSync(
      new URL("./results.json", import.meta.url),
      JSON.stringify({ summary, domains }, null, 2) + "\n",
    );
  console.log(JSON.stringify(summary, null, 2));
  if (process.argv.includes("--stress")) await stress();
} finally {
  db.close();
}
