import type { DatabaseSync } from "node:sqlite";
import {
  type CounterfactualMode,
  type Observation,
  evaluateDecision,
  previousDecision,
  rehearseDecision,
  validDecisionKey,
} from "./counterfactual-learning.js";

const version = 1;

function ensureSchema(db: DatabaseSync) {
  // No copy of the key, rule, prompts, real observations or generated worlds.
  // These strategies are still private. Revoke them in the same transaction
  // as any ledger edit, including expiry/eviction and deletion outside the tool.
  db.exec(`CREATE TABLE IF NOT EXISTS dream_decision_checks (
    fact_id TEXT PRIMARY KEY, version INTEGER NOT NULL, policy TEXT NOT NULL,
    digest TEXT NOT NULL, flips INTEGER NOT NULL, stable INTEGER NOT NULL,
    missing INTEGER NOT NULL
  );`);
  // Validate before installing triggers. An incompatible optional table
  // must never prevent forgetting or superseding a canonical fact.
  db.prepare(
    "SELECT fact_id,version,policy,digest,flips,stable,missing FROM dream_decision_checks LIMIT 0",
  );
  db.exec(`CREATE INDEX IF NOT EXISTS canonical_fact_prior ON canonical_facts(superseded_by)
    WHERE superseded_by IS NOT NULL;
  CREATE TRIGGER IF NOT EXISTS dream_decision_forget AFTER DELETE ON canonical_facts
    BEGIN DELETE FROM dream_decision_checks WHERE fact_id = OLD.id; END;
  CREATE TRIGGER IF NOT EXISTS dream_decision_invalidate
    AFTER UPDATE OF key,value,source,status,valid_until,scope ON canonical_facts
    WHEN NEW.status <> 'active' OR NEW.valid_until IS NOT NULL OR NEW.key <> OLD.key
      OR NEW.value <> OLD.value OR NEW.source <> OLD.source OR NEW.scope <> OLD.scope
    BEGIN DELETE FROM dream_decision_checks WHERE fact_id = OLD.id; END;`);
}

const eligible = `f.status='active' AND f.valid_until IS NULL
  AND f.scope='global' AND f.source IN ('owner','user_directive','agent_pin') AND f.key GLOB 'preference.decision.*'`;

export function replayDecisions(db: DatabaseSync) {
  ensureSchema(db);
  const pending = db
    .prepare(`SELECT f.id,f.key,f.value FROM canonical_facts f
    LEFT JOIN dream_decision_checks d ON d.fact_id=f.id AND d.version=?
    WHERE ${eligible} AND d.fact_id IS NULL ORDER BY f.rowid LIMIT 4`)
    .all(version);
  let compiled = 0;
  let rejected = 0;
  for (const row of pending) {
    const { id, key, value } = row;
    if (typeof id !== "string" || typeof key !== "string" || typeof value !== "string") continue;
    // Legacy free text and constant rules must not starve later jobs. A
    // rejection marker has no usable policy and expires with the revision.
    let lesson;
    try {
      if (validDecisionKey(key)) lesson = rehearseDecision(value);
    } catch {
      // Never log a private rule.
    }
    const written = db
      .prepare(`INSERT OR REPLACE INTO dream_decision_checks
      (fact_id,version,policy,digest,flips,stable,missing)
      SELECT f.id,?,?,?,?,?,? FROM canonical_facts f WHERE ${eligible}
      AND f.id=? AND f.key=? AND f.value=?`)
      .run(
        version,
        lesson?.policy ?? "",
        lesson?.digest ?? "",
        lesson?.flips ?? 0,
        lesson?.stable ?? 0,
        lesson?.missing ?? 0,
        id,
        key,
        value,
      );
    if (written.changes) {
      if (lesson) compiled++;
      else rejected++;
    }
  }
  return { compiled, rejected };
}

/** No effect capability. Inputs are ephemeral and bound to an exact ledger
 * revision. A changed rule can never receive an old in-flight observation. */
export function checkDecision(
  db: DatabaseSync,
  mode: CounterfactualMode,
  key: string,
  facts: Observation,
  revision?: string,
) {
  if (mode !== "active" && mode !== "shadow") throw new Error("Decision checks disabled");
  if (!validDecisionKey(key)) throw new Error("Expected preference.decision.<scope>");
  if (!facts || typeof facts !== "object" || Array.isArray(facts))
    throw new Error("Invalid observations");
  // Single consistent snapshot, even if another connection retires the
  // rule during a check. An absent or incompatible cache is optional.
  const read = (available: boolean) =>
    db
      .prepare(`SELECT f.id,f.value,p.value AS prior,
      ${available ? "d.policy,d.digest" : "NULL AS policy,NULL AS digest"}
      FROM canonical_facts f
      LEFT JOIN canonical_facts p ON p.key=f.key AND p.superseded_by=f.id AND p.status='superseded'
        AND p.scope='global' AND p.source IN ('owner','user_directive','agent_pin')
      ${available ? "LEFT JOIN dream_decision_checks d ON d.fact_id=f.id AND d.version=?" : ""}
      WHERE ${eligible} AND f.key=?`)
      .get(...(available ? [version, key] : [key]));
  let current;
  try {
    current = read(mode === "active");
  } catch (error) {
    if (mode !== "active") throw error;
    current = read(false);
  }
  if (!current || typeof current.id !== "string" || typeof current.value !== "string")
    throw new Error("No active explicit decision for this scope");
  if ((revision !== undefined || Object.keys(facts).length) && revision !== current.id)
    throw new Error(
      "Missing or stale revision. Read the current decision before checking evidence.",
    );
  const lesson =
    typeof current.policy === "string" && typeof current.digest === "string"
      ? { policy: current.policy, digest: current.digest }
      : undefined;
  const decision = evaluateDecision(current.value, facts, lesson);
  let correction;
  if (typeof current.prior === "string" && decision.outcome !== "unknown") {
    try {
      const before = previousDecision(current.prior, facts);
      if (before !== "unknown") correction = { before, changed: before !== decision.outcome };
    } catch {
      // An older free-text pin cannot support a counterfactual claim.
    }
  }
  return {
    key,
    revision: current.id,
    rule: current.value,
    ...decision,
    ...(correction ? { correction } : {}),
    advisoryOnly: true,
  };
}
