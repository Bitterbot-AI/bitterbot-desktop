/** Pure grouping logic shared by the local reading list and public research workflows. */
export type ReadingSource = { name: string; text: string };
export type ReadingDocument = ReadingSource & { id: string; copies: string[] };
export type ReadingGroup = { label: string; ids: string[] };
export type ReadingList = {
  version: 1;
  documents: ReadingDocument[];
  groups: ReadingGroup[];
  shortlist: string[];
  method: "keywords" | "batch";
};
export const maxSources = 24;
export const maxBytes = 32 * 1024;
const encoder = new TextEncoder();
const stop = new Set(
  "a an and are as at be by can for from how in into is it of on or our than that the their this to use using we were which with".split(
    " ",
  ),
);
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
type Vector = Map<string, number>;

export function features(text: string): Vector {
  const counts: Vector = new Map();
  for (const term of text
    .normalize("NFKC")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (term.length > 1 && term.length <= 48 && !stop.has(term))
      counts.set(term, (counts.get(term) ?? 0) + 1);
  }
  return counts;
}
export function normalize(v: Vector) {
  const norm = Math.hypot(...v.values());
  if (!Number.isFinite(norm)) throw Error("Invalid vector magnitude.");
  if (norm > 0) for (const [k, x] of v) v.set(k, x / norm);
  return v;
}
export function similarity(a: Vector, b: Vector) {
  let score = 0;
  for (const [key, value] of a) score += value * (b.get(key) ?? 0);
  return score;
}
function nameGroup(rows: Vector[]) {
  const weights: Vector = new Map();
  for (const row of rows)
    for (const [word, weight] of row) weights.set(word, (weights.get(word) ?? 0) + weight);
  return (
    [...weights]
      .toSorted(([a, x], [b, y]) => y - x || compare(a, b))
      .slice(0, 3)
      .map(([word]) => word)
      .join(" · ") || "Other sources"
  );
}
async function documentId(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
}

/** Callers supply vectors only from a completed batch bound to these sources. */
export async function groupReadingList(
  sources: ReadingSource[],
  vectors?: unknown,
): Promise<ReadingList> {
  if (!Array.isArray(sources) || !sources.length || sources.length > maxSources)
    throw Error("Choose between 1 and 24 abstracts.");
  let size = 0;
  const unique = new Map<string, { doc: ReadingDocument; index: number }>();
  for (const [index, source] of sources.entries()) {
    if (
      !source ||
      typeof source.name !== "string" ||
      !source.name.trim() ||
      source.name.length > 255 ||
      typeof source.text !== "string" ||
      !source.text.trim() ||
      Array.from(source.text).some((ch) => ch < " " && !"\t\n\r".includes(ch))
    )
      throw Error("Each source needs a name and non-empty plain text.");
    size += encoder.encode(source.text).length;
    if (size > maxBytes) throw Error("Use up to 32 KiB of text in total.");
    const old = unique.get(source.text);
    if (old) old.doc.copies.push(source.name);
    else
      unique.set(source.text, {
        doc: { name: source.name, text: source.text, id: "", copies: [] },
        index,
      });
  }
  const entries = [...unique.values()].toSorted((a, b) => compare(a.doc.text, b.doc.text));
  const documents = await Promise.all(
    entries.map(async ({ doc }) => {
      const [name, ...copies] = [doc.name, ...doc.copies].toSorted(compare);
      return { ...doc, name: name!, copies, id: await documentId(doc.text) };
    }),
  );
  // Normalized sparse TF-IDF is the built-in offline baseline. Keep its labels even for GPU rows.
  const words = documents.map((d) => features(d.text));
  const frequency: Vector = new Map();
  for (const row of words)
    for (const word of row.keys()) frequency.set(word, (frequency.get(word) ?? 0) + 1);
  for (const row of words) {
    for (const [word, count] of row)
      row.set(
        word,
        (1 + Math.log(count)) * (1 + Math.log((1 + words.length) / (1 + frequency.get(word)!))),
      );
    normalize(row);
  }
  let rows = words;
  if (vectors !== undefined) {
    if (
      !Array.isArray(vectors) ||
      vectors.length !== sources.length ||
      vectors.some(
        (row) =>
          !Array.isArray(row) ||
          !row.length ||
          row.length > 8192 ||
          row.length !== vectors[0].length ||
          row.some((x) => !Number.isFinite(x)) ||
          row.every((x) => x === 0),
      )
    )
      throw Error("This batch has unusable embedding values or dimensions.");
    rows = entries.map(({ index }) =>
      normalize(new Map((vectors[index] as number[]).map((n, i) => [String(i), n]))),
    );
  }
  // Average-link clustering avoids merging unrelated topics through one bridge document.
  const scores = rows.map((a) => rows.map((b) => similarity(a, b)));
  const clusters = rows.map((_, i) => [i]);
  while (clusters.length > 1) {
    let best = vectors === undefined ? 0.12 : 0.6;
    let pair: [number, number] | undefined;
    for (const [i, left] of clusters.entries()) {
      for (let j = i + 1; j < clusters.length; j++) {
        const right = clusters[j]!;
        let total = 0;
        for (const a of left) for (const b of right) total += scores[a]![b]!;
        const score = total / (left.length * right.length);
        if (score > best) {
          best = score;
          pair = [i, j];
        }
      }
    }
    if (!pair) break;
    clusters[pair[0]]!.push(...clusters.splice(pair[1], 1)[0]!);
  }
  const groups = clusters
    .toSorted((a, b) => b.length - a.length)
    .map((indices) => {
      const centrality = (i: number) => indices.reduce((sum, j) => sum + scores[i]![j]!, 0);
      const ordered = indices.toSorted((a, b) => centrality(b) - centrality(a) || a - b);
      return {
        label: nameGroup(indices.map((i) => words[i]!)),
        ids: ordered.map((i) => documents[i]!.id),
      };
    });
  const shortlist = (groups.length === 1 ? groups[0]!.ids : groups.map((g) => g.ids[0]!)).slice(
    0,
    2,
  );
  return {
    version: 1,
    method: vectors === undefined ? "keywords" : "batch",
    documents,
    groups,
    shortlist,
  };
}

/** Recompute identifiers and validate membership before loading a downloaded, editable list. */
export async function openReadingList(json: string): Promise<ReadingList> {
  const saved: ReadingList = JSON.parse(json);
  if (
    saved?.version !== 1 ||
    !["keywords", "batch"].includes(saved.method) ||
    !Array.isArray(saved.documents) ||
    !Array.isArray(saved.groups) ||
    !Array.isArray(saved.shortlist)
  )
    throw Error("Choose a version 1 reading list.");
  const parsed = await groupReadingList(
    saved.documents.flatMap(({ name, text, copies }) =>
      [name, ...copies].map((n) => ({ name: n, text })),
    ),
  );
  const remaining = new Set(parsed.documents.map((d) => d.id));
  if (
    !saved.shortlist.length ||
    saved.shortlist.length > 2 ||
    new Set(saved.shortlist).size !== saved.shortlist.length ||
    saved.shortlist.some((id) => !remaining.has(id)) ||
    saved.groups.some(
      (g) =>
        typeof g.label !== "string" ||
        !g.label.trim() ||
        g.label.length > 160 ||
        !Array.isArray(g.ids) ||
        !g.ids.length ||
        g.ids.some((id) => !remaining.delete(id)),
    ) ||
    remaining.size
  )
    throw Error("The saved list no longer matches its sources.");
  return {
    ...parsed,
    method: saved.method,
    shortlist: saved.shortlist,
    groups: saved.groups.map(({ label, ids }) => ({ label, ids })),
  };
}
