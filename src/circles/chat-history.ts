import type { DatabaseSync } from "node:sqlite";
import { pubkeyId, type KeyPair } from "../commerce/envelope.js";
import {
  CIRCLE_PROTOCOL,
  MAILBOX_MAX_AGE_SECONDS,
  signCircleEnvelope,
  type CircleEnvelope,
} from "./envelope.js";
import type { HistoryPage } from "./history.js";

export type ChatPage = { items: { seq: number; envelope: CircleEnvelope }[]; more: boolean };
export function archiveSent(db: DatabaseSync, e: CircleEnvelope, recipients: string[]) {
  db.prepare(
    "INSERT OR REPLACE INTO circle_chat_archive (circle_id,envelope_id,envelope_json,audience) VALUES (?,?,?,?)",
  ).run(e.circle_id, e.id, JSON.stringify(e), JSON.stringify(recipients.toSorted()));
}

// Explicit author action. A new sequence makes grants visible to recipients who
// already passed the original row. Never re-sign received, hidden or system text.
export function releaseMyHistory(
  db: DatabaseSync,
  key: KeyPair,
  circleId: string,
  recipients: string[],
) {
  const audience = JSON.stringify(recipients.toSorted());
  const rows = db
    .prepare(`SELECT m.envelope_id,m.content,m.agent_authored,m.kind,m.thread_id,m.reply_to,m.created_at
    FROM circle_messages m LEFT JOIN circle_chat_archive a ON a.circle_id=m.circle_id AND a.envelope_id=m.envelope_id
    WHERE m.circle_id=? AND m.author_pubkey=? AND m.direction='out' AND m.deleted_at IS NULL
      AND m.kind IN ('message','ask','answer') AND m.envelope_id IS NOT NULL
      AND (a.audience IS NULL OR a.audience!=? OR json_extract(a.envelope_json,'$.ts')<?) ORDER BY m.created_at DESC,m.message_id LIMIT 101`)
    .all(
      circleId,
      pubkeyId(key),
      audience,
      Math.floor(Date.now() / 1000) - MAILBOX_MAX_AGE_SECONDS,
    ) as {
    envelope_id: string;
    content: string;
    agent_authored: number;
    kind: "message" | "ask" | "answer";
    thread_id: string | null;
    reply_to: string | null;
    created_at: number;
  }[];
  db.exec("SAVEPOINT release_chat");
  try {
    for (const row of rows.slice(0, 100)) {
      const env = signCircleEnvelope(
        {
          protocol: CIRCLE_PROTOCOL,
          type: row.kind,
          id: row.envelope_id,
          author_pubkey: pubkeyId(key),
          circle_id: circleId,
          ts: Math.floor(Date.now() / 1000),
          body: {
            text: row.content,
            agent_authored: !!row.agent_authored,
            thread_id: row.thread_id,
            reply_to: row.reply_to,
            original_at: row.created_at,
          },
        },
        key,
      );
      archiveSent(db, env, recipients);
    }
    db.exec("RELEASE release_chat");
  } catch (e) {
    db.exec("ROLLBACK TO release_chat; RELEASE release_chat");
    throw e;
  }
  return { shared: Math.min(rows.length, 100), more: rows.length > 100 };
}

export function withChat(
  db: DatabaseSync,
  id: string,
  peer: string,
  after: unknown,
  page: HistoryPage,
  mailbox = false,
): HistoryPage & { chat?: ChatPage } {
  if (after === undefined) return page;
  if (typeof after !== "number" || !Number.isSafeInteger(after) || after < 0)
    throw new Error("Invalid chat cursor");
  const rows = db
    .prepare(`SELECT a.seq,a.envelope_json FROM circle_chat_archive a
   JOIN circle_messages m ON m.circle_id=a.circle_id AND m.envelope_id=a.envelope_id
   WHERE a.circle_id=? AND a.seq>? AND m.deleted_at IS NULL AND m.direction='out'
   AND EXISTS(SELECT 1 FROM json_each(a.audience) WHERE value=?)
   AND json_extract(a.envelope_json,'$.ts') >= ? ORDER BY a.seq LIMIT 17`)
    .all(id, after, peer, Math.floor(Date.now() / 1000) - MAILBOX_MAX_AGE_SECONDS) as {
    seq: number;
    envelope_json: string;
  }[];
  const chat: ChatPage = { items: [], more: false };
  const result = { ...page, events: page.events.slice(), chat };
  // Reserve space for the sealed mailbox frame and its base64 encoding.
  const limit = mailbox ? 42000 : 175000;
  while (result.events.length && Buffer.byteLength(JSON.stringify(result)) > limit) {
    result.events.pop();
    result.hasMore = true;
  }
  for (const row of rows) {
    if (chat.items.length === 16) {
      chat.more = true;
      break;
    }
    chat.items.push({ seq: row.seq, envelope: JSON.parse(row.envelope_json) as CircleEnvelope });
    if (Buffer.byteLength(JSON.stringify(result)) > limit) {
      chat.items.pop();
      chat.more = true;
      break;
    }
  }
  return result;
}
