import type { AnswerTurn } from "./answer-turns.js";
import type { MemoryChunk } from "./internal.js";

/** Index only verified starts of turns. A long assistant response can split
 * right before a literal "User:". Never infer the speaker from such a suffix.
 * Coordinates refer to the JSONL record, not the flattened transcript. */
export function turnLocations(
  chunks: readonly MemoryChunk[],
  lines: readonly string[],
  lineMap: readonly number[],
  timestamps: readonly (number | null)[],
) {
  const result = new Map<MemoryChunk, string>();
  for (const chunk of chunks) {
    const parts = chunk.text.split("\n");
    if (parts.length !== chunk.endLine - chunk.startLine + 1) {
      // Overlap can include multiple segments from one long turn. We know
      // this chunk has been processed, but cannot assign speakers by offset.
      result.set(chunk, "[]");
      continue;
    }
    const locations = [];
    for (const [index, part] of parts.entries()) {
      const i = chunk.startLine - 1 + index;
      if (lineMap[i] > 0 && part && lines[i]?.startsWith(part)) {
        locations.push([index, lineMap[i], timestamps[i] ?? null]);
      }
    }
    // An empty list is a verified continuation. A missing list means a legacy chunk.
    result.set(chunk, JSON.stringify(locations));
  }
  return result;
}

export function readTurns(text: string, metadata: string): AnswerTurn[] {
  let rows: unknown;
  try {
    rows = JSON.parse(metadata);
  } catch {
    return [];
  }
  const parts = text.split("\n");
  if (!Array.isArray(rows) || rows.length > parts.length) return [];
  const turns: AnswerTurn[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 3) continue;
    const [index, line, at] = row as unknown[];
    if (
      typeof index !== "number" ||
      !Number.isInteger(index) ||
      typeof line !== "number" ||
      !Number.isSafeInteger(line) ||
      line < 1
    )
      continue;
    const match = /^(User|Assistant): (.+)$/su.exec(parts[index] ?? "");
    if (!match) continue;
    const date =
      typeof at === "number" && Number.isSafeInteger(at) && at >= 0 && at < 253402300800000
        ? new Date(at).toISOString()
        : undefined;
    turns.push({ line, speaker: match[1] === "User" ? "User" : "Assistant", text: match[2], date });
  }
  return turns;
}
