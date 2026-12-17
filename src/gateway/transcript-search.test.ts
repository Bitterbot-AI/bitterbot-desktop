import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect } from "vitest";
import { matchTranscript, searchTranscripts } from "./transcript-search.js";
it("indexes visible content and counts hidden rows for jumping to an old passage", () => {
  const rows = [
    { message: { role: "user", content: "Title" } },
    { type: "compaction" },
    { message: { role: "tool", content: "secret" } },
    {
      message: {
        role: "assistant",
        content: [
          { type: "thinking", text: "secret" },
          { type: "text", text: "Crossover on Friday" },
        ],
      },
    },
  ]
    .map((r) => JSON.stringify(r))
    .join("\n");
  expect(matchTranscript(rows, "crossover")).toEqual({
    title: "Title",
    match: { through: 4, snippet: "Crossover on Friday" },
  });
  expect(matchTranscript(rows, "secret").match).toBeUndefined();
});
it("labels incomplete coverage and retains searchable archived titles", async () => {
  const row = {
    key: "a",
    kind: "direct" as const,
    label: "Old report",
    updatedAt: 0,
    archived: true,
  };
  expect(await searchTranscripts("report", [row], () => [])).toMatchObject({
    incomplete: true,
    results: [{ archived: true, key: "a" }],
  });
});
it("jumps to a hit outside both the first 100 chats and the last 200 messages", async () => {
  const dir = await mkdtemp(join(tmpdir(), "search-fixture-"));
  try {
    const file = join(dir, "fixture.jsonl");
    const lines = Array.from({ length: 240 }, (_, i) =>
      JSON.stringify({ message: { role: "assistant", content: i === 5 ? "crossover" : "later" } }),
    );
    await writeFile(file, lines.join("\n"));
    const rows = Array.from({ length: 102 }, (_, i) => ({
      kind: "direct" as const,
      key: String(i),
      updatedAt: 0,
    }));
    const result = await searchTranscripts("crossover", rows, (row) =>
      row.key === "101" ? [file] : [],
    );
    expect(result.results).toMatchObject([{ key: "101", through: 6 }]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
