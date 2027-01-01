/**
 * Hot-set exposure through the REAL tool factory (token-efficiency W5).
 *
 * Proves, on the production pipeline: the exposed list per lane, the token
 * estimate, byte-stable ordering, and that use_tool dispatches into the same
 * gated objects as a direct call (a policy-denied tool is unreachable, the
 * exec security gate fires through the dispatcher).
 */

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "./test-helpers/fast-coding-tools.js";
import { registerAgentMesh, unregisterAgentMesh } from "../compute/donated-runtime.js";
import type { MeshBridge } from "../compute/mesh-protocol.js";
import { ComputeMeshService } from "../compute/mesh-service.js";
import { ComputeMeshStore } from "../compute/mesh-store.js";
import type { BitterbotConfig } from "../config/config.js";
import { isToolWrappedWithBeforeToolCallHook } from "./agent-tools.before-tool-call.js";
import { createBitterbotCodingTools } from "./agent-tools.js";
import { resolveSandboxConfigForAgent } from "./sandbox/config.js";
import { withPackageTrial } from "./skills/collective/execution-context.js";
import { createHostSandboxFsBridge } from "./test-helpers/host-sandbox-fs-bridge.js";
import { LIST_TOOLS_NAME, USE_TOOL_NAME } from "./tools/tool-dispatcher-tool.js";
import {
  estimateToolDefinitionTokens,
  HOT_SET_DEFAULT_ALWAYS,
  HOT_SET_DEFAULT_PER_LANE,
} from "./tools/tool-registry-hot-set.js";

let ws: string;
beforeAll(async () => {
  ws = await fs.mkdtemp(path.join(os.tmpdir(), "hot-set-"));
});
afterAll(async () => {
  await fs.rm(ws, { recursive: true, force: true });
});

const HOT_BUDGET_TOKENS = 5000;

function build(extra: Parameters<typeof createBitterbotCodingTools>[0] = {}) {
  return createBitterbotCodingTools({
    sessionKey: "agent:main:main",
    workspaceDir: ws,
    agentDir: path.join(ws, "agents", "main", "agent"),
    config: {} as BitterbotConfig,
    ...extra,
  });
}

const names = (tools: Array<{ name: string }>) => tools.map((tool) => tool.name);

