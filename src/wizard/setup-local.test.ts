import { afterEach, describe, expect, it, vi } from "vitest";
import * as inventory from "../agents/local-inventory.js";
import * as setup from "../agents/local-setup.js";
import { WizardSession } from "./session.js";
import { chooseLocalModel } from "./setup-local.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("local model choices", () => {
  it.each([true, false])(
    "offers full tools only after a successful probe (passed=%s)",
    async (passed) => {
      const candidate = { runtime: "ollama" as const, id: "sample", digest: "abc", window: 16384 };
      vi.spyOn(inventory, "discoverLocalModels").mockResolvedValue([
        { runtime: "ollama", candidates: [candidate] },
        { runtime: "lmstudio", candidates: [] },
      ]);
      vi.spyOn(setup, "testLocalModel").mockResolvedValue({
        candidate,
        tools: passed,
        window: 16384,
        latencyMs: 60,
        testedAt: Date.now(),
      });
      const model = { primary: "anthropic/example" };
      let result: Awaited<ReturnType<typeof chooseLocalModel>>;
      const session = new WizardSession(async (p) => {
        result = await chooseLocalModel({ agents: { defaults: { model } } }, p, true);
      });
      await session.answer((await session.next()).step!.id, "candidate-0");
      await session.answer((await session.next()).step!.id, "add");
      if (passed) {
        const step = (await session.next()).step!;
        expect(step.initialValue).toBe("off");
        expect(step.options?.map((o) => o.value)).toEqual(["off", "read", "full", "back"]);
        await session.answer(step.id, "full");
      }
      expect((await session.next()).status).toBe("done");
      expect(result!.config.models?.providers?.["local-ollama"].localTools).toBe(
        passed ? "full" : "off",
      );
      expect(result!.config.agents?.defaults?.model).toEqual(model);
    },
  );
  it("recovers from no servers, prefers a usable window and preserves a saved selection", async () => {
    let online = false;
    const request = vi.fn(async (url: string) => {
      if (!online) throw new Error("offline");
      switch (new URL(url).pathname) {
        case "/api/tags":
          return Response.json({ models: [{ name: "tiny", digest: "test" }] });
        case "/api/show":
          return Response.json({
            capabilities: ["completion"],
            model_info: { "general.architecture": "sample", "sample.context_length": 8192 },
          });
        case "/api/v1/models":
          return Response.json({
            models: ["first", "second"].map((key) => ({
              type: "llm",
              key,
              max_context_length: 65536,
              loaded_instances: [],
            })),
          });
        default:
          throw new Error("Unexpected request");
      }
    });
    vi.stubGlobal("fetch", request);
    const session = new WizardSession(async (p) => {
      await chooseLocalModel({}, p, false);
    });
    const help = (await session.next()).step!;
    expect(help.data).toMatchObject({ kind: "local-install" });
    expect(help.message).toContain("ollama pull");
    expect(help.message).toContain("Developer");
    online = true;
    await session.answer(help.id, "retry");
    const models = (await session.next()).step!;
    expect(models.initialValue).toBe("candidate-1");
    expect(models.options?.[0].hint).toContain("16,000-token minimum");
    await session.answer(models.id, "back");
    expect((await session.next()).status).toBe("done");
    const resumed = new WizardSession(async (p) => {
      await chooseLocalModel(
        {
          models: {
            localOnly: {
              provider: "local-lmstudio",
              model: "second",
              api: "openai-completions",
              baseUrl: "http://127.0.0.1:1234/v1",
            },
          },
        },
        p,
        true,
      );
    });
    const current = (await resumed.next()).step!;
    expect(current.initialValue).toBe("candidate-2");
    expect(current.options?.[2].hint).toContain("Current selection");
    resumed.cancel();
    expect(
      request.mock.calls.every(([url]) =>
        ["/api/tags", "/api/show", "/api/v1/models"].includes(new URL(url).pathname),
      ),
    ).toBe(true);
  });
});
