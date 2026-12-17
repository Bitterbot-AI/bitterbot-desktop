import { open } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { stripEnvelopeFromMessage } from "./chat-sanitize.js";
import type { GatewaySessionRow } from "./session-utils.types.js";

// Screen out internal blocks and tool payloads, even when a tool result
// contains the search term. Count rows exactly like readSessionMessages.
function visibleText(message: unknown) {
  const m = stripEnvelopeFromMessage(message) as { role?: string; content?: unknown };
  if (m.role !== "user" && m.role !== "assistant") return "";
  if (typeof m.content === "string")
    return m.content.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "");
  const body = Array.isArray(m.content)
    ? m.content
        .flatMap((part: unknown) => {
          const item = part as { type?: unknown; text?: unknown } | null;
          return item?.type === "text" && typeof item.text === "string" ? [item.text] : [];
        })
        .join(" ")
    : "";
  return body.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "");
}

export function matchTranscript(text: string, needle: string) {
  let through = 0;
  let match: { snippet: string; through: number } | undefined;
  let title = "";
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line) as { message?: { role?: string }; type?: string };
      if (!entry.message && entry.type !== "compaction") continue;
      through++;
      if (!entry.message) continue;
      const body = visibleText(entry.message);
      if (!title && entry.message.role === "user") title = body.slice(0, 72);
      const position = body.toLowerCase().indexOf(needle);
      if (position !== -1)
        match = {
          through,
          snippet: body.slice(Math.max(0, position - 48), position + needle.length + 88),
        };
    } catch {
      continue;
    }
  }
  return { title, match };
}

export async function searchTranscripts(
  query: string,
  rows: GatewaySessionRow[],
  paths: (s: GatewaySessionRow) => string[],
) {
  const needle = query.toLowerCase();
  const results: Array<{
    key: string;
    title: string;
    snippet: string;
    through?: number;
    updatedAt: number | null;
    archived: boolean;
  }> = [];
  let remaining = 32 * 1024 * 1024;
  let incomplete = false;
  for (const [i, row] of rows.entries()) {
    if (i >= 400 || results.length >= 30 || remaining <= 0) {
      incomplete = true;
      break;
    }
    if (i % 8 === 0) await setImmediate();
    let title = row.label || row.derivedTitle || row.displayName;
    let match: ReturnType<typeof matchTranscript>["match"];
    let found = false;
    for (const file of paths(row)) {
      const handle = await open(file, "r").catch(() => null);
      if (!handle) continue;
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > Math.min(remaining, 8 * 1024 * 1024)) {
          incomplete = true;
          break;
        }
        remaining -= stat.size;
        const bytes = Buffer.alloc(stat.size);
        const read = await handle.read(bytes, 0, stat.size, 0);
        if (read.bytesRead !== stat.size) incomplete = true;
        const parsed = matchTranscript(bytes.toString("utf8", 0, read.bytesRead), needle);
        title ||= parsed.title;
        match = parsed.match;
        found = true;
      } catch {
        incomplete = true;
      } finally {
        await handle.close();
      }
      break;
    }
    if (!found) incomplete = true;
    if (match || title?.toLowerCase().includes(needle)) {
      results.push({
        key: row.key,
        title: title || "Conversation",
        snippet: match?.snippet ?? "",
        through: match?.through,
        updatedAt: row.updatedAt,
        archived: Boolean(row.archived),
      });
    }
  }
  return { results, incomplete };
}
