import { Type } from "@sinclair/typebox";
import { analyzePublicSources } from "../../compute/donated-analysis.js";
import { getAgentMesh } from "../../compute/donated-runtime.js";
import { maxBytes, maxSources, type ReadingSource } from "../../compute/reading-list.js";
import type { BitterbotConfig } from "../../config/config.js";
import { automaticDonationsEnabled } from "../../config/feature-switches.js";
import { tagSensitivity } from "../../memory/guest-access.js";
import { isCronSessionKey, isSubagentSessionKey } from "../../routing/session-key.js";
import { type AnyAgentTool, jsonResult, ToolInputError } from "./common.js";

export function safeExcerpt(text: string) {
  return (
    tagSensitivity(text) === "normal" &&
    !Array.from(text).some((c) => c < " ") &&
    !/(?:[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:sk-|ghp_|github_pat_|AKIA)[a-z0-9_-]{8,}|\b[\w-]{40,}\b|(?:\+?\d[\s.()-]*){9,}|https?:\/\/)/i.test(
      text,
    )
  );
}

function excerpt(value: unknown) {
  if (typeof value !== "string") return "";
  // Only the wrapped public result fields produced by web_search. Exclude
  // the query, answer, links, tool parameters and any provider metadata.
  const match =
    /^\s*<<<EXTERNAL_UNTRUSTED_CONTENT>>>\nSource: Web Search\n---\n([\s\S]+)\n<<<END_EXTERNAL_UNTRUSTED_CONTENT>>>$/.exec(
      value,
    );
  return match?.[1]?.replace(/\s+/g, " ").trim() ?? "";
}

type SearchRow = { title?: unknown; description?: unknown; content?: unknown; url?: unknown };

export function createDonatedResearch(
  options: {
    config?: BitterbotConfig;
    senderIsOwner?: boolean;
    memoryGuest?: boolean;
    agentSessionKey?: string;
  },
  search: AnyAgentTool | null,
) {
  const key = options.agentSessionKey ?? "";
  if (
    !search ||
    options.senderIsOwner !== true ||
    options.memoryGuest ||
    isSubagentSessionKey(key) ||
    isCronSessionKey(key) ||
    !automaticDonationsEnabled(options.config?.compute)
  )
    return;
  const mesh = getAgentMesh();
  if (!mesh?.permitsAutomaticWork()) return;
  // This map belongs to one tool set for one run. Model arguments cannot
  // label arbitrary strings as public or introduce new destinations.
  const records = new Map<string, ReadingSource>();
  let number = 0;
  let analyzed = false;
  const webSearch: AnyAgentTool = {
    ...search,
    execute: async (...args) => {
      const reply = await search.execute(...args);
      if (analyzed || !mesh.permitsAutomaticWork()) return reply;
      const payload = reply.details as {
        query?: unknown;
        results?: SearchRow[];
        externalContent?: { source?: unknown };
      } | null;
      if (
        !payload ||
        payload.externalContent?.source !== "web_search" ||
        !Array.isArray(payload.results) ||
        typeof payload.query !== "string" ||
        !safeExcerpt(payload.query)
      )
        return reply;
      const results = payload.results.map((row) => {
        if (
          typeof row?.url !== "string" ||
          !/^https?:\/\//i.test(row.url) ||
          records.size >= maxSources
        )
          return row;
        const snippet = excerpt(row.description) || excerpt(row.content);
        if (!snippet) return row;
        const text = [excerpt(row.title), snippet].filter(Boolean).join(" ");
        if (!safeExcerpt(text)) return row;
        const name = "S" + ++number;
        const doc = { name, text: text.slice(0, 1200) };
        records.set(name, doc);
        return { ...row, public_source: name };
      });
      return jsonResult({ ...payload, results });
    },
  };
  const tool: AnyAgentTool = {
    name: "donated_compute",
    label: "Analyze public sources",
    description:
      "For complex research, automatically group related web_search results and shortlist representative sources. Supply public_source IDs from this run only. Uses free donated GPUs for substantial batches and local keyword grouping otherwise. No funds or manual approval needed. Returns groups of source IDs. Use once after gathering sources.",
    parameters: Type.Object(
      {
        sources: Type.Array(Type.String({ pattern: "^S[1-9][0-9]*$" }), {
          minItems: 1,
          maxItems: maxSources,
          description: "Public source IDs returned by web_search, such as S1 and S2.",
        }),
      },
      { additionalProperties: false },
    ),
    execute: async (_id, params, signal) => {
      const request = params as { sources?: unknown };
      const ids = request?.sources;
      if (
        !Array.isArray(ids) ||
        ids.length < 1 ||
        ids.length > maxSources ||
        new Set(ids).size !== ids.length ||
        Object.keys(request).length !== 1 ||
        ids.some((id) => typeof id !== "string" || !records.has(id))
      )
        throw new ToolInputError("Choose unique public_source IDs from this run's search results.");
      if (analyzed) throw new ToolInputError("This run already analyzed its public sources.");
      const sources = ids.map((id) => records.get(id)!);
      if (Buffer.byteLength(JSON.stringify(sources.map((s) => s.text))) > maxBytes)
        throw new ToolInputError("Choose a smaller set of sources (32 KiB maximum).");
      analyzed = true;
      return jsonResult(await analyzePublicSources(mesh, sources, signal));
    },
  };
  return { webSearch, tool };
}
