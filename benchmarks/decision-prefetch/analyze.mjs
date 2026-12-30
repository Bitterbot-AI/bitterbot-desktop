import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

const data = JSON.parse(readFileSync(new URL("./results.json", import.meta.url), "utf8"));
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const median = (xs) => {
  const a = xs.toSorted((x, y) => x - y);
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2;
};
const table = [];
const rows = {};
for (const [name, log] of Object.entries(data)) {
  assert.ok(log.some((x) => x.stable === true));
  assert.ok(log.some((x) => x.empty && x.removed === 2));
  assert.deepEqual(log[0].ref, data.baseline[0].ref);
  const a = log.filter((x) => x.ms !== undefined);
  assert.equal(a.length, 26);
  for (const [k, x] of a.entries()) {
    assert.equal(x.i, k % 2);
    assert.equal(x.n, Math.floor(k / 2));
    assert.ok(x.read !== "local" || (x.age > 0 && x.age <= 10000));
  }
  rows[name] = a;
  for (const [slice, group] of Object.entries({
    all: a,
    learning: a.slice(0, 8),
    regular: a.slice(8, 24),
    late: a.slice(24),
  })) {
    const ms = group.map((x) => x.ms);
    table.push({
      name,
      slice,
      n: ms.length,
      correct: group.filter((x) => x.correct).length,
      local: group.filter((x) => x.read === "local").length,
      median: median(ms),
      p95: ms.toSorted((x, y) => x - y)[Math.ceil(0.95 * ms.length) - 1],
      total: sum(ms),
    });
  }
}
console.table(table);
const stats = data.candidate.find((x) => x.stats).stats;
console.log("Background", stats);
const prepared = sum(stats.map((s) => s.published));
const local = rows.candidate.filter((x) => x.read === "local");
assert.equal(local.length, sum(stats.map((s) => s.hits)));
console.log(
  "Prepared",
  prepared,
  "served locally",
  local.length,
  "median age",
  median(local.map((x) => x.age)),
);
for (const ref of ["baseline", "control"]) {
  if (!rows[ref]) continue;
  for (const [from, to] of [
    [0, 26],
    [8, 24],
  ]) {
    const pairs = rows[ref].slice(from, to).map((x, i) => x.ms - rows.candidate[from + i].ms);
    const blocks = pairs.filter((_, i) => i % 2 === 0).map((v, i) => v + pairs[2 * i + 1]);
    // Sensitivity only. Keep misses, outages and late sends in the primary results.
    const matched = rows[ref].slice(from, to).flatMap((a, i) => {
      const b = rows.candidate[from + i];
      return a.correct && b.correct && Math.max(a.slip, b.slip) < 500 ? [[a.ms, b.ms]] : [];
    });
    console.log({
      ref,
      from,
      to,
      pairedMedianMs: median(pairs),
      fasterPairs: pairs.filter((x) => x > 0).length,
      fasterRounds: blocks.filter((x) => x > 0).length,
      rounds: blocks.length,
      onTimeCorrectPairs: matched.length,
      onTimeMedianSavingMs: median(matched.map(([a, b]) => a - b)),
      onTimeFaster: matched.filter(([a, b]) => a > b).length,
      totalReductionPercent:
        Math.round((1000 * sum(pairs)) / sum(rows[ref].slice(from, to).map((x) => x.ms))) / 10,
    });
  }
}
