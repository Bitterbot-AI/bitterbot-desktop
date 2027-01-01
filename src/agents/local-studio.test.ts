import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelsConfigSchema } from "../config/zod-schema.core.js";
import { fetchTextBody } from "../test-utils/fetch-body.js";
import { listLocalModels, verifyStudioModel, type LocalCandidate } from "./local-inventory.js";
import {
  checkSavedLocalChat,
  configureLocalModel,
  recheckLocalTest,
  testLocalModel,
} from "./local-setup.js";
import { localTransport } from "./local-transport.js";

const studio = { key: "org/model", variant: "Q4_K_M", sizeBytes: 4500000 };
const choice: LocalCandidate = {
  runtime: "lmstudio",
  id: studio.key,
  studio,
  window: 65536,
  loaded: false,
  tools: false,
};
const opts = { restrict: true, tools: "off", download: false } as const;
const test = {
  candidate: choice,
  window: 16384,
  latencyMs: 100,
  tools: false,
  testedAt: Date.now(),
};
function installed(context?: number, alias = studio.key) {
  return {
    type: "llm",
    key: studio.key,
    size_bytes: studio.sizeBytes,
    selected_variant: studio.variant,
    max_context_length: 65536 as number | null,
    capabilities: { trained_for_tool_use: false },
    loaded_instances: context ? [{ id: alias, config: { context_length: context } }] : [],
  };
}
function server(start = installed()) {
  const state = {
    models: [start],
    status: 200,
    instance: studio.key,
    loaded: installed(16384),
    loads: 0,
    chats: 0,
  };
  const request = vi.fn(async (input: string, init: RequestInit) => {
    const url = new URL(input);
    expect(url.origin).toBe("http://127.0.0.1:1234");
    expect(init.redirect).toBe("error");
    expect(new Headers(init.headers).get("authorization")).toBeNull();
    if (url.pathname === "/api/v1/models") return Response.json({ models: state.models });
    if (url.pathname === "/api/v1/models/load") {
      state.loads++;
      expect(init.method).toBe("POST");
      expect(JSON.parse(fetchTextBody(init.body))).toEqual({
        model: studio.key,
        context_length: 16384,
      });
      if (state.status !== 200) return new Response("private details", { status: state.status });
      state.models = [state.loaded];
      return Response.json({ type: "llm", instance_id: state.instance, status: "loaded" });
    }
    if (url.pathname === "/v1/chat/completions") {
      state.chats++;
      const body = JSON.parse(fetchTextBody(init.body));
      return new Response(
        "data: " +
          JSON.stringify({
            model: body.model,
            choices: [{ delta: { content: "Hello" }, finish_reason: "stop" }],
          }) +
          "\n\ndata: [DONE]\n\n",
      );
    }
    throw new Error("Unexpected request");
  });
  vi.stubGlobal("fetch", request);
  return { state, request };
}
afterEach(() => vi.unstubAllGlobals());

