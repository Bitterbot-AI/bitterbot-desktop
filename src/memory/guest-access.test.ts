import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  filterGuestResults,
  guestMayReadPath,
  maxSensitivity,
  tagSensitivity,
} from "./guest-access.js";
import { hashText } from "./internal.js";
import { ensureMemoryIndexSchema } from "./memory-schema.js";
import type { MemorySearchResult } from "./types.js";

let db: DatabaseSync;

function put(id: string, path: string, text: string, governance: object | null, source = "memory") {
  db.prepare(
    "INSERT INTO chunks (id, path, source, start_line, end_line, hash, model, text, embedding, updated_at, governance_json) VALUES (?, ?, ?, 1, 5, 'h', 'm', ?, '[]', 0, ?)",
  ).run(id, path, source, text, governance ? JSON.stringify(governance) : null);
}

const hit = (
  path: string,
  source: MemorySearchResult["source"] = "memory",
): MemorySearchResult => ({
  path,
  startLine: 1,
  endLine: 5,
  score: 1,
  snippet: "",
  source,
});

beforeEach(() => {
  db = new DatabaseSync(":memory:");
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsTable: "chunks_fts",
    ftsEnabled: false,
  });
});

afterEach(() => db.close());

describe("tagSensitivity", () => {
  it("tags secrets confidential, personal details personal, the rest normal", () => {
    expect(tagSensitivity("the staging api key is abc")).toBe("confidential");
    expect(tagSensitivity("my seed phrase is in the safe")).toBe("confidential");
    expect(tagSensitivity("Victor's birthday is in May")).toBe("personal");
    expect(tagSensitivity("I think the launch should slip")).toBe("personal");
    expect(tagSensitivity("The repo uses pnpm and vitest")).toBe("normal");
    // A word that only looks like a secret term does not trip it.
    expect(tagSensitivity("count the tokens in the prompt")).toBe("normal");
  });

  it("keeps the more restrictive tag", () => {
    expect(maxSensitivity("personal", "normal")).toBe("personal");
    expect(maxSensitivity("normal", "confidential")).toBe("confidential");
  });
});

describe("guest filtering", () => {
  beforeEach(() => {
    const shared = { sensitivity: "normal", accessScope: "shared" };
    put("a", "memory/stack.md", "The repo uses pnpm and vitest", shared);
    put("b", "memory/health.md", "Taking a new medication since June", shared);
    put("c", "memory/notes.md", "Lunch spot list", { ...shared, sensitivity: "personal" });
    put("d", "memory/insight.md", "Prefers short replies", null);
    put("e", "sessions/x.jsonl", "chat text", shared, "sessions");
    put("f", "MEMORY.md", "working memory", shared);
  });

  it("returns only explicitly normal memories whose text is still normal", () => {
    const kept = filterGuestResults(db, [
      hit("memory/stack.md"),
      hit("memory/health.md"),
      hit("memory/notes.md"),
      hit("memory/insight.md"),
      hit("sessions/x.jsonl", "sessions"),
      hit("MEMORY.md"),
      hit("memory/missing.md"),
    ]);
    expect(kept.map((r) => r.path)).toEqual(["memory/stack.md"]);
  });

  it("lets a guest read a file only when every memory in it is safe", () => {
    expect(guestMayReadPath(db, "memory/stack.md")).toBe(true);
    expect(guestMayReadPath(db, "./memory/stack.md")).toBe(true);
    expect(guestMayReadPath(db, "memory/health.md")).toBe(false);
    expect(guestMayReadPath(db, "MEMORY.md")).toBe(false);
    expect(guestMayReadPath(db, "memory/unknown.md")).toBe(false);
    put("g", "memory/stack.md", "hidden", { sensitivity: "normal", accessScope: "private" });
    expect(guestMayReadPath(db, "memory/stack.md")).toBe(false);
    expect(filterGuestResults(db, [hit("memory/stack.md")])).toEqual([]);
  });

  it.each([
    {},
    { accessScope: "private" },
    { accessScope: "other" },
    { accessScope: "shared", lifespanPolicy: "ttl", ttlMs: 1 },
  ])("blocks missing or invalid grants and elapsed TTLs %o", (policy) => {
    const path = "memory/restricted.md";
    put("g", path, "Project schedule", { sensitivity: "normal", ...policy });
    db.exec("UPDATE chunks SET created_at=1 WHERE id='g'");
    expect(filterGuestResults(db, [hit(path)])).toEqual([]);
    expect(guestMayReadPath(db, path)).toBe(false);
  });

  it("checks the current snippet and the whole file, including edits outside the requested lines", () => {
    const path = "memory/stack.md";
    const content = "The repo uses pnpm and vitest";
    const match = { ...hit(path), snippet: "uses pnpm" };
    expect(filterGuestResults(db, [match, { ...match, snippet: "old text" }])).toEqual([match]);
    expect(guestMayReadPath(db, path, content)).toBe(false);
    db.prepare("INSERT INTO files(path,hash,mtime,size) VALUES(?,?,0,?)").run(
      path,
      hashText(content),
      content.length,
    );
    expect(guestMayReadPath(db, path, content)).toBe(true);
    expect(guestMayReadPath(db, path, content + "\nUnreviewed")).toBe(false);
  });
});
