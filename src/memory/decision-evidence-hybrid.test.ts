import { DatabaseSync } from "node:sqlite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CanonicalFactsStore } from "./canonical-facts.js";
import {
  DecisionEvidenceSchema,
  type EvidenceBinding,
  type EvidenceSource,
  type ServiceSource,
} from "./decision-evidence-contract.js";
import { evidencePlanner } from "./decision-evidence-plan.js";
import { ServiceReadError } from "./decision-evidence-services.js";
import type { EvidenceReader } from "./decision-evidence-sources.js";
import { acquireDecision } from "./decision-evidence.js";
import { ensureMemoryIndexSchema } from "./memory-schema.js";

const db = new DatabaseSync(":memory:");
const key = "preference.decision.release",
  agentId = "main",
  sessionKey = "agent:main:main",
  caseId = "release-24";
let store: CanonicalFactsStore;
let now: number;
beforeAll(() => {
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  store = new CanonicalFactsStore(db);
});
beforeEach(() => {
  now = Date.now();
});
afterEach(() => vi.useRealTimers());
afterAll(() => db.close());

const provider = (name: string, trustSeconds = 30): ServiceSource => ({
  id: "api-" + name,
  signal: name,
  kind: "npm_latest",
  package: "example-" + name,
  version: "1.2.3",
  mirror: { id: "file-" + name, maxAgeSeconds: 3600, trustSeconds, learnTrust: false },
});
const cfg = (...sources: EvidenceSource[]): EvidenceBinding => ({ agentId, key, sources });
function receipt(sourceId: string, observations: Record<string, unknown>, age = 0) {
  return {
    agentId,
    key,
    sourceId,
    observedAt: now - age * 1000,
    version: "v1",
    observations,
    ...(sourceId.startsWith("file-") ? { caseId, batchId: "publish-1" } : {}),
  };
}
function check(
  rule: string,
  binding: EvidenceBinding,
  read: EvidenceReader,
  extra: Partial<Parameters<typeof acquireDecision>[0]> = {},
) {
  store.pin({ key, value: rule, source: "user_directive" });
  return acquireDecision({ store, binding, mode: "active", sessionKey, caseId, read, ...extra });
}

