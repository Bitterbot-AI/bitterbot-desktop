import { link, mkdtemp, readFile, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { createBitterbotCodingTools } from "../../agents/agent-tools.js";
import { resolveProjectTurn } from "../../agents/project-turn.js";
import { resolveStateDir } from "../../config/paths.js";
import type { SessionEntry } from "../../config/sessions.js";
import { resolveSessionFilePath, resolveStorePath } from "../../config/sessions/paths.js";
import { saveSessionStore } from "../../config/sessions/store.js";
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
  vi.stubEnv("BITTERBOT_USAGE_LEDGER", "0");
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
  expect(store["agent:main:first"].sessionId).toMatch(/^project-/);
  expect(JSON.parse(JSON.stringify(store))["agent:main:first"]).toMatchObject({
    projectId: project.id,
    pinned: true,
    archived: true,
  });
  expect((await patch("missing")).ok).toBe(false);
  await patch(null);
  expect(store["agent:main:first"].projectId).toBeUndefined();
  expect(store["agent:main:first"].excludeFromPersonalMemory).toBe(true);
  await call("projects.delete", { id: project.id });
  expect((await call("projects.list", {})).projects).toEqual([]);
});

it.each(["agent:main:cron:weekly", "agent:main:subagent:other", "agent:main:a2a-task:foreign"])(
  "does not bind a background session to a project (%s)",
  async (storeKey) => {
    const { project } = await call("projects.create", { name: "A" });
    const store = {};
    const result = await applySessionsPatchToStore({
      cfg: {},
      store,
      storeKey,
      patch: { projectId: project.id },
    });
    expect(result.ok).toBe(false);
    expect(store).toEqual({});
  },
);

it("blocks moving an active chat and keeps its transcript private after a move and store pruning", async () => {
  const { sessionsHandlers } = await import("./sessions.js");
  const { listSessionFilesForAgent } = await import("../../memory/session-files.js");
  const { project } = await call("projects.create", { name: "Brief" });
  const storePath = resolveStorePath();
  const key = "agent:main:chat-old";
  const sessionId = "old-uuid";
  const file = resolveSessionFilePath(sessionId);
  await saveSessionStore(storePath, { [key]: { sessionId, updatedAt: Date.now() } });
  await writeFile(file, "");
  const move = async (busy: boolean) => {
    const respond = vi.fn();
    const chatAbortControllers = new Map();
    if (busy) chatAbortControllers.set("run", { sessionId, sessionKey: key });
    await sessionsHandlers["sessions.patch"]({
      params: { key, projectId: project.id },
      respond,
      context: { chatAbortControllers },
    } as never);
    return respond.mock.calls[0][0];
  };
  expect(await move(true)).toBe(false);
  expect(await listSessionFilesForAgent("main")).toContain(file);
  expect(await move(false)).toBe(true);
  await saveSessionStore(storePath, {});
  expect(await listSessionFilesForAgent("main")).not.toContain(file);
});

async function projectFixture() {
  const { project } = await call("projects.create", {
    name: "Blue",
    systemPrompt: "Answer in French.",
  });
  const { project: other } = await call("projects.create", { name: "Green" });
  const upload = async (projectId: string, content: string) =>
    (
      await call("projects.files.upload", {
        projectId,
        fileName: "shared.md",
        content: Buffer.from(content).toString("base64"),
      })
    ).file;
  const file = await upload(project.id, "first\nblueberry 428\nlast");
  const foreign = await upload(other.id, "forbidden greenhouse 749");
  const storePath = resolveStorePath();
  const sessionKey = "agent:main:chat-one";
  const sessionId = "project-123";
  const bind = async (projectId: string) =>
    saveSessionStore(storePath, { [sessionKey]: { sessionId, projectId, updatedAt: Date.now() } });
  await bind(project.id);
  const turn = {
    sessionKey,
    sessionId,
    projectId: project.id,
    sessionFile: resolveSessionFilePath(sessionId),
  };
  const scope = await resolveProjectTurn(turn);
  if (!scope) throw new Error("Expected a private project turn");
  return { file, other, foreign, scope, turn, bind };
}

it("only exposes read-only tools for the saved project and honors stricter tool policies", async () => {
  const { scope, turn, file, other, foreign } = await projectFixture();
  expect(scope.prompt).toContain("Answer in French.");
  expect(scope.prompt).toContain("blueberry 428");
  expect(scope.prompt).not.toContain("greenhouse");
  expect(scope.prompt).not.toContain(resolveStateDir());
  const tools = createBitterbotCodingTools({ sessionKey: turn.sessionKey, project: scope });
  expect(tools.map((tool) => tool.name)).toEqual(["memory_search", "memory_get"]);
  expect(
    createBitterbotCodingTools({ project: scope, config: { tools: { deny: ["memory_get"] } } }).map(
      (tool) => tool.name,
    ),
  ).toEqual(["memory_search"]);
  expect(
    createBitterbotCodingTools({
      project: scope,
      sessionKey: turn.sessionKey,
      config: {
        agents: { defaults: { sandbox: { mode: "all" } } },
        tools: { sandbox: { tools: { allow: ["memory_get", "exec"], deny: ["memory_search"] } } },
      },
    }).map((tool) => tool.name),
  ).toEqual(["memory_get"]);
  const handle = `project/${turn.projectId}/${file.id}`;
  expect((await tools[0].execute("q", { query: "blueberry" })).details).toMatchObject({
    results: [{ path: handle, source: "project", name: "shared.md" }],
  });
  expect((await tools[0].execute("q", { query: "greenhouse" })).details).toEqual({ results: [] });
  expect(
    (await tools[1].execute("read", { path: handle, from: 2, lines: 1 })).details,
  ).toMatchObject({ text: "blueberry 428" });
  for (const path of [
    "MEMORY.md",
    "../sessions/private.jsonl",
    file.path,
    foreign.path,
    `project/${other.id}/${foreign.id}`,
  ]) {
    expect((await tools[1].execute("deny", { path })).details).toEqual({
      error: "Project reference unavailable",
    });
  }
  await writeFile(file.path, "x".repeat(Buffer.byteLength("first\nblueberry 428\nlast")));
  expect((await tools[1].execute("deny", { path: handle })).details).toHaveProperty("error");
});

