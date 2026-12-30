import { DatabaseSync } from "node:sqlite";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { EvidenceBinding, ServiceSource } from "./decision-evidence-contract.js";
import {
  eligiblePrefetch,
  forecast,
  DecisionPrefetch,
  pendingPrefetch,
} from "./decision-prefetch.js";

const source = {
  id: "pr",
  signal: "merged",
  kind: "github_pull",
  owner: "org",
  repo: "demo",
  number: 1,
  test: "merged",
  mirror: { id: "mirror", trustSeconds: 10, maxAgeSeconds: 30 },
} as const satisfies ServiceSource;
const binding = {
  agentId: "main",
  key: "preference.decision.test",
  mirrorCaseId: "fixed",
  sources: [source],
} satisfies EvidenceBinding;
let db: DatabaseSync, store: DecisionPrefetch;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE decision_workflows(id TEXT,phase TEXT,revision TEXT); INSERT INTO decision_workflows VALUES('one','active','rev')",
  );
  store = new DecisionPrefetch(db);
  store.ensure();
});
afterEach(() => {
  vi.useRealTimers();
  db.close();
});
it("predicts one next request, including weekly visits, only within a narrow cadence", () => {
  expect(forecast([1, 15001, 30051, 45001], 10000, 1100)).toEqual({ due: 56801, expected: 60001 });
  const week = 7 * 86400000;
  expect(forecast([0, week, week * 2, week * 3], 10000, 1300)?.expected).toBe(4 * week);
  for (const a of [
    [0, 15000, 30000],
    [0, 12000, 38000, 50000],
    [0, 1000, 2000, 3000],
    [0, 12000, 11000, 22000],
    [0, 1e9, 2e9, 3e9],
  ])
    expect(forecast(a, 10000, 800)).toBeUndefined();
});
it("declines unbounded, hint-only, unsupported and live-only cases", () => {
  expect(eligiblePrefetch(binding)).toBe(true);
  for (const opt of [
    { trustSeconds: 0 },
    { trustSeconds: 4 },
    { learnTrust: false },
    { autoPublish: false },
  ]) {
    expect(
      eligiblePrefetch({
        ...binding,
        sources: [{ ...source, mirror: { ...source.mirror, ...opt } }],
      }),
    ).toBe(false);
  }
  expect(eligiblePrefetch({ ...binding, mirrorCaseId: undefined })).toBe(false);
  expect(eligiblePrefetch({ ...binding, sources: [source, source] })).toBe(false);
  expect(
    eligiblePrefetch({
      ...binding,
      sources: [
        { ...source, kind: "google_calendar", profile: "GOOGLE", calendarId: "test@example.org" },
      ],
    }),
  ).toBe(false);
});
function enable() {
  expect(store.enable("one", "rev", "main", "agent:main:chat-owner")).toBe(true);
  return store.state("one")!.grant_id;
}
function simulate(grant: string, steps: number) {
  const anchor = Date.now();
  let spent = 0,
    late = 0;
  for (let i = 0; i < steps; i++) {
    const start = anchor + i * 20000;
    vi.setSystemTime(start);
    const job = store.observe("one", grant, binding, {
      start,
      observedAt: start,
      verifiedLocal: false,
      live: true,
    });
    if (job) {
      vi.setSystemTime(job.due);
      if (store.claim(job)) {
        spent++;
        expect(store.claim(job)).toBe(false);
        store.finish(job, { publishedAt: job.due });
      } else late++;
    }
  }
  return { spent, late };
}
it("enforces a rolling daily allowance even across disable and re-enable", () => {
  const grant = enable();
  expect(simulate(grant, 30)).toEqual({ spent: 24, late: 3 });
  store.disable("one");
  const replacement = enable();
  expect(replacement).not.toBe(grant);
  expect(simulate(replacement, 5).spent).toBe(0);
  vi.setSystemTime(Date.now() + 86400001);
  expect(simulate(replacement, 4).spent).toBe(1);
});
it("restores only outstanding work and rejects obsolete grants after reapproval", () => {
  const grant = enable();
  expect(simulate(grant, 3).spent).toBe(0);
  vi.setSystemTime(Date.now() + 20000);
  const start = Date.now();
  const job = store.observe("one", grant, binding, {
    start,
    observedAt: start,
    verifiedLocal: false,
    live: true,
  })!;
  expect(pendingPrefetch(db)).toEqual([job]);
  store.disable("one");
  enable();
  vi.setSystemTime(job.due);
  expect(store.claim(job)).toBe(false);
  expect(pendingPrefetch(db)).toEqual([]);
});
it("does not grant access to inactive rules or remote sessions", () => {
  expect(store.enable("one", "rev", "main", "agent:main:telegram:dm:1")).toBe(false);
  expect(store.enable("one", "bad", "main", "agent:main:main")).toBe(false);
  expect(store.enable("one", "rev", "main", "agent:other:main")).toBe(false);
  db.exec("UPDATE decision_workflows SET phase='offered'");
  expect(store.enable("one", "rev", "main", "agent:main:main")).toBe(false);
});