describe("hybrid acquisition", () => {
  it("preserves the logical answer and owner question for every partial state and hint pattern", () => {
    const planner = evidencePlanner("a & !b | c & ask_owner | b & !c");
    const names = ["a", "b", "c", "ask_owner"];
    const sources = ["a", "b", "c"].map((n) => provider(n, 0));
    const previewed = new Set(sources.map((s) => s.id));
    let tested = 0;
    for (let state = 0; state < 3 ** names.length; state++) {
      const facts: Record<string, boolean> = {};
      names.forEach((n, i) => {
        const digit = Math.floor(state / 3 ** i) % 3;
        if (digit !== 2) facts[n] = digit === 1;
      });
      const pending = sources.filter((s) => !(s.signal in facts));
      const baseline = planner.plan(facts, pending, 3);
      for (let pattern = 0; pattern < 8; pattern++) {
        const hints = new Map(sources.map((s, i) => [s.signal, Boolean(pattern & (1 << i))]));
        const routed = planner.plan(facts, pending, 3, { previewed, hints });
        expect(routed).toMatchObject({
          outcome: baseline.outcome,
          missing: baseline.missing,
          proof: baseline.proof,
          question: baseline.question,
        });
        expect(!!routed.source).toBe(!!baseline.source);
        if (routed.source) expect(baseline.missing).toContain(routed.source.id.slice(-1));
        tested++;
      }
    }
    expect(tested).toBe(648);
  });
  it("settles on a trusted report, reads it twice and skips the network", async () => {
    const read = vi.fn(async (s: EvidenceSource) => receipt(s.id, { a: true }, 5));
    const r = await check("a | b", cfg(provider("a"), provider("b")), read);
    expect(read.mock.calls.map(([s]) => s.id)).toEqual(["file-a", "file-a"]);
    expect(r).toMatchObject({
      outcome: "flag",
      reads: 2,
      routing: {
        serviceReads: 0,
        localReads: 2,
        previews: [{ sourceId: "api-a", mirrorId: "file-a", status: "local" }],
      },
      evidence: [{ sourceId: "file-a", values: { a: true } }],
    });
  });
  it("defers an unproven remote check when another local answer makes it irrelevant", async () => {
    const seen: string[] = [];
    const result = await check("a & b", cfg(provider("a"), provider("b")), async (s) => {
      seen.push(s.id);
      if (s.id === "file-b") return receipt(s.id, { b: false }, 4);
      return undefined;
    });
    expect(seen).toEqual(["file-a", "file-b", "file-b"]);
    expect(result).toMatchObject({ outcome: "clear", reads: 3, routing: { serviceReads: 0 } });
  });
  it("uses a likely decisive hint first without adding the hints to the proof", async () => {
    const calls: string[] = [];
    const r = await check(
      "a & b & c",
      cfg(provider("a"), provider("b"), provider("c")),
      async (s) => {
        const name = s.id.slice(-1);
        calls.push(s.id);
        return receipt(s.id, { [name]: name !== "c" }, s.kind === "snapshot" ? 60 : 0);
      },
    );
    expect(calls.filter((id) => id.startsWith("api"))).toEqual(["api-c", "api-c"]);
    expect(r).toMatchObject({
      outcome: "clear",
      sufficientSignals: ["c"],
      evidence: [{ sourceId: "api-c", values: { c: false } }],
    });
  });
  it("recovers from misleading hints without giving them a vote in the answer", async () => {
    const calls: string[] = [];
    const r = await check("a | b", cfg(provider("a", 0), provider("b", 0)), async (s) => {
      const name = s.id.slice(-1);
      calls.push(s.id);
      return receipt(s.id, { [name]: s.kind === "snapshot" ? name === "b" : name === "a" });
    });
    expect(calls.filter((id) => id.startsWith("api"))).toEqual([
      "api-b",
      "api-a",
      "api-b",
      "api-a",
    ]);
    expect(r).toMatchObject({
      outcome: "flag",
      sufficientSignals: ["a"],
      evidence: [{ sourceId: "api-a", values: { a: true } }],
    });
  });
  it.each([
    ["unavailable", undefined],
    ["invalid", { observations: { a: 1 } }],
    ["scope", { caseId: "other" }],
    ["scope", { agentId: "other" }],
    ["scope", { sourceId: "file-z" }],
    ["scope", { key: key + "_other" }],
    ["scope", { batchId: undefined }],
    ["stale", { observedAt: 1 }],
    ["stale", { observedAt: Date.now() + 3600_000 }],
    ["invalid", { observations: { a: false, extra: true } }],
    ["incomplete", { observations: {} }],
  ] as const)("recovers through the authorized service on %s", async (status, changes) => {
    const r = await check("a", cfg(provider("a")), async (s) =>
      s.kind === "snapshot"
        ? changes && { ...receipt(s.id, { a: false }), ...changes }
        : receipt(s.id, { a: true }),
    );
    expect(r).toMatchObject({
      outcome: "flag",
      routing: { previews: [{ status }], localReads: 1, serviceReads: 2 },
      evidence: [{ sourceId: "api-a", kind: "npm_latest" }],
    });
  });
  it.each([
    "access-denied",
    "provider-unavailable",
    "credentials",
    "rate-limited",
    "unsupported-response",
  ] as const)("never promotes old evidence when the service reports %s", async (status) => {
    const r = await check("a", cfg(provider("a")), async (s) => {
      if (s.kind === "snapshot") return receipt(s.id, { a: true }, 45);
      throw new ServiceReadError(status);
    });
    expect(r).toMatchObject({
      outcome: "unknown",
      evidence: [],
      missing: ["a"],
      attempts: [{ status }],
      routing: { previews: [{ status: "hint" }] },
    });
  });
  it("keeps a tight budget across mirror misses and the authorized alternate", async () => {
    const read = vi.fn(async (s: EvidenceSource) =>
      s.kind === "snapshot" ? undefined : receipt(s.id, { a: true }),
    );
    const r = await check("a & b", { ...cfg(provider("a"), provider("b")), maxReads: 1 }, read);
    expect(read.mock.calls.map(([s]) => s.id)).toEqual(["file-a", "api-a", "api-a"]);
    expect(r).toMatchObject({ outcome: "unknown", reason: "read-limit", missing: ["b"], reads: 3 });
  });
  it("avoids network work when a stand-alone local signal settles a mixed binding", async () => {
    const { mirror: _, ...direct } = provider("a");
    const pin = {
      kind: "pin",
      id: "pause",
      signal: "paused",
      factKey: "project.paused",
      maxAgeSeconds: 60,
    } as const;
    const read = vi.fn(async (s: EvidenceSource) =>
      s.id === "pause" ? receipt(s.id, { paused: true }) : undefined,
    );
    const r = await check("a & b & !paused", cfg(direct, pin, provider("b")), read);
    expect(r).toMatchObject({ outcome: "clear", routing: { serviceReads: 0 } });
    expect(read.mock.calls.map(([s]) => s.id)).toEqual(["pause", "pause"]);
  });
  it("checks a numeric field bundle and escalates a zero baseline", async () => {
    const s: ServiceSource = {
      kind: "google_sheets",
      profile: "WORK",
      sheet: "Orders",
      spreadsheetId: "abcdefghij",
      row: 2,
      id: "api-drop",
      signal: "total_drop_10pct",
      mirror: provider("drop").mirror,
    };
    const r = await check(s.signal, cfg(s), async (src) => ({
      ...receipt(src.id, { previousTotal: src.kind === "snapshot" ? 0 : 100, currentTotal: 90 }),
      caseId,
      batchId: "sheet-1",
    }));
    expect(r).toMatchObject({
      outcome: "flag",
      comparison: { previous: 100, current: 90 },
      routing: { previews: [{ status: "no-baseline" }], serviceReads: 2 },
    });
  });
  it("treats a moving calendar window as a hint even when freshly published", async () => {
    const calendar: ServiceSource = {
      kind: "google_calendar",
      id: "api-time",
      profile: "WORK",
      calendarId: "me@example.org",
      signal: "gap_below_45min",
      mirror: provider("time").mirror,
    };
    const r = await check(calendar.signal, cfg(calendar), async (s) =>
      receipt(s.id, { freeMinutes: s.kind === "snapshot" ? 45 : 44 }),
    );
    expect(r).toMatchObject({
      outcome: "flag",
      routing: { previews: [{ status: "hint" }], serviceReads: 2 },
    });
  });
  it("uses the service instead of mixing publications from different batches", async () => {
    const r = await check("a & b", cfg(provider("a"), provider("b")), async (s) => ({
      ...receipt(s.id, { [s.id.slice(-1)]: true }),
      ...(s.id === "file-b" ? { batchId: "publish-2" } : {}),
    }));
    expect(r).toMatchObject({
      outcome: "flag",
      routing: { previews: [{ status: "local" }, { status: "mixed-batches" }] },
      evidence: [{ sourceId: "file-a" }, { sourceId: "api-b" }],
    });
  });
  it("rejects mismatched batches between a trusted mirror and live Sheets", async () => {
    const sheet: ServiceSource = {
      kind: "google_sheets",
      id: "page",
      profile: "WORK",
      sheet: "Orders",
      spreadsheetId: "abcdefghij",
      row: 2,
      signal: "b",
    };
    const r = await check("a & b", cfg(sheet, provider("a")), async (s) =>
      s.kind === "snapshot"
        ? receipt(s.id, { a: true })
        : { ...receipt(s.id, { b: true }), caseId, batchId: "another" },
    );
    expect(r).toMatchObject({ outcome: "unknown", reason: "mixed-batches" });
  });
  it("fails closed if a trusted publication changes before verification", async () => {
    let reads = 0;
    const r = await check("a", cfg(provider("a")), async (s) =>
      receipt(s.id, { a: ++reads === 1 }),
    );
    expect(r).toMatchObject({
      outcome: "unknown",
      reason: "source-changed",
      routing: { serviceReads: 0 },
    });
    expect(r).not.toHaveProperty("evidence");
  });
  it("expires evidence at the trust limit even if the planning lifetime continues", async () => {
    vi.useFakeTimers();
    let reads = 0;
    const r = await check("a", cfg(provider("a")), async (s) => {
      if (++reads === 2) vi.setSystemTime(now + 31000);
      return receipt(s.id, { a: true });
    });
    expect(r).toMatchObject({ outcome: "unknown", reason: "source-changed" });
  });
  it("rejects an edited rule before the requested service can be read", async () => {
    const read = vi.fn(async () => {
      store.pin({ key, value: "!a", source: "user_directive" });
      return undefined;
    });
    await expect(check("a", cfg(provider("a")), read)).rejects.toThrow(/revision/);
    expect(read).toHaveBeenCalledOnce();
  });
  it("stops immediately on cancellation and does not turn it into a service lookup", async () => {
    const controller = new AbortController();
    const read = vi.fn(async () => {
      controller.abort();
      return undefined;
    });
    await expect(
      check("a", cfg(provider("a")), read, { signal: controller.signal }),
    ).rejects.toThrow();
    expect(read).toHaveBeenCalledOnce();
  });
  it("requires the right owner and case before accessing either source", async () => {
    const read = vi.fn(async () => undefined);
    for (const extra of [
      { caseId: undefined },
      { sessionKey: "agent:main:cron:job" },
      { sessionKey: "agent:other:main" },
    ])
      await expect(check("a", cfg(provider("a")), read, extra)).rejects.toThrow();
    expect(read).not.toHaveBeenCalled();
  });
  it("rejects ambiguous and unauthorized mirror bindings", () => {
    const source = provider("a");
    for (const patch of [
      { id: "api-a" },
      { id: "../secret" },
      { token: "secret" },
      { trustSeconds: 301 },
      { trustSeconds: -1 },
      { trustSeconds: 30, maxAgeSeconds: 15 },
      { signals: ["ask_owner"] },
    ]) {
      expect(
        DecisionEvidenceSchema.safeParse([
          cfg({ ...source, mirror: { ...source.mirror!, ...patch } }),
        ]).success,
      ).toBe(false);
    }
    expect(
      DecisionEvidenceSchema.safeParse([cfg(source, { ...provider("b"), mirror: source.mirror })])
        .success,
    ).toBe(false);
  });
  it("pins fixed mirror scope in configuration without returning the identifier or accepting overrides", async () => {
    const fixed = { ...cfg(provider("a")), mirrorCaseId: caseId };
    const read = vi.fn(async (s: EvidenceSource) => receipt(s.id, { a: true }, 5));
    await expect(check("a", fixed, read, { caseId: "wrong" })).rejects.toThrow(/caseId/);
    expect(read).not.toHaveBeenCalled();
    const answer = await check("a", fixed, read, { caseId: undefined });
    expect(answer).toMatchObject({ outcome: "flag", routing: { serviceReads: 0 } });
    expect(JSON.stringify(answer)).not.toContain(caseId);
    const wrong = await check("a", { ...fixed, mirrorCaseId: "other" }, read, {
      caseId: undefined,
    });
    expect(wrong).toMatchObject({ routing: { previews: [{ status: "scope" }], serviceReads: 2 } });
    expect(
      DecisionEvidenceSchema.safeParse([
        {
          ...fixed,
          sources: [
            ...fixed.sources,
            { kind: "snapshot", id: "more", signals: ["b"], maxAgeSeconds: 300 },
          ],
        },
      ]).success,
    ).toBe(false);
  });
});
