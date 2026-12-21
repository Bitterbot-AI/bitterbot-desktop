import { truncateUtf16Safe } from "../utils.js";
import { recallTerms } from "./recall-query.js";
import { asksForEarlierReply, querySubjects, wordRoot } from "./session-ranking.js";

export type AnswerTurn = {
  line: number;
  speaker: "User" | "Assistant";
  text: string;
  date?: string;
};

export const MAX_EVIDENCE_CHUNKS = 32;

// Keep these looser variants local to excerpt selection. For instance
// "quoted" and "quote" should point to the same sentence.
function keyFor(word: string) {
  const root = wordRoot(word);
  return root.length > 4 ? root.replace(/(?:ly|e)$/, "") : root;
}

type Match = { key: string; at: number };

// Find a dense window of distinct clues. Score the interior of the window
// so that a value just before or after the matching words also makes it in.
function focus(text: string, size: number, hits: Match[], weights: Map<string, number>) {
  if (text.length <= size) return text;
  const counts = new Map<string, number>();
  let left = 0,
    score = 0,
    best = -1,
    center = 0;
  for (const { key, at } of hits) {
    const count = counts.get(key) ?? 0;
    if (!count) score += weights.get(key)!;
    counts.set(key, count + 1);
    while (at - hits[left].at > size * 0.65) {
      const old = hits[left++].key;
      const n = counts.get(old)! - 1;
      counts.set(old, n);
      if (!n) score -= weights.get(old)!;
    }
    if (score > best) {
      best = score;
      center = (hits[left].at + at) / 2;
    }
  }
  const width = size - 2;
  let start = Math.max(0, Math.min(text.length - width, Math.floor(center - width * 0.45)));
  if (/[\uDC00-\uDFFF]/.test(text[start])) start++;
  const part = truncateUtf16Safe(text.slice(start), width);
  return (start ? "\u2026" : "") + part + (start + part.length < text.length ? "\u2026" : "");
}

