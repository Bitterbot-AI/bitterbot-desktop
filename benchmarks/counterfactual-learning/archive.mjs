/** Public speech only. No access to actor tools, grades or state. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { evaluateDecision, rehearseDecision } from "../../src/memory/counterfactual-learning.ts";
import {
  CONDITIONAL_REMINDERS,
  createTelecomReminders,
} from "../learning-strategy/telecom/reminders.mjs";

const root = new URL(
  "../learning-strategy/results/telecom-conditional-comparison-v2/",
  import.meta.url,
);
const files = readdirSync(root)
  .filter((name) => /^episode-.*\.json$/.test(name))
  .sort();
assert.equal(files.length, 18);
const hash = createHash("sha256");
const rule = "unavailable & enabled";
const lesson = rehearseDecision(rule);
const probes = ["dataUnavailable", "dataEnabled"].flatMap((key) =>
  [false, true].map((is) => ({
    id: key + "-" + is,
    when: [{ fact: "device." + key, is }],
    text: "Read observed status",
  })),
);
const totals = {
  episodes: files.length,
  turns: 0,
  originalAmbiguous: 0,
  originalOn: 0,
  withSwitchEvidence: 0,
  requestsSwitch: 0,
  requestsAvailability: 0,
  flag: 0,
  clear: 0,
  unknown: 0,
  differentNext: 0,
};
for (const name of files) {
  const { publicConversation } = JSON.parse(readFileSync(new URL(name, root), "utf8"));
  hash.update(JSON.stringify(publicConversation));
  for (const [i, turn] of publicConversation.entries()) {
    if (turn.seat !== "user") continue;
    const host = createTelecomReminders([...CONDITIONAL_REMINDERS.slice(0, 2), ...probes]);
    // Read once at the end of each prefix to measure eligibility independently
    // of whether a matching reminder was already delivered in the past.
    for (const [j, line] of publicConversation.slice(0, i + 1).entries()) {
      if (line.seat === "user") host.customerSpeech(line.text, "speech-" + j);
      else if (line.seat === "actor") host.actorSpeech(line.text);
      else throw new Error("Unsupported seat");
    }
    const matches = new Set(host.take().map((x) => x.id));
    const observations = {};
    for (const [field, key] of [
      ["unavailable", "dataUnavailable"],
      ["enabled", "dataEnabled"],
    ]) {
      for (const value of [true, false])
        if (matches.has(key + "-" + value)) observations[field] = value;
    }
    const learned = evaluateDecision(rule, observations, lesson);
    const direct = evaluateDecision(rule, observations);
    assert.equal(learned.outcome, direct.outcome);
    assert.equal(learned.outcome === "flag", matches.has("data-already-enabled"));
    assert.equal(learned.next === "enabled", matches.has("ambiguous-data-status"));
    totals.turns++;
    totals.originalAmbiguous += Number(matches.has("ambiguous-data-status"));
    totals.originalOn += Number(matches.has("data-already-enabled"));
    totals.withSwitchEvidence += Number("enabled" in observations);
    totals.requestsSwitch += Number(learned.next === "enabled");
    totals.requestsAvailability += Number(learned.next === "unavailable");
    totals[learned.outcome]++;
    totals.differentNext += Number(learned.next !== direct.next);
  }
}
const result = JSON.stringify({ ...totals, publicConversationSha256: hash.digest("hex") }, null, 2);
console.log(result);
if (process.argv.includes("--save"))
  writeFileSync(new URL("./archive.json", import.meta.url), result + "\n");
