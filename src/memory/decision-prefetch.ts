import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import {
  isServiceSource,
  learnsEvidenceTrust,
  type EvidenceBinding,
} from "./decision-evidence-contract.js";
import { isLocalOwnerSession } from "./session-trust.js";

const day = 86_400_000;
const limit = 24;
const times = z.array(z.number().int().safe().positive()).max(4);
export function prefetchWindow(binding: EvidenceBinding) {
  const [s] = binding.sources;
  if (
    !binding.mirrorCaseId ||
    binding.sources.length !== 1 ||
    !isServiceSource(s) ||
    !learnsEvidenceTrust(s) ||
    s.mirror?.autoPublish === false ||
    s.kind === "google_sheets"
  )
    return 0;
  return (s.mirror?.trustSeconds ?? 0) * 1000;
}
export function eligiblePrefetch(binding: EvidenceBinding) {
  return prefetchWindow(binding) >= 5000;
}

// Predict one request from actual demand. A long absence, a burst of retries
// or a single missed prediction must never start an autonomous polling loop.
export function forecast(requests: number[], windowMs: number, latencyMs: number) {
  if (requests.length !== 4 || windowMs < 5000) return;
  const gaps = requests
    .slice(1)
    .map((t, i) => t - requests[i])
    .toSorted((a, b) => a - b);
  const period = gaps[1];
  const lead = Math.min(windowMs * 0.45, 4500, Math.max(2500, Math.ceil(latencyMs * 2 + 1000)));
  if (
    gaps[0] < 12000 ||
    gaps[2] > 8 * day ||
    gaps[2] - gaps[0] > Math.min(period * 0.2, lead * 0.75)
  )
    return;
  const expected = requests[3] + period;
  return { expected, due: expected - Math.floor(lead) };
}
export type PrefetchJob = {
  id: string;
  grant_id: string;
  revision: string;
  agent: string;
  session: string;
  due: number;
  expected: number;
};
type State = PrefetchJob & {
  history: string;
  attempts: number;
  hits: number;
  published: number;
  failures: number;
  receipt: number;
  delay: number;
  blocked_until: number;
};
export type Prepared = { publishedAt?: number; skipped?: boolean };
export type Demand = { start: number; observedAt: number; verifiedLocal: boolean; live: boolean };

export function pendingPrefetch(db: DatabaseSync) {
  if (
    !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='decision_prefetch'").get()
  )
    return [];
  return db
    .prepare(
      "SELECT id,grant_id,revision,agent,session,due,expected FROM decision_prefetch WHERE due>0 AND expected>? ORDER BY due LIMIT 64",
    )
    .all(Date.now()) as unknown as PrefetchJob[];
}

