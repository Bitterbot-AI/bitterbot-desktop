import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentTool } from "@mariozechner/pi-agent-core";
import { Type } from "@sinclair/typebox";
import type { BitterbotConfig, LocalToolMode } from "../config/types.js";
import { resolveModel } from "./embedded-runner/model.js";
import { buildEmbeddedSystemPrompt } from "./embedded-runner/system-prompt.js";
import {
  confirmLocalModel,
  inspectLocalModel,
  listLocalModels,
  studioLoadError,
  type LocalCandidate,
} from "./local-inventory.js";
import { LOCAL_RUNTIMES } from "./local-route.js";
import { localTransport } from "./local-transport.js";
import { Agent } from "./runtime/loop/index.js";

export type LocalTest = {
  candidate: LocalCandidate;
  window: number;
  latencyMs: number;
  tools: boolean;
  testedAt: number;
};

export function configureLocalModel(
  base: BitterbotConfig,
  candidate: LocalCandidate,
  options: { restrict: boolean; tools: LocalToolMode; download: boolean; keepDefault?: boolean },
) {
  if (options.keepDefault && (options.restrict || base.models?.localOnly)) {
    throw new Error("Adding a chat option requires an unrestricted model configuration.");
  }
  const runtime = LOCAL_RUNTIMES[candidate.runtime];
  const defaults = base.agents?.defaults;
  const window = Math.min(candidate.window ?? 0, defaults?.contextTokens ?? Infinity, 16384);
  if (candidate.runtime === "lmstudio" && candidate.loaded && (candidate.window ?? 0) < 16000)
    throw new Error(
      "LM Studio has this instance loaded with too little context. Reload it with at least 16,384 tokens or unload it and choose Check again to let Bitterbot load the installed model.",
    );
  if (window < 16000)
    throw new Error(
      "Bitterbot needs at least 16,000 context tokens. Increase the loaded context and the agent limit or choose a larger model.",
    );
  const floor = defaults?.compaction?.reserveTokensFloor;
  if (floor && floor + 4096 >= window)
    throw new Error(
      "Bitterbot needs more room for context. Reduce the configured compaction reserve.",
    );
  const providers = base.models?.providers ?? {};
  const stem = "local-" + candidate.runtime;
  let provider = stem;
  for (let i = 2; Object.hasOwn(providers, provider); i++) {
    const existing = providers[provider];
    if (
      existing.auth === "none" &&
      existing.api === runtime.api &&
      existing.baseUrl === runtime.baseUrl &&
      existing.models.length === 1 &&
      existing.models[0].id === candidate.id &&
      existing.localTools
    )
      break;
    provider = stem + "-" + i;
  }
  const ref = provider + "/" + candidate.id;
  const pin = {
    provider,
    model: candidate.id,
    baseUrl: runtime.baseUrl,
    api: runtime.api,
    digest: candidate.digest,
  };
  const config: BitterbotConfig = {
    ...base,
    models: {
      ...base.models,
      localOnly: options.restrict ? pin : undefined,
      providers: {
        ...providers,
        [provider]: {
          baseUrl: runtime.baseUrl,
          api: runtime.api,
          auth: "none",
          localTools: options.tools,
          models: [
            {
              id: candidate.id,
              name: candidate.id,
              ...(candidate.digest ? { localDigest: candidate.digest } : {}),
              ...(candidate.studio ? { localStudio: candidate.studio } : {}),
              reasoning: false,
              input: ["text"],
              contextWindow: window,
              maxTokens: 2048,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            },
          ],
        },
      },
    },
    agents: {
      ...base.agents,
      defaults: {
        ...defaults,
        model: options.keepDefault
          ? defaults?.model
          : { ...(typeof defaults?.model === "object" ? defaults.model : {}), primary: ref },
        models: { ...defaults?.models, [ref]: defaults?.models?.[ref] ?? {} },
        ...(options.restrict
          ? {
              memorySearch: {
                ...defaults?.memorySearch,
                provider: "local",
                fallback: "none",
                local: { ...defaults?.memorySearch?.local, autoDownload: options.download },
              },
            }
          : {}),
      },
    },
  };
  return { config, provider, ref, window };
}

export async function recheckLocalTest(test: LocalTest) {
  if (Date.now() - test.testedAt > 15 * 60_000)
    throw new Error("The local model check expired. Run setup again.");
  const { candidate, window } = test;
  if (candidate.runtime === "lmstudio")
    return confirmLocalModel(candidate, window, undefined, { allowIdle: true });
  const inventory = await listLocalModels(candidate.runtime, { connection: candidate.connection });
  const match = inventory.candidates.find(
    (c) => c.id === candidate.id && c.digest === candidate.digest,
  );
  if (!match || ((await inspectLocalModel(match)).window ?? 0) < window) {
    throw new Error("The model or its loaded context changed. Run setup again.");
  }
  // Ollama evicts idle models (often after five minutes). The completed
  // probe already confirmed the allocation. On the next request we re-pin
  // the digest and send num_ctx again.
  await confirmLocalModel(candidate, window, undefined, { allowIdle: true });
}

