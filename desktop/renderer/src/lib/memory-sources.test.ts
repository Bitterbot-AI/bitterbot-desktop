import { it, expect } from "vitest";
import { memorySources } from "./memory-sources";
const hit = {
  source: "memory",
  path: "memory/notes.md",
  startLine: 2,
  snippet: "Original\n\nSource: notes.md#L2",
};
const call = {
  name: "memory_search",
  isSuccess: true,
  result: JSON.stringify({
    results: [hit, hit, null, { source: "private", path: "x", snippet: "x" }],
  }),
};
it("reports retrieved snippets once with their recorded paths", () => {
  expect(memorySources(call)).toEqual([
    { source: "memory", path: hit.path, line: 2, snippet: "Original", superseded: false },
  ]);
});
it("retains a project reference's file name and keeps it separate from personal memory", () => {
  const result = JSON.stringify({
    results: [{ ...hit, source: "project", name: "report.md", path: "project/id/file" }],
  });
  expect(memorySources({ ...call, result })).toMatchObject([
    { source: "project", name: "report.md", path: "project/id/file", line: 2 },
  ]);
});
it("rejects unrelated, unsuccessful, oversized, and malformed data", () => {
  for (const patch of [
    { name: "exec" },
    { isSuccess: false },
    { result: "not JSON" },
    { result: " ".repeat(500001) },
  ])
    expect(memorySources({ ...call, ...patch })).toEqual([]);
});
it("marks superseded results and bounds large outputs", () => {
  const results = Array.from({ length: 25 }, (_, i) => ({
    ...hit,
    startLine: i + 1,
    superseded: [{ key: "city" }],
  }));
  const sources = memorySources({ ...call, result: JSON.stringify({ results }) });
  expect(sources).toHaveLength(20);
  expect(sources.every((s) => s.superseded)).toBe(true);
});
