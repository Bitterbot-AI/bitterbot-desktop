import type { DatabaseSync } from "node:sqlite";
import type { CircleEnvelope } from "./envelope.js";
import type { CircleHistoryStatus, HistoryReason, HistoryState } from "./history-types.js";
export type { CircleHistoryStatus, HistoryReason, HistoryState } from "./history-types.js";

// Progress is the verified local chain, never an untrusted peer's cursor. This
// survives restarts and tied timestamps without skipping or replaying old pages.
export const HISTORY_PAGE_SIZE = 32;
export const HISTORY_PAGE_BYTES = 128_000;
export const HISTORY_RETRY_MS = 30_000;
const MAX_HEADS = 512;
export type HistoryHeads = Record<string, { seq: number; hash: string }>;
export type HistoryJob = { circleId: string; peerPubkey: string; lease: number; attempts: number };
export type HistoryPage = {
  syncVersion: 1;
  events: Array<{ envelope: CircleEnvelope }>;
  hasMore: boolean;
};

export function parseHistoryHeads(value: unknown): HistoryHeads | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_HEADS) return null;
  for (const [key, head] of entries) {
    if (!key.startsWith("ed25519:") || key.length > 128 || !head || typeof head !== "object")
      return null;
    const h = head as Record<string, unknown>;
    if (
      !Number.isSafeInteger(h.seq) ||
      (h.seq as number) < 0 ||
      typeof h.hash !== "string" ||
      !/^[a-f0-9]{64}$/.test(h.hash)
    )
      return null;
  }
  return Object.fromEntries(entries) as HistoryHeads;
}

export function historyHeads(db: DatabaseSync, circleId: string): HistoryHeads {
  const rows = db
    .prepare(`SELECT author_pubkey, seq, event_hash FROM circle_events e
    WHERE circle_id = ? AND seq = (SELECT MAX(seq) FROM circle_events h
      WHERE h.circle_id = e.circle_id AND h.author_pubkey = e.author_pubkey)`)
    .all(circleId) as Array<{ author_pubkey: string; seq: number; event_hash: string }>;
  if (rows.length > MAX_HEADS) throw new Error("too many historical authors");
  return Object.fromEntries(rows.map((r) => [r.author_pubkey, { seq: r.seq, hash: r.event_hash }]));
}

/** Called only AFTER the remote requester passes ledger.read authorization. */
export function readHistoryPage(
  db: DatabaseSync,
  circleId: string,
  heads: HistoryHeads,
): HistoryPage {
  const rows = db
    .prepare(`SELECT e.envelope_json FROM circle_events e
    LEFT JOIN json_each(?) known ON known.key = e.author_pubkey
    WHERE e.circle_id = ? AND (known.key IS NULL
      OR e.seq > json_extract(known.value, '$.seq')
      OR (e.seq = json_extract(known.value, '$.seq') AND e.event_hash != json_extract(known.value, '$.hash')))
    ORDER BY e.author_pubkey ASC, e.seq ASC LIMIT ?`)
    .all(JSON.stringify(heads), circleId, HISTORY_PAGE_SIZE + 1) as Array<{
    envelope_json: string;
  }>;
  const events: HistoryPage["events"] = [];
  let bytes = 0;
  for (const row of rows.slice(0, HISTORY_PAGE_SIZE)) {
    const size = Buffer.byteLength(row.envelope_json, "utf8") + 32;
    if (bytes + size > HISTORY_PAGE_BYTES) break;
    bytes += size;
    events.push({ envelope: JSON.parse(row.envelope_json) as CircleEnvelope });
  }
  return { syncVersion: 1, events, hasMore: rows.length > events.length };
}

export function ensureHistory(
  db: DatabaseSync,
  circleId: string,
  peerPubkey: string,
  now = Date.now(),
): void {
  db.prepare(`INSERT OR IGNORE INTO circle_history_sync (circle_id, peer_pubkey, state, next_attempt_at, updated_at)
    VALUES (?, ?, 'pending', ?, ?)`).run(circleId, peerPubkey, now, now);
}