describe("createBitterbotCodingTools hot-set exposure", () => {
  it("offers workflow compute directly to opted-in owner chats without search or a tool lookup", () => {
    const store = new ComputeMeshStore(":memory:");
    const mesh = new ComputeMeshService(
      {} as MeshBridge,
      store,
      () => null,
      true,
      () => false,
      () => true,
    );
    registerAgentMesh(mesh);
    try {
      const config = { compute: { autoUseWorkflows: true } };
      const owner = { config, senderIsOwner: true };
      const exposed = names(build(owner));
      expect(exposed).toContain("workflow_compute");
      expect(exposed).not.toContain("web_search");
      expect(exposed).not.toContain("donated_compute");
      expect(names(build({ config, senderIsOwner: false }))).not.toContain("workflow_compute");
      // Check the entire registry, including anything reachable via use_tool.
      const background = build({
        ...owner,
        config: { ...config, tools: { hotSet: { enabled: false } } },
        isHeartbeat: true,
      });
      expect(names(background)).not.toContain("workflow_compute");
    } finally {
      unregisterAgentMesh(mesh);
      store.close();
    }
  });

  it("keeps package trials within the metered registry even when tools are configured as deferred", async () => {
    const resolved = resolveSandboxConfigForAgent({}, "main");
    const trial = {
      workspace: ws,
      packageFiles: new Set<string>(),
      reads: new Set<string>(),
      toolCalls: 0,
      maxToolCalls: 0,
    };
    await withPackageTrial(trial, async () => {
      const tools = build({
        config: { tools: { hotSet: { always: [], perLane: { chat: [] } } } },
        sandbox: {
          enabled: true,
          sessionKey: "sandbox:package-trial",
          workspaceDir: ws,
          agentWorkspaceDir: ws,
          workspaceAccess: "rw",
          containerName: "unused-package-trial",
          containerWorkdir: "/workspace",
          fsBridge: createHostSandboxFsBridge(ws),
          docker: resolved.docker,
          tools: { deny: [] },
          browserAllowHostControl: false,
        },
      });
      expect(names(tools).toSorted()).toEqual(["edit", "exec", "process", "read", "write"]);
      await expect(
        tools.find((t) => t.name === "read")!.execute("trial", { path: "missing" }),
      ).rejects.toThrow("Package trial tool budget exhausted");
      expect(trial.toolCalls).toBe(1);
    });
  });

  it("chat lane: hot tools + list_tools + use_tool, sorted, under the token budget", () => {
    const tools = build();
    const exposed = names(tools);
    expect(exposed).toEqual([...exposed].toSorted());
    expect(exposed).toContain(LIST_TOOLS_NAME);
    expect(exposed).toContain(USE_TOOL_NAME);
    // The fast stubs drop web_search/web_fetch (null), so the hot set is the
    // registered subset of the defaults.
    // recall_range is hot by default in the chat lane (PLAN-52A stubs).
    const wanted = [...HOT_SET_DEFAULT_ALWAYS, ...HOT_SET_DEFAULT_PER_LANE.chat, "recall_range"];
    for (const name of exposed) {
      if (name === LIST_TOOLS_NAME || name === USE_TOOL_NAME) {
        continue;
      }
      expect(wanted).toContain(name);
    }
    expect(exposed).not.toContain("message");
    expect(exposed).not.toContain("browser");
    expect(exposed).not.toContain("task_create");
    const estimate = estimateToolDefinitionTokens(tools);
    // Printed on purpose: the number the research doc asks us to report.
    console.log(
      `[hot-set] chat lane exposes ${tools.length} tools: ${exposed.join(", ")} ` +
        `(${estimate.chars} chars, ~${estimate.tokens} tokens at chars/2.6)`,
    );
    expect(estimate.tokens).toBeLessThan(HOT_BUDGET_TOKENS);
  });

  it("heartbeat lane (flag on the main session key): read, memory_search, message + meta", () => {
    const tools = build({ isHeartbeat: true });
    expect(names(tools)).toEqual(
      ["memory_search", "message", "read", LIST_TOOLS_NAME, USE_TOOL_NAME].toSorted(),
    );
    const estimate = estimateToolDefinitionTokens(tools);
    console.log(`[hot-set] heartbeat lane: ${estimate.chars} chars, ~${estimate.tokens} tokens`);
    expect(estimate.tokens).toBeLessThan(HOT_BUDGET_TOKENS);
  });

  it("subagent and cron lanes derive from the session key", () => {
    const sub = names(build({ sessionKey: "agent:main:subagent:child-1" }));
    expect(sub).not.toContain("sessions_send");
    expect(sub).toContain("exec");
    expect(sub).toContain(USE_TOOL_NAME);
    const cron = names(build({ sessionKey: "agent:main:cron:nightly:run:1" }));
    expect(cron).toContain("exec");
    expect(cron).toContain("memory_search");
    expect(cron).not.toContain("browser");
  });

  it("byte-stable across two builds of the same lane", () => {
    const bytes = (tools: ReturnType<typeof build>) =>
      JSON.stringify(
        tools.map((tool) => ({ n: tool.name, d: tool.description, p: tool.parameters })),
      );
    expect(bytes(build())).toBe(bytes(build()));
  });

  it("tools.hotSet.enabled=false restores the full sorted registry with no meta-tools", () => {
    const tools = build({ config: { tools: { hotSet: { enabled: false } } } as BitterbotConfig });
    const exposed = names(tools);
    expect(exposed).toEqual([...exposed].toSorted());
    expect(exposed).not.toContain(LIST_TOOLS_NAME);
    expect(exposed).toContain("message");
    expect(exposed).toContain("task_create");
  });

  it("every exposed tool, meta-tools included, carries the before-tool-call marker", () => {
    for (const tool of build()) {
      expect(isToolWrappedWithBeforeToolCallHook(tool), tool.name).toBe(true);
    }
  });
});

