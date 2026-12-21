import { beforeEach, describe, expect, it, vi } from "vitest";

let backend = "builtin" as const;
let searchImpl: () => Promise<unknown[]> = async () => [
  {
    path: "MEMORY.md",
    startLine: 5,
    endLine: 7,
    score: 0.9,
    snippet: "@@ -5,3 @@\nAssistant: noted",
    source: "memory" as const,
  },
];
let readFileImpl: () => Promise<string> = async () => "";

const stubManager = {
  search: vi.fn(async () => await searchImpl()),
  guestSearch: vi.fn(async () => [] as unknown[]),
  guestMayRead: vi.fn((relPath: string) => relPath === "memory/public.md"),
  readFile: vi.fn(async () => await readFileImpl()),
  status: () => ({
    backend,
    files: 1,
    chunks: 1,
    dirty: false,
    workspaceDir: "/workspace",
    dbPath: "/workspace/.memory/index.sqlite",
    provider: "builtin",
    model: "builtin",
    requestedProvider: "builtin",
    sources: ["memory" as const],
    sourceCounts: [{ source: "memory" as const, files: 1, chunks: 1 }],
  }),
  sync: vi.fn(),
  probeVectorAvailability: vi.fn(async () => true),
  close: vi.fn(),
};

vi.mock("../../memory/index.js", () => {
  return {
    getMemorySearchManager: async () => ({ manager: stubManager }),
  };
});

import {
  createMemoryExpandTool,
  createMemoryGetTool,
  createMemoryPinTool,
  createMemorySearchTool,
} from "./memory-tool.js";

beforeEach(() => {
  backend = "builtin";
  searchImpl = async () => [
    {
      path: "MEMORY.md",
      startLine: 5,
      endLine: 7,
      score: 0.9,
      snippet: "@@ -5,3 @@\nAssistant: noted",
      source: "memory" as const,
    },
  ];
  readFileImpl = async () => "";
  vi.clearAllMocks();
});

