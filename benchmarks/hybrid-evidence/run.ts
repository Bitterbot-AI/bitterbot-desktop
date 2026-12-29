import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { cases } from "../service-evidence/fixtures.js";
import { experiment, type Arm, type Situation } from "./harness.js";

const cells = {
  current: { age: "older" },
  missing: { age: "older", miss: true },
  changed: { age: "older", change: true },
  outage: { age: "older", outage: true },
  recent: { age: "recent" },
  recentOutage: { age: "recent", outage: true },
  missingOutage: { age: "older", miss: true, outage: true },
  changedOutage: { age: "older", change: true, outage: true },
  recentChange: { age: "recent", change: true },
  recentChangeOutage: { age: "recent", change: true, outage: true },
  mixed: { age: "mixed" },
  mixedChange: { age: "mixed", change: true },
} satisfies Record<string, Situation>;
type Metric = "correct" | "unknown" | "wrong" | "unsupported" | "questions" | "reads" | "calls";
type Result = Record<Metric, number>;
type Row = Record<Arm, Result> & { weight: number; workflow: string };
function score(rows: Row[]) {
  const total = rows.reduce((a, r) => a + r.weight, 0);
  const avg = (f: (r: Row) => number) =>
    Number((rows.reduce((v, r) => v + r.weight * f(r), 0) / total).toFixed(9));
  const stats = (arm: Arm) => {
    const mean = (metric: Metric) => avg((r) => r[arm][metric]);
    return {
      correct: mean("correct"),
      wrong: mean("wrong"),
      unsupported: mean("unsupported"),
      unknown: mean("unknown"),
      questions: mean("questions"),
      calls: mean("calls"),
      reads: mean("reads"),
    };
  };
  const compare = (arm: Arm) => ({
    gain: avg((r) => r.hybrid.correct - r[arm].correct),
    wins: rows.filter((r) => r.hybrid.correct > r[arm].correct).length,
    losses: rows.filter((r) => r.hybrid.correct < r[arm].correct).length,
  });
  const direct = stats("direct"),
    hybrid = stats("hybrid");
  return {
    trials: rows.length,
    local: stats("local"),
    direct,
    hybrid,
    hints: stats("hints"),
    vsLocal: compare("local"),
    vsDirect: compare("direct"),
    httpReduction: Number((1 - hybrid.calls / direct.calls).toFixed(9)),
  };
}
const byCell = new Map<string, Row[]>(Object.keys(cells).map((k) => [k, []]));
// Added after the main study. Keep the measurements and gates separate.
const crossed: Row[] = [];
const lab = await experiment();
try {
  for (const c of cases) {
    const { trial, worlds } = lab.scenario(c);
    for (const [name, condition] of Object.entries<Situation>(cells)) {
      const affected =
        condition.outage || condition.miss || condition.change || condition.age === "mixed"
          ? c.sources.map((s) => s.id)
          : ["none"];
      for (let index = 0; index < worlds.length; index++)
        for (const id of affected) {
          const measure = await trial(index, condition, id);
          byCell.get(name)!.push({
            workflow: c.id,
            weight: 1 / (worlds.length * affected.length),
            local: await measure("local"),
            direct: await measure("direct"),
            hybrid: await measure("hybrid"),
            hints: await measure("hints"),
          });
        }
    }
    const pairs = c.sources.flatMap((s) =>
      c.sources.filter((other) => s.id !== other.id).map((other) => [s.id, other.id]),
    );
    for (let index = 0; index < worlds.length; index++)
      for (const [missing, offline] of pairs) {
        const measure = await trial(
          index,
          { age: "recent", miss: true, outage: true },
          missing,
          offline,
        );
        crossed.push({
          workflow: c.id,
          weight: 1 / (worlds.length * pairs.length),
          local: await measure("local"),
          direct: await measure("direct"),
          hybrid: await measure("hybrid"),
          hints: await measure("hints"),
        });
      }
    console.log("Scored", c.id);
  }
  const panel = (...names: (keyof typeof cells)[]) => names.flatMap((name) => byCell.get(name)!);
  const original = score(panel("current", "missing", "changed", "outage"));
  const available = panel(
    "recent",
    "recentOutage",
    "current",
    "outage",
    "missing",
    "missingOutage",
  );
  const availability = score(available);
  const stress = score(panel("changed", "changedOutage", "recentChange", "recentChangeOutage"));
  const mixed = score(panel("mixed", "mixedChange"));
  const reference = JSON.parse(
    readFileSync(new URL("../service-evidence/results.json", import.meta.url), "utf8"),
  ).all;
  for (const [key, arm] of [
    ["existing", "local"],
    ["service", "direct"],
  ] as const)
    for (const m of ["correct", "wrong", "unsupported", "unknown", "questions", "reads"] as const)
      assert.equal(original[arm][m], reference[key][m]);
  assert.equal(original.trials, reference.trials);
  const byCondition = Object.fromEntries(Array.from(byCell, ([name, rows]) => [name, score(rows)]));
  const availabilityByWorkflow = Object.fromEntries(
    cases.map((c) => [c.id, score(available.filter((r) => r.workflow === c.id))]),
  );
  const result = {
    uniqueScenarios: Array.from(byCell.values()).reduce((n, a) => n + a.length, 0),
    planningPassed:
      original.httpReduction >= 0.1 && original.vsDirect.gain >= 0 && !original.hybrid.unsupported,
    availabilityPassed:
      availability.httpReduction >= 0.25 &&
      availability.vsLocal.gain >= 0.05 &&
      availability.vsDirect.gain >= 0.05 &&
      !availability.hybrid.unsupported,
    original,
    availability,
    stress,
    mixed,
    byCondition,
    availabilityByWorkflow,
  };
  console.log(JSON.stringify({ original, availability, stress, mixed }, null, 2));
  const supplementary = {
    ...score(crossed),
    hybridOnly: crossed.filter((r) => r.hybrid.correct && !r.direct.correct && !r.local.correct)
      .length,
    byWorkflow: Object.fromEntries(
      cases.map((c) => [c.id, score(crossed.filter((r) => r.workflow === c.id))]),
    ),
  };
  if (process.argv.includes("--save"))
    writeFileSync(
      new URL("./crossed.json", import.meta.url),
      JSON.stringify(supplementary, null, 2) + "\n",
    );
  if (process.argv.includes("--save"))
    writeFileSync(
      new URL("./results.json", import.meta.url),
      JSON.stringify(result, null, 2) + "\n",
    );
} finally {
  await lab.close();
}