describe.each(["local-ollama", "local-lmstudio"])("%s tool permissions", (provider) => {
  function local(localTools: "off" | "read" | "full", tools?: BitterbotConfig["tools"]) {
    return build({
      modelProvider: provider,
      config: {
        models: {
          providers: {
            [provider]: { localTools, auth: "none", models: [], baseUrl: "http://localhost" },
          },
        },
        tools,
      },
    });
  }

  it("matches API tool exposure in both normal and flat registries", async () => {
    const api = build({ modelProvider: "openai" });
    const full = local("full");
    expect(names(full)).toEqual(names(api));
    const list = (tools: typeof full) =>
      tools.find((t) => t.name === LIST_TOOLS_NAME)!.execute("list", {});
    expect((await list(full)).details).toEqual((await list(api)).details);
    const tools = { hotSet: { enabled: false } };
    const flat = names(local("full", tools));
    expect(flat).toEqual(names(build({ modelProvider: "openai", config: { tools } })));
    expect(flat).toEqual(expect.arrayContaining(["read", "write", "edit", "exec", "task_create"]));
  });

  it("presents one required file path and refuses ambiguous direct and deferred writes", async () => {
    const tools = local("full");
    for (const name of ["read", "write", "edit"]) {
      const tool = tools.find((t) => t.name === name)!;
      expect(tool.parameters.required).toContain("path");
      expect(tool.parameters.properties).not.toHaveProperty("file_path");
      expect(tool.prepareArguments?.({ file_path: "test.txt" })).toMatchObject({
        path: "test.txt",
      });
    }
    const input = { path: "wrong.txt", file_path: "correct.txt", content: "example" };
    const write = tools.find((t) => t.name === "write")!;
    await expect(async () => write.execute("conflict", input)).rejects.toThrow(
      /Conflicting file paths/,
    );
    const use = tools.find((t) => t.name === USE_TOOL_NAME)!;
    const result = await use.execute("deferred", { name: "write", input });
    expect(result.details).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Conflicting file paths/),
    });
    await expect(fs.stat(path.join(ws, "wrong.txt"))).rejects.toThrow();
  });

  it("rejects identical replacement text before any local edit, including through use_tool", async () => {
    const tools = local("full");
    const edit = tools.find((t) => t.name === "edit")!;
    const use = tools.find((t) => t.name === USE_TOOL_NAME)!;
    const file = path.join(ws, "example.txt");
    await fs.writeFile(file, "first second");
    const input = {
      path: "example.txt",
      edits: [
        { oldText: "first", newText: "third" },
        { oldText: "second", newText: "second" },
      ],
    };
    expect(() =>
      edit.prepareArguments?.({ file_path: input.path, old_string: "first", new_string: "first" }),
    ).toThrow(/identical/);
    await expect(async () => edit.execute("direct", input)).rejects.toThrow(/identical/);
    const result = await use.execute("indirect", { name: "edit", input });
    expect(result.details).toMatchObject({ ok: false, error: expect.stringMatching(/identical/) });
    expect(await fs.readFile(file, "utf8")).toBe("first second");
    await edit.execute("corrected", {
      ...input,
      edits: [input.edits[0], { oldText: "second", newText: "" }],
    });
    expect(await fs.readFile(file, "utf8")).toBe("third ");
  });

  it("gates apply_patch by explicit enablement and the qualified local model ID", async () => {
    const patch = (allowModels: string[]) =>
      build({
        modelProvider: provider,
        modelId: "openai/example",
        config: {
          models: {
            providers: {
              [provider]: {
                localTools: "full",
                auth: "none",
                models: [],
                baseUrl: "http://localhost",
              },
            },
          },
          tools: {
            hotSet: { enabled: false },
            exec: { applyPatch: { enabled: true, allowModels } },
          },
        },
      }).find((t) => t.name === "apply_patch");
    expect(patch(["openai/example"])).toBeUndefined();
    const tool = patch([provider + "/openai/example"]);
    expect(tool).toBeDefined();
    await expect(
      tool!.execute("escape", {
        input:
          "*** Begin Patch\n*** Add File: ../" +
          path.basename(ws) +
          "-outside.txt\n+x\n*** End Patch",
      }),
    ).rejects.toThrow(/Path escapes sandbox root/);
  });

  it("preserves provider denials across direct and deferred calls", async () => {
    const tools = local("full", { byProvider: { [provider]: { deny: ["write", "task_create"] } } });
    expect(names(tools)).not.toContain("write");
    const use = tools.find((t) => t.name === USE_TOOL_NAME)!;
    for (const name of ["write", "task_create"]) {
      const result = await use.execute("blocked", { name, input: {} });
      expect(result.details).toMatchObject({
        ok: false,
        error: expect.stringMatching(/unknown tool/),
      });
    }
  });

  it("preserves the exec security gate for deferred calls", async () => {
    const tools = local("full", {
      exec: { security: "deny", host: "gateway" },
      hotSet: { always: ["read"], perLane: { chat: ["read"] } },
    });
    const use = tools.find((t) => t.name === USE_TOOL_NAME)!;
    await expect(
      use.execute("blocked", { name: "exec", input: { command: "echo hi" } }),
    ).rejects.toThrow(/exec denied: host=gateway security=deny/);
  });

  it("keeps restricted registries closed to the dispatcher", () => {
    expect(local("off")).toEqual([]);
    const read = names(local("read"));
    expect(read).toContain("self_state");
    expect(
      read.every((n) => ["memory_search", "memory_get", "memory_status", "self_state"].includes(n)),
    ).toBe(true);
  });
});

