import type { DatabaseSync } from "node:sqlite";
import {
  CirclesStore,
  DEFAULT_MEMBER_SCOPES,
  MAX_CIRCLE_MEMBERS,
} from "../memory/circles-store.js";
import type { CircleEnvelope } from "./envelope.js";

export type RecipientState = "pending" | "delivered" | "queued" | "failed";
export type Receipt = { peer: string; state: RecipientState };

export function recipients(db: DatabaseSync, circleId: string, id: string): Receipt[] {
  return db
    .prepare(
      "SELECT peer,state FROM circle_deliveries WHERE circle_id=? AND envelope_id=? ORDER BY peer",
    )
    .all(circleId, id) as Receipt[];
}

export function summarize(receipts: Receipt[]): RecipientState | "partial" {
  const states = new Set(receipts.map((r) => r.state));
  if (states.has("pending")) return "pending";
  if (states.has("failed")) return states.size > 1 ? "partial" : "failed";
  return states.has("queued") ? "queued" : "delivered";
}

export function recordReceipt(
  db: DatabaseSync,
  circleId: string,
  id: string,
  peer: string,
  state: RecipientState,
) {
  // A late network completion may not undo an acknowledgement or revive deleted work.
  const changed = db
    .prepare(`UPDATE circle_deliveries SET state=?,updated_at=?,
    payload=CASE WHEN ?='delivered' THEN NULL ELSE payload END
    WHERE circle_id=? AND envelope_id=? AND peer=? AND state!='delivered'`)
    .run(state, Date.now(), state, circleId, id, peer);
  if (changed.changes)
    db.prepare(`UPDATE circle_messages SET delivery_status=?
    WHERE circle_id=? AND envelope_id=? AND direction='out'`).run(
      summarize(recipients(db, circleId, id)),
      circleId,
      id,
    );
}

// Called only after signed presence authorization. Only the creator can introduce
// new keys. Never refresh an existing member's permissions, identity, routing,
// or a local removal from third-party data.
export function acceptUpdates(db: DatabaseSync, env: CircleEnvelope, now: number) {
  const store = new CirclesStore(db);
  const circle = store.getCircle(env.circle_id);
  if (env.type !== "presence" || circle?.status !== "active") return;
  const { receipt, additions } = env.body;
  if (typeof receipt === "string")
    recordReceipt(db, env.circle_id, receipt, env.author_pubkey, "delivered");
  if (
    env.author_pubkey !== circle.creatorPubkey ||
    !Array.isArray(additions) ||
    additions.length > MAX_CIRCLE_MEMBERS
  )
    return;
  const endpoint = (v: unknown) =>
    typeof v === "string" && /^https?:\/\//.test(v) && v.length < 2048 ? v : undefined;
  for (const m of additions) {
    if (!m || typeof m !== "object" || Array.isArray(m)) continue;
    const pk = m.memberPubkey;
    if (
      typeof pk !== "string" ||
      !/^ed25519:[0-9a-f]{64}$/.test(pk) ||
      store.getMember(env.circle_id, pk) ||
      !Array.isArray(m.scopes)
    )
      continue;
    if (store.activeMemberCount(env.circle_id) >= MAX_CIRCLE_MEMBERS) break;
    store.addMember({
      circleId: env.circle_id,
      memberPubkey: pk,
      now,
      displayName: typeof m.displayName === "string" ? m.displayName.slice(0, 80) : undefined,
      a2aUrl: endpoint(m.a2aUrl),
      mailboxUrl: endpoint(m.mailboxUrl),
      boxPubkey:
        typeof m.boxPubkey === "string" && m.boxPubkey.length <= 64 ? m.boxPubkey : undefined,
      scopes: m.scopes.filter(
        (s): s is string => typeof s === "string" && DEFAULT_MEMBER_SCOPES.includes(s),
      ),
    });
  }
}

// Coalesce simultaneous joins. The normal heartbeat retries failed introductions.
const publishers = new WeakMap<DatabaseSync, (id: string) => Promise<void>>();
const pending = new WeakMap<DatabaseSync, Set<string>>();
export function watchRoster(db: DatabaseSync, fn: (id: string) => Promise<void>) {
  publishers.set(db, fn);
}
export function rosterChanged(db: DatabaseSync, id: string) {
  const publish = publishers.get(db);
  if (!publish) return;
  const ids = pending.get(db) ?? new Set<string>();
  if (ids.has(id)) return;
  ids.add(id);
  pending.set(db, ids);
  const timer = setTimeout(() => {
    ids.delete(id);
    if (db.isOpen)
      void publish(id).catch(() => {
        /* retry on next heartbeat */
      });
  }, 75);
  timer.unref?.();
}
