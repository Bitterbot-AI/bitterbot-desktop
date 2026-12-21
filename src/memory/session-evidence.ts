import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { peekSessionStore } from "../config/sessions/store.js";
import { answerTurns, MAX_EVIDENCE_CHUNKS } from "./answer-turns.js";
import { isSessionPassageSuppressed } from "./memory-suppressions.js";
import { activePolicy, type PolicyRow } from "./retrieval-policy.js";
import { personalTranscriptFilter } from "./session-files.js";
import { classifySessionKeyTrust } from "./session-trust.js";
import { readTurns } from "./turn-locations.js";
import type { MemorySearchResult } from "./types.js";

export function localOwner(agentId: string, key?: string): key is string {
  return Boolean(
    key &&
    /^agent:[^:]+(?::(?:main|cli|chat-[a-z0-9-]+))?$/i.test(key) &&
    key.split(":")[1].toLowerCase() === agentId.toLowerCase() &&
    classifySessionKeyTrust(key) === "first_party",
  );
}

// Use the live session map. Aliases must agree on ownership and a project
// move or guest turn takes effect even before a background reindex.
function ownerPaths(agentId: string, storePath: string, keys: Set<string>) {
  const allowed = new Set<string>(),
    denied = new Set<string>();
  for (const [key, entry] of Object.entries(peekSessionStore(storePath))) {
    if (!entry) continue;
    const files = [
      entry.sessionId && entry.sessionId + ".jsonl",
      entry.sessionFile && path.basename(entry.sessionFile),
    ];
    if (!files.some((file) => file && keys.has(file))) continue;
    const provider = entry.origin?.provider ?? entry.lastChannel;
    const owner =
      !entry.projectId &&
      !entry.excludeFromPersonalMemory &&
      (!provider || /^(?:webchat|cli)$/i.test(provider)) &&
      localOwner(agentId, key);
    for (const file of files) if (file) (owner ? allowed : denied).add(file);
  }
  for (const file of denied) allowed.delete(file);
  return allowed;
}

type Row = PolicyRow & {
  id: string;
  text: string;
  session_turns: string | null;
  parent_id: string | null;
  hygiene_done: number | null;
  superseded: number;
};

// The matched chunk keeps its internal rank and telemetry. The tool receives
// only the actual lines shown, in source order, under the same character budget.
export function withSessionEvidence(
  db: DatabaseSync,
  agentId: string,
  storePath: string,
  sessionKey: string | undefined,
  query: string,
  results: MemorySearchResult[],
  budget: number,
  chunkId: (r: MemorySearchResult) => string | undefined,
): MemorySearchResult[] {
  const candidates = results
    .slice(0, 6)
    .filter((r) => r.source === "sessions" && r.startLine > 0 && !r.superseded?.length);
  if (!candidates.length || !localOwner(agentId, sessionKey)) return results;
  const personal = personalTranscriptFilter(agentId, storePath);
  const keys = new Set(candidates.map((r) => path.basename(r.path)));
  const owners = ownerPaths(agentId, storePath, keys);
  if (!owners.size) return results;
  const paths = new Set<string>();
  const passages = db.prepare(`SELECT c.id,c.text,c.session_turns,c.governance_json,c.created_at,
    c.lifecycle,c.lifecycle_state,c.parent_id,c.hygiene_done,
    EXISTS (SELECT 1 FROM chunk_supersessions s WHERE s.chunk_id=c.id) AS superseded
    FROM chunks c WHERE c.path=? AND c.source='sessions' AND c.origin='session'
    AND c.start_line>0 ORDER BY c.rowid LIMIT ?`);
  return results.map((r) => {
    if (
      !candidates.includes(r) ||
      paths.has(r.path) ||
      !owners.has(path.basename(r.path)) ||
      !personal(r.path)
    )
      return r;
    paths.add(r.path);
    const anchor = chunkId(r);
    if (!anchor) return r;
    const rows = passages.all(r.path, MAX_EVIDENCE_CHUNKS) as Row[];
    if (!rows.some((row) => row.id === anchor)) return r;
    if (
      rows.some(
        (row) =>
          !row.session_turns ||
          row.superseded ||
          !activePolicy(row) ||
          [row.lifecycle, row.lifecycle_state].some(
            (s) => s === "expired" || s === "archived" || s === "forgotten",
          ) ||
          (row.lifecycle === "consolidated" && (row.parent_id || row.hygiene_done)) ||
          isSessionPassageSuppressed(db, r.path, row.text),
      )
    )
      return r;
    const picked = answerTurns(
      query,
      rows.flatMap((row) => readTurns(row.text, row.session_turns!)),
      budget,
    );
    if (!picked.length) return r;
    return {
      source: r.source,
      path: r.path,
      score: r.score,
      channels: r.channels,
      fusion: r.fusion,
      startLine: picked[0].line,
      endLine: picked[picked.length - 1].line,
      turnLines: picked.map((t) => t.line),
      snippet: picked.map((t) => t.snippet).join("\n"),
    };
  });
}
