import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { abortDraft, type AssistantRequest } from "./assistant.js";

const WEEK = 7 * 86400000;
type Routine = { action: "catchup" | "tasks" | "brief"; nextAt: number; guidance: string };
export function routine(db: DatabaseSync, id: string) {
  return (
    (db
      .prepare("SELECT action,next_at AS nextAt,guidance FROM circle_routines WHERE circle_id=?")
      .get(id) as Routine | undefined) ?? null
  );
}
export function setRoutine(db: DatabaseSync, id: string, raw: unknown, now = Date.now()) {
  if (raw === null) {
    db.prepare("DELETE FROM circle_routines WHERE circle_id=?").run(id);
  } else {
    if (!raw || typeof raw !== "object") throw new Error("Choose a weekly action");
    const { action, nextAt, guidance } = raw as Record<string, unknown>;
    if (
      (action !== "catchup" && action !== "tasks" && action !== "brief") ||
      typeof guidance !== "string" ||
      guidance.length > 1000 ||
      typeof nextAt !== "number" ||
      !Number.isSafeInteger(nextAt) ||
      nextAt <= now ||
      nextAt > now + WEEK + 60000
    )
      throw new Error("Choose a time within the next seven days and up to 1,000 characters");
    db.prepare(`INSERT INTO circle_routines(circle_id,action,next_at,guidance) VALUES(?,?,?,?)
      ON CONFLICT(circle_id) DO UPDATE SET action=excluded.action,next_at=excluded.next_at,guidance=excluded.guidance`).run(
      id,
      action,
      nextAt,
      guidance.trim(),
    );
  }
  const cancelled = db
    .prepare(`UPDATE circle_agent_drafts SET status='discarded',request_json=NULL,content='',updated_at=?
 WHERE circle_id=? AND status IN ('queued','drafting') AND json_extract(request_json,'$.weekly')=1 RETURNING draft_id`)
    .all(now, id);
  for (const row of cancelled) abortDraft(db, String(row.draft_id));
}

// Never replay a backlog. A single conditional update claims each due slot even across service instances.
export function runRoutines(
  db: DatabaseSync,
  allowed: (id: string) => boolean,
  enqueue: (id: string, scope: AssistantRequest) => boolean,
  now = Date.now(),
) {
  db.prepare("DELETE FROM circle_sources WHERE expires_at<=?").run(now);
  db.prepare("DELETE FROM circle_feedback WHERE updated_at<?").run(now - 4 * WEEK);
  for (const r of db
    .prepare(
      "SELECT circle_id,next_at,action,guidance FROM circle_routines WHERE next_at<=? ORDER BY next_at LIMIT 20",
    )
    .all(now)) {
    const id = String(r.circle_id),
      at = Number(r.next_at);
    const next = at + (Math.floor((now - at) / WEEK) + 1) * WEEK;
    if (
      !db
        .prepare("UPDATE circle_routines SET next_at=? WHERE circle_id=? AND next_at=?")
        .run(next, id, at).changes ||
      !allowed(id)
    )
      continue;
    const messageIds = db
      .prepare(`SELECT envelope_id FROM circle_messages WHERE circle_id=? AND deleted_at IS NULL
   AND envelope_id IS NOT NULL AND kind IN ('message','ask','answer') AND created_at>? AND created_at<=?
   ORDER BY created_at DESC,message_id DESC LIMIT 30`)
      .all(id, now - WEEK, now)
      .map((m) => String(m.envelope_id))
      .toReversed();
    if (!messageIds.length) continue;
    const queued = enqueue(id, {
      action: r.action as Routine["action"],
      guidance: String(r.guidance),
      messageIds,
      weekly: true,
    });
    if (!queued)
      db.prepare("UPDATE circle_routines SET next_at=? WHERE circle_id=? AND next_at=?").run(
        now + 3600000,
        id,
        next,
      );
  }
}
export function recordFeedback(
  db: DatabaseSync,
  id: string,
  draftId: string,
  text: string,
  vote: "helpful" | "irrelevant" | "repeated" | "shown",
  now = Date.now(),
) {
  const digest = draftHash(text);
  db.prepare(`INSERT INTO circle_feedback(circle_id,draft_id,digest,vote,updated_at) VALUES(?,?,?,?,?)
   ON CONFLICT(circle_id,draft_id) DO UPDATE SET vote=excluded.vote,updated_at=excluded.updated_at`).run(
    id,
    draftId,
    digest,
    vote,
    now,
  );
}
function draftHash(text: string) {
  return createHash("sha256")
    .update(
      text
        .normalize("NFKC")
        .toLowerCase()
        .replace(/\[[MCW]\d+(?:\.\d+)?\]/gi, "")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim(),
    )
    .digest("hex");
}
export function suppressRepeat(db: DatabaseSync, id: string, text: string, now = Date.now()) {
  return !!db
    .prepare(`SELECT 1 FROM circle_feedback WHERE circle_id=? AND digest=? AND
 updated_at>CASE WHEN vote IN ('irrelevant','repeated') THEN ? ELSE ? END LIMIT 1`)
    .get(id, draftHash(text), now - 4 * WEEK, now - WEEK - 3600000);
}
