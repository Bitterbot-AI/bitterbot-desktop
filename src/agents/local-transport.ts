import type { StreamFn } from "@mariozechner/pi-agent-core";
import type { Api, Model } from "@mariozechner/pi-ai";
import type { BitterbotConfig } from "../config/types.js";
import { checkedModel, type LocalRuntime } from "./local-route.js";
import { createOllamaStreamFn, OLLAMA_NATIVE_BASE_URL } from "./ollama-stream.js";

/** The same adapter serves chat, compaction, Doctor and attributed jobs. */
export function localTransport(
  cfg: BitterbotConfig | undefined,
  model: Model<Api>,
): StreamFn | undefined {
  const provider = cfg?.models?.providers?.[model.provider];
  if (provider?.auth !== "none") {
    if (cfg?.models?.localOnly) checkedModel(cfg, model);
    return model.api === "ollama"
      ? createOllamaStreamFn(model.baseUrl?.trim() || provider?.baseUrl || OLLAMA_NATIVE_BASE_URL)
      : undefined;
  }
  const selected = checkedModel(cfg, model);
  const pin = cfg?.models?.localOnly;
  const transport = createOllamaStreamFn(selected.baseUrl, {
    compatible: selected.api === "openai-completions",
    verify: async (signal) => {
      if (!pin) return;
      const { listLocalModels } = await import("./local-inventory.js");
      const runtime: LocalRuntime = pin.api === "ollama" ? "ollama" : "lmstudio";
      const { candidates, problem } = await listLocalModels(runtime, signal);
      const match = candidates.find((c) => c.id === pin.model);
      if (
        !match ||
        (runtime === "ollama" && (!pin.digest || match.digest !== pin.digest)) ||
        (runtime === "lmstudio" && (match.window ?? 0) < selected.contextWindow)
      ) {
        throw new Error(
          problem ?? "The local model changed or was removed. Test it again in Models & Keys.",
        );
      }
    },
  });
  return (target, context, options) => {
    if (target.id !== model.id || target.provider !== model.provider)
      throw new Error("Local route changed during generation.");
    return transport(checkedModel(cfg, target), context, {
      ...options,
      apiKey: undefined,
      headers: undefined,
    });
  };
}
