import { afterEach, describe, expect, it, vi } from "vitest";
import { WizardSession } from "./session.js";
import { chooseLocalModel } from "./setup-local.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("local model choices", () => {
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
