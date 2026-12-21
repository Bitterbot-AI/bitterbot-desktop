/** Shared by the assistant prompt and the bounded evidence evaluation. */
export const RECALL_COVERAGE_GUIDANCE =
  "Search results are excerpts. For totals across events, verify the full date range, deduplicate repeated mentions and check for missing events. One matching example cannot establish a total. If coverage is incomplete, give only the confirmed part and say the total is unknown.";

/**
 * Minimal English stopword set for the recall FTS fallback. Only needs to
 * strip the glue words of a conversational sentence; bm25 handles the rest.
 */
const RECALL_STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "are",
  "was",
  "were",
  "did",
  "does",
  "has",
  "had",
  "have",
  "you",
  "your",
  "yours",
  "our",
  "ours",
  "his",
  "her",
  "hers",
  "its",
  "their",
  "theirs",
  "this",
  "that",
  "these",
  "those",
  "with",
  "from",
  "what",
  "which",
  "when",
  "where",
  "who",
  "whom",
  "why",
  "how",
  "can",
  "could",
  "would",
  "should",
  "will",
  "shall",
  "may",
  "might",
  "must",
  "about",
  "into",
  "onto",
  "over",
  "under",
  "again",
  "then",
  "than",
  "there",
  "here",
  "just",
  "very",
  "not",
  "but",
  "any",
  "all",
  "some",
  "one",
  "two",
  "get",
  "got",
  "let",
  "lets",
  "please",
  "tell",
  "know",
  "think",
  "want",
  "need",
  "yesterday",
  "today",
  "tomorrow",
  "now",
  "still",
  "yet",
  "also",
  "too",
]);

export function recallTerms(raw: string, limit: 12 | 32 = 12): string[] {
  const tokens =
    raw
      .toLowerCase()
      .match(/[\p{L}\p{N}_]+/gu)
      ?.filter((t) => t.length >= 3 && !RECALL_STOPWORDS.has(t)) ?? [];
  return [...new Set(tokens)].slice(0, limit);
}

export function buildRecallFtsQuery(raw: string): string | null {
  const terms = recallTerms(raw);
  return terms.length ? terms.map((t) => '"' + t + '"').join(" OR ") : null;
}
