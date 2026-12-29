import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { ServiceSource } from "./decision-evidence-contract.js";

// These are age classes, not a guarantee of freshness between observations.
// Long-lived publishers need not be sampled at every younger age.
const ages = [10, 30, 90, 180, 300];
const required = 24;
const auditEvery = 5;
const day = 86_400_000;
const lifetime = 30 * day;
function digest(value: unknown) {
  // A reordered config represents the same resource, including in a
  // concurrent audit started by another caller.
  const canonical = JSON.stringify(value, (_k, v: unknown) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return v;
    return Object.fromEntries(
      Object.entries(v).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
  });
  return createHash("sha256").update(canonical).digest("hex");
}
const time = z.number().int().min(0).safe();
const hashes = z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(64);
const schema = z
  .object({
    bands: z
      .array(
        z
          .object({
            matches: z.number().int().min(0).max(required),
            blocked: z.boolean(),
            checked: time,
          })
          .strict(),
      )
      .length(ages.length),
    recent: hashes,
    rejected: hashes,
    uses: z
      .number()
      .int()
      .min(0)
      .max(auditEvery - 1),
  })
  .strict();
type State = z.infer<typeof schema>;
const emptyBand = () => ({ matches: 0, blocked: false, checked: 0 });
const initial = (): State => ({ bands: ages.map(emptyBand), recent: [], rejected: [], uses: 0 });

export type TrustTarget = {
  revision: string;
  scope: string;
  publication: string;
  observedAt: number;
  cap: number;
};
export function trustTarget(
  revision: string,
  agentId: string,
  caseId: string | undefined,
  source: ServiceSource,
  publication: { observedAt: number; version: string },
): TrustTarget {
  return {
    revision,
    // Explicit true and the default share the same history.
    scope: digest([
      1,
      agentId,
      caseId,
      { ...source, mirror: { ...source.mirror, learnTrust: true } },
    ]),
    publication: digest(publication.version),
    observedAt: publication.observedAt,
    cap: source.mirror?.trustSeconds ?? 0,
  };
}
export type TrustChoice = {
  windowSeconds: number;
  reason: "local" | "collect" | "audit" | "rejected" | "unavailable";
};
export type TrustComparison = "match" | "mismatch" | "duplicate" | "skipped";

function windowFor(state: State, cap: number) {
  let seconds = 0,
    checked = 0;
  for (const [i, b] of state.bands.entries()) {
    if (b.blocked) break;
    if (b.matches === required) {
      seconds = Math.min(cap, ages[i]);
      checked = b.checked;
    }
    if (ages[i] >= cap) break;
  }
  return { seconds, checked };
}

// All learning belongs to a single active rule revision and one exact
// binding/case. No provider values, URLs, account names or raw version IDs.
export class EvidenceTrustStore {
  private ready = false;
  constructor(private db: DatabaseSync) {}
  rebind(db: DatabaseSync) {
    this.db = db;
    this.ready = false;
  }
  private ensure() {
    if (this.ready) return;
    this.db.exec(`CREATE TABLE IF NOT EXISTS decision_evidence_trust(
      fact_id TEXT NOT NULL, scope TEXT NOT NULL, updated INTEGER NOT NULL, state TEXT NOT NULL,
      PRIMARY KEY(fact_id,scope))`);
    this.db.prepare("SELECT fact_id,scope,updated,state FROM decision_evidence_trust LIMIT 0");
    this.db.exec(`CREATE TRIGGER IF NOT EXISTS evidence_trust_forget AFTER DELETE ON canonical_facts
      BEGIN DELETE FROM decision_evidence_trust WHERE fact_id=OLD.id; END;
      CREATE TRIGGER IF NOT EXISTS evidence_trust_revoke
      AFTER UPDATE OF key,value,source,status,valid_until,scope ON canonical_facts
      WHEN NEW.status <> 'active' OR NEW.valid_until IS NOT NULL OR NEW.key <> OLD.key
        OR NEW.value <> OLD.value OR NEW.source <> OLD.source OR NEW.scope <> OLD.scope
      BEGIN DELETE FROM decision_evidence_trust WHERE fact_id=OLD.id; END;`);
    this.ready = true;
  }

