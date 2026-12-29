import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CanonicalFactsStore } from "./canonical-facts.js";
import {
  DecisionEvidenceSchema,
  type EvidenceSource,
  type ServiceSource,
} from "./decision-evidence-contract.js";
import { ServiceReadError } from "./decision-evidence-services.js";
import { trustTarget } from "./decision-evidence-trust.js";
import { acquireDecision } from "./decision-evidence.js";
import { ensureMemoryIndexSchema } from "./memory-schema.js";

const key = "preference.decision.watch",
  agentId = "main",
  sessionKey = "agent:main:main";
const caseId = "private-deployment";
const source = {
  kind: "github_issue",
  owner: "company",
  repo: "private-repository",
  number: 8,
  profile: "CONFIDENTIAL",
  test: "open",
  id: "tracker",
  signal: "open",
  mirror: { id: "published", maxAgeSeconds: 3600, trustSeconds: 300 },
} as const satisfies ServiceSource;
let db: DatabaseSync, store: CanonicalFactsStore, nonce: number;
function open(file = ":memory:") {
  db = new DatabaseSync(file);
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  store = new CanonicalFactsStore(db);
}
function pin(value = "open") {
  store.pin({ key, value, source: "user_directive" });
}
beforeEach(() => {
  open();
  nonce = 0;
  pin();
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  if (db.isOpen) db.close();
});
type Options = {
  age?: number;
  version?: string;
  mirror?: boolean;
  live?: boolean;
  source?: ServiceSource;
  caseId?: string;
  sessionKey?: string;
  signal?: AbortSignal;
  mode?: "off" | "shadow" | "active";
  mutate?: (row: Record<string, unknown>, s: EvidenceSource, n: number) => void;
};
function run(opts: Options = {}) {
  const version = opts.version ?? "private-revision-" + ++nonce;
  const observedAt = Date.now() - (opts.age ?? 5) * 1000;
  const selected = opts.source ?? source;
  const scope = opts.caseId ?? caseId;
  let local = 0,
    live = 0;
  return acquireDecision({
    store,
    mode: opts.mode ?? "active",
    sessionKey: opts.sessionKey ?? sessionKey,
    binding: { key, agentId, sources: [selected] },
    caseId: scope,
    signal: opts.signal,
    read: async (s) => {
      const file = s.kind === "snapshot";
      const row: Record<string, unknown> = {
        key,
        agentId,
        sourceId: s.id,
        ...(file || s.kind === "google_sheets" ? { caseId: scope, batchId: "private-batch" } : {}),
        version: file ? version : "upstream",
        observedAt: file ? observedAt : Date.now(),
        observations: { open: file ? (opts.mirror ?? true) : (opts.live ?? true) },
      };
      opts.mutate?.(row, s, file ? ++local : ++live);
      return row;
    },
  });
}
function count() {
  if (!exists()) return 0;
  return db.prepare("SELECT count(*) AS n FROM decision_evidence_trust").get()?.n;
}
function exists() {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE name='decision_evidence_trust'").get();
}
async function earn(opts: Options = {}, n = 24) {
  for (let i = 0; i < n; i++) {
    const r = await run(opts);
    expect(r.routing?.previews[0].learning?.comparison).toBe("match");
  }
}
const localAnswer = {
  outcome: "flag",
  routing: { serviceReads: 0, localReads: 2, previews: [{ status: "local" }] },
};
const collected = {
  outcome: "flag",
  routing: {
    serviceReads: 2,
    localReads: 2,
    previews: [{ status: "hint", learning: { reason: "collect", comparison: "match" } }],
  },
};

