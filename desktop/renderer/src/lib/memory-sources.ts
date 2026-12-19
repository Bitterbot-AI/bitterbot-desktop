import type { ToolCallItem } from "../stores/chat-store";

export interface MemorySource {
  name?: string;
  path: string;
  snippet: string;
  line?: number;
  superseded: boolean;
  source: string;
  citation?: string;
  revision?: string;
  updated?: number;
  retention?: string;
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
      const crystal = hit.source === "memory" ? hit.crystal : undefined;
      const policy = crystal?.governance?.lifespanPolicy;
      const updated = hit.source === "project" ? hit.addedAt : crystal?.updatedAt;
      const revision =
        hit.source === "project" &&
        typeof hit.revision === "string" &&
        /^[a-f0-9]{64}$/i.test(hit.revision)
          ? hit.revision
          : Number.isSafeInteger(crystal?.version)
            ? "v" + crystal.version
            : undefined;
      sources.push({
        ...(revision ? { revision } : {}),
        ...(Number.isSafeInteger(updated) && updated > 0 && updated < 8640000000000000
          ? { updated }
          : {}),
        ...(["permanent", "ttl", "decay"].includes(policy) ? { retention: policy } : {}),
        ...(typeof hit.citation === "string" &&
        hit.citation.length <= 1100 &&
        hit.citation.startsWith(hit.path + "#L")
          ? { citation: hit.citation }
          : {}),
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
