import { mkdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { resolveStateDir } from "../config/paths.js";
import { requireNodeSqlite } from "../memory/sqlite.js";

// The local gateway has one owner. Only operator.admin sessions are indexed.
// No message text, source material, tool arguments or addresses are retained.
export type RunEvidence = {
  source?: "schedule";
  version?: string;
  sessionKey: string;
  sessionId: string;
  runId: string;
  projectId?: string;
  mode: "review" | "draft" | "standard";
  started: number;
  state: "started" | "reply" | "failed" | "stopped" | "check";
  images: number;
  tools: number;
  errors: number;
};
const active = new Map<string, RunEvidence>();
function withStore<T>(fn: (db: DatabaseSync) => T) {
  const dir = path.join(resolveStateDir(), "run-history");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const { DatabaseSync } = requireNodeSqlite();
  const db = new DatabaseSync(path.join(dir, "evidence.sqlite"));
  try {
    db.exec(
      "PRAGMA secure_delete=ON;CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,started INTEGER NOT NULL,data TEXT NOT NULL,seen INTEGER DEFAULT 0,feedback TEXT)",
    );
    db.prepare("DELETE FROM runs WHERE started<=?").run(Date.now() - 7 * 86400_000);
    const result = fn(db);
    db.exec(
      "DELETE FROM runs WHERE id IN (SELECT id FROM runs ORDER BY started DESC,rowid DESC LIMIT -1 OFFSET 512)",
    );
    return result;
  } finally {
    db.close();
  }
}
export function beginEvidence(row: RunEvidence) {
  if (
    !row.sessionId ||
    row.runId.length > 160 ||
    row.sessionKey.length > 512 ||
    active.has(row.runId)
  )
    return false;
  try {
    const created = withStore((db) =>
      db
        .prepare("INSERT OR IGNORE INTO runs(id,started,data) VALUES(?,?,?)")
        .run(row.runId, row.started, JSON.stringify(row)),
    );
    if (!created.changes) return false;
    active.set(row.runId, row);
    return true;
  } catch {
    return false;
  }
}
export function noteTool(runId: string, failed: boolean) {
  const row = active.get(runId);
  if (!row) return;
  row.tools++;
  if (failed) row.errors++;
}
export function finishEvidence(runId: string, state: Exclude<RunEvidence["state"], "started">) {
  const row = active.get(runId);
  if (!row) return;
  active.delete(runId);
  try {
    withStore((db) =>
      db
        .prepare("UPDATE runs SET data=? WHERE id=? AND started=?")
        .run(JSON.stringify({ ...row, state }), runId, row.started),
    );
  } catch {
    /* A failed receipt stays unconfirmed. Never retry the operation. */
  }
}
type Lookup = (key: string) => { sessionId?: string; projectId?: string } | undefined;
function visible(row: RunEvidence, lookup: Lookup) {
  try {
    const now = lookup(row.sessionKey);
    return !!now && now.sessionId === row.sessionId && now.projectId === row.projectId;
  } catch {
    return false;
  }
}
export function listEvidence(lookup: Lookup) {
  return withStore((db) => {
    const bindings = new Map<string, ReturnType<Lookup>>();
    return db
      .prepare("SELECT data,seen,feedback FROM runs ORDER BY started DESC LIMIT 512")
      .all()
      .flatMap((raw) => {
        const row = JSON.parse(String(raw.data)) as RunEvidence;
        if (
          !visible(row, (key) => {
            if (!bindings.has(key)) bindings.set(key, lookup(key));
            return bindings.get(key);
          })
        )
          return [];
        const { sessionId: _bound, projectId, ...rest } = row;
        return [
          {
            ...rest,
            project: !!projectId,
            seen: raw.seen === 1,
            feedback: raw.feedback,
            state: row.state === "started" && !active.has(row.runId) ? "check" : row.state,
          },
        ];
      });
  });
}

// A recovered reply only confirms the gateway produced an answer. It is
// never evidence of an external effect, or permission to repeat a send.
export function recordedDelivery(
  key: string,
  id: string,
  binding: ReturnType<Lookup>,
): "ok" | "error" | "unknown" {
  if (!binding?.sessionId || id.length > 160 || key.length > 512) return "unknown";
  try {
    return withStore((db) => {
      const raw = db.prepare("SELECT data FROM runs WHERE id=?").get(id);
      if (!raw) return "unknown";
      const row = JSON.parse(String(raw.data)) as RunEvidence;
      if (row.source || row.runId !== id || row.sessionKey !== key || !visible(row, () => binding))
        return "unknown";
      if (row.state === "reply") return "ok";
      return row.state === "failed" ? "error" : "unknown";
    });
  } catch {
    return "unknown";
  }
}
export function markEvidence(
  lookup: Lookup,
  key: string,
  id: string,
  mark: "yes" | "no" | "seen" | "delete",
) {
  return withStore((db) => {
    const raw = db.prepare("SELECT data FROM runs WHERE id=?").get(id);
    if (!raw) return false;
    const row = JSON.parse(String(raw.data)) as RunEvidence;
    if (row.sessionKey !== key || !visible(row, lookup)) return false;
    if (mark === "delete") db.prepare("DELETE FROM runs WHERE id=?").run(id);
    else if (mark === "seen") db.prepare("UPDATE runs SET seen=1 WHERE id=?").run(id);
    else db.prepare("UPDATE runs SET feedback=?,seen=1 WHERE id=?").run(mark, id);
    return true;
  });
}
