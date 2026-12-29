/** Companion integration study. The six rules use files and the same
 * HTTP fixtures as the previous hybrid test. One source changes silently. */
import { writeFileSync } from "node:fs";
import { experiment, trustArms, type TrustArm } from "../hybrid-evidence/harness.js";
import { cases } from "../service-evidence/fixtures.js";
const lab = await experiment();
const trials = 160;
const delayMs = 25;
const measured = 16;
const round = (n: number) => Number(n.toFixed(5));
type Row = {
  arm: TrustArm;
  step: number;
  workflow: string;
  timed: boolean;
  correct: number;
  unknown: number;
  wrong: number;
  unsupported: number;
  calls: number;
  reads: number;
  questions: number;
  ms: number;
  comparisons: number;
  audits: number;
};
const rows: Row[] = [];
function score(data: Row[]) {
  return Object.fromEntries(
    trustArms.map((arm) => {
      const a = data.filter((r) => r.arm === arm);
      const n = a.length;
      const mean = (
        k: "correct" | "unknown" | "wrong" | "unsupported" | "calls" | "reads" | "questions" | "ms",
      ) => round(a.reduce((s, r) => s + r[k], 0) / n);
      const timings = a.map((r) => r.ms).sort((x, y) => x - y);
      const percentile = (p: number) => round(timings[Math.ceil(n * p) - 1]);
      return [
        arm,
        {
          n,
          correct: mean("correct"),
          unknown: mean("unknown"),
          wrong: mean("wrong"),
          unsupported: mean("unsupported"),
          calls: mean("calls"),
          reads: mean("reads"),
          questions: mean("questions"),
          comparisons: a.reduce((s, r) => s + r.comparisons, 0),
          auditSelections: a.reduce((s, r) => s + r.audits, 0),
          ...(a.every((r) => r.timed)
            ? { medianMs: percentile(0.5), p95Ms: percentile(0.95), meanMs: mean("ms") }
            : {}),
        },
      ];
    }),
  );
}
let state = 0x2f941d7a;
const draw = () => {
  state = (Math.imul(1664525, state) + 1013904223) >>> 0;
  return state / 4294967296;
};
try {
  for (const [i, c] of cases.entries()) {
    const { trial, worlds } = lab.scenario(c);
    const eligible = c.sources.filter((s) => s.kind !== "google_calendar");
    const volatile = eligible[i % eligible.length].id;
    for (let step = 0; step < trials; step++) {
      const index = Math.floor(draw() * worlds.length);
      const age = draw() < 0.5 ? "recent" : "older";
      const miss = draw() < 0.04;
      const change = !miss && draw() < 0.25;
      const outage = draw() < 0.12;
      const offline = c.sources[Math.floor(draw() * c.sources.length)].id;
      const measure = await trial(
        index,
        { age, miss, change, outage, version: "v" + step },
        volatile,
        offline,
      );
      const timed = step % (trials / measured) === 0;
      for (let j = 0; j < trustArms.length; j++) {
        const arm = trustArms[(j + step + i) % trustArms.length];
        const sample = await measure(arm, timed ? delayMs : 0);
        rows.push({ arm, step, workflow: c.id, timed, ...sample });
      }
    }
    console.log("Scored", c.id, volatile);
  }
  const result = {
    trials,
    delayMs,
    overall: score(rows),
    cold: score(rows.filter((r) => r.step < 40)),
    late: score(rows.filter((r) => r.step >= 120)),
    timing: score(rows.filter((r) => r.timed)),
    byWorkflow: Object.fromEntries(
      cases.map((c) => [c.id, score(rows.filter((r) => r.workflow === c.id))]),
    ),
  };
  console.table(result.overall);
  console.table(result.timing);
  if (process.argv.includes("--save"))
    writeFileSync(
      new URL("./workflows.json", import.meta.url),
      JSON.stringify(result, null, 2) + "\n",
    );
} finally {
  await lab.close();
}
