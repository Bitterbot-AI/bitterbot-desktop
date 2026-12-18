import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fileHistory, saveLocalFile, revisionOf, conflict } from "./file-revisions.js";

let dir: string, root: string, target: string;
vi.mock("../../config/config.js", () => ({ loadConfig: () => ({}) }));
vi.mock("../../agents/agent-scope.js", () => ({ resolveAgentWorkspaceDir: () => root }));
const { workspaceHandlers } = await import("./workspace.js");
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "bb-revisions-"));
  root = path.join(dir, "workspace");
  vi.stubEnv("BITTERBOT_STATE_DIR", dir);
  await fs.mkdir(root);
  target = path.join(root, "report.csv");
  await fs.writeFile(target, "first");
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await fs.rm(dir, { recursive: true, force: true });
});
const first = revisionOf("first");
const save = () => saveLocalFile({ target, root, content: "second", expected: first, keep: true });
it("serializes competing editors, shows one prior version and restores as another save", async () => {
  const results = await Promise.allSettled([save(), save()]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(results.find((r) => r.status === "rejected")?.reason.message).toBe(conflict);
  const previous = await fileHistory(root, target);
  expect(previous?.content).toBe("first");
  expect(previous?.retained).toBe(true);
  const result = await saveLocalFile({
    target,
    root,
    expected: revisionOf("second"),
    restoreId: previous!.id,
    keep: true,
  });
  expect(result.action).toBe("restore");
  expect(result.id).not.toBe(previous?.id);
  expect(await fs.readFile(target, "utf8")).toBe("first");
  const next = await fileHistory(root, target);
  expect(next?.content).toBe("second");
  await expect(fileHistory(root, target, previous!.id)).rejects.toThrow(conflict);
  await fileHistory(root, target, next!.id);
  expect(await fileHistory(root, target)).toBeNull();
});
it("never restores old copies across paths, after an outside edit, or after expiry", async () => {
  const saved = await save();
  const copy = path.join(root, "other.csv");
  await fs.copyFile(target, copy);
  await expect(
    saveLocalFile({ root, target: copy, expected: saved.revision, restoreId: saved.id }),
  ).rejects.toThrow(conflict);
  await fs.writeFile(target, "external");
  expect(await fileHistory(root, target)).toBeNull();
  await expect(
    saveLocalFile({ target, root, expected: saved.revision, restoreId: saved.id }),
  ).rejects.toThrow(conflict);
  await fs.writeFile(target, "second");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(saved.at + 7 * 86400_000);
  expect(await fileHistory(root, target)).toBeNull();
});
it("refuses sensitive and oversized copies without changing the file", async () => {
  for (const content of ["password=123", "x".repeat(131073)]) {
    await expect(
      saveLocalFile({ target, root, content, expected: first, keep: true }),
    ).rejects.toThrow(/Cannot keep/);
  }
  await expect(
    saveLocalFile({ root, target: path.join(dir, "outside"), content: "x" }),
  ).rejects.toThrow(/Outside/);
  expect(await fs.readFile(target, "utf8")).toBe("first");
});
it("binds a missing agent file to first creation and keeps guard hooks behind the conflict check", async () => {
  const agent = path.join(root, "GENOME.md");
  const beforeWrite = vi.fn();
  const create = () =>
    saveLocalFile({ target: agent, root, content: "hello", expected: "missing", beforeWrite });
  await create();
  await expect(create()).rejects.toThrow(conflict);
  expect(beforeWrite).toHaveBeenCalledTimes(1);
  expect(await fileHistory(root, agent)).toBeNull();
});
it("distinguishes an unchanged checked save, an actual write, and a refused stale save over RPC", async () => {
  async function call(params: Record<string, unknown>) {
    const respond = vi.fn();
    await workspaceHandlers["workspace.save"]({
      respond,
      params: { path: "report.csv", ...params },
    } as never);
    return respond.mock.calls[0];
  }
  expect((await call({ content: "oops" }))[0]).toBe(false);
  expect((await call({ content: "first", expectedRevision: first }))[1]).toMatchObject({
    written: false,
    receipt: { action: "unchanged" },
  });
  expect((await call({ content: "second", expectedRevision: first }))[1]).toMatchObject({
    written: true,
    receipt: { before: first, retained: false },
  });
  expect((await call({ content: "stale", expectedRevision: first }))[2].code).toBe("CONFLICT");
  expect(await fs.readFile(target, "utf8")).toBe("second");
});
