/** Offline analysis of the sanitized trace. No services, credentials or models required. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const [header, ...lines] = readFileSync(new URL("./live-results.csv", import.meta.url), "utf8")
  .trim()
  .split(/\r?\n/);
const fields = header.split(",");
const rows = lines.map((line) => {
  const cells = line.split(",");
  assert.equal(cells.length, fields.length);
  return Object.fromEntries(fields.map((k, i) => [k, cells[i]]));
});
const sum = (values) => values.reduce((a, b) => a + b, 0);
const median = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
};
const groups = Object.groupBy(rows, (r) => r.arm);
const times = {};
const summaries = [];
for (const [arm, values] of Object.entries(groups)) {
  const blocks = Object.values(Object.groupBy(values, (r) => r.block));
  assert.equal(blocks.length, arm === "warmup" ? 1 : 6);
  for (const block of blocks) {
    assert.equal(block.length, arm === "warmup" ? 54 : 12);
    assert.equal(new Set(block.map((r) => r.round + "-" + r.id)).size, block.length);
    assert.ok(
      block.every((r) => r.blockMs === block[0].blockMs && r.publishMs === block[0].publishMs),
    );
  }
  const elapsed = blocks.map((b) => Number(b[0].blockMs));
  times[arm] = elapsed;
  summaries.push({
    arm,
    checks: values.length,
    correct: values.filter((r) => r.outcome === (r.expectedFlag === "true" ? "flag" : "clear"))
      .length,
    serviceReads: sum(values.map((v) => Number(v.serviceReads))),
    publishes: blocks.filter((b) => Number(b[0].publishMs) > 0).length,
    local: values.filter((r) => r.reason === "local").length,
    audits: values.filter((r) => r.reason === "audit").length,
    totalMs: sum(elapsed),
    medianBlockMs: median(elapsed),
    medianCheckMs: median(values.map((v) => Number(v.ms))),
  });
}
console.table(summaries);
for (const arm of ["automatic", "repeat"]) {
  for (const ref of ["baseline", "manual"]) {
    const gains = times[ref].map((ms, i) => ms - times[arm][i]);
    const percent = 100 * (1 - sum(times[arm]) / sum(times[ref]));
    console.log(
      arm,
      "vs",
      ref,
      "faster blocks",
      gains.filter((n) => n > 0).length,
      "of",
      gains.length,
      "median paired saving",
      median(gains),
      "ms, total saving",
      percent.toFixed(1) + "%",
    );
  }
}