export function queueHistory(
  db: DatabaseSync,
  circleId: string,
  peerPubkey: string,
  now = Date.now(),
): void {
  // An explicit retry may advance the next attempt, but cannot steal a live lease.
  db.prepare(`INSERT INTO circle_history_sync (circle_id, peer_pubkey, state, next_attempt_at, updated_at)
    VALUES (?, ?, 'pending', ?, ?) ON CONFLICT(circle_id, peer_pubkey) DO UPDATE SET
      state = 'pending', reason = NULL, next_attempt_at = excluded.next_attempt_at, updated_at = excluded.updated_at
      WHERE circle_history_sync.lease_until <= excluded.updated_at`).run(
    circleId,
    peerPubkey,
    now,
    now,
  );
}

export function claimHistory(
  db: DatabaseSync,
  now = Date.now(),
  circleId?: string,
): HistoryJob | null {
  const row = db
    .prepare(`SELECT s.circle_id, s.peer_pubkey, s.attempts FROM circle_history_sync s
    JOIN circles c ON c.circle_id = s.circle_id AND c.status = 'active'
    WHERE s.state IN ('pending', 'waiting', 'checked') AND s.next_attempt_at <= ? AND s.lease_until <= ?
      AND (? IS NULL OR s.circle_id = ?)
    ORDER BY s.next_attempt_at ASC, s.circle_id ASC, s.peer_pubkey ASC LIMIT 1`)
    .get(now, now, circleId ?? null, circleId ?? null) as
    | { circle_id: string; peer_pubkey: string; attempts: number }
    | undefined;
  if (!row) return null;
  const lease = now + 30_000;
  const changed = db
    .prepare(`UPDATE circle_history_sync SET lease_until = ?
    WHERE circle_id = ? AND peer_pubkey = ? AND lease_until <= ?`)
    .run(lease, row.circle_id, row.peer_pubkey, now);
  return changed.changes
    ? { circleId: row.circle_id, peerPubkey: row.peer_pubkey, lease, attempts: row.attempts }
    : null;
}

export function historyClaimCurrent(db: DatabaseSync, job: HistoryJob): boolean {
  return Boolean(
    db
      .prepare(
        `SELECT 1 FROM circle_history_sync WHERE circle_id = ? AND peer_pubkey = ? AND lease_until = ?`,
      )
      .get(job.circleId, job.peerPubkey, job.lease),
  );
}

export function finishHistory(
  db: DatabaseSync,
  job: HistoryJob,
  result: {
    state: HistoryState;
    reason?: HistoryReason;
    applied: number;
  },
  now = Date.now(),
): void {
  const attempts = result.state === "waiting" ? job.attempts + 1 : 0;
  const delay =
    result.state === "waiting"
      ? Math.min(3_600_000, HISTORY_RETRY_MS * 2 ** Math.min(attempts - 1, 7))
      : result.state === "checked"
        ? 5 * 60_000
        : HISTORY_RETRY_MS;
  db.prepare(`UPDATE circle_history_sync SET state = ?, reason = ?, applied = applied + ?, attempts = ?,
    next_attempt_at = ?, updated_at = ?, lease_until = 0
    WHERE circle_id = ? AND peer_pubkey = ? AND lease_until = ?`).run(
    result.state,
    result.reason ?? null,
    result.applied,
    attempts,
    now + delay,
    now,
    job.circleId,
    job.peerPubkey,
    job.lease,
  );
}

export function circleHistoryStatus(
  db: DatabaseSync,
  circleId: string,
): CircleHistoryStatus | null {
  const rows = db
    .prepare(
      `SELECT state, reason, applied, updated_at FROM circle_history_sync WHERE circle_id = ?`,
    )
    .all(circleId) as Array<{
    state: HistoryState;
    reason: HistoryReason | null;
    applied: number;
    updated_at: number;
  }>;
  if (!rows.length) return null;
  const priority: Record<HistoryState, number> = { checked: 0, pending: 1, waiting: 2, limited: 3 };
  rows.sort((a, b) => priority[b.state] - priority[a.state]);
  return {
    state: rows[0]!.state,
    reason: rows[0]!.reason,
    applied: rows.reduce((n, r) => n + r.applied, 0),
    updatedAt: Math.max(...rows.map((r) => r.updated_at)),
  };
}
