/**
 * What a non-owner may see of the owner's memory (PLAN-53 G2).
 *
 * In a group chat or a DM from someone else, the agent still answers, but its
 * recall must not hand the owner's personal life to that person. Guests see
 * only shared or public memories tagged `normal` whose text also tags `normal`
 * today; untagged rows (dream insights, extracted facts, scratch notes) and
 * session transcripts stay with the owner.
 */

import type { DatabaseSync } from "node:sqlite";
import { hashText } from "./internal.js";
import { activePolicy, POLICY_COLUMNS, type PolicyRow } from "./retrieval-policy.js";
import type { MemorySearchResult } from "./types.js";

export type Sensitivity = "normal" | "personal" | "confidential";

const RANK: Record<Sensitivity, number> = { normal: 0, personal: 1, confidential: 2 };

/** Content-based sensitivity. Conservative: a false "personal" only hides a memory from guests. */
export function tagSensitivity(text: string): Sensitivity {
  if (
    /\b(?:password|passphrase|secret|api[_\s-]?key|token|bearer|credential|private[_\s-]?key|ssh[_\s-]?key|seed phrase|recovery phrase)\b/i.test(
      text,
    )
  ) {
    return "confidential";
  }
  if (
    /\b(?:my name|my email|my phone|my address|home address|birthday|date of birth|social security|ssn|credit card|bank account|diagnos(?:is|ed)|medication|therapist|salary)\b/i.test(
      text,
    )
  ) {
    return "personal";
  }
  if (/\b(?:i feel|i think|personally|my opinion|my preference)\b/i.test(text)) {
    return "personal";
  }
  return "normal";
}

/** The more restrictive of two tags. */
export function maxSensitivity(a: Sensitivity, b: Sensitivity): Sensitivity {
  return RANK[a] >= RANK[b] ? a : b;
}

type Row = PolicyRow & { text: string; source: string };

function rowIsGuestVisible(row: Row): boolean {
  if (row.source !== "memory" && row.source !== "skills") {
    return false;
  }
  const policy = activePolicy(row);
  return (
    policy?.sensitivity === "normal" &&
    (policy.accessScope === "public" || policy.accessScope === "shared") &&
    tagSensitivity(row.text) === "normal"
  );
}

const WORKING_MEMORY = /^memory\.md$/i;

// Graph retrieval may produce a source outside the ordinary memory union.
// rowIsGuestVisible rejects unrecognized sources.
export type GuestCandidate = Pick<
  MemorySearchResult,
  "path" | "startLine" | "endLine" | "snippet"
> & { source: string };

/** Search hits a guest may see. A hit with no stored row is dropped. */
export function filterGuestResults<T extends GuestCandidate>(db: DatabaseSync, results: T[]): T[] {
  const stmt = db.prepare(
    `SELECT ${POLICY_COLUMNS}, text, source FROM chunks WHERE path = ? AND start_line = ? AND end_line = ?`,
  );
  return results.filter((r) => {
    if (r.source === "sessions" || WORKING_MEMORY.test(r.path)) {
      return false;
    }
    const rows = stmt.all(r.path, r.startLine, r.endLine) as unknown as Row[];
    return (
      rows.length > 0 &&
      rows.every(rowIsGuestVisible) &&
      rows.some((row) => row.source === r.source && row.text.includes(r.snippet))
    );
  });
}

/** Whether a guest may read a memory file directly (memory_get). */
export function guestMayReadPath(db: DatabaseSync, relPath: string, content?: string): boolean {
  const normalized = relPath.trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (WORKING_MEMORY.test(normalized)) {
    return false;
  }
  if (content !== undefined) {
    const file = db
      .prepare("SELECT hash FROM files WHERE path = ? AND source = 'memory'")
      .get(normalized);
    if (!file || file.hash !== hashText(content) || tagSensitivity(content) !== "normal")
      return false;
  }
  const rows = db
    .prepare(`SELECT ${POLICY_COLUMNS}, text, source FROM chunks WHERE path = ?`)
    .all(normalized) as unknown as Row[];
  return rows.length > 0 && rows.every(rowIsGuestVisible);
}
