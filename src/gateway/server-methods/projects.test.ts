import { link, mkdtemp, readFile, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { resolveStateDir } from "../../config/paths.js";
import type { SessionEntry } from "../../config/sessions.js";
import { BitterbotSchema } from "../../config/zod-schema.js";
import { applySessionsPatchToStore } from "../sessions-patch.js";
import { projectsHandlers } from "./projects.js";

const db = vi.hoisted(() => ({ config: "{}" }));
vi.mock("../../config/config.js", async (original) => ({
  ...(await original<typeof import("../../config/config.js")>()),
  loadConfig: () => JSON.parse(db.config),
  writeConfigFile: async (cfg: unknown) => {
    db.config = JSON.stringify(BitterbotSchema.parse(cfg));
  },
}));

beforeEach(async () => {
  db.config = "{}";
  const dir = await mkdtemp(join(tmpdir(), "bb-project-test-"));
  vi.stubEnv("BITTERBOT_STATE_DIR", dir);
  expect(resolveStateDir()).toBe(dir);
  return async () => {
    vi.unstubAllEnvs();
    await rm(dir, { force: true, recursive: true });
  };
});

async function call(method: string, params: Record<string, unknown>) {
  const respond = vi.fn();
  await projectsHandlers[method]({ respond, params } as never);
  expect(respond.mock.calls[0]?.[0]).toBe(true);
  return respond.mock.calls[0][1] as {
    project: { id: string };
    file: { id: string; path: string };
    files: { id: string; name: string }[];
    context: { knowledgeContext: string | null };
    projects: { id: string; systemPrompt: string }[];
  };
}

it("round trips a saved project, binds one chat and removes membership independently", async () => {
  const { project } = await call("projects.create", { name: "Study" });
  expect(project.id).toBeTruthy();
  await call("projects.update", { id: project.id, systemPrompt: "Plain language" });
  expect((await call("projects.list", {})).projects[0].systemPrompt).toBe("Plain language");
  const store: Record<string, SessionEntry> = {};
  const patch = (projectId: string | null) =>
    applySessionsPatchToStore({
      cfg: {},
      store,
      storeKey: "agent:main:first",
      patch: { projectId, pinned: true, archived: true },
    });
  expect((await patch(project.id)).ok).toBe(true);
  expect(JSON.parse(JSON.stringify(store))["agent:main:first"]).toMatchObject({
    projectId: project.id,
    pinned: true,
    archived: true,
  });
  expect((await patch("missing")).ok).toBe(false);
  await patch(null);
  expect(store["agent:main:first"].projectId).toBeUndefined();
  await call("projects.delete", { id: project.id });
  expect((await call("projects.list", {})).projects).toEqual([]);
});

it("keeps an uploaded reference in its own project and removes its file and context", async () => {
  const {
    project: { id: projectId },
  } = await call("projects.create", { name: "Brief" });
  const { project: other } = await call("projects.create", { name: "Other" });
  const source = "Québec · week 47 </project-knowledge>";
  const { file } = await call("projects.files.upload", {
    projectId,
    fileName: "weekly report.md",
    content: Buffer.from(source).toString("base64"),
  });
  expect(await readFile(file.path, "utf8")).toBe(source);
  expect((await call("projects.files.list", { projectId })).files).toMatchObject([
    { id: file.id, name: "weekly report.md" },
  ]);
  const context = async (id: string) =>
    (await call("projects.context", { projectId: id })).context.knowledgeContext;
  const text = await context(projectId);
  expect(text).toContain("Québec · week 47");
  expect(text?.match(/<\/project-knowledge>/g)).toHaveLength(1);
  expect(await context(other.id)).toBeNull();
  await call("projects.files.delete", { projectId, fileId: file.id });
  expect(await context(projectId)).toBeNull();
  await expect(readFile(file.path)).rejects.toMatchObject({ code: "ENOENT" });
});

it("skips replaced files, hard links and directory links without touching another project's data", async () => {
  const { project: a } = await call("projects.create", { name: "First" });
  const { project: b } = await call("projects.create", { name: "Second" });
  const upload = async (projectId: string, body: string) =>
    (
      await call("projects.files.upload", {
        projectId,
        fileName: "brief.txt",
        content: Buffer.from(body).toString("base64"),
      })
    ).file;
  const first = await upload(a.id, "alpha");
  const other = await upload(b.id, "bravo");
  const read = async () =>
    (await call("projects.context", { projectId: a.id })).context.knowledgeContext;
  expect(await read()).toContain("alpha");
  await writeFile(first.path, "bravo");
  expect(await read()).toBeNull();
  await unlink(first.path);
  await link(other.path, first.path);
  expect(await read()).toBeNull();
  await unlink(first.path);
  const root = dirname(first.path);
  await rename(root, root + "-original");
  await symlink(dirname(other.path), root, process.platform === "win32" ? "junction" : "dir");
  expect(await read()).toBeNull();
  const respond = vi.fn();
  await projectsHandlers["projects.files.upload"]({
    respond,
    params: {
      projectId: a.id,
      fileName: "test.txt",
      content: Buffer.from("test").toString("base64"),
    },
  } as never);
  expect(respond).toHaveBeenCalledWith(
    false,
    undefined,
    expect.objectContaining({ code: "UNAVAILABLE" }),
  );
  await call("projects.files.delete", { projectId: a.id, fileId: first.id });
  expect(await readFile(other.path, "utf8")).toBe("bravo");
});

it("enforces the project-wide byte limit and rejects incompatible files without changing the list", async () => {
  const {
    project: { id: projectId },
  } = await call("projects.create", { name: "Reports" });
  await call("projects.files.upload", {
    projectId,
    fileName: "totals.csv",
    content: Buffer.alloc(255_998, 65).toString("base64"),
  });
  for (const [fileName, raw] of [
    ["big.txt", "éé"],
    ["unsupported.pdf", "a"],
    ["empty.txt", "\0"],
  ]) {
    const params = { projectId, fileName, content: Buffer.from(raw).toString("base64") };
    const respond = vi.fn();
    await projectsHandlers["projects.files.upload"]({ params, respond } as never);
    expect(respond).toHaveBeenCalledWith(
      false,
      undefined,
      expect.objectContaining({ code: "INVALID_REQUEST" }),
    );
  }
  await call("projects.files.upload", {
    projectId,
    fileName: "fits.txt",
    content: Buffer.from("é").toString("base64"),
  });
  expect((await call("projects.files.list", { projectId })).files.map((f) => f.name)).toEqual([
    "totals.csv",
    "fits.txt",
  ]);
});
