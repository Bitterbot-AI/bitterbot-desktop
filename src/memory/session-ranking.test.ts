import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { bm25RankToScore } from "./hybrid.js";
import { extractQuerySnippet, searchKeyword } from "./manager-search.js";
import { buildRecallFtsQuery, recallTerms } from "./recall-query.js";
import { rankSessionPassages, sessionCandidateLimit } from "./session-ranking.js";
it("does not skip the only match by snapping forward past a newline", () => {
  const text = "OrchidRail\n" + "irrelevant ".repeat(35);
  expect(extractQuerySnippet(text, 70, "OrchidRail")).toContain("OrchidRail");
});
it("keeps a bounded snippet valid when a boundary hits an emoji", () => {
  const text = "x".repeat(48) + "🌻" + "z".repeat(49) + "OrchidRail" + " 🌻".repeat(200);
  const output = extractQuerySnippet(text, 200, "OrchidRail");
  expect(output).toContain("OrchidRail");
  expect(output.length).toBeLessThanOrEqual(200);
  expect(Buffer.from(output).toString()).toBe(output);
});
it("keeps a complete user turn when the assistant repeats the topic", () => {
  const statement = "User: I moved the Alpine retreat to May 21.";
  const text = "Assistant: " + "Alpine retreat ".repeat(38) + "\n" + statement;
  expect(extractQuerySnippet(text, 75, "Alpine retreat", "sessions")).toBe(statement);
  expect(extractQuerySnippet(text, 75, "Alpine retreat", "memory")).not.toContain(statement);
});
it("finds Unicode matches deep in the text", () => {
  expect(extractQuerySnippet("前".repeat(400) + "長崎旅行", 75, "長崎旅行", "sessions")).toContain(
    "長崎旅行",
  );
});
const row = (path: string, id: string, rank: number, source = "sessions") => ({
  path,
  id,
  rank,
  source,
});
it("promotes a supported conversation and diversifies the first page without losing any evidence", () => {
  const input = [row("a", "a1", -10), row("b", "b1", -9), row("b", "b2", -8), row("c", "c1", -7)];
  expect(rankSessionPassages(input).map((r) => r.id)).toEqual(["b1", "a1", "c1", "b2"]);
  expect(input[1].rank).toBe(-9);
});
it("keeps decisive hits and explicit requests for a prior reply ahead of repetitive conversations", () => {
  const repeated = Array.from({ length: 12 }, (_, i) => row("many", "other" + i, -10));
  expect(rankSessionPassages([row("strong", "one", -14), ...repeated])[0].id).toBe("one");
  const near = [row("answer", "one", -11), ...repeated];
  expect(rankSessionPassages(near)[0].path).toBe("many");
  expect(rankSessionPassages(near, "Which hiking route did you suggest?")[0].id).toBe("one");
  expect(near[0].rank).toBe(-11);
});
it("keeps independent notes separate and caps the influence of long transcripts", () => {
  const notes = [row("a", "one", -16, "memory"), row("a", "two", -16, "memory")];
  const spam = Array.from({ length: 300 }, (_, i) => row("a", String(i), -10));
  const output = rankSessionPassages([...notes, ...spam]);
  expect(output.slice(0, 2)).toEqual(notes);
  expect(output[2].rank).toBeGreaterThan(-16);
  expect(output).toHaveLength(302);
  expect(sessionCandidateLimit(24)).toBe(96);
  expect(sessionCandidateLimit(100)).toBe(100);
});

const passage = (path: string, rank: number, text: string) => ({ ...row(path, path, rank), text });
it("uses a personal subject only when confined to one eligible session", () => {
  const distractor = passage("ideas", -10, "Assistant: Festival schedule.");
  const note = passage("trip", -9, "User: I visited Malmö.");
  const query = "When was our Malmö festival?";
  expect(rankSessionPassages([distractor, note], query)[0].id).toBe("trip");
  expect(
    rankSessionPassages([distractor, note, passage("other", -3, "Assistant: Malmö")], query)[0].id,
  ).toBe("ideas");
  expect(
    rankSessionPassages([distractor, note, passage("other", -3, "User: Malmöhus")], query)[0].id,
  ).toBe("trip");
});
it("rewards nearby inflections in the owner's statement without joining separate turns", () => {
  const a = passage("advice", -10, "Assistant: Repair the bicycle.");
  const b = passage("work", -9, "User: I repaired the bicycles.");
  const q = "Where did I repair a bicycle?";
  expect(rankSessionPassages([a, b], q)[0].id).toBe("work");
  for (const text of [
    "User: I repaired\nUser: bicycles",
    "Assistant: I repaired the bicycles.",
    "User: I repaired them and then left to buy three bicycles.",
  ]) {
    expect(rankSessionPassages([a, { ...b, text }], q)[0].id).toBe("advice");
  }
  expect(rankSessionPassages([a, b], "Did you suggest a bicycle repair?")[0].id).toBe("advice");
});
it("uses the tail of a long query for ranking and excerpts without widening candidate selection", () => {
  const q =
    "train station groceries luggage garden wallet ticket concert bags book river picnic orchard apples";
  expect(recallTerms(q)).toHaveLength(12);
  expect(buildRecallFtsQuery(q)).not.toContain("orchard");
  const a = passage("summary", -10, "Assistant: train station");
  const b = passage(
    "event",
    -9,
    "User: train\nUser: orchard apples\nAssistant: " + "train ".repeat(50),
  );
  expect(rankSessionPassages([a, b], q)[0].id).toBe("event");
  expect(extractQuerySnippet(b.text, 50, q, "sessions")).toMatch(/^User: orchard apples/);
});
it("applies lifecycle and source restrictions before SQLite session scoring", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE chunks(id TEXT PRIMARY KEY, path TEXT, model TEXT DEFAULT 'fixture', text TEXT, source TEXT, lifecycle TEXT,
   lifecycle_state TEXT, parent_id TEXT, hygiene_done INTEGER, governance_json TEXT,created_at INTEGER,
   start_line INTEGER,end_line INTEGER,importance_score REAL,updated_at INTEGER,last_accessed_at INTEGER,emotional_valence REAL);
   CREATE VIRTUAL TABLE passages USING fts5(id UNINDEXED,text,source UNINDEXED,model UNINDEXED);
   CREATE TRIGGER add_passage AFTER INSERT ON chunks BEGIN INSERT INTO passages VALUES(new.id,new.text,new.source,new.model); END;`);
    const insert = db.prepare(
      "INSERT INTO chunks (id,path,text,source,lifecycle) VALUES(?,?,?,?,?)",
    );
    insert.run("1", "a", "Assistant: Orchard garden", "sessions", "activated");
    insert.run("2", "b", "User: Orchard garden", "sessions", "activated");
    insert.run("3", "c", "User: Orchard garden", "sessions", "expired");
    insert.run("4", "d", "User: Orchard garden", "memory", "activated");
    const matches = await searchKeyword({
      db,
      ftsTable: "passages",
      providerModel: "fixture",
      query: "Where was the orchard garden?",
      limit: 5,
      snippetMaxChars: 50,
      sourceFilter: { sql: " AND c.source = ?", params: ["sessions"] },
      buildFtsQuery: buildRecallFtsQuery,
      diversifySessions: true,
      bm25RankToScore,
    });
    expect(matches.map((m) => m.id)).toEqual(["2", "1"]);
    expect(matches[0].snippet).toBe("User: Orchard garden");
  } finally {
    db.close();
  }
});
