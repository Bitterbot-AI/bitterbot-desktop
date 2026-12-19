import { expect, it } from "vitest";
import { quietResult, resultIsQuiet } from "./quiet-results.js";
it("suppresses one exact stale fact for an hour in one session, preserving corrections and other sources", () => {
  const key = "agent:work:1";
  const hit = { source: "memory", path: "a", snippet: "Reports on Friday" };
  quietResult(key, hit.path, hit.snippet, true, 100);
  expect(resultIsQuiet(key, hit, 101)).toBe(true);
  expect(resultIsQuiet(key, hit, 3600100)).toBe(false);
  expect(resultIsQuiet(key, { ...hit, snippet: "Reports on Thursday" }, 101)).toBe(false);
  expect(resultIsQuiet(key, { ...hit, source: "project" }, 101)).toBe(false);
  expect(resultIsQuiet("agent:work:2", hit, 101)).toBe(false);
  quietResult(key, hit.path, hit.snippet, false, 102);
  expect(resultIsQuiet(key, hit, 103)).toBe(false);
  expect(() => quietResult("", hit.path, hit.snippet, true)).toThrow();
});
