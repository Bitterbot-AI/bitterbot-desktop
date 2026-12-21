import { recallTerms } from "./recall-query.js";

/** A request for a specific earlier reply should privilege the matching
 * passage over repetitions elsewhere in a long conversation. */
export function asksForEarlierReply(query: string): boolean {
  return /\b(?:you (?:previously |last |once )?(?:said|wrote|told|gave|suggested|recommended|mentioned|listed|sent|showed|explained)|did you (?:say|write|tell|give|suggest|recommend|mention|list|send|show|explain)|your (?:previous|earlier|last) (?:answer|response|message|suggestion|recommendation))\b/i.test(
    query,
  );
}

// Keep the SQL candidate query small. A compound question can mention the
// decisive event after token twelve. Use that detail only to rank eligible
// matches already in memory. Generic conversational words remain searchable
// but should not confer a bonus for matching the subject of a question.
const scaffolding = new Set(
  "much many more another anything something times time few several recently ago currently days day month week weeks since after before first last often date past total number name suggestions suggestion next advice help wanted planning within until terms happened different actually based gave take taken been thinking looking look new getting going previous conversation".split(
    " ",
  ),
);

// Conservative English variants. Never expand the FTS query, change what is
// displayed, or count singular and plural forms as two separate clues.
export function wordRoot(word: string): string {
  if (word.length < 5) return word;
  if (word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.endsWith("ing") && word.length > 5) return word.slice(0, -3);
  if (word.endsWith("ed")) return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

export function querySubjects(terms: readonly string[]): Map<string, string> {
  const subjects = new Map<string, string>();
  for (const term of terms) if (!scaffolding.has(term)) subjects.set(wordRoot(term), term);
  return subjects;
}

type Passage = { source: string; path: string; rank: number; text?: string };
type Head<T> = { best: T; score: number; second?: T; count: number };

// Only apply a possessive bonus for a named subject confined to one
// eligible conversation. Check whole words, including non-ASCII letters.
function uniqueSubjects(
  query: string,
  subjects: ReadonlyMap<string, string>,
  rows: readonly Passage[],
) {
  const mentions = new Map<string, string | null>();
  const checked = new Set<string>();
  for (const match of query.toLowerCase().matchAll(/\b(?:my|our)\s+([\p{L}\p{N}_]+)/gu)) {
    const name = match[1];
    if (name.length > 64 || !subjects.has(wordRoot(name)) || checked.has(name)) continue;
    checked.add(name);
    // name contains only letters, digits or underscores.
    const pattern = new RegExp("(?<![\\p{L}\\p{N}_])" + name + "(?![\\p{L}\\p{N}_])", "iu");
    for (const row of rows) {
      if (row.source !== "sessions" || !row.text || !row.path || !pattern.test(row.text)) continue;
      if (mentions.has(name) && mentions.get(name) !== row.path) {
        mentions.set(name, null);
        break;
      }
      mentions.set(name, row.path);
    }
  }
  return new Set(mentions.values());
}

function statementBonus(
  text: string | undefined,
  primary: boolean,
  subjects: ReadonlyMap<string, string>,
  candidates: ReadonlySet<string>,
) {
  if (!text?.includes("User: ")) return 0;
  let best = 0;
  for (const line of text.matchAll(/^User: ([^\n]*)/gm)) {
    let last: { term: string; position: number; variant: boolean } | undefined;
    let position = 0;
    for (const word of line[1].toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []) {
      position++;
      const term = subjects.get(wordRoot(word));
      if (!term) continue;
      if (subjects.size === 1 && primary) return 0.5;
      const variant = word !== term || !candidates.has(term);
      // An inflection or a later clause provides evidence that the exact
      // keyword query could not already have scored. Reward one pair only.
      if (last && last.term !== term && position - last.position <= 6) {
        if (last.variant || variant) return subjects.size <= 4 ? 0.5 : 0.25;
        if (primary) best = 0.125;
      }
      last = { term, position, variant };
    }
  }
  return best;
}

function weighStatements(
  query: string,
  groups: Map<string, Head<Passage>>,
  rows: readonly Passage[],
) {
  const terms = recallTerms(query, 32);
  const candidates = new Set(terms.slice(0, 12));
  const subjects = querySubjects(terms);
  if (!subjects.size) return;
  const unique = uniqueSubjects(query, subjects, rows);
  for (const [path, group] of groups) {
    const bonus = Math.max(
      unique.has(path) ? 0.25 : 0,
      statementBonus(group.best.text, true, subjects, candidates),
      statementBonus(group.second?.text, false, subjects, candidates),
    );
    group.score *= 1 + bonus;
  }
}

/** Rank a conversation by its best lexical passage and bounded corroboration.
 * FTS5 BM25 is negative. Input must already be policy filtered, best first.
 * Return real passage identities, never a synthesized session or concatenated text.
 */
export function rankSessionPassages<T extends Passage>(rows: readonly T[], query = ""): T[] {
  const groups = new Map<string, Head<T>>();
  const heads: Head<T>[] = [];
  const rest: T[] = [];
  for (const row of rows) {
    if (row.source !== "sessions" || !row.path) {
      heads.push({ best: row, score: row.rank, count: 1 });
      continue;
    }
    const current = groups.get(row.path);
    if (!current) {
      const group = { best: row, count: 1, score: row.rank };
      groups.set(row.path, group);
      heads.push(group);
    } else {
      current.second ??= row;
      // Even five equally good supporting passages can add at most 57.1%.
      if (current.count <= 5) current.score += row.rank / (4 * current.count++);
      rest.push(row);
    }
  }
  // A cluster of weaker passages should not displace a decisive single match.
  // One supporting passage is worth at most a quarter of the leading score.
  const specific = asksForEarlierReply(query);
  if (!specific && query && groups.size > 1) weighStatements(query, groups, rows);
  const first = heads[0];
  if (first?.best.source === "sessions") {
    for (const group of groups.values()) {
      if (specific || first.best.rank < 1.25 * group.best.rank) {
        group.score = Math.max(group.score, first.score);
      }
    }
  }
  return heads
    .toSorted((a, b) => a.score - b.score)
    .map(({ best, score }) => (score === best.rank ? best : { ...best, rank: score }))
    .concat(rest);
}
export const sessionCandidateLimit = (limit: number) => Math.max(limit, Math.min(96, 4 * limit));
