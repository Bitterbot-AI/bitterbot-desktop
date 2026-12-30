import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelsConfigSchema } from "../config/zod-schema.core.js";
import { createEmbeddingProvider } from "../memory/embeddings.js";
import { discoverLocalModels, type LocalCandidate } from "./local-inventory.js";
import { checkedModel, compatibleBaseUrl, privateModelEndpoint } from "./local-route.js";
import { configureLocalModel, recheckLocalTest, testLocalModel } from "./local-setup.js";
import { resolveMemorySearchConfig } from "./memory-search.js";
import { runWithModelFallback } from "./model-fallback.js";

const choice: LocalCandidate = {
  runtime: "ollama",
  id: "sample:4b",
  window: 32768,
  digest: "original",
};
const options = { restrict: true, download: false, tools: false };
const { config, provider } = configureLocalModel({}, choice, options);
const entry = config.models!.providers![provider];
const model = { ...entry.models[0], api: "ollama" as const, baseUrl: entry.baseUrl, provider };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe("explicit local inference", () => {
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
        capabilities: [String(init.body).includes("embed") ? "embedding" : "completion"],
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
