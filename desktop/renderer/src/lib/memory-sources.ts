import type { ToolCallItem } from "../stores/chat-store";

export interface MemorySource {
  name?: string;
  path: string;
  snippet: string;
  line?: number;
  superseded: boolean;
  source: string;
}

// These are recorded search hits, never inferred citations or instructions.
// Keep untrusted tool output inert, including paths and any embedded markup.
export function memorySources(call: ToolCallItem): MemorySource[] {
  if (
    call.name !== "memory_search" ||
    call.isSuccess !== true ||
    !call.result ||
    call.result.length > 500000
  )
    return [];
  try {
    const data: unknown = JSON.parse(call.result);
    if (!data || typeof data !== "object" || !("results" in data) || !Array.isArray(data.results))
      return [];
    const sources: MemorySource[] = [];
    const seen = new Set<string>();
    for (const hit of data.results) {
      if (
        !hit ||
        typeof hit.path !== "string" ||
        !hit.path ||
        hit.path.length > 1024 ||
        typeof hit.snippet !== "string" ||
        hit.snippet.length > 8000 ||
        !["memory", "sessions", "skills", "project"].includes(hit.source)
      )
        continue;
      const snippet = hit.snippet.replace(/\n\nSource: [^\n]+$/, "").trim();
      const key = JSON.stringify([hit.path, hit.startLine, snippet]);
      if (!snippet || seen.has(key)) continue;
      seen.add(key);
      sources.push({
        path: hit.path,
        ...(hit.source === "project" && typeof hit.name === "string"
          ? { name: hit.name.slice(0, 256) }
          : {}),
        snippet,
        source: hit.source,
        line: Number.isSafeInteger(hit.startLine) && hit.startLine > 0 ? hit.startLine : undefined,
        superseded: !!hit.superseded?.length,
      });
      if (sources.length === 20) break;
    }
    return sources;
  } catch {
    return [];
  }
}
