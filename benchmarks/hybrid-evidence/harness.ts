import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as wait } from "node:timers/promises";
import type { LookupFn } from "../../src/infra/net/ssrf.js";
import { CanonicalFactsStore } from "../../src/memory/canonical-facts.js";
import { replayDecisions } from "../../src/memory/counterfactual-store.js";
import {
  DecisionEvidenceSchema,
  requiresEvidenceCase,
  type ServiceSource,
} from "../../src/memory/decision-evidence-contract.js";
import { localEvidenceReader } from "../../src/memory/decision-evidence-sources.js";
import { acquireDecision } from "../../src/memory/decision-evidence.js";
import { ensureMemoryIndexSchema } from "../../src/memory/memory-schema.js";
import { host, localFields, payload, type Scenario } from "../service-evidence/fixtures.js";

export const arms = ["local", "direct", "hybrid", "hints"] as const;
export type Arm = (typeof arms)[number];
export const trustArms = [...arms, "fixed300", "learned"] as const;
export type TrustArm = (typeof trustArms)[number];
export type Situation = {
  age: "recent" | "older" | "mixed";
  miss?: boolean;
  change?: boolean;
  outage?: boolean;
  version?: string;
};
const agentId = "main",
  sessionKey = "agent:main:main",
  caseId = "week-2";