describe("memory search citations", () => {
  it("requests answer evidence and cites only the selected transcript lines", async () => {
    searchImpl = async () => [
      {
        path: "sessions/trip.jsonl",
        startLine: 3,
        endLine: 17,
        turnLines: [3, 17],
        score: 0.8,
        snippet: "User: Monday.\nUser: Moved to Friday.",
        source: "sessions",
      },
    ];
    const tool = createMemorySearchTool({
      config: {
        memory: { citations: "on" as const },
        agents: { list: [{ id: "main", default: true }] },
      },
      agentSessionKey: "agent:main:main",
    });
    if (!tool) throw Error("tool missing");
    const response = await tool.execute("turns", { query: "When is my trip?" });
    expect(stubManager.search).toHaveBeenLastCalledWith(
      "When is my trip?",
      expect.objectContaining({
        sessionKey: "agent:main:main",
        caller: "memory_search",
      }),
    );
    expect(response.details).toMatchObject({
      results: [
        {
          citation: "sessions/trip.jsonl#L3, sessions/trip.jsonl#L17",
        },
      ],
    });
  });

  it("appends source information when citations are enabled", async () => {
    backend = "builtin";
    const cfg = {
      memory: { citations: "on" as const },
      agents: { list: [{ id: "main", default: true }] },
    };
    const tool = createMemorySearchTool({ config: cfg });
    if (!tool) {
      throw new Error("tool missing");
    }
    const result = await tool.execute("call_citations_on", { query: "notes" });
    const details = result.details as { results: Array<{ snippet: string; citation?: string }> };
    expect(details.results[0]?.snippet).toMatch(/Source: MEMORY.md#L5-L7/);
    expect(details.results[0]?.citation).toBe("MEMORY.md#L5-L7");
  });

  it("leaves snippet untouched when citations are off", async () => {
    backend = "builtin";
    const cfg = {
      memory: { citations: "off" as const },
      agents: { list: [{ id: "main", default: true }] },
    };
    const tool = createMemorySearchTool({ config: cfg });
    if (!tool) {
      throw new Error("tool missing");
    }
    const result = await tool.execute("call_citations_off", { query: "notes" });
    const details = result.details as { results: Array<{ snippet: string; citation?: string }> };
    expect(details.results[0]?.snippet).not.toMatch(/Source:/);
    expect(details.results[0]?.citation).toBeUndefined();
  });

  it("honors auto mode for direct chats", async () => {
    const cfg = {
      memory: { citations: "auto" as const },
      agents: { list: [{ id: "main", default: true }] },
    };
    const tool = createMemorySearchTool({
      config: cfg,
      agentSessionKey: "agent:main:discord:dm:u123",
    });
    if (!tool) {
      throw new Error("tool missing");
    }
    const result = await tool.execute("auto_mode_direct", { query: "notes" });
    const details = result.details as { results: Array<{ snippet: string }> };
    expect(details.results[0]?.snippet).toMatch(/Source:/);
  });

  it("suppresses citations for auto mode in group chats", async () => {
    backend = "builtin";
    const cfg = {
      memory: { citations: "auto" as const },
      agents: { list: [{ id: "main", default: true }] },
    };
    const tool = createMemorySearchTool({
      config: cfg,
      agentSessionKey: "agent:main:discord:group:c123",
    });
    if (!tool) {
      throw new Error("tool missing");
    }
    const result = await tool.execute("auto_mode_group", { query: "notes" });
    const details = result.details as { results: Array<{ snippet: string }> };
    expect(details.results[0]?.snippet).not.toMatch(/Source:/);
  });
});

describe("memory tools", () => {
  it("does not throw when memory_search fails (e.g. embeddings 429)", async () => {
    searchImpl = async () => {
      throw new Error("openai embeddings failed: 429 insufficient_quota");
    };

    const cfg = { agents: { list: [{ id: "main", default: true }] } };
    const tool = createMemorySearchTool({ config: cfg });
    expect(tool).not.toBeNull();
    if (!tool) {
      throw new Error("tool missing");
    }

    const result = await tool.execute("call_1", { query: "hello" });
    expect(result.details).toEqual({
      results: [],
      disabled: true,
      error: "openai embeddings failed: 429 insufficient_quota",
    });
  });

  it("does not throw when memory_get fails", async () => {
    readFileImpl = async () => {
      throw new Error("path required");
    };

    const cfg = { agents: { list: [{ id: "main", default: true }] } };
    const tool = createMemoryGetTool({ config: cfg });
    expect(tool).not.toBeNull();
    if (!tool) {
      throw new Error("tool missing");
    }

    const result = await tool.execute("call_2", { path: "memory/NOPE.md" });
    expect(result.details).toEqual({
      path: "memory/NOPE.md",
      text: "",
      disabled: true,
      error: "path required",
    });
  });
});

describe("memory tools for a guest (PLAN-53 G2)", () => {
  const cfg = { agents: { list: [{ id: "main", default: true }] } };

  it("searches through the guest filter, never the full index", async () => {
    const tool = createMemorySearchTool({ config: cfg, memoryGuest: true });
    const result = await tool!.execute("g1", { query: "anything" });
    expect(stubManager.guestSearch).toHaveBeenCalledTimes(1);
    expect(result.details).not.toHaveProperty("provider");
    expect(result.details).not.toHaveProperty("fallback");
    expect(stubManager.search).not.toHaveBeenCalled();
    expect(
      (result.details as { results: unknown[]; canonical?: unknown }).canonical,
    ).toBeUndefined();
  });

  it("hides provider failures and local paths on guest searches and reads", async () => {
    const failure = new Error("host /private/index.sqlite");
    stubManager.guestSearch.mockRejectedValueOnce(failure);
    stubManager.guestMayRead.mockImplementationOnce(() => {
      throw failure;
    });
    const search = await createMemorySearchTool({ config: cfg, memoryGuest: true })!.execute("g5", {
      query: "anything",
    });
    const get = await createMemoryGetTool({ config: cfg, memoryGuest: true })!.execute("g6", {
      path: "memory/public.md",
    });
    for (const result of [search, get]) {
      expect(result.details).toMatchObject({ disabled: true });
      expect(JSON.stringify(result)).not.toContain("private/index.sqlite");
    }
  });

  it("reads only files the guest may see", async () => {
    const tool = createMemoryGetTool({ config: cfg, memoryGuest: true });
    const refused = await tool!.execute("g2", { path: "MEMORY.md" });
    expect((refused.details as { error?: string }).error).toMatch(/not the owner/);
    expect(stubManager.readFile).not.toHaveBeenCalled();
    await tool!.execute("g3", { path: "memory/public.md" });
    expect(stubManager.readFile).toHaveBeenCalledTimes(1);
    expect(stubManager.readFile).toHaveBeenCalledWith(
      expect.objectContaining({ guest: true, relPath: "memory/public.md" }),
    );
  });

  it("refuses raw transcripts and the facts ledger", async () => {
    const expand = await createMemoryExpandTool({ config: cfg, memoryGuest: true })!.execute("g4", {
      kind: "session",
      path: "s.jsonl",
      line: 1,
    });
    expect((expand.details as { error?: string }).error).toMatch(/not the owner/);
    // PLAN-55 Phase 1 review (item 10): the ledger tool is absent on a guest
    // turn, not listed with a refusal.
    expect(createMemoryPinTool({ config: cfg, memoryGuest: true })).toBeNull();
    expect(createMemoryPinTool({ config: cfg })).not.toBeNull();
  });

  it("leaves the owner's search untouched", async () => {
    await createMemorySearchTool({ config: cfg })!.execute("o1", { query: "notes" });
    expect(stubManager.search).toHaveBeenCalledTimes(1);
    expect(stubManager.guestSearch).not.toHaveBeenCalled();
  });
});

/**
 * PLAN-55 Phase 1: memory_pin carries evidence and scope, and an agent pin
 * that would replace a tier >= 2 belief is held, not written.
 */
describe("memory_pin evidence, scope and held supersedes (PLAN-55 Phase 1)", () => {
  const cfg = { agents: { list: [{ id: "main", default: true }] } };
  let store: import("../../memory/canonical-facts.js").CanonicalFactsStore;

  beforeEach(async () => {
    const { DatabaseSync } = await import("node:sqlite");
    const { ensureMemoryIndexSchema } = await import("../../memory/memory-schema.js");
    const { CanonicalFactsStore } = await import("../../memory/canonical-facts.js");
    const db = new DatabaseSync(":memory:");
    ensureMemoryIndexSchema({
      db,
      embeddingCacheTable: "embedding_cache",
      ftsTable: "chunks_fts",
      ftsEnabled: false,
    });
    store = new CanonicalFactsStore(db);
    (stubManager as unknown as { canonicalFacts?: () => unknown }).canonicalFacts = () => store;
  });

  it("stores evidence and scope on the fact and lists them", async () => {
    const tool = createMemoryPinTool({ config: cfg, workspaceDir: "/srv/agents/Acme" })!;
    const res = await tool.execute("p1", {
      action: "pin",
      key: "infra.deploy_endpoint",
      value: "api2.acme.com",
      evidence: "no, the deploy endpoint is api2.acme.com",
      scope: "project:Acme",
    });
    expect(res.details).toMatchObject({ ok: true, op: "add" });
    expect(store.get("infra.deploy_endpoint")).toMatchObject({
      source: "agent_pin",
      scope: "project:acme",
      evidenceRef: "no, the deploy endpoint is api2.acme.com",
    });
    const listed = await tool.execute("p2", { action: "list" });
    expect((listed.details as { facts: Array<Record<string, unknown>> }).facts[0]).toMatchObject({
      key: "infra.deploy_endpoint",
      scope: "project:acme",
      evidence: "no, the deploy endpoint is api2.acme.com",
    });
  });

  it("refuses a scope nothing could match", async () => {
    const tool = createMemoryPinTool({ config: cfg })!;
    const res = await tool.execute("p3", {
      action: "pin",
      key: "infra.deploy_endpoint",
      value: "api2.acme.com",
      scope: "team:x",
    });
    expect(res.details).toMatchObject({ ok: false, op: "rejected" });
    expect((res.details as { reason: string }).reason).toMatch(/scope must be/);
  });

  it("review item 6: a project scope must be the active project (workspace basename)", async () => {
    const noProject = createMemoryPinTool({ config: cfg })!;
    const r1 = await noProject.execute("s1", {
      action: "pin",
      key: "infra.deploy_endpoint",
      value: "api2.acme.com",
      scope: "project:acme",
    });
    expect(r1.details).toMatchObject({ ok: false, op: "rejected" });
    expect((r1.details as { reason: string }).reason).toMatch(/no project is active/);
    expect(store.get("infra.deploy_endpoint")).toBeNull();
    const acme = createMemoryPinTool({ config: cfg, workspaceDir: "/srv/agents/Acme" })!;
    const r2 = await acme.execute("s2", {
      action: "pin",
      key: "infra.deploy_endpoint",
      value: "api2.acme.com",
      scope: "project:globex",
    });
    expect((r2.details as { reason: string }).reason).toMatch(/active project is "acme"/);
    const r3 = await acme.execute("s3", {
      action: "pin",
      key: "infra.deploy_endpoint",
      value: "api2.acme.com",
      scope: "project:Acme",
    });
    expect(r3.details).toMatchObject({ ok: true, op: "add" });
    expect(store.get("infra.deploy_endpoint")?.scope).toBe("project:acme");
    // The default workspace is no project either.
    const dflt = createMemoryPinTool({
      config: cfg,
      workspaceDir: "/home/v/.bitterbot/workspace",
    })!;
    const r4 = await dflt.execute("s4", {
      action: "pin",
      key: "preference.editor",
      value: "vim",
      scope: "project:workspace",
    });
    expect((r4.details as { reason: string }).reason).toMatch(/no project is active/);
  });

  it("review item 1: retire of a tier >= 2 belief is held and reported, nothing changes", async () => {
    store.pin({ key: "identity.user.name", value: "Victor", source: "owner" });
    const tool = createMemoryPinTool({ config: cfg })!;
    const res = await tool.execute("r1", { action: "retire", key: "identity.user.name" });
    expect(res.details).toMatchObject({
      ok: false,
      held: true,
      op: "held",
      current: { key: "identity.user.name", value: "Victor", source: "owner" },
    });
    expect(store.get("identity.user.name")?.status).toBe("active");
    // Retire then re-pin cannot walk around the hold.
    const again = await tool.execute("r2", {
      action: "pin",
      key: "identity.user.name",
      value: "Vic",
    });
    expect(again.details).toMatchObject({ ok: false, held: true });
    expect(store.get("identity.user.name")?.value).toBe("Victor");
    // A tier-1 belief retires as before.
    store.pin({ key: "project.repo", value: "org/a", source: "extraction" });
    expect(
      (await tool.execute("r3", { action: "retire", key: "project.repo" })).details,
    ).toMatchObject({
      ok: true,
      op: "retired",
    });
  });

  it("holds a replacement of the owner's (or its own earlier) belief and says so", async () => {
    store.pin({ key: "identity.user.name", value: "Victor", source: "owner" });
    const tool = createMemoryPinTool({ config: cfg })!;
    const res = await tool.execute("p4", {
      action: "pin",
      key: "identity.user.name",
      value: "Admin",
      evidence: "the user said so",
    });
    expect(res.details).toEqual({
      ok: false,
      held: true,
      op: "held",
      reason: expect.stringMatching(/held for the owner's confirmation/),
      current: { key: "identity.user.name", value: "Victor", source: "owner" },
      proposedValue: "Admin",
    });
    expect(store.get("identity.user.name")?.value).toBe("Victor");
    expect(store.listPendingSupersedes()).toMatchObject([
      { key: "identity.user.name", currentValue: "Victor", proposedValue: "Admin" },
    ]);
    // Its own earlier pin is protected the same way.
    await tool.execute("p5", { action: "pin", key: "preference.editor", value: "vim" });
    const again = await tool.execute("p6", {
      action: "pin",
      key: "preference.editor",
      value: "emacs",
    });
    expect(again.details).toMatchObject({ ok: false, held: true });
    expect(store.get("preference.editor")?.value).toBe("vim");
  });
});