describe("per-mirror learned trust", () => {
  it("learns by default and preserves an explicitly enabled source's history", async () => {
    await earn({ source: { ...source, mirror: { ...source.mirror, learnTrust: true } } });
    expect(await run()).toMatchObject(localAnswer);
    expect(count()).toBe(1);
  });
  it("starts live and waits for 24 distinct, verified publications before using a file", async () => {
    await earn({}, 23);
    expect(await run()).toMatchObject(collected);
    const answer = await run();
    expect(answer).toMatchObject(localAnswer);
    expect(answer.routing?.previews[0].learning).toEqual({ reason: "local", windowSeconds: 10 });
    expect(await run({ age: 11 })).toMatchObject(collected);
  });
  it.each([
    [5, 10],
    [12, 30],
    [75, 90],
    [91, 180],
    [254, 300],
  ])("learns the age band containing %i seconds", async (age, seconds) => {
    await earn({ age });
    expect((await run({ age })).routing?.previews[0].learning).toEqual({
      reason: "local",
      windowSeconds: seconds,
    });
    expect((await run({ age: seconds + 0.001 })).routing?.serviceReads).toBe(2);
  });
  it("never expands the explicit cap or changes zero trust, fixed or calendar behavior", async () => {
    const capped = { ...source, mirror: { ...source.mirror, trustSeconds: 7 } };
    for (let i = 0; i < 26; i++) await run({ source: capped, age: 8 });
    expect(count()).toBe(0);
    await earn({ source: capped });
    expect(
      (await run({ source: capped, age: 7 })).routing?.previews[0].learning?.windowSeconds,
    ).toBe(7);
    expect((await run({ source: capped, age: 8 })).routing?.serviceReads).toBe(2);
    const fixed = { ...source, mirror: { ...source.mirror, learnTrust: false } };
    expect(await run({ source: fixed })).toMatchObject(localAnswer);
    expect(
      (await run({ source: { ...source, mirror: { ...source.mirror, trustSeconds: 0 } } })).routing
        ?.serviceReads,
    ).toBe(2);
    pin("gap_below_30min");
    const cal: ServiceSource = {
      kind: "google_calendar",
      profile: "WORK",
      id: "time",
      signal: "gap_below_30min",
      calendarId: "agent@example.org",
      mirror: source.mirror,
    };
    const r = await run({
      source: cal,
      mutate: (row) => {
        row.observations = { freeMinutes: 10 };
      },
    });
    expect(r.routing?.previews[0]).not.toHaveProperty("learning");
    expect(count()).toBe(0);
  });
  it("ignores repeat publication versions even if the caller checks at another age", async () => {
    const version = "same";
    await earn({ version }, 1);
    for (let i = 0; i < 25; i++)
      expect(
        (await run({ version, age: i % 2 ? 8 : 20 })).routing?.previews[0].learning?.comparison,
      ).toBe("duplicate");
    expect(await run()).toMatchObject(collected);
  });
  it("audits after four trusted uses, returns the verified correction and removes every earned band", async () => {
    await earn();
    await earn({ age: 60 });
    for (let i = 0; i < 4; i++) expect(await run({ age: 60 })).toMatchObject(localAnswer);
    const correction = await run({ age: 60, version: "wrong", live: false });
    expect(correction).toMatchObject({
      outcome: "clear",
      routing: {
        previews: [{ learning: { reason: "audit", windowSeconds: 90, comparison: "mismatch" } }],
      },
      evidence: [{ sourceId: "tracker", values: { open: false } }],
    });
    expect(await run()).toMatchObject(collected);
    expect((await run({ version: "wrong" })).routing?.previews[0].learning?.reason).toBe(
      "rejected",
    );
    await earn({}, 23);
    expect(await run()).toMatchObject(localAnswer);
    expect((await run({ version: "wrong" })).routing?.serviceReads).toBe(2);
  });
  it("cannot skip a due audit through an old disagreement, outage or revoked access", async () => {
    await earn();
    for (let i = 0; i < 4; i++) await run();
    await run({ age: 60, live: false });
    for (const status of ["provider-unavailable", "access-denied", "rate-limited"] as const) {
      const r = await run({
        mutate: (_row, s) => {
          if (s.kind !== "snapshot") throw new ServiceReadError(status);
        },
      });
      expect(r).toMatchObject({
        outcome: "unknown",
        routing: { previews: [{ learning: { reason: "audit" } }] },
      });
    }
    expect((await run()).routing?.previews[0].learning?.reason).toBe("audit");
    expect(await run()).toMatchObject(localAnswer);
  });
  it("requires recovery at an unreliable young age before trusting an older band", async () => {
    await run({ live: false });
    await earn({ age: 60 });
    expect(await run({ age: 60 })).toMatchObject(collected);
    await earn();
    expect(await run({ age: 60 })).toMatchObject(localAnswer);
  });
  it("requires a day-old history to be audited and lets inactive evidence expire", async () => {
    await earn();
    vi.advanceTimersByTime(86400001);
    expect((await run()).routing?.previews[0].learning?.reason).toBe("audit");
    expect(await run()).toMatchObject(localAnswer);
    vi.advanceTimersByTime(31 * 86400000);
    expect(await run()).toMatchObject(collected);
  });
  it("recovers on a cold clock or a corrupt optional table by checking live", async () => {
    await earn();
    vi.setSystemTime(Date.now() - 1000);
    expect((await run()).routing?.previews[0].learning?.reason).toBe("unavailable");
    db.exec("UPDATE decision_evidence_trust SET state='malformed',updated=10");
    db.prepare("UPDATE decision_evidence_trust SET updated=?").run(Date.now());
    expect((await run()).routing?.serviceReads).toBe(2);
    expect(
      Number(db.prepare("DELETE FROM canonical_facts WHERE key=?").run(key).changes),
    ).toBeGreaterThan(0);
    expect(count()).toBe(0);
  });
  it("does not create learning state in fixed mode, off mode or remote sessions", async () => {
    await run({ source: { ...source, mirror: { ...source.mirror, learnTrust: false } } });
    await expect(run({ mode: "off" })).rejects.toThrow();
    await expect(run({ sessionKey: "agent:main:telegram:dm:1" })).rejects.toThrow();
    expect(exists()).toBe(false);
  });
  it("isolates accounts, resource IDs, cases, age policies and revisions", async () => {
    await earn();
    for (const opts of [
      { caseId: "next" },
      { source: { ...source, profile: "OTHER" } },
      { source: { ...source, number: 9 } },
      { source: { ...source, mirror: { ...source.mirror, trustSeconds: 20 } } },
    ]) {
      expect(await run(opts)).toMatchObject(collected);
    }
    expect(await run()).toMatchObject(localAnswer);
    pin("!open");
    expect(count()).toBe(0);
    expect((await run()).routing?.serviceReads).toBe(2);
    db.prepare("DELETE FROM canonical_facts WHERE key=?").run(key);
    expect(count()).toBe(0);
    pin();
    expect(await run()).toMatchObject(collected);
  });
  it("persists derived state on disk without plaintext inputs and erases it on retirement", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "bb-trust-"));
    try {
      const file = path.join(root, "state.db");
      db.close();
      open(file);
      pin();
      await earn();
      db.close();
      db = new DatabaseSync(file);
      store = new CanonicalFactsStore(db);
      expect(await run()).toMatchObject(localAnswer);
      const saved = JSON.stringify(db.prepare("SELECT * FROM decision_evidence_trust").all());
      expect(saved).not.toMatch(/private-|CONFIDENTIAL|tracker|company|open|published|preference/);
      expect(store.retire(key, { reason: "owner" })).toBe(true);
      expect(count()).toBe(0);
    } finally {
      if (db.isOpen) db.close();
      await rm(root, { recursive: true, force: true });
    }
  });
  it("bounds the number of stored scopes per rule", async () => {
    for (let i = 0; i < 70; i++) await run({ caseId: "case-" + i });
    expect(count()).toBe(64);
  });
  it.each([
    "mirror-edited",
    "mirror-replaced",
    "older-live",
    "wrong-batch",
    "live-edited",
    "wrong-case",
  ])("does not train on %s", async (problem) => {
    const sheet: ServiceSource = {
      kind: "google_sheets",
      id: "sheet",
      signal: "open",
      sheet: "Tasks",
      row: 5,
      spreadsheetId: "abcdefgh1234",
      profile: "WORK",
      mirror: source.mirror,
    };
    const result = await run({
      source: sheet,
      mutate: (row, s, n) => {
        if (s.kind === "snapshot") {
          if (n === 2 && problem === "mirror-edited") row.observations = { open: false };
          if (n === 2 && problem === "mirror-replaced") row.version = "other";
          if (problem === "wrong-case") row.caseId = "other";
        } else {
          if (problem === "older-live") row.observedAt = Date.now() - 1000;
          if (problem === "wrong-batch") row.batchId = "other";
          if (n === 2 && problem === "live-edited") row.version = "other";
        }
      },
    });
    if (problem === "live-edited") expect(result.outcome).toBe("unknown");
    else expect(result.outcome).toBe("flag");
    expect(count()).toBe(0);
  });
  it("checks exact numeric inputs even when the comparison still yields the same boolean", async () => {
    pin("total_drop_10pct");
    const sheet: ServiceSource = {
      kind: "google_sheets",
      id: "sheet",
      signal: "total_drop_10pct",
      sheet: "Orders",
      row: 3,
      spreadsheetId: "abcdefgh1234",
      profile: "WORK",
      mirror: source.mirror,
    };
    const r = await run({
      source: sheet,
      mutate: (row, s) => {
        row.observations = { previousTotal: 100, currentTotal: s.kind === "snapshot" ? 80 : 81 };
      },
    });
    expect(r.outcome).toBe("flag");
    expect(r.routing?.previews[0].learning?.comparison).toBe("mismatch");
  });
  it("cannot train on a cancelled operation or a superseded decision", async () => {
    const cancel = new AbortController();
    await expect(
      run({
        signal: cancel.signal,
        mutate: (_row, s, n) => {
          if (s.kind === "snapshot" && n === 2) cancel.abort();
        },
      }),
    ).rejects.toThrow();
    expect(count()).toBe(0);
    await expect(
      run({
        mutate: (_row, s, n) => {
          if (s.kind === "snapshot" && n === 2) pin("!open");
        },
      }),
    ).rejects.toThrow(/revision/);
    expect(count()).toBe(0);
  });
  it("rechecks trust after another operation revokes a window during local verification", async () => {
    await earn();
    const revision = store.get(key)!.id;
    const r = await run({
      mutate: (_row, s, n) => {
        if (s.kind === "snapshot" && n === 2) {
          const t = trustTarget(revision, agentId, caseId, source, {
            version: "bad",
            observedAt: Date.now() - 5000,
          });
          expect(store.evidenceTrust.compare(t, Date.now(), false)).toBe("mismatch");
        }
      },
    });
    expect(r).toMatchObject({ outcome: "unknown", reason: "trust-revoked" });
  });
  it("rejects provider-supplied policies and non-boolean learning settings", () => {
    for (const override of [
      { learnTrust: 1 },
      { learnTrust: "yes" },
      { learnTrust: true, windowSeconds: 50 },
    ]) {
      expect(
        DecisionEvidenceSchema.safeParse([
          { agentId, key, sources: [{ ...source, mirror: { ...source.mirror, ...override } }] },
        ]).success,
      ).toBe(false);
    }
  });
});
