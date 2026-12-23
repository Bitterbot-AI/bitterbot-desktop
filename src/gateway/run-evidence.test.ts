import { spawnSync } from "node:child_process";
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
  recordedDelivery,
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
  expect(recordedDelivery("session", "test", binding)).toBe("ok");
  expect(recordedDelivery("wrong", "test", binding)).toBe("unknown");
  expect(recordedDelivery("session", "test", { sessionId: binding.sessionId })).toBe("unknown");
  expect(recordedDelivery("session", "test", { ...binding, sessionId: "new" })).toBe("unknown");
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
  expect(recordedDelivery("session", "test", binding)).toBe("unknown");
  expect(listEvidence(lookup)).toEqual([]);
});
it("expires receipts and does not resume work on a new gateway process", async () => {
  const r = row();
  expect(beginEvidence(r)).toBe(true);
  vi.resetModules();
  const fresh = await import("./run-evidence.js");
  expect(fresh.recordedDelivery("session", "test", binding)).toBe("unknown");
  expect(fresh.listEvidence(lookup)[0].state).toBe("check");
  finishEvidence("test", "stopped");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(r.started + 7 * 86400_000);
  expect(fresh.recordedDelivery("session", "test", binding)).toBe("unknown");
  expect(listEvidence(lookup)).toEqual([]);
});

it.each([
  ["stopped", "unknown"],
  ["failed", "error"],
  ["check", "unknown"],
  ["reply", "ok"],
] as const)(
  "recovers only the actual %s outcome after losing all in-memory state",
  async (state, status) => {
    expect(beginEvidence(row())).toBe(true);
    finishEvidence("test", state);
    vi.resetModules();
    const restarted = await import("./run-evidence.js");
    expect(restarted.recordedDelivery("session", "test", binding)).toBe(status);
    expect(restarted.beginEvidence(row())).toBe(false);
  },
);
it("does not substitute a schedule receipt for a chat delivery", () => {
  expect(beginEvidence({ ...row(), source: "schedule" })).toBe(true);
  finishEvidence("test", "reply");
  expect(recordedDelivery("session", "test", binding)).toBe("unknown");
});

it.each([true, false])("crashes before acknowledgment with a committed result = %s", (saved) => {
  // No afterEach/finally runs in the worker. Its SQLite commit must be enough.
  const child = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      `
    import {beginEvidence,finishEvidence} from "./src/gateway/run-evidence.ts";
    if(!beginEvidence(${JSON.stringify(row())})) process.exit(1);
    if(${saved}) finishEvidence("test","reply");
    process.exit(73);
  `,
    ],
    { encoding: "utf8", timeout: 30000, env: { ...process.env, BITTERBOT_STATE_DIR: dir } },
  );
  expect(child.status, child.stderr).toBe(73);
  expect(recordedDelivery("session", "test", binding)).toBe(saved ? "ok" : "unknown");
  expect(beginEvidence(row())).toBe(false);
  expect(listEvidence(lookup)).toHaveLength(1);
});