it("rejects a stale, forged or omitted binding before dispatch and again before tool reads", async () => {
  const { scope, turn, other, bind } = await projectFixture();
  for (const overrides of [
    { projectId: undefined },
    { projectId: other.id },
    { sessionId: "different" },
    { sessionFile: "other.jsonl" },
  ]) {
    await expect(resolveProjectTurn({ ...turn, ...overrides })).rejects.toThrow(
      "Project unavailable",
    );
  }
  const tools = createBitterbotCodingTools({ project: scope });
  await bind(other.id);
  await expect(resolveProjectTurn(turn)).rejects.toThrow("Project unavailable");
  await expect(tools[0].execute("q", { query: "blueberry" })).rejects.toThrow(
    "Project unavailable",
  );
});

it("centers excerpts on matches inside long reference lines", async () => {
  const { turn } = await projectFixture();
  const content = "x".repeat(1000) + "\n" + "y".repeat(2000) + " anchor";
  await call("projects.files.upload", {
    projectId: turn.projectId,
    fileName: "long.txt",
    content: Buffer.from(content).toString("base64"),
  });
  const project = await resolveProjectTurn(turn);
  const [search] = createBitterbotCodingTools({ project });
  expect((await search.execute("find", { query: "anchor" })).details).toMatchObject({
    results: [{ startLine: 2, snippet: expect.stringContaining("anchor") }],
  });
});

it("revokes tool access when a reference is removed during a turn", async () => {
  const { scope, turn, file } = await projectFixture();
  const tools = createBitterbotCodingTools({ project: scope });
  await call("projects.files.delete", { projectId: turn.projectId, fileId: file.id });
  await expect(tools[0].execute("q", { query: "blueberry" })).rejects.toThrow(
    "Project unavailable",
  );
  const refreshed = await resolveProjectTurn(turn);
  expect(refreshed?.prompt).not.toContain("blueberry");
  expect(createBitterbotCodingTools({ project: refreshed })).toEqual([]);
});

it("runs a complete project reply with a scripted model and no owner bootstrap or host tools", async () => {
  const { turn } = await projectFixture();
  // Force on-demand lookup. The model must only see the answer after calling the tool.
  const config = JSON.parse(db.config);
  config.projects.list[0].knowledgeBase.ragThresholdTokens = 1;
  db.config = JSON.stringify(config);
  const { SCRIPTED_API, SCRIPTED_PROVIDER, CONTRACT_API_KEY, ScriptedModel } =
    await import("../../agents/runtime/contract/scripted-model.js");
  const { getReplyFromConfig } = await import("../../auto-reply/reply/get-reply.js");
  const { mkdir } = await import("node:fs/promises");
  const workspace = join(resolveStateDir(), "workspace");
  await mkdir(workspace, { recursive: true });
  await writeFile(join(workspace, "MEMORY.md"), "personal-watermelon-842");
  await writeFile(join(workspace, "AGENTS.md"), "private-bootstrap-437");
  const script = new ScriptedModel([
    {
      kind: "tools",
      calls: [{ id: "find_1", name: "memory_search", args: { query: "blueberry" } }],
    },
    { kind: "text", text: "Blueberry found." },
  ]);
  try {
    const cfg = {
      models: {
        providers: {
          [SCRIPTED_PROVIDER]: {
            api: SCRIPTED_API,
            apiKey: CONTRACT_API_KEY,
            baseUrl: script.model.baseUrl,
            models: [
              {
                id: script.model.id,
                name: "scripted",
                reasoning: false,
                input: ["text"],
                cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
                contextWindow: 200000,
                maxTokens: 8000,
              },
            ],
          },
        },
      },
      agents: {
        defaults: {
          model: { primary: SCRIPTED_PROVIDER + "/" + script.model.id },
          workspace,
          runtime: { engine: "bitterbot" },
        },
      },
    } as unknown as import("../../config/config.js").BitterbotConfig;
    const reply = await getReplyFromConfig(
      {
        Body: "Look up blueberry.",
        SessionKey: turn.sessionKey,
        Provider: "webchat",
        Surface: "webchat",
        ChatType: "direct",
        CommandAuthorized: false,
      },
      { projectId: turn.projectId },
      cfg,
    );
    expect(JSON.stringify(reply)).toContain("Blueberry found.");
    expect(script.calls).toHaveLength(2);
    for (const call of script.calls) {
      expect(call.tools.toSorted()).toEqual(["memory_get", "memory_search"]);
      expect(call.systemPrompt).toContain("Answer in French.");
      expect(call.systemPrompt).not.toContain("blueberry 428");
      expect(JSON.stringify(call)).not.toMatch(/personal-watermelon|private-bootstrap|greenhouse/);
    }
    expect(script.calls[1].messages.join(" ")).toContain("blueberry 428");
  } finally {
    script.dispose();
  }
}, 120000);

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
