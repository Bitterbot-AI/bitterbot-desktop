/** Paired integration timings with actual files and known request delay.
 * No live API, account or publisher is involved. */
import { writeFileSync } from "node:fs";
import { cases } from "../service-evidence/fixtures.js";
import { experiment, type Situation } from "./harness.js";

const arms = ["local", "direct", "hybrid"] as const;
const conditions = {
  fresh: { age: "recent" },
  older: { age: "older" },
  mixed: { age: "mixed" },
  missing: { age: "older", miss: true },
  outage: { age: "recent", outage: true },
} satisfies Record<string, Situation>;
const delayMs = 40;
const samples: { cell: string; arm: string; ms: number; correct: number; calls: number }[] = [];
const lab = await experiment();
try {
  for (const c of cases) {
    const { worlds, trial } = lab.scenario(c);
    const warm = await trial(0, { age: "mixed" }, c.sources[0].id);
    for (const arm of arms) await warm(arm);
    for (const [cell, condition] of Object.entries(conditions)) {
      for (let i = 0; i < worlds.length; i++) {
        // Rotate the affected source and the first arm to avoid always
        // giving one arm warmer I/O or the same unavailable service.
        const measure = await trial(i, condition, c.sources[i % c.sources.length].id);
        for (let j = 0; j < arms.length; j++) {
          const arm = arms[(i + j) % arms.length];
          const { ms, calls, correct } = await measure(arm, delayMs);
          samples.push({ cell, arm, ms, calls, correct });
        }
      }
    }
  }
  const rows = [];
  for (const cell of [...Object.keys(conditions), "all"])
    for (const arm of arms) {
      const selected = samples
        .filter((s) => (cell === "all" || s.cell === cell) && s.arm === arm)
        .sort((a, b) => a.ms - b.ms);
      const n = selected.length;
      const percentile = (p: number) => Number(selected[Math.ceil(p * n) - 1].ms.toFixed(2));
      rows.push({
        cell,
        arm,
        n,
        meanMs: Number((selected.reduce((a, s) => a + s.ms, 0) / n).toFixed(2)),
        medianMs: percentile(0.5),
        p95Ms: percentile(0.95),
        completed: selected.reduce((a, s) => a + s.correct, 0),
        calls: selected.reduce((a, s) => a + s.calls, 0),
      });
    }
  console.table(rows);
  if (process.argv.includes("--save"))
    writeFileSync(
      new URL("./timing.json", import.meta.url),
      JSON.stringify({ delayMs, rows }, null, 2) + "\n",
    );
} finally {
  await lab.close();
}