/** Recheck the saved route under the running gateway identity after handoff. */
export async function checkSavedLocalChat(config: BitterbotConfig) {
  const pin = config.models?.localOnly;
  if (!pin) throw new Error("No restricted model selected.");
  const runtime = pin.api === "ollama" ? "ollama" : "lmstudio";
  const { candidates } = await listLocalModels(runtime);
  const candidate = candidates.find((m) => m.id === pin.model && m.digest === pin.digest);
  if (!candidate) throw new Error("The selected model was removed or changed.");
  const test = await probeLocalModel(
    config,
    pin.provider,
    await inspectLocalModel(candidate),
    true,
  );
  return { model: pin.model, latencyMs: test.latencyMs };
}

// Use the runtime's resolver, prompt builder, agent loop and transport, but no
// session persistence, user files, tool registry, plugins, telemetry or delivery.
export async function testLocalModel(
  base: BitterbotConfig,
  choice: LocalCandidate,
  signal?: AbortSignal,
): Promise<LocalTest> {
  const candidate = await inspectLocalModel(choice, signal);
  const { config, provider } = configureLocalModel(
    {
      agents: {
        defaults: {
          contextTokens: base.agents?.defaults?.contextTokens,
          compaction: { reserveTokensFloor: base.agents?.defaults?.compaction?.reserveTokensFloor },
        },
      },
    },
    candidate,
    { restrict: true, tools: "off", download: false },
  );
  return probeLocalModel(config, provider, candidate, false, signal);
}

async function probeLocalModel(
  config: BitterbotConfig,
  provider: string,
  candidate: LocalCandidate,
  chatOnly: boolean,
  signal?: AbortSignal,
): Promise<LocalTest> {
  const ref = provider + "/" + candidate.id;
  const directory = await mkdtemp(join(tmpdir(), "bitterbot-model-check-"));
  try {
    const { model, error } = resolveModel(provider, candidate.id, directory, config);
    if (!model) throw new Error(error);
    const window = model.contextWindow;
    if ((candidate.window ?? 0) < window) throw new Error("The loaded context is too small.");
    const stream = localTransport(config, model, candidate.connection);
    if (!stream) throw new Error("Missing local transport.");
    const run = async (prompt: string, tools: AgentTool[], timeout: number) => {
      const systemPrompt = buildEmbeddedSystemPrompt({
        workspaceDir: "/setup",
        reasoningTagHint: false,
        runtimeInfo: { host: "setup", os: "test", arch: "test", node: "test", model: ref },
        tools,
        modelAliasLines: [],
        userTimezone: "UTC",
        contextFiles: [],
      });
      let requests = 0;
      const agent = new Agent({
        initialState: { model, systemPrompt, tools, thinkingLevel: "off" },
        streamFn: (target, context, opts) => {
          if (++requests > (tools.length ? 2 : 1)) throw new Error("Unexpected extra turn");
          return stream(target, context, { ...opts, temperature: 0 });
        },
      });
      signal?.throwIfAborted();
      const abort = () => agent.abort();
      signal?.addEventListener("abort", abort, { once: true });
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        abort();
      }, timeout);
      try {
        await agent.prompt(prompt);
        signal?.throwIfAborted();
        if (timedOut)
          throw new Error(
            "The local model timed out. Let it finish loading in the server, then retry or choose a smaller model.",
          );
        const last = agent.state.messages.at(-1);
        if (last?.role === "assistant" && last.errorMessage === studioLoadError)
          throw new Error(studioLoadError);
        if (last?.role !== "assistant" || last.stopReason !== "stop") return "";
        return last.content
          .map((p) => (p.type === "text" ? p.text : ""))
          .join("")
          .trim();
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
      }
    };
    const start = Date.now();
    // The first GPU load can compile kernels for several minutes. Keep
    // the chat plus tool check within the browser's five-minute RPC budget.
    const reply = await run("Say hello in one short sentence. Do not call tools.", [], 240_000);
    if (!reply)
      throw new Error(
        "No complete text reply. Check that the model is loaded, has enough memory and supports streaming chat.",
      );
    const latencyMs = Date.now() - start;
    await confirmLocalModel(candidate, window, signal);
    let tools = false;
    if (!chatOnly && candidate.tools !== false) {
      const input = randomUUID().slice(0, 8);
      const result = randomUUID().slice(0, 8);
      let calls = 0;
      const tool: AgentTool = {
        name: "check_local",
        label: "Check",
        description: "Return a verification code for this value.",
        parameters: Type.Object({ value: Type.String() }, { additionalProperties: false }),
        execute: async (_id, args) => {
          if (
            ++calls !== 1 ||
            !args ||
            typeof args !== "object" ||
            !("value" in args) ||
            args.value !== input
          )
            throw new Error("Invalid check");
          return { content: [{ type: "text", text: result }], details: {} };
        },
      };
      const answer = await run(
        "Call check_local exactly once with value " +
          input +
          " and reply with the returned verification code.",
        [tool],
        30000,
      ).catch(() => "");
      tools = calls === 1 && answer.includes(result);
    }
    signal?.throwIfAborted();
    return { candidate, window, tools, latencyMs, testedAt: Date.now() };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
