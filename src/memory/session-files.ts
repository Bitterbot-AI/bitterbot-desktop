import fs from "node:fs/promises";
import path from "node:path";
import { resolveSessionTranscriptsDirForAgent } from "../config/sessions/paths.js";
import { isProjectTranscript } from "../config/sessions/project-transcript.js";
import { peekSessionStore } from "../config/sessions/store.js";
import { redactSensitiveText } from "../logging/redact.js";
import { createSubsystemLogger } from "../logging/subsystem.js";
import {
  isA2aTaskSessionKey,
  isSkillEvolveValidationSessionKey,
} from "../sessions/session-key-utils.js";
import { hashText } from "./internal.js";

const log = createSubsystemLogger("memory");

/**
 * PLAN-43 Phase 1 (R2): transcript files of inbound A2A task sessions —
 * turns driven by a REMOTE caller — must never become node state. This is
 * the single chokepoint every transcript miner shares (fact extraction,
 * session indexing incl. hormonal stimulation / preference extraction /
 * curiosity scoring, handover briefs, KG ingestion, architect corpus,
 * coverage diagnostics), so the exclusion lives here. The indexer's stale
 * sweep garbage-collects any chunks previously indexed from these files.
 *
 * Defense in depth: the task executor also mints self-describing
 * transcript ids ("a2a-<uuid>"), which the filename filter below drops
 * even when the sessions.json entry has been pruned or the store is
 * unreadable. (The store-based path covers any legacy a2a transcript
 * minted before the id prefix existed.) On a store read failure the
 * name-shape filter still applies; the trust resolver then answers
 * "unknown", which blocks ground-truth writes (canonical pins,
 * directives) but not ordinary indexing — hence the filename backstop.
 */
export function isRemoteTaskTranscriptName(name: string): boolean {
  return name.startsWith("a2a-");
}

// New project transcripts are self-identifying. A moved chat can have an
// older filename. Its marker survives even when the store entry is pruned.
export function isPrivateTranscript(file: string): boolean {
  return isRemoteTaskTranscriptName(path.basename(file)) || isProjectTranscript(file);
}

// The store replaces its read-only snapshot after each mutation. Reuse the
// exclusion set only for the lifetime of that exact snapshot.
const exclusions = new WeakMap<ReturnType<typeof peekSessionStore>, Set<string>>();
export function personalTranscriptFilter(agentId: string, storePath?: string) {
  const dir = resolveSessionTranscriptsDirForAgent(agentId);
  const store = peekSessionStore(storePath ?? path.join(dir, "sessions.json"));
  let excluded = exclusions.get(store);
  if (!excluded) {
    excluded = new Set<string>();
    for (const [key, entry] of Object.entries(store)) {
      if (
        !entry ||
        !(
          entry.projectId ||
          entry.excludeFromPersonalMemory ||
          isA2aTaskSessionKey(key) ||
          isSkillEvolveValidationSessionKey(key)
        )
      )
        continue;
      if (entry.sessionId) excluded.add(entry.sessionId + ".jsonl");
      if (entry.sessionFile) excluded.add(path.basename(entry.sessionFile));
    }
    exclusions.set(store, excluded);
  }
  return (file: string) => {
    const name = path.basename(file);
    return !excluded.has(name) && !isPrivateTranscript(path.join(dir, name));
  };
}

export type SessionFileEntry = {
  path: string;
  absPath: string;
  mtimeMs: number;
  size: number;
  hash: string;
  content: string;
  /** Maps each content line (0-indexed) to its 1-indexed JSONL source line. */
  lineMap: number[];
  timestamps: (number | null)[];
};

export async function listSessionFilesForAgent(
  agentId: string,
  storePath?: string,
): Promise<string[]> {
  const dir = resolveSessionTranscriptsDirForAgent(agentId);
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const allowed = personalTranscriptFilter(agentId, storePath);
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .filter((name) => name.endsWith(".jsonl"))
      .filter(allowed)
      .map((name) => path.join(dir, name));
  } catch {
    return [];
  }
}

export function sessionPathForFile(absPath: string): string {
  return path.join("sessions", path.basename(absPath)).replace(/\\/g, "/");
}

function normalizeSessionText(value: string): string {
  return value
    .replace(/\s*\n+\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractSessionText(content: unknown): string | null {
  if (typeof content === "string") {
    const normalized = normalizeSessionText(content);
    return normalized ? normalized : null;
  }
  if (!Array.isArray(content)) {
    return null;
  }
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object") {
      continue;
    }
    const record = block as { type?: unknown; text?: unknown };
    if (record.type !== "text" || typeof record.text !== "string") {
      continue;
    }
    const normalized = normalizeSessionText(record.text);
    if (normalized) {
      parts.push(normalized);
    }
  }
  if (parts.length === 0) {
    return null;
  }
  return parts.join(" ");
}

function messageTime(at: unknown): number | null {
  const ms =
    typeof at === "number"
      ? at
      : typeof at === "string" && /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/i.test(at)
        ? Date.parse(at)
        : NaN;
  // Reject seconds accidentally supplied in place of epoch milliseconds.
  return Number.isSafeInteger(ms) && ms >= 1e12 && ms < 253402300800000 ? ms : null;
}

export async function buildSessionEntry(absPath: string): Promise<SessionFileEntry | null> {
  try {
    if (isPrivateTranscript(absPath)) return null;
    const stat = await fs.lstat(absPath);
    if (!stat.isFile() || stat.nlink !== 1) return null;
    const raw = await fs.readFile(absPath, "utf-8");
    const lines = raw.split("\n");
    const collected: string[] = [];
    const lineMap: number[] = [];
    const timestamps: (number | null)[] = [];
    for (let jsonlIdx = 0; jsonlIdx < lines.length; jsonlIdx++) {
      const line = lines[jsonlIdx];
      if (!line.trim()) {
        continue;
      }
      let record: unknown;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }
      if (
        !record ||
        typeof record !== "object" ||
        (record as { type?: unknown }).type !== "message"
      ) {
        continue;
      }
      const message = (record as { message?: unknown }).message as
        | { role?: unknown; content?: unknown; timestamp?: unknown }
        | undefined;
      if (!message || typeof message.role !== "string") {
        continue;
      }
      if (message.role !== "user" && message.role !== "assistant") {
        continue;
      }
      const text = extractSessionText(message.content);
      if (!text) {
        continue;
      }
      const safe = redactSensitiveText(text, { mode: "tools" });
      const label = message.role === "user" ? "User" : "Assistant";
      collected.push(`${label}: ${safe}`);
      lineMap.push(jsonlIdx + 1);
      timestamps.push(
        messageTime(message.timestamp) ??
          messageTime((record as { timestamp?: unknown }).timestamp),
      );
    }
    const content = collected.join("\n");
    return {
      path: sessionPathForFile(absPath),
      absPath,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      // Keep the legacy content fingerprint separate. A metadata-only
      // upgrade must not replay learning or send history for re-embedding.
      hash: hashText(content + "\n" + lineMap.join(",")) + ":" + hashText(timestamps.join(",")),
      timestamps,
      content,
      lineMap,
    };
  } catch (err) {
    log.debug(`Failed reading session file ${absPath}: ${String(err)}`);
    return null;
  }
}
