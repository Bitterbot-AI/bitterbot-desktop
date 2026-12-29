/** Offline projection of already-public fields. Never ingest actor-private results. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { CanonicalFactsStore } from "../../src/memory/canonical-facts.ts";
import { replayDecisions } from "../../src/memory/counterfactual-store.ts";
import { acquireDecision } from "../../src/memory/decision-evidence.ts";
import { ensureMemoryIndexSchema } from "../../src/memory/memory-schema.ts";
import { createTelecomReminders } from "../learning-strategy/telecom/reminders.mjs";

const db = new DatabaseSync(":memory:");
ensureMemoryIndexSchema({
  db,
  embeddingCacheTable: "embedding_cache",
  ftsEnabled: false,
  ftsTable: "chunks_fts",
});
const store = new CanonicalFactsStore(db);
const signals = {
  "device.dataEnabled": "data",
  "device.roamingEnabled": "roaming",
  "device.strongCellularSignal": "signal",
  "service.mmsBlocked": "blocked",
};
const inputs = Object.entries(signals);
const probes = inputs.flatMap(([fact, signal]) =>
  [true, false].map((is) => ({
    id: signal + "-" + is,
    when: [{ fact, is }],
    text: "Status probe",
  })),
);
const key = (s) => "preference.decision." + s;
const agentId = "main";
async function replay(folder, episodes) {
  const root = new URL("../learning-strategy/results/" + folder + "/", import.meta.url);
  const names = readdirSync(root)
    .filter((x) => /^episode-.*\.json$/.test(x))
    .sort();
  assert.equal(names.length, episodes);
  const digest = createHash("sha256");
  const fields = Object.fromEntries(
    inputs.map(([, s]) => [
      s,
      {
        published: 0,
        speechKnown: 0,
        speechAgrees: 0,
        speechConflicts: 0,
        speechOnly: 0,
        acquired: 0,
      },
    ]),
  );
  let turns = 0,
    reports = 0,
    nonempty = 0;
  for (const [e, name] of names.entries()) {
    const { publicConversation } = JSON.parse(readFileSync(new URL(name, root), "utf8"));
    digest.update(JSON.stringify(publicConversation));
    let lastReport = 0,
      lastScope = 0;
    for (const [i, line] of publicConversation.entries()) {
      if (line.seat !== "user") continue;
      turns++;
      // Recreate a prefix to measure current eligibility, independent of
      // deduplication of earlier reminders in the same episode.
      const host = createTelecomReminders(probes);
      for (const [j, message] of publicConversation.slice(0, i + 1).entries()) {
        if (message.seat === "user") host.customerSpeech(message.text, "message-" + j);
        else if (message.seat === "actor") host.actorSpeech(message.text);
        else throw new Error("Unexpected seat");
      }
      const speech = new Set(host.take().map((x) => x.id));
      const snap = line.observations;
      if (snap) {
        assert.equal(snap.schemaVersion, 1);
        assert.equal(snap.subject, "customer-device");
        assert.match(snap.reportId, /^report-\d+$/);
        const seq = Number(snap.reportId.slice(7));
        assert.ok(seq > lastReport && snap.scope >= lastScope);
        lastReport = seq;
        lastScope = snap.scope;
        reports++;
        if (snap.records.length) nonempty++;
        assert.equal(new Set(snap.records.map((x) => x.fact)).size, snap.records.length);
      }
      for (const [fact, signal] of inputs) {
        const row = snap?.records.find((x) => x.fact === fact);
        if (row) {
          assert.equal(typeof row.value, "boolean");
          assert.ok(row.sourceId && Number.isInteger(row.revision));
        }
        const stats = fields[signal];
        const heard = [true, false].find((value) => speech.has(signal + "-" + value));
        if (heard !== undefined) {
          stats.speechKnown++;
          if (!row) stats.speechOnly++;
          else if (row.value === heard) stats.speechAgrees++;
          else stats.speechConflicts++;
        }
        if (row) stats.published++;
        // Restore receipt time at this historical turn, never reuse a
        // record at a later turn unless explicitly published again.
        const caseId = "episode-" + e + "-" + lastScope;
        const observedAt = Date.now() - 1000;
        const d = await acquireDecision({
          store,
          sessionKey: "agent:main:main",
          mode: "active",
          caseId,
          binding: {
            key: key(signal),
            agentId,
            maxReads: 1,
            sources: [{ kind: "snapshot", id: "public", signals: [signal], maxAgeSeconds: 60 }],
          },
          read: async () =>
            snap
              ? {
                  agentId,
                  key: key(signal),
                  caseId,
                  observedAt,
                  sourceId: "public",
                  batchId: snap.reportId,
                  version: snap.reportId,
                  observations: row ? { [signal]: row.value } : {},
                }
              : undefined,
        });
        assert.equal(d.outcome, row ? (row.value ? "flag" : "clear") : "unknown");
        if (d.outcome !== "unknown") stats.acquired++;
      }
    }
  }
  return {
    folder,
    episodes,
    turns,
    reports,
    nonempty,
    fields,
    publicConversationSha256: digest.digest("hex"),
  };
}
try {
  for (const [, s] of inputs)
    assert.equal(store.pin({ key: key(s), value: s, source: "user_directive" }).op, "add");
  assert.equal(replayDecisions(db).compiled, 4);
  const results = [
    await replay("telecom-conditional-comparison-v2", 18),
    await replay("telecom-corrected-confirmation-v1", 60),
  ];
  const output = JSON.stringify(results, null, 2);
  if (process.argv.includes("--save"))
    writeFileSync(new URL("./archive.json", import.meta.url), output + "\n");
  console.log(output);
} finally {
  db.close();
}