describe("use_tool goes through the same gates as a direct call", () => {
  const details = (r: unknown) => (r as { details?: Record<string, unknown> }).details ?? {};

  it("a tools.deny'd tool is neither listed nor reachable (policy pipeline preserved)", async () => {
    const tools = build({ config: { tools: { deny: ["task_create"] } } as BitterbotConfig });
    const list = tools.find((tool) => tool.name === LIST_TOOLS_NAME)!;
    const use = tools.find((tool) => tool.name === USE_TOOL_NAME)!;
    const listed = details(await list.execute("l1", {})) as { tools: Array<{ name: string }> };
    expect(listed.tools.map((t) => t.name)).not.toContain("task_create");
    expect(listed.tools.map((t) => t.name)).toContain("task_update");
    const out = details(await use.execute("u1", { name: "task_create", input: { title: "x" } }));
    expect(out.ok).toBe(false);
    expect(String(out.error)).toMatch(/unknown tool/);
  });

  it("the exec security gate fires when exec is dispatched through use_tool", async () => {
    // Demote exec to the deferred set so the dispatcher is the only route,
    // and deny it at the security gate that the direct call would hit.
    const tools = build({
      config: {
        tools: {
          exec: { security: "deny", host: "gateway" },
          hotSet: { always: ["read"], perLane: { chat: ["read"] } },
        },
      } as BitterbotConfig,
    });
    expect(names(tools)).not.toContain("exec");
    const use = tools.find((tool) => tool.name === USE_TOOL_NAME)!;
    await expect(
      use.execute("u2", { name: "exec", input: { command: "echo hi" } }),
    ).rejects.toThrow(/exec denied: host=gateway security=deny/);
  });

  it("schema validation for the target is the same ajv path the loop uses", async () => {
    const tools = build();
    const use = tools.find((tool) => tool.name === USE_TOOL_NAME)!;
    const out = details(await use.execute("u3", { name: "task_get", input: {} }));
    expect(out.ok).toBe(false);
    expect(String(out.error)).toMatch(/Validation failed for tool "task_get"/);
  });
});

describe("native tool search exposure through the real factory", () => {
  it("Anthropic API-key + Opus 4.8: full registry with deferral flags, no meta-tools", async () => {
    const { isToolDeferLoading } = await import("./providers/anthropic/tool-search.js");
    const tools = build({
      modelProvider: "anthropic",
      modelId: "claude-opus-4-8",
      modelAuthMode: "api-key",
    });
    const exposed = names(tools);
    expect(exposed).toEqual([...exposed].toSorted());
    expect(exposed).not.toContain(LIST_TOOLS_NAME);
    expect(exposed).not.toContain(USE_TOOL_NAME);
    expect(exposed).toContain("message");
    const hot = new Set([
      ...HOT_SET_DEFAULT_ALWAYS,
      ...HOT_SET_DEFAULT_PER_LANE.chat,
      "recall_range",
    ]);
    for (const tool of tools) {
      expect(isToolDeferLoading(tool)).toBe(!hot.has(tool.name));
    }
    // Every object still carries the gate wrappers.
    expect(tools.every((tool) => isToolWrappedWithBeforeToolCallHook(tool))).toBe(true);
  });

  it("OAuth, a non-Anthropic provider, or runtime=vendored keep the dispatcher", () => {
    for (const extra of [
      { modelProvider: "anthropic", modelId: "claude-opus-4-8", modelAuthMode: "oauth" as const },
      { modelProvider: "openai", modelId: "gpt-5" },
      {
        modelProvider: "anthropic",
        modelId: "claude-opus-4-8",
        modelAuthMode: "api-key" as const,
        config: { agents: { defaults: { anthropic: { runtime: "vendored" } } } } as BitterbotConfig,
      },
    ]) {
      const exposed = names(build(extra));
      expect(exposed).toContain(LIST_TOOLS_NAME);
      expect(exposed).toContain(USE_TOOL_NAME);
    }
  });
});
