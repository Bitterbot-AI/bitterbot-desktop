import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BitterbotConfig } from "../config/config.js";
import {
  __setModelCatalogImportForTest,
  loadModelCatalog,
  resetModelCatalogCacheForTest,
} from "./model-catalog.js";

type ModelsModule = typeof import("./runtime/models/index.js");

const { warnMock } = vi.hoisted(() => ({ warnMock: vi.fn() }));

vi.mock("./models-config.js", () => ({
  ensureBitterbotModelsJson: vi.fn().mockResolvedValue({ agentDir: "/tmp", wrote: false }),
}));

vi.mock("./agent-paths.js", () => ({
  resolveBitterbotAgentDir: () => "/tmp/bitterbot",
}));

vi.mock("../logging/subsystem.js", () => ({
  createSubsystemLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: warnMock,
    error: vi.fn(),
    fatal: vi.fn(),
    child: () => ({}),
  }),
}));

describe("loadModelCatalog", () => {
  beforeEach(() => {
    resetModelCatalogCacheForTest();
    warnMock.mockClear();
  });

  afterEach(() => {
    __setModelCatalogImportForTest();
    resetModelCatalogCacheForTest();
    vi.restoreAllMocks();
  });

  it("retries after import failure without poisoning the cache", async () => {
    let call = 0;

    __setModelCatalogImportForTest(async () => {
      call += 1;
      if (call === 1) {
        throw new Error("boom");
      }
      return {
        AuthStorage: { create: () => ({}) },
        ModelRegistry: {
          create: () => ({
            getAll() {
              return [{ id: "gpt-4.1", name: "GPT-4.1", provider: "openai" }];
            },
          }),
        },
      } as unknown as ModelsModule;
    });

    const cfg = {} as BitterbotConfig;
    const first = await loadModelCatalog({ config: cfg });
    expect(first).toEqual([]);

    const second = await loadModelCatalog({ config: cfg });
    expect(second).toEqual([{ id: "gpt-4.1", name: "GPT-4.1", provider: "openai" }]);
    expect(call).toBe(2);
    expect(warnMock).toHaveBeenCalledTimes(1);
  });

  it("returns partial results on discovery errors", async () => {
    __setModelCatalogImportForTest(
      async () =>
        ({
          AuthStorage: { create: () => ({}) },
          ModelRegistry: {
            create: () => ({
              getAll() {
                return [
                  { id: "gpt-4.1", name: "GPT-4.1", provider: "openai" },
                  {
                    get id() {
                      throw new Error("boom");
                    },
                    provider: "openai",
                    name: "bad",
                  },
                ];
              },
            }),
          },
        }) as unknown as ModelsModule,
    );

    const result = await loadModelCatalog({ config: {} as BitterbotConfig });
    expect(result).toEqual([{ id: "gpt-4.1", name: "GPT-4.1", provider: "openai" }]);
    expect(warnMock).toHaveBeenCalledTimes(1);
  });

  it("offers a configured newer Claude alongside local models without live discovery", async () => {
    const models = [
      {
        provider: "anthropic",
        id: "claude-opus-4-6",
        name: "Opus",
        api: "anthropic-messages",
        reasoning: true,
      },
      { provider: "local-ollama", id: "qwen3:8b", name: "Qwen" },
    ];
    __setModelCatalogImportForTest(
      async () =>
        ({
          AuthStorage: { create: () => ({}) },
          ModelRegistry: {
            create: () => ({
              getAll: () => models,
              find: (provider: string, id: string) =>
                models.find((m) => m.id === id && m.provider === provider),
            }),
          },
        }) as unknown as ModelsModule,
    );
    const catalog = await loadModelCatalog({
      config: {
        models: { liveDiscovery: { enabled: false } },
        agents: {
          defaults: {
            models: {
              "anthropic/claude-opus-4-8": {},
              "local-ollama/qwen3:8b": {},
              "made-up/missing": {},
            },
          },
        },
      },
    });
    expect(catalog).toHaveLength(3);
    expect(catalog).toContainEqual(
      expect.objectContaining({
        provider: "anthropic",
        id: "claude-opus-4-8",
        reasoning: true,
      }),
    );
    expect(models).toHaveLength(2);
  });

  it("adds openai-codex/gpt-5.3-codex-spark when base gpt-5.3-codex exists", async () => {
    __setModelCatalogImportForTest(
      async () =>
        ({
          AuthStorage: { create: () => ({}) },
          ModelRegistry: {
            create: () => ({
              getAll() {
                return [
                  {
                    id: "gpt-5.3-codex",
                    provider: "openai-codex",
                    name: "GPT-5.3 Codex",
                    reasoning: true,
                    contextWindow: 200000,
                    input: ["text"],
                  },
                  {
                    id: "gpt-5.2-codex",
                    provider: "openai-codex",
                    name: "GPT-5.2 Codex",
                  },
                ];
              },
            }),
          },
        }) as unknown as ModelsModule,
    );

    const result = await loadModelCatalog({ config: {} as BitterbotConfig });
    expect(result).toContainEqual(
      expect.objectContaining({
        provider: "openai-codex",
        id: "gpt-5.3-codex-spark",
      }),
    );
    const spark = result.find((entry) => entry.id === "gpt-5.3-codex-spark");
    expect(spark?.name).toBe("gpt-5.3-codex-spark");
    expect(spark?.reasoning).toBe(true);
  });
});
