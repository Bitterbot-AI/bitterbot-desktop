import type { DatabaseSync } from "node:sqlite";

export type PolicyRow = {
  governance_json: string | null;
  lifecycle: string | null;
  lifecycle_state: string | null;
  created_at: number | null;
};

export const POLICY_COLUMNS = "governance_json, lifecycle, lifecycle_state, created_at";

// Enforce expiry at read time even between consolidation cycles. Never let a
// caller's ranking date extend a TTL or resurrect a retired chunk.
export function activePolicy(row: PolicyRow, now = Date.now()): Record<string, unknown> | null {
  if (row.lifecycle === "expired" || row.lifecycle_state === "forgotten") return null;
  try {
    const value: unknown = JSON.parse(row.governance_json ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const policy = value as Record<string, unknown>;
    if (policy.lifespanPolicy === "ttl") {
      const ttl = policy.ttlMs;
      const created = row.created_at;
      if (
        typeof ttl !== "number" ||
        !Number.isFinite(ttl) ||
        ttl <= 0 ||
        created === null ||
        !Number.isFinite(created) ||
        created < 0 ||
        created > now ||
        now - created >= ttl
      )
        return null;
    } else if (
      policy.lifespanPolicy !== undefined &&
      policy.lifespanPolicy !== "decay" &&
      policy.lifespanPolicy !== "permanent"
    )
      return null;
    return policy;
  } catch {
    return null;
  }
}

// Resolve candidate IDs against the live chunks table. FTS and vector caches
// can outlive the underlying row. Do this before ranking and recording hits.
export function activeCandidates<T extends { id: string }>(db: DatabaseSync, candidates: T[]): T[] {
  if (!candidates.length) return candidates;
  const ids = [...new Set(candidates.map((c) => c.id))];
  const rows = db
    .prepare(
      `SELECT id, ${POLICY_COLUMNS} FROM chunks WHERE id IN (${ids.map(() => "?").join(",")})`,
    )
    .all(...ids) as (PolicyRow & { id: string })[];
  const now = Date.now();
  const live = new Set(rows.filter((row) => activePolicy(row, now)).map((row) => row.id));
  return candidates.filter((item) => live.has(item.id));
}