const localId = (s: ServiceSource) => "file-" + s.id;
export async function experiment() {
  const agentDir = await mkdtemp(path.join(tmpdir(), "bb-hybrid-"));
  const root = path.join(agentDir, "decision-evidence");
  const db = new DatabaseSync(":memory:");
  await mkdir(root);
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  const store = new CanonicalFactsStore(db);
  function scenario(c: Scenario) {
    const key = "preference.decision." + c.id;
    assert.equal(store.pin({ key, value: c.rule, source: "user_directive" }).op, "add");
    assert.equal(replayDecisions(db).compiled, 1);
    const names = [
      ...c.sources.map((s) => s.signal),
      ...(c.id === "review" ? ["ask_priority"] : []),
    ];
    const worlds = Array.from({ length: 2 ** names.length }, (_, i) => {
      const facts = Object.fromEntries(names.map((name, j) => [name, !!(i & (1 << j))]));
      return { facts, expected: c.grade(facts) ? "flag" : "clear" };
    });
    const armsConfig = new Map(
      trustArms.map((arm) => {
        const sources = c.sources.map((s) => {
          if (arm === "local")
            return { kind: "snapshot", id: localId(s), signals: [s.signal], maxAgeSeconds: 3600 };
          if (arm === "direct") return s;
          return {
            ...s,
            mirror: {
              id: localId(s),
              maxAgeSeconds: 3600,
              trustSeconds: arm === "hints" ? 0 : arm === "hybrid" ? 30 : 300,
              ...(arm === "learned" ? {} : { learnTrust: false }),
            },
          };
        });
        return [
          arm,
          DecisionEvidenceSchema.parse([{ key, agentId, maxReads: 3, sources }])[0],
        ] as const;
      }),
    );
    async function trial(
      index: number,
      condition: Situation,
      affected: string,
      offline = affected,
    ) {
      const { facts, expected } = worlds[index];
      for (const s of c.sources) {
        const file = path.join(root, localId(s) + ".json");
        const hit = s.id === affected;
        if (hit && condition.miss) {
          await rm(file, { force: true });
          continue;
        }
        const recent = condition.age === "recent" || (condition.age === "mixed" && !hit);
        const observedAt = Date.now() - (recent ? 5000 : 60000);
        await writeFile(
          file,
          JSON.stringify({
            agentId,
            key,
            caseId,
            batchId: "export",
            sourceId: localId(s),
            version: condition.version ?? "v1",
            observedAt,
            observations: localFields(
              s,
              hit && condition.change ? !facts[s.signal] : facts[s.signal],
            ),
          }),
        );
      }
      return async (arm: TrustArm, delayMs = 0) => {
        const binding = armsConfig.get(arm)!;
        let calls = 0;
        const read = localEvidenceReader({
          store,
          sessionKey,
          binding,
          agentDir,
          tasks: () => null,
          services: {
            env: {
              BITTERBOT_EVIDENCE_GOOGLE_TEST_TOKEN: "example",
              BITTERBOT_EVIDENCE_SLACK_TEST_TOKEN: "example",
              BITTERBOT_EVIDENCE_NOTION_TEST_TOKEN: "example",
            },
            lookupFn: (async () => [
              { address: "93.184.216.34", family: 4 },
            ]) as unknown as LookupFn,
            fetchImpl: async (input, init) => {
              const url = new URL(String(input));
              const s = c.sources.find((item) => host[item.kind] === url.hostname)!;
              calls++;
              if (delayMs) await wait(delayMs, undefined, { signal: init?.signal ?? undefined });
              if (condition.outage && s.id === offline) return Response.json({}, { status: 503 });
              return Response.json(payload(s, facts[s.signal], url, init));
            },
          },
        });
        const start = performance.now();
        const result = await acquireDecision({
          binding,
          store,
          sessionKey,
          mode: "active",
          read,
          caseId: binding.sources.some(requiresEvidenceCase) ? caseId : undefined,
        });
        const ms = performance.now() - start;
        assert.ok(result.attempts.length <= 3);
        const route = result.routing;
        if (route) {
          assert.equal(route.serviceReads, calls);
          assert.equal(route.localReads + calls, result.reads);
          const ids = new Set([
            ...route.previews.map((p) => p.sourceId),
            ...result.attempts.map((a) => a.sourceId.replace(/^file-/, "")),
          ]);
          assert.ok(ids.size <= 3);
          for (const p of route.previews) {
            const hit = p.sourceId === affected;
            const recent = condition.age === "recent" || (condition.age === "mixed" && !hit);
            const calendar = c.sources.find((s) => s.id === p.sourceId)?.kind === "google_calendar";
            if (arm === "learned" && !(hit && condition.miss) && !calendar) {
              assert.ok(p.learning && p.learning.reason !== "unavailable");
              assert.equal(p.status, p.learning.reason === "local" ? "local" : "hint");
              continue;
            }
            assert.equal(
              p.status,
              hit && condition.miss
                ? "unavailable"
                : ((arm === "hybrid" && recent) || arm === "fixed300") && !calendar
                  ? "local"
                  : "hint",
            );
          }
        } else assert.equal(calls, arm === "local" ? 0 : result.reads);
        for (const a of result.attempts) {
          const unavailable = a.sourceId === offline && condition.outage;
          const missing = condition.miss && a.sourceId === "file-" + affected;
          assert.equal(
            a.status,
            unavailable ? "provider-unavailable" : missing ? "unavailable" : "used",
          );
        }
        const known = result.attempts.filter((a) => a.status === "used").flatMap((a) => a.signals);
        const supported = worlds
          .filter((w) => known.every((k) => facts[k] === w.facts[k]))
          .every((w) => w.expected === result.outcome);
        const correct = Number(supported && result.outcome === expected);
        const unknown = Number(result.outcome === "unknown");
        const unsupported = 1 - unknown - correct;
        if (
          !condition.change ||
          arm === "direct" ||
          arm === "hints" ||
          (arm === "hybrid" && condition.age !== "recent")
        )
          assert.equal(unsupported, 0);
        return {
          correct,
          unknown,
          wrong: Number(!unknown && result.outcome !== expected),
          unsupported,
          questions: Number("question" in result && !!result.question),
          reads: result.reads,
          calls,
          ms,
          comparisons:
            route?.previews.filter(
              (p) => p.learning?.comparison === "match" || p.learning?.comparison === "mismatch",
            ).length ?? 0,
          audits: route?.previews.filter((p) => p.learning?.reason === "audit").length ?? 0,
        };
      };
    }
    return { trial, worlds };
  }
  return {
    scenario,
    close: async () => {
      db.close();
      await rm(agentDir, { recursive: true, force: true });
    },
  };
}
