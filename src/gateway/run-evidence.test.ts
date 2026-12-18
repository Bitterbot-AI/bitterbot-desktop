import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  beginEvidence,
  finishEvidence,
  noteTool,
  listEvidence,
  markEvidence,
  type RunEvidence,
} from "./run-evidence.js";
let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "bb-runs-"));
  vi.stubEnv("BITTERBOT_STATE_DIR", dir);
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await fs.rm(dir, { recursive: true, force: true });
});
const binding = { sessionId: "private-id", projectId: "private-project" };
const row = (): RunEvidence => ({
  ...binding,
  sessionKey: "session",
  runId: "test",
  mode: "review",
  started: Date.now(),
  state: "started",
  images: 2,
  tools: 0,
  errors: 0,
});
const lookup = () => binding;
it("only returns owner metadata for the matching session and project, never stale, duplicated or deleted rows", () => {
  const r = row();
  expect(beginEvidence(r)).toBe(true);
  expect(beginEvidence(row())).toBe(false);
  noteTool("test", true);
  finishEvidence("test", "reply");
  finishEvidence("test", "failed");
  const results = listEvidence(lookup);
  expect(results).toHaveLength(1);
  expect(results[0]).toMatchObject({
    state: "reply",
    mode: "review",
    errors: 1,
    tools: 1,
    images: 2,
  });
  expect(JSON.stringify(results)).not.toContain("private-");
  expect(listEvidence(() => ({ sessionId: "private-id" }))).toEqual([]);
  expect(listEvidence(() => ({ ...binding, sessionId: "other" }))).toEqual([]);
  expect(
    listEvidence(() => {
      throw Error("no access");
    }),
  ).toEqual([]);
  expect(markEvidence(lookup, "other", "test", "delete")).toBe(false);
  expect(markEvidence(lookup, "session", "test", "yes")).toBe(true);
  expect(listEvidence(lookup)[0]).toMatchObject({ seen: true, feedback: "yes" });
  expect(markEvidence(lookup, "session", "test", "delete")).toBe(true);
  expect(listEvidence(lookup)).toEqual([]);
});
it("expires receipts and does not resume work on a new gateway process", async () => {
  const r = row();
  expect(beginEvidence(r)).toBe(true);
  vi.resetModules();
  const fresh = await import("./run-evidence.js");
  expect(fresh.listEvidence(lookup)[0].state).toBe("check");
  finishEvidence("test", "stopped");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(r.started + 7 * 86400_000);
  expect(listEvidence(lookup)).toEqual([]);
});
