import type { StreamFn } from "@mariozechner/pi-agent-core";
import type { Api, Model } from "@mariozechner/pi-ai";
import type { BitterbotConfig } from "../config/types.js";
import { checkedModel, LOCAL_RUNTIMES, type LocalRuntime } from "./local-route.js";
import type { ModelConnection } from "./local-wsl.js";
import { createOllamaStreamFn, OLLAMA_NATIVE_BASE_URL } from "./ollama-stream.js";

/** The same adapter serves chat, compaction, Doctor and attributed jobs. */
export function localTransport(
  cfg: BitterbotConfig | undefined,
  model: Model<Api>,
  connection?: ModelConnection,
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
  const definition = provider.models.find((m) => m.id === selected.id);
  const digest = definition?.localDigest;
  const studio = definition?.localStudio;
  const runtime: LocalRuntime = selected.api === "ollama" ? "ollama" : "lmstudio";
  const guided =
    selected.baseUrl === LOCAL_RUNTIMES[runtime].baseUrl &&
    Boolean(
      pin ||
      digest ||
      studio ||
      (provider.localTools &&
        (runtime === "ollama" || /^local-lmstudio(?:-\d+)?$/.test(selected.provider))),
    );
  const transport = createOllamaStreamFn(selected.baseUrl, {
    compatible: selected.api === "openai-completions",
    includeUsage:
      definition?.compat?.supportsUsageInStreaming ?? (guided && runtime === "lmstudio"),
    verify: async (signal) => {
      if (!guided) return;
      const { listLocalModels, inspectLocalModel, verifyStudioModel } =
        await import("./local-inventory.js");
      // Only a guided, identity-checked route may move across the WSL boundary.
      const route = (runtime === "lmstudio" ? studio : digest || pin?.digest)
        ? connection
        : "direct";
      if (runtime === "lmstudio")
        return verifyStudioModel(
          { id: selected.id, studio, connection: route },
          selected.contextWindow,
          "dispatch",
          signal,
        );
      const { candidates, problem } = await listLocalModels(runtime, {
        signal,
        starting: true,
        connection: route,
      });
      const match = candidates.find((c) => c.id === selected.id);
      if (
        !match ||
        (pin && (!pin.digest || match.digest !== pin.digest)) ||
        (digest && match.digest !== digest) ||
        ((await inspectLocalModel(match, signal)).window ?? 0) < selected.contextWindow
      ) {
        throw new Error(
          problem ?? "The local model changed or was removed. Test it again in Models & Keys.",
        );
      }
      return match.connection;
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
