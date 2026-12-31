import type { Api, Model } from "@mariozechner/pi-ai";
import type { BitterbotConfig, ModelProviderConfig } from "../config/types.js";

export const LOCAL_RUNTIMES = {
  ollama: { name: "Ollama", baseUrl: "http://127.0.0.1:11434", api: "ollama" },
  lmstudio: { name: "LM Studio", baseUrl: "http://127.0.0.1:1234/v1", api: "openai-completions" },
} as const;
export type LocalRuntime = keyof typeof LOCAL_RUNTIMES;

/** An additional restriction only. Full and legacy unconfigured routes use normal tool policy. */
export function localToolCeiling(
  config: BitterbotConfig | undefined,
  provider: string | undefined,
) {
  const mode = provider ? config?.models?.providers?.[provider]?.localTools : undefined;
  if (mode === undefined || mode === "full") return undefined;
  return mode === "read" ? "read" : "off";
}

export function localLoginHint(runtime: LocalRuntime) {
  return runtime === "lmstudio"
    ? "In LM Studio, open App Settings → Developer. Turn on Developer mode to see Enable Local LLM Service, then enable it. Leave Model Server running on port 1234."
    : "Keep Ollama enabled in your startup apps so it serves the model when you sign in.";
}

// No DNS, redirects or generic proxy URLs for setup. An administrator can explicitly
// configure a keyless private server without classifying it as on-device.
export function privateModelEndpoint(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (["localhost", "[::1]"].includes(url.hostname) ||
        (/^(?:127|10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.(?:\d+\.){1,2}\d+$/.test(url.hostname) &&
          /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)))
    );
  } catch {
    return false;
  }
}

/** Accept an origin, a versioned base, or a pasted Chat Completions URL. */
export function compatibleBaseUrl(raw: string) {
  const url = new URL(raw.trim());
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error("Use an HTTP(S) base URL without credentials, a query or a fragment.");
  }
  const path = url.pathname.replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
  url.pathname = path || "/v1";
  return url.href;
}

export function isHostedTag(id: string): boolean {
  return /(?:^|[:-])cloud(?:$|[:-])/i.test(id);
}

export function localRef(cfg?: BitterbotConfig): string | undefined {
  const pin = cfg?.models?.localOnly;
  return pin ? `${pin.provider}/${pin.model}` : undefined;
}

export function permitsModel(
  cfg: BitterbotConfig | undefined,
  provider: string,
  id: string,
): boolean {
  const pin = cfg?.models?.localOnly;
  return !pin || (pin.provider === provider && pin.model === id);
}

export function checkKeylessProvider(
  provider: Pick<ModelProviderConfig, "api" | "baseUrl" | "apiKey" | "headers" | "authHeader"> & {
    models: Array<Pick<ModelProviderConfig["models"][number], "api" | "headers">>;
  },
): void {
  if (
    !privateModelEndpoint(provider.baseUrl) ||
    !["ollama", "openai-completions"].includes(provider.api ?? "") ||
    provider.apiKey ||
    provider.authHeader ||
    provider.headers ||
    provider.models.some((m) => m.headers || (m.api && m.api !== provider.api))
  ) {
    throw new Error(
      "Keyless inference needs an explicit local or private chat endpoint without credentials.",
    );
  }
}

/** Enforce at resolution and again at dispatch. Never trust a stale models.json or
 * an arbitrary client-provided model name when a fixed local connection is selected. */
export function checkedModel(cfg: BitterbotConfig | undefined, model: Model<Api>): Model<Api> {
  const pin = cfg?.models?.localOnly;
  const entry = cfg?.models?.providers?.[model.provider];
  if (
    pin &&
    (!permitsModel(cfg, model.provider, model.id) ||
      entry?.auth !== "none" ||
      pin.api !== model.api ||
      pin.baseUrl !== model.baseUrl ||
      isHostedTag(model.id) ||
      !Object.values(LOCAL_RUNTIMES).some((r) => r.api === pin.api && r.baseUrl === pin.baseUrl))
  ) {
    throw new Error("Inference restricted to the selected local model. Check Models & Keys.");
  }
  if (entry?.auth !== "none") return model;
  checkKeylessProvider(entry);
  const definition = entry.models.find((m) => m.id === model.id);
  if (
    !definition ||
    entry.baseUrl !== model.baseUrl ||
    entry.api !== model.api ||
    (definition.localStudio &&
      (entry.api !== LOCAL_RUNTIMES.lmstudio.api ||
        entry.baseUrl !== LOCAL_RUNTIMES.lmstudio.baseUrl))
  ) {
    throw new Error("Local model configuration changed. Refresh and test the connection again.");
  }
  const contextWindow = Math.floor(
    Math.min(
      definition.contextWindow,
      model.contextWindow,
      cfg?.agents?.defaults?.contextTokens ?? Infinity,
    ),
  );
  const maxTokens = Math.floor(Math.min(definition.maxTokens, model.maxTokens, contextWindow / 4));
  if (!(contextWindow >= 16000 && maxTokens > 0)) {
    throw new Error(
      "Local model needs at least 16,000 context tokens for the agent. Increase context or choose a different model.",
    );
  }
  return { ...model, contextWindow, maxTokens, headers: undefined };
}
