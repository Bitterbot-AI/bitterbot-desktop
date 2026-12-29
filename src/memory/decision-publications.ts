import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Observation } from "./counterfactual-learning.js";
import type { TrustTarget } from "./decision-evidence-trust.js";

// Store only the verified projection. Never write to an operator's publication
// directory or promote a model's tool arguments, a local hit or a single read.
const record = z
  .object({
    observedAt: z.number().int().safe().nonnegative(),
    observations: z.record(
      z.string(),
      z.union([z.boolean(), z.number().int().safe().nonnegative()]),
    ),
    batchId: z.string().optional(),
    version: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();
export type PublicationKey = Pick<TrustTarget, "scope" | "revision" | "cap">;
export function verifiedKey(target: PublicationKey): PublicationKey {
  return { revision: target.revision, cap: target.cap, scope: "verified:" + target.scope };
}
function checksum(k: PublicationKey, body: string) {
  return createHash("sha256")
    .update(JSON.stringify([k.revision, k.scope, body]))
    .digest("hex");
}
export class DecisionPublications {
  constructor(private db: DatabaseSync) {}
  rebind(db: DatabaseSync) {
    this.db = db;
  }
  private ensure() {
    this.db.exec(`CREATE TABLE IF NOT EXISTS decision_publications(
      fact_id TEXT NOT NULL,scope TEXT NOT NULL,observed INTEGER NOT NULL,expires INTEGER NOT NULL,
      body TEXT NOT NULL,checksum TEXT NOT NULL,PRIMARY KEY(fact_id,scope));
      CREATE INDEX IF NOT EXISTS decision_expiration ON decision_publications(expires);`);
    this.db.prepare(
      "SELECT fact_id,scope,observed,expires,body,checksum FROM decision_publications LIMIT 0",
    );
    this.db
      .exec(`CREATE TRIGGER IF NOT EXISTS decision_publication_remove AFTER DELETE ON canonical_facts
       BEGIN DELETE FROM decision_publications WHERE fact_id=OLD.id; END;
       CREATE TRIGGER IF NOT EXISTS decision_publication_change AFTER UPDATE OF key,value,source,status,valid_until,scope ON canonical_facts
       BEGIN DELETE FROM decision_publications WHERE fact_id=OLD.id; END;`);
  }
  get(k: PublicationKey) {
    try {
      this.ensure();
      const now = Date.now();
      this.db.prepare("DELETE FROM decision_publications WHERE expires<?").run(now);
      const row = this.db
        .prepare(
          "SELECT observed,body,checksum FROM decision_publications WHERE fact_id=? AND scope=?",
        )
        .get(k.revision, k.scope);
      if (
        !row ||
        typeof row.body !== "string" ||
        row.body.length > 2048 ||
        checksum(k, row.body) !== row.checksum
      )
        return;
      const data = record.parse(JSON.parse(row.body));
      if (
        data.observedAt === row.observed &&
        data.observedAt <= now &&
        now - data.observedAt <= k.cap * 1000
      )
        return data;
    } catch {
      /* Optional cache. Always fall back to the service. */
    }
    return undefined;
  }
  publish(
    k: PublicationKey,
    row: { observedAt: number; observations: Observation; batchId?: string; version: string },
  ) {
    try {
      const now = Date.now();
      if (!k.cap || row.observedAt > now || now - row.observedAt > k.cap * 1000) return false;
      // Each publication represents a new verified acquisition, even if the
      // provider revision is unchanged. Never re-date an earlier response.
      const version = checksum(k, JSON.stringify([row.version, row.observedAt]));
      const body = JSON.stringify(
        record.parse({
          version,
          observedAt: row.observedAt,
          observations: row.observations,
          batchId: row.batchId,
        }),
      );
      if (body.length > 2048) return false;
      this.ensure();
      const saved = this.db
        .prepare(`INSERT INTO decision_publications(fact_id,scope,observed,expires,body,checksum)
        SELECT id,?,?,?,?,? FROM canonical_facts WHERE id=? AND status='active' AND scope='global' AND valid_until IS NULL
          AND source IN ('owner','user_directive','agent_pin')
        ON CONFLICT(fact_id,scope) DO UPDATE SET observed=excluded.observed,expires=excluded.expires,body=excluded.body,checksum=excluded.checksum
        WHERE excluded.observed>decision_publications.observed`)
        .run(
          k.scope,
          row.observedAt,
          row.observedAt + k.cap * 1000,
          body,
          checksum(k, body),
          k.revision,
        );
      this.db
        .prepare(`DELETE FROM decision_publications WHERE rowid IN (SELECT rowid FROM decision_publications
        ORDER BY observed DESC,rowid DESC LIMIT -1 OFFSET 256)`)
        .run();
      return Number(saved.changes) === 1;
    } catch {
      return false;
    }
  }
}
