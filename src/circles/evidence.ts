import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { AssistantRequest } from "./assistant.js";

export function publicLink(raw: unknown) {
  if (typeof raw !== "string" || raw.length > 350) return;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password || u.href.length > 350) return;
    u.hash = "";
    return u.href;
  } catch {
    return;
  }
}
export function unwrapWeb(text: string) {
  return (
    text.match(
      /<<<EXTERNAL_UNTRUSTED_CONTENT>>>[\s\S]*?\n---\n([\s\S]*?)\n<<<END_EXTERNAL_UNTRUSTED_CONTENT>>>/,
    )?.[1] ?? text
  )
    .replace(/\s+/g, " ")
    .trim();
}
// Only the gateway's guarded fetch tool can populate this cache. The request carries opaque references.
export function saveSource(
  db: DatabaseSync,
  id: string,
  url: string,
  body: string,
  now = Date.now(),
) {
  const link = publicLink(url),
    excerpt = unwrapWeb(body).slice(0, 5000);
  if (!link || excerpt.length < 40) throw new Error("No readable public excerpt was found");
  const sourceId = randomUUID();
  db.prepare("INSERT INTO circle_sources VALUES (?,?,?,?,?)").run(
    id,
    sourceId,
    link,
    excerpt,
    now + 1800000,
  );
  db.prepare(
    "DELETE FROM circle_sources WHERE circle_id=? AND source_id NOT IN (SELECT source_id FROM circle_sources WHERE circle_id=? ORDER BY expires_at DESC,rowid DESC LIMIT 15)",
  ).run(id, id);
  return { sourceId, url: link, excerpt };
}
export function webSources(db: DatabaseSync, id: string, scope: AssistantRequest) {
  return (scope.sourceIds ?? []).map((sourceId, index) => {
    const row = db
      .prepare(
        "SELECT url,excerpt FROM circle_sources WHERE circle_id=? AND source_id=? AND expires_at>?",
      )
      .get(id, sourceId, Date.now());
    if (!row) throw new Error("Public source expired. Select it again.");
    return { source: "W" + (index + 1), url: String(row.url), text: String(row.excerpt) };
  });
}
export function checkEvidence(db: DatabaseSync, id: string, r: AssistantRequest, content: string) {
  const web = webSources(db, id, r);
  for (const [, tag, index] of content.matchAll(/\[([MCW])(\d+)(?:\.\d+)?\]/g)) {
    const count = tag === "M" ? r.messageIds?.length : tag === "C" ? r.cardIds?.length : web.length;
    if (!count || Number(index) < 1 || Number(index) > count) throw new Error("Unknown citation");
  }
  if (!web.length) return content;
  if (/https?:\/\//i.test(content)) throw new Error("Only checked links are allowed");
  const seen = new Set<string>();
  for (const [, quote, source] of content.matchAll(/["“]([^"“”\n]+)["”]\s*\[(W\d+)\]/g)) {
    const text = quote.replace(/\s+/g, " ").trim();
    if (
      text.length < 8 ||
      text.length > 180 ||
      !web.find((s) => s.source === source)?.text.includes(text)
    )
      throw new Error("Unverified quotation");
    seen.add(source);
  }
  if (seen.size !== web.length || (content.match(/\[W\d+\]/g) ?? []).length !== seen.size)
    throw new Error("Include one checked quote per public source");
  const result = content + "\n\n" + web.map((s) => "[" + s.source + "] " + s.url).join("\n");
  if (result.length > 2000) throw new Error("Cited draft too long");
  return result;
}