  private read(t: TrustTarget, now: number) {
    const row = this.db
      .prepare(`SELECT d.updated,d.state FROM canonical_facts f
      LEFT JOIN decision_evidence_trust d ON d.fact_id=f.id AND d.scope=?
      WHERE f.id=? AND f.status='active' AND f.valid_until IS NULL
        AND f.scope='global' AND f.source IN ('owner','user_directive','agent_pin')`)
      .get(t.scope, t.revision);
    if (!row) throw new Error("Inactive decision");
    if (row.state === null) return initial();
    if (
      typeof row.state !== "string" ||
      row.state.length > 16000 ||
      typeof row.updated !== "number" ||
      row.updated > now
    )
      throw new Error("Invalid trust history");
    if (now - row.updated > lifetime) return initial();
    const history = schema.parse(JSON.parse(row.state));
    for (const [i, b] of history.bands.entries()) {
      if (b.checked > row.updated || (b.matches && !b.checked))
        throw new Error("Invalid trust clock");
      if (now - b.checked > lifetime) history.bands[i] = emptyBand();
    }
    return history;
  }
  // Reserve audit slots atomically. Failed or skipped audits stay due until
  // a verified live comparison. A busy/incompatible DB cannot grant trust.
  private transact<T>(
    t: TrustTarget,
    f: (s: State, now: number) => { value: T; write: boolean },
  ): T {
    this.ensure();
    this.db.exec("SAVEPOINT evidence_trust_change");
    try {
      const now = Date.now();
      const s = this.read(t, now);
      const { value, write } = f(s, now);
      if (write) {
        this.db
          .prepare(`INSERT INTO decision_evidence_trust(fact_id,scope,updated,state)
          VALUES(?,?,?,?) ON CONFLICT(fact_id,scope) DO UPDATE SET updated=excluded.updated,state=excluded.state`)
          .run(t.revision, t.scope, now, JSON.stringify(s));
        this.db
          .prepare(`DELETE FROM decision_evidence_trust WHERE fact_id=? AND rowid IN
          (SELECT rowid FROM decision_evidence_trust WHERE fact_id=? ORDER BY updated DESC,rowid DESC LIMIT -1 OFFSET 64)`)
          .run(t.revision, t.revision);
      }
      this.db.exec("RELEASE evidence_trust_change");
      return value;
    } catch (err) {
      if (this.db.isTransaction)
        this.db.exec("ROLLBACK TO evidence_trust_change; RELEASE evidence_trust_change");
      throw err;
    }
  }

  choose(t: TrustTarget): TrustChoice {
    try {
      return this.transact<TrustChoice>(t, (s, now) => {
        const { seconds, checked } = windowFor(s, t.cap);
        const age = now - t.observedAt;
        const reason = s.rejected.includes(t.publication)
          ? "rejected"
          : !seconds || age < 0 || age > seconds * 1000
            ? "collect"
            : s.uses >= auditEvery - 1 || now - checked >= day
              ? "audit"
              : "local";
        if (reason === "local") s.uses++;
        return { value: { windowSeconds: seconds, reason }, write: reason === "local" };
      });
    } catch {
      return { windowSeconds: 0, reason: "unavailable" };
    }
  }

  // A simultaneous verified disagreement can revoke a local answer even
  // when its file did not change during the re-read.
  stillTrusted(t: TrustTarget) {
    try {
      const now = Date.now();
      const s = this.read(t, now);
      const { seconds, checked } = windowFor(s, t.cap);
      return (
        seconds > 0 &&
        now - checked < day &&
        !s.rejected.includes(t.publication) &&
        now >= t.observedAt &&
        now - t.observedAt <= seconds * 1000
      );
    } catch {
      return false;
    }
  }

  compare(t: TrustTarget, observedAt: number, matched: boolean): TrustComparison {
    try {
      return this.transact<TrustComparison>(t, (s, now) => {
        const elapsed = observedAt - t.observedAt;
        if (observedAt > now || elapsed < 0 || elapsed > t.cap * 1000 || !t.cap)
          return { value: "skipped", write: false };
        const index = ages.findIndex((a) => elapsed <= a * 1000);
        if (index < 0) return { value: "skipped", write: false };
        const duplicate = s.recent.includes(t.publication) || s.rejected.includes(t.publication);
        if (!duplicate) s.recent = [t.publication, ...s.recent].slice(0, 64);
        const prior = windowFor(s, t.cap).seconds;
        if (!matched) {
          // A failure INSIDE a trusted window is evidence of a regime
          // change. Drop all previously earned support, including younger
          // bands. A miss outside it must not reset the audit counter.
          if (prior > 0 && elapsed <= prior * 1000) {
            for (const band of s.bands) band.matches = 0;
            s.uses = 0;
          }
          s.rejected = [t.publication, ...s.rejected.filter((v) => v !== t.publication)].slice(
            0,
            64,
          );
          for (let i = index; i < s.bands.length; i++) {
            const band = s.bands[i];
            band.matches = 0;
            band.blocked = i === index || band.blocked;
            band.checked = now;
          }
          return { value: "mismatch", write: true };
        }
        const b = s.bands[index];
        if (!duplicate) {
          b.matches = Math.min(required, b.matches + 1);
          if (b.matches === required) b.blocked = false;
          b.checked = now;
        }
        // An audit of a different age class must not indefinitely postpone
        // audits in the previously trusted region.
        if (elapsed <= windowFor(s, t.cap).seconds * 1000 && !s.rejected.includes(t.publication))
          s.uses = 0;
        return { value: duplicate ? "duplicate" : "match", write: true };
      });
    } catch {
      return "skipped";
    }
  }
}