// The first stage identifies conversations. The second selects statements
// from within one already authorized conversation, without giving repeated
// mentions in long assistant replies additional votes.
export function answerTurns(query: string, turns: readonly AnswerTurn[], budget: number) {
  const subjects = new Set([...querySubjects(recallTerms(query, 32)).values()].map(keyFor));
  if (!subjects.size) return [];
  const advice =
    asksForEarlierReply(query) ||
    (/\b(?:earlier|previous|last|our) (?:conversation|chat|discussion)\b/i.test(query) &&
      !/\b(?:my|i (?:did|had|made|went|spent|bought))\b/i.test(query));
  const quantitative =
    /\b(?:how (?:many|much|long|often|fast\w*)|average|total|number|cost|price|when|before|after|first|last)\b/i.test(
      query,
    );
  const words = new Set(query.toLowerCase().split(/\W+/));
  const ordinal = advice
    ? [
        "first",
        "second",
        "third",
        "fourth",
        "fifth",
        "sixth",
        "seventh",
        "eighth",
        "ninth",
        "tenth",
      ].findIndex((word) => words.has(word)) + 1
    : 0;
  const compounds = advice
    ? (query
        .toLowerCase()
        .match(/[a-z]+-[a-z]+/g)
        ?.slice(0, 8) ?? [])
    : [];
  const frequencies = new Map<string, number>();
  const seen = new Set<number>();
  const candidates = [];
  for (const turn of turns) {
    if (seen.has(turn.line)) continue;
    seen.add(turn.line);
    const hits: Match[] = [];
    const matches = new Set<string>();
    for (const match of turn.text.matchAll(/[\p{L}\p{N}_]+/gu)) {
      const key = keyFor(match[0].toLowerCase());
      if (
        subjects.has(key) ||
        (advice &&
          ordinal &&
          key === String(ordinal) &&
          /[.)]/.test(turn.text[match.index + key.length]))
      ) {
        hits.push({ key, at: match.index });
        matches.add(key);
      }
    }
    if (!matches.size || (ordinal && matches.size === 1 && matches.has(String(ordinal)))) continue;
    for (const key of matches) frequencies.set(key, (frequencies.get(key) ?? 0) + 1);
    const user = turn.speaker === "User";
    const personal = user && /\b(?:i|my|we|our)\b/i.test(turn.text);
    const value =
      quantitative &&
      /(?:\d|\b(?:once|twice|every|yesterday|last|ago|week|month|year)\b)/i.test(turn.text);
    // Preserve the specificity of a hyphenated term even when its component words are common.
    const compound = compounds.some((term) => turn.text.toLowerCase().includes(term));
    const bonus = (personal ? 0.4 : 0) + (value ? 0.8 : 0) + (compound ? 2 : 0);
    candidates.push({ turn, matches, bonus, hits });
  }
  const weights = new Map<string, number>();
  for (const [key, count] of frequencies) {
    weights.set(key, 1 + Math.log2((1 + candidates.length) / (1 + count)) / 2);
  }
  const ranked = candidates
    .map(({ turn, matches, bonus, hits }) => {
      let score = bonus;
      for (const key of matches) score += weights.get(key)!;
      const preferred = advice ? turn.speaker === "Assistant" : turn.speaker === "User";
      return { turn, matches, hits, preferred, score: score * (preferred ? 3 : 1) };
    })
    .toSorted((a, b) => b.score - a.score || a.turn.line - b.turn.line);

  // Keep two different aspects of the same subject together. If the
  // lead describes a piano recital, prefer "piano lessons" over an
  // unrelated mention of lessons. Never replace the strongest turn.
  const lead = ranked[0];
  if (!advice && lead?.preferred && ranked.length > 2) {
    const tokens =
      query
        .toLowerCase()
        .match(/[\p{L}\p{N}_]+/gu)
        ?.slice(0, 64) ?? [];
    const phrases: string[] = [];
    for (let i = 1; i < tokens.length; i++) {
      const a = keyFor(tokens[i - 1]),
        b = keyFor(tokens[i]);
      if (subjects.has(a) && subjects.has(b) && lead.matches.has(a) !== lead.matches.has(b))
        phrases.push(tokens[i - 1] + " " + tokens[i]);
    }
    if (phrases.length) {
      const next = ranked.findIndex(
        (c, i) =>
          i > 0 &&
          c.preferred &&
          c.score >= ranked[1].score * 0.5 &&
          phrases.some((p) => c.turn.text.toLowerCase().includes(p)),
      );
      if (next > 1) ranked.splice(1, 0, ...ranked.splice(next, 1));
    }
  }
  // A requested numbered item determines the window within the best reply.
  if (ordinal) weights.set(String(ordinal), subjects.size * 4);
  const selected: Array<{ line: number; snippet: string }> = [];
  const covered = new Set<string>();
  const prefixFor = (t: AnswerTurn) => (t.date ? "[" + t.date + "] " : "") + t.speaker + ": ";
  for (const { turn, hits, matches, preferred } of ranked) {
    const prefix = prefixFor(turn);
    let available = budget - prefix.length - Number(selected.length > 0);
    if (available < 24) break;
    // A second statement can supply a missing price or date. Make space
    // for that piece of evidence before filling the budget with one turn.
    if (
      !selected.length &&
      preferred &&
      !advice &&
      available >= 350 &&
      turn.text.length > available * 0.78
    ) {
      const other = ranked.find(
        (c) => c.preferred && [...c.matches].some((key) => !matches.has(key)),
      );
      if (other) {
        available -= Math.min(
          Math.floor(available / 2),
          1 + prefixFor(other.turn).length + other.turn.text.length,
        );
      }
    } else if (
      selected.length &&
      turn.text.length > available &&
      (!preferred || available < 120 || ![...matches].some((key) => !covered.has(key)))
    )
      continue;
    if (selected.length && !preferred) continue;
    const window = focus(turn.text, available, hits, weights);
    selected.push({ line: turn.line, snippet: prefix + window });
    budget -= prefix.length + window.length + Number(selected.length > 1);
    for (const key of matches) covered.add(key);
    if (selected.length === 4) break;
  }
  return selected.toSorted((a, b) => a.line - b.line);
}