describe("guided LM Studio", () => {
  it("loads an installed model at the tested budget and handles eviction before Finish and Test chat", async () => {
    const { state, request } = server();
    const candidate = (await listLocalModels("lmstudio")).candidates[0];
    expect(candidate).toMatchObject(choice);
    const result = await testLocalModel({}, candidate);
    expect(result.window).toBe(16384);
    expect(state).toMatchObject({ loads: 1, chats: 1 });
    expect(request.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
      "/api/v1/models",
      "/api/v1/models",
      "/api/v1/models/load",
      "/api/v1/models",
      "/v1/chat/completions",
      "/api/v1/models",
    ]);
    state.models = [installed()];
    await recheckLocalTest(result);
    expect(state.loads).toBe(1);
    const { config, provider } = configureLocalModel({}, candidate, opts);
    expect(
      ModelsConfigSchema.parse(config.models)?.providers?.[provider].models[0].localStudio,
    ).toEqual(studio);
    await checkSavedLocalChat(config);
    expect(state).toMatchObject({ loads: 2, chats: 2 });
  });
  it("checks an explicit alias with a known allocation, even when the maximum is unknown", async () => {
    const { state } = server({ ...installed(17000, "alias"), max_context_length: null });
    const candidate = (await listLocalModels("lmstudio")).candidates[0];
    expect(candidate).toMatchObject({ loaded: true, id: "alias", studio, window: 17000 });
    const { config } = configureLocalModel({}, candidate, opts);
    await checkSavedLocalChat(config);
    state.models = [installed()];
    await expect(checkSavedLocalChat(config)).rejects.toThrow();
    state.models = [{ ...installed(20000, "alias"), key: "other" }];
    await expect(checkSavedLocalChat(config)).rejects.toThrow();
    expect(state).toMatchObject({ loads: 0, chats: 1 });
  });
  it("does not take over a running instance with too little context", async () => {
    const { state } = server(installed(8192));
    const candidate = (await listLocalModels("lmstudio")).candidates[0];
    await expect(testLocalModel({}, candidate)).rejects.toThrow(/unload it/);
    await expect(
      checkSavedLocalChat(configureLocalModel({}, choice, opts).config),
    ).rejects.toThrow();
    expect(state).toMatchObject({ loads: 0, chats: 0 });
  });
  it.each([
    [installed(), installed()],
    [{ ...installed(), selected_variant: "Q8" }],
    [{ ...installed(16384), key: "other" }],
    [{ ...installed(), size_bytes: 123 }],
    [{ ...installed(), max_context_length: null }],
    [installed(4096)],
  ])(
    "rejects stale, ambiguous or unknown entries before saving or dispatch %#",
    async (...models) => {
      const { state } = server();
      state.models = models;
      await expect(recheckLocalTest(test)).rejects.toThrow();
      for (const restrict of [true, false]) {
        const { config, provider } = configureLocalModel({}, choice, { ...opts, restrict });
        const route = config.models!.providers![provider];
        const target = {
          ...route.models[0],
          api: "openai-completions" as const,
          provider,
          baseUrl: route.baseUrl,
        };
        const stream = localTransport(config, target)!;
        const result = await (await stream(target, { messages: [] })).result();
        expect(result.stopReason).toBe("error");
      }
      expect(state).toMatchObject({ loads: 0, chats: 0 });
    },
  );
  it.each([401, 403, 500])(
    "does not send text or leak a failed load response (%i)",
    async (status) => {
      const { state } = server();
      state.status = status;
      await expect(testLocalModel({}, choice)).rejects.toThrow(/^LM Studio could not load/);
      expect(state).toMatchObject({ loads: 1, chats: 0 });
    },
  );
  it.each([
    { loaded: installed(8192) },
    { loaded: installed() },
    { loaded: { ...installed(16384), key: "other" } },
    { instance: "different" },
  ])("checks the allocation and identity after load %#", async (change) => {
    const { state } = server();
    Object.assign(state, change);
    await expect(testLocalModel({}, choice)).rejects.toThrow();
    expect(state).toMatchObject({ loads: 1, chats: 0 });
  });
  it("coalesces concurrent loads and checks cancellation before dispatch", async () => {
    const { state, request } = server();
    await expect(
      verifyStudioModel(choice, 16384, "dispatch", AbortSignal.abort()),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    await Promise.all([
      verifyStudioModel(choice, 16384, "dispatch"),
      verifyStudioModel(choice, 16384, "dispatch"),
    ]);
    expect(state.loads).toBe(1);
  });
  it("rejects a redirected saved entry even without a global restriction", () => {
    const { config, provider } = configureLocalModel({}, choice, { ...opts, restrict: false });
    config.models!.providers![provider].baseUrl = "http://192.168.0.1/v1";
    expect(ModelsConfigSchema.safeParse(config.models).success).toBe(false);
  });
  it("does not probe or manage a manual compatible endpoint on port 1234", async () => {
    const { request, state } = server();
    const { config, provider } = configureLocalModel({}, choice, { ...opts, restrict: false });
    const route = config.models!.providers![provider];
    delete route.models[0].localStudio;
    config.models!.providers = { manual: route };
    const model = {
      ...route.models[0],
      provider: "manual",
      baseUrl: route.baseUrl,
      api: "openai-completions" as const,
    };
    const stream = localTransport(config, model)!;
    const result = await (await stream(model, { messages: [] })).result();
    expect(result.stopReason).toBe("stop");
    expect(request).toHaveBeenCalledTimes(1);
    expect(state.chats).toBe(1);
    expect(JSON.parse(fetchTextBody(request.mock.calls[0][1].body))).not.toHaveProperty(
      "stream_options",
    );
  });
});