export class DecisionPrefetch {
  constructor(private db: DatabaseSync) {}
  rebind(db: DatabaseSync) {
    this.db = db;
  }
  ensure() {
    this.db.exec(`CREATE TABLE IF NOT EXISTS decision_prefetch(
      id TEXT PRIMARY KEY, grant_id TEXT NOT NULL,revision TEXT NOT NULL,agent TEXT NOT NULL,session TEXT NOT NULL,
      history TEXT NOT NULL DEFAULT '[]',due INTEGER NOT NULL DEFAULT 0,expected INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,published INTEGER NOT NULL DEFAULT 0,hits INTEGER NOT NULL DEFAULT 0,
      failures INTEGER NOT NULL DEFAULT 0,receipt INTEGER NOT NULL DEFAULT 0,delay INTEGER NOT NULL DEFAULT 0,blocked_until INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS decision_prefetch_budget(stamp INTEGER NOT NULL);
      CREATE TRIGGER IF NOT EXISTS forget_prefetch AFTER DELETE ON decision_workflows
        BEGIN DELETE FROM decision_prefetch WHERE id=OLD.id; END;`);
  }
  enable(id: string, revision: string, agent: string, session: string) {
    if (!isLocalOwnerSession(session) || session.split(":")[1] !== agent) return false;
    this.db
      .prepare(`INSERT OR IGNORE INTO decision_prefetch(id,grant_id,revision,agent,session)
      SELECT id,?,?,?,? FROM decision_workflows WHERE id=? AND phase='active' AND revision=?`)
      .run(randomUUID(), revision, agent, session, id, revision);
    return !!this.state(id);
  }
  disable(id: string) {
    this.db.prepare("DELETE FROM decision_prefetch WHERE id=?").run(id);
  }
  state(id: string) {
    return this.db.prepare("SELECT * FROM decision_prefetch WHERE id=?").get(id) as
      | State
      | undefined;
  }
  beginDemand(id: string, start: number) {
    const state = this.state(id);
    if (!state) return;
    const previous = times.parse(JSON.parse(state.history)).at(-1);
    if (previous !== undefined && start - previous < 2000) return;
    // An early real request supersedes the pending timer even if its own
    // service read fails or the gateway restarts mid-request.
    if (state.expected)
      this.db
        .prepare("UPDATE decision_prefetch SET expected=0,due=0 WHERE id=? AND grant_id=?")
        .run(id, state.grant_id);
    return state;
  }
  status(id: string, enabled = true) {
    const r = this.state(id);
    if (r && !enabled) return " · prefetch suspended";
    return !r
      ? ""
      : " · prefetch on · " +
          r.hits +
          (r.hits === 1 ? " hit / " : " hits / ") +
          r.attempts +
          (r.attempts === 1 ? " attempt" : " attempts") +
          (r.due && r.expected > Date.now()
            ? " · next " + new Date(r.due).toISOString()
            : " · waiting for a pattern");
  }
  // Match the exact receipt, once. A local hit on an ordinary operator file,
  // a live audit or a later re-publication is not a prefetch hit.
  observe(id: string, grant: string, binding: EvidenceBinding, d: Demand): PrefetchJob | undefined {
    const r = this.state(id),
      now = Date.now();
    if (
      !r ||
      r.grant_id !== grant ||
      !eligiblePrefetch(binding) ||
      r.agent !== binding.agentId ||
      d.start > now
    )
      return;
    const history = times.parse(JSON.parse(r.history));
    const last = history.at(-1);
    if (last !== undefined && d.start - last < 2000) return;
    history.push(d.start);
    if (history.length > 4) history.shift();
    const delay = d.live ? Math.min(4000, Math.ceil((r.delay + now - d.start) / 2)) : r.delay;
    const hit = d.verifiedLocal && d.observedAt === r.receipt && r.receipt > 0;
    const next = forecast(history, prefetchWindow(binding), delay);
    const due = next && next.due > now && next.due >= r.blocked_until ? next.due : 0;
    const expected = due ? next!.expected : 0;
    this.db
      .prepare(
        `UPDATE decision_prefetch SET history=?,due=?,expected=?,hits=hits+?,receipt=0,delay=? WHERE id=? AND grant_id=?`,
      )
      .run(JSON.stringify(history), due, expected, Number(hit), delay, id, grant);
    if (due)
      return {
        id,
        grant_id: grant,
        agent: r.agent,
        session: r.session,
        revision: r.revision,
        due,
        expected,
      };
  }
  valid(job: PrefetchJob, claimed: boolean) {
    const r = this.state(job.id);
    return (
      !!r &&
      r.grant_id === job.grant_id &&
      r.revision === job.revision &&
      r.agent === job.agent &&
      r.session === job.session &&
      r.due === (claimed ? 0 : job.due) &&
      r.expected === job.expected &&
      Date.now() >= job.due &&
      Date.now() < job.expected
    );
  }
  claim(job: PrefetchJob) {
    const now = Date.now();
    if (!this.valid(job, false)) return false;
    this.db.exec("SAVEPOINT reserve_prefetch");
    try {
      this.db.prepare("DELETE FROM decision_prefetch_budget WHERE stamp<=?").run(now - day);
      const reserved = this.db
        .prepare(`UPDATE decision_prefetch SET due=0,attempts=attempts+1 WHERE id=? AND grant_id=? AND due=? AND expected=? AND blocked_until<=?
        AND (SELECT COUNT(*) FROM decision_prefetch_budget)<? AND NOT EXISTS(SELECT 1 FROM decision_prefetch_budget WHERE stamp>?)`)
        .run(job.id, job.grant_id, job.due, job.expected, now, limit, now - 2000);
      if (reserved.changes)
        this.db.prepare("INSERT INTO decision_prefetch_budget VALUES(?)").run(now);
      this.db.exec("RELEASE reserve_prefetch");
      return !!reserved.changes;
    } catch (error) {
      this.db.exec("ROLLBACK TO reserve_prefetch; RELEASE reserve_prefetch");
      throw error;
    }
  }
  finish(job: PrefetchJob, result: Prepared) {
    const success = !!result.publishedAt;
    const failed = !success && !result.skipped;
    this.db
      .prepare(`UPDATE decision_prefetch SET published=published+?,failures=failures+?,receipt=?,blocked_until=?
      WHERE id=? AND grant_id=? AND expected=? AND due=0`)
      .run(
        Number(success),
        Number(failed),
        result.publishedAt ?? 0,
        failed ? Date.now() + 900000 : 0,
        job.id,
        job.grant_id,
        job.expected,
      );
  }
}
