import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelsConfigSchema } from "../config/zod-schema.core.js";
import { createEmbeddingProvider } from "../memory/embeddings.js";
import { fetchTextBody } from "../test-utils/fetch-body.js";
import { discoverLocalModels, type LocalCandidate } from "./local-inventory.js";
import { checkedModel, compatibleBaseUrl, privateModelEndpoint } from "./local-route.js";
import {
  checkSavedLocalChat,
  configureLocalModel,
  recheckLocalTest,
  testLocalModel,
} from "./local-setup.js";
import { localTransport } from "./local-transport.js";
import { resolveMemorySearchConfig } from "./memory-search.js";
import { runWithModelFallback } from "./model-fallback.js";

const choice: LocalCandidate = {
  runtime: "ollama",
  id: "sample:4b",
  window: 32768,
  digest: "original",
};
const options = { restrict: true, download: false, tools: "off" } as const;
const { config, provider } = configureLocalModel({}, choice, options);
const entry = config.models!.providers![provider];
const model = { ...entry.models[0], api: "ollama" as const, baseUrl: entry.baseUrl, provider };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe("explicit local inference", () => {
  it.each(["off", "read", "full"] as const)(
    "keeps %s independent of the inference restriction",
    (tools) => {
      const saved = configureLocalModel(config, choice, { ...options, tools });
      expect(saved.provider).toBe(provider);
      expect(saved.config.models?.localOnly).toEqual(config.models?.localOnly);
      const parsed = ModelsConfigSchema.parse(saved.config.models);
      expect(parsed.providers?.[provider].localTools).toBe(tools);
      expect(entry.localTools).toBe("off");
      expect(
        ModelsConfigSchema.safeParse({ providers: { [provider]: { ...entry, localTools: "all" } } })
          .success,
      ).toBe(false);
    },
  );
  it.each([
    "http://127.0.0.1:11434",
    "http://localhost:8000/v1",
    "https://[::1]/v1",
    "http://192.168.1.10",
    "http://172.31.1.1",
    "http://10.10.0.42",
  ])("allows %s for manual keyless setup", (url) => {
    expect(privateModelEndpoint(url)).toBe(true);
  });
  it.each([
    "https://example.com",
    "http://127.0.0.1.example.com",
    "http://172.32.1.1",
    "http://10.0.0.1?token=key",
    "http://user:pw@localhost",
    "file:///v1",
    "http://169.254.169.254",
  ])("rejects %s", (url) => {
    expect(privateModelEndpoint(url)).toBe(false);
  });
  it("normalizes compatible bases once and retains proxy paths", () => {
    expect(compatibleBaseUrl("http://localhost:8000")).toBe("http://localhost:8000/v1");
    expect(compatibleBaseUrl("https://example.org/a/v1/chat/completions/")).toBe(
      "https://example.org/a/v1",
    );
    expect(() => compatibleBaseUrl("https://key@localhost")).toThrow();
  });
  it("retains competing provider definitions and aliases", () => {
    const old = { ...entry, auth: "api-key" as const, apiKey: "explicit" };
    const base = {
      models: { providers: { [provider]: old } },
      agents: {
        defaults: {
          models: { "test/a": { alias: "pinned" } },
          model: { primary: "test/a", fallbacks: ["test/b"] },
        },
      },
    };
    const next = configureLocalModel(base, choice, options);
    expect(next.provider).not.toBe(provider);
    expect(next.config.models?.providers?.[provider]).toEqual(old);
    expect(next.config.agents?.defaults?.models?.["test/a"]?.alias).toBe("pinned");
    expect(next.config.agents?.defaults?.model?.fallbacks).toEqual(["test/b"]);
    expect(configureLocalModel(next.config, choice, options).provider).toBe(next.provider);
    expect(base.agents.defaults.model.primary).toBe("test/a");
  });
  it("adds a local option without changing the API default, fallbacks or indexing", () => {
    const base = {
      agents: {
        defaults: {
          model: {
            primary: "anthropic/claude-opus-4-8",
            fallbacks: ["anthropic/claude-haiku-4-5"],
          },
          memorySearch: { provider: "local" as const, local: { modelPath: "memory.gguf" } },
        },
      },
    };
    const add = { ...options, restrict: false, keepDefault: true };
    const next = configureLocalModel(base, choice, add);
    expect(next.config.agents?.defaults).toMatchObject(base.agents.defaults);
    expect(next.config.agents?.defaults?.models).toHaveProperty(next.ref);
    expect(next.config.models?.localOnly).toBeUndefined();
    expect(() => configureLocalModel(config, choice, add)).toThrow(/unrestricted/);
  });
  it("rejects mismatched routes, headers, arbitrary endpoints and stale definitions", () => {
    expect(ModelsConfigSchema.safeParse(config.models).success).toBe(true);
    for (const change of [
      { baseUrl: "http://127.0.0.1:8000" },
      { headers: { Authorization: "secret" } },
      { apiKey: "secret" },
      { models: [] },
    ]) {
      expect(
        ModelsConfigSchema.safeParse({
          ...config.models,
          providers: { [provider]: { ...entry, ...change } },
        }).success,
      ).toBe(false);
    }
    expect(() => checkedModel(config, { ...model, id: "another" })).toThrow();
    expect(() => checkedModel(config, { ...model, baseUrl: "http://localhost:8000" })).toThrow();
    expect(() => checkedModel(config, { ...model, provider: "openai" })).toThrow();
  });
  it("enforces the lowest budget and refuses unsupported context sizes", () => {
    expect(() => configureLocalModel({}, { ...choice, window: 8192 }, options)).toThrow(/16,000/);
    expect(
      checkedModel({ ...config, agents: { defaults: { contextTokens: 16000 } } }, model)
        .contextWindow,
    ).toBe(16000);
    expect(() =>
      checkedModel({ ...config, agents: { defaults: { contextTokens: 4096 } } }, model),
    ).toThrow();
  });
  it("never retries a hosted fallback after local failure", async () => {
    const run = vi.fn(async () => {
      throw new Error("offline");
    });
    await expect(
      runWithModelFallback({
        cfg: config,
        provider,
        model: choice.id,
        fallbacksOverride: ["openai/gpt-4o"],
        run,
      }),
    ).rejects.toThrow();
    expect(run).toHaveBeenCalledTimes(1);
  });
  it("keeps deferred embeddings local even with an ambient key or agent override", async () => {
    vi.stubEnv("OPENAI_API_KEY", "ambient");
    vi.stubEnv("BITTERBOT_MEMORY_OFF", "");
    const settings = resolveMemorySearchConfig(
      {
        ...config,
        agents: {
          ...config.agents,
          list: [
            {
              id: "main",
              memorySearch: {
                provider: "openai",
                fallback: "gemini",
                local: { autoDownload: true },
              },
            },
          ],
        },
      },
      "main",
    );
    expect(settings).toMatchObject({
      provider: "local",
      fallback: "none",
      local: { autoDownload: false },
    });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const result = await createEmbeddingProvider({
      config,
      provider: "auto",
      fallback: "openai",
      model: "sample",
      local: settings?.local,
    });
    expect(result.provider.deferred).toBe(true);
    await expect(result.provider.embedQuery("private")).rejects.toThrow(/deferred/);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("filters hosted, embedding-only and unsafe IDs and retains loaded instance IDs", async () => {
    const fetch = vi.fn(async (input: string, init: RequestInit) => {
      expect(init.redirect).toBe("error");
      const path = new URL(input).pathname;
      if (path === "/api/v1/models")
        return Response.json({
          models: [
            { type: "embedding", key: "ignored" },
            {
              type: "llm",
              key: "org/model",
              max_context_length: 64000,
              loaded_instances: [{ id: "org/model-1", config: { context_length: 20000 } }],
            },
          ],
        });
      if (path === "/api/tags")
        return Response.json({
          models: ["ok", "embed", "model:cloud", "unsafe\n", "remote"].map((name) => ({
            name,
            digest: "abc",
            remote_host: name === "remote" ? "example.org" : undefined,
          })),
        });
      return Response.json({
        capabilities: [fetchTextBody(init.body).includes("embed") ? "embedding" : "completion"],
        model_info: { "general.architecture": "test", "test.context_length": 32000 },
      });
    });
    vi.stubGlobal("fetch", fetch);
    const [ollama, studio] = await discoverLocalModels();
    expect(ollama.candidates.map((c) => c.id)).toEqual(["ok"]);
    expect(studio.candidates).toMatchObject([{ id: "org/model-1", window: 20000, loaded: true }]);
    expect(fetch).toHaveBeenCalledTimes(4);
  });
  it("refuses a replaced or expired candidate at commit", async () => {
    const test = {
      candidate: choice,
      window: 16384,
      latencyMs: 2,
      tools: false,
      testedAt: Date.now(),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ models: [{ name: choice.id, digest: "changed" }] })),
    );
    await expect(recheckLocalTest(test)).rejects.toThrow(/changed/);
    await expect(recheckLocalTest({ ...test, testedAt: 0 })).rejects.toThrow(/expired/);
  });
  function serveLocalFixture(opts: { idle?: boolean; changed?: boolean; hosted?: boolean } = {}) {
    const request = vi.fn(async (input: string, init: RequestInit) => {
      const path = new URL(input).pathname;
      const instance = {
        name: choice.id,
        digest: opts.changed ? "replaced" : choice.digest,
        context_length: 16384,
      };
      if (path === "/api/tags") return Response.json({ models: [instance] });
      if (path === "/api/show")
        return Response.json({
          capabilities: ["completion"],
          remote_host: opts.hosted ? "remote.example" : undefined,
          model_info: { "general.architecture": "test", "test.context_length": 32768 },
        });
      if (path === "/api/ps") return Response.json({ models: opts.idle ? [] : [instance] });
      if (path === "/api/chat" && init.method === "POST")
        return Response.json({
          model: choice.id,
          done: true,
          done_reason: "stop",
          message: { role: "assistant", content: "Hello" },
        });
      throw new Error("Unexpected destination");
    });
    vi.stubGlobal("fetch", request);
    return request;
  }
  it("reports an ambiguous field without another inference or a fictional retry", async () => {
    const full = configureLocalModel({}, choice, { ...options, tools: "full" });
    const request = serveLocalFixture();
    const stream = localTransport(full.config, model)!;
    const context = {
      messages: [
        {
          role: "user",
          content: "Read input.txt and save just the SKU in product.txt.",
          timestamp: 1,
        },
        {
          role: "assistant",
          content: [{ type: "toolCall", name: "read", arguments: { path: "input.txt" }, id: "a" }],
        },
        {
          role: "toolResult",
          toolName: "read",
          toolCallId: "a",
          content: [{ type: "text", text: "SKU: secret1\nSKU: secret2" }],
          isError: false,
          timestamp: 3,
        },
      ],
      tools: ["read", "write"].map((name) => ({
        name,
        description: name,
        parameters: { type: "object" },
      })),
    } as unknown as Parameters<typeof stream>[1];
    const result = await (await stream(model, context)).result();
    expect(result).toMatchObject({
      stopReason: "stop",
      usage: { totalTokens: 0 },
      content: [
        {
          type: "text",
          text: "Bitterbot could not identify a single nonempty value for SKU in input.txt. No file was written.",
        },
      ],
    });
    expect(request).not.toHaveBeenCalled();
    const controller = new AbortController();
    controller.abort();
    expect(
      (await (await stream(model, context, { signal: controller.signal })).result()).stopReason,
    ).toBe("aborted");
  });

  it("uses conservative sampling only for full local tool turns and honors explicit temperature", async () => {
    const full = configureLocalModel({}, choice, { ...options, tools: "full" });
    const request = serveLocalFixture();
    const stream = localTransport(full.config, model)!;
    const context = {
      messages: [],
      tools: [{ name: "read", description: "Read", parameters: { type: "object" } }],
    } as unknown as Parameters<typeof stream>[1];
    for (const temperature of [undefined, 0, 0.75]) {
      await (await stream(model, context, { temperature })).result();
    }
    await (await stream(model, { messages: [] })).result();
    const temperatures = request.mock.calls
      .filter(([url]) => url.endsWith("/api/chat"))
      .map(([, init]) => JSON.parse(fetchTextBody(init.body)).options.temperature);
    expect(temperatures).toEqual([0.2, 0, 0.75, undefined]);
    const prompts = request.mock.calls
      .filter(([url]) => url.endsWith("/api/chat"))
      .map(([, init]) => JSON.parse(fetchTextBody(init.body)).messages[0]?.content);
    expect(prompts[0]).toContain("read takes");
    expect(prompts[0]).not.toMatch(/write takes|call edit|use_tool|list_tools/);
    expect(prompts.at(-1)).toBeUndefined();
    expect(context).not.toHaveProperty("systemPrompt");
  });

  it("permits idle eviction after a successful test, but still verifies the allocation during setup", async () => {
    const request = serveLocalFixture({ idle: true });
    await expect(
      recheckLocalTest({
        candidate: choice,
        window: 16384,
        latencyMs: 1,
        tools: false,
        testedAt: Date.now(),
      }),
    ).resolves.toBeUndefined();
    expect(request.mock.calls.some(([url]) => url.endsWith("/api/chat"))).toBe(false);
    await expect(testLocalModel({}, choice)).rejects.toThrow(/did not confirm/);
  });
  it("uses the saved limits for Test chat and refuses a mismatched saved provider", async () => {
    const saved = structuredClone(config);
    const route = saved.models!.providers![provider];
    route.models[0].contextWindow = 16000;
    route.models[0].maxTokens = 128;
    const request = serveLocalFixture();
    await expect(checkSavedLocalChat(saved)).resolves.toMatchObject({ model: choice.id });
    const chat = request.mock.calls.filter(([url]) => url.endsWith("/api/chat"));
    expect(chat).toHaveLength(1);
    expect(JSON.parse(fetchTextBody(chat[0][1].body))).toMatchObject({
      options: { num_ctx: 16000, num_predict: 128 },
    });
    route.baseUrl = "http://127.0.0.1:9000";
    await expect(checkSavedLocalChat(saved)).rejects.toThrow();
    expect(request.mock.calls.filter(([url]) => url.endsWith("/api/chat"))).toHaveLength(1);
  });
  it.each([{ changed: true }, { hosted: true }])(
    "rejects a changed default-only tag before sending a prompt (%o)",
    async (opts) => {
      const selection = configureLocalModel({}, choice, { ...options, restrict: false });
      const request = serveLocalFixture(opts);
      const stream = localTransport(selection.config, model)!;
      const result = await (await stream(model, { messages: [] })).result();
      expect(result.stopReason).toBe("error");
      expect(request.mock.calls.some(([url]) => url.endsWith("/api/chat"))).toBe(false);
    },
  );
  it("does not send user data to an unloaded LM Studio instance with unknown serving limits", async () => {
    const selection = configureLocalModel(
      {},
      { runtime: "lmstudio", id: "sample", window: 16384 },
      options,
    );
    const route = selection.config.models!.providers![selection.provider];
    const target = {
      ...route.models[0],
      api: "openai-completions" as const,
      provider: selection.provider,
      baseUrl: route.baseUrl,
    };
    const request = vi.fn(async () =>
      Response.json({
        models: [{ type: "llm", key: "sample", max_context_length: 32768, loaded_instances: [] }],
      }),
    );
    vi.stubGlobal("fetch", request);
    const stream = localTransport(selection.config, target)!;
    const result = await (await stream(target, { messages: [] })).result();
    expect(result.stopReason).toBe("error");
    expect(request).toHaveBeenCalledTimes(1);
  });
  it.each(["wrong model", "truncated", "server error", "empty", "invalid JSON"])(
    "does not pass %s as a verified reply",
    async (kind) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: string) => {
          const path = new URL(input).pathname;
          if (path === "/api/show")
            return Response.json({
              capabilities: ["completion"],
              model_info: { "general.architecture": "test", "test.context_length": 32000 },
            });
          if (path === "/api/tags")
            return Response.json({ models: [{ name: choice.id, digest: choice.digest }] });
          return kind === "invalid JSON"
            ? new Response("bad\n")
            : Response.json({
                model: kind === "wrong model" ? "no" : choice.id,
                done: true,
                done_reason: kind === "truncated" ? "length" : "stop",
                error: kind === "server error" ? "failed" : undefined,
                message: { role: "assistant", content: kind === "empty" ? "" : "Hello" },
              });
        }),
      );
      await expect(testLocalModel({}, choice)).rejects.toThrow(/No complete/);
    },
  );
});
