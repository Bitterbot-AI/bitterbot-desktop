export type ModelApi =
  | "openai-completions"
  | "openai-responses"
  | "anthropic-messages"
  | "google-generative-ai"
  | "github-copilot"
  | "bedrock-converse-stream"
  | "ollama";

export type ModelCompatConfig = {
  supportsStore?: boolean;
  supportsDeveloperRole?: boolean;
  supportsReasoningEffort?: boolean;
  supportsUsageInStreaming?: boolean;
  supportsStrictMode?: boolean;
  maxTokensField?: "max_completion_tokens" | "max_tokens";
  thinkingFormat?: "openai" | "zai" | "qwen";
  requiresToolResultName?: boolean;
  requiresAssistantAfterToolResult?: boolean;
  requiresThinkingAsText?: boolean;
  requiresMistralToolIds?: boolean;
};

export type ModelProviderAuthMode = "api-key" | "aws-sdk" | "oauth" | "token" | "none";

export type ModelDefinitionConfig = {
  /** Digest captured during guided local setup, including default-only selections. */
  localDigest?: string;
  /** LM Studio library identity. A loaded instance can have a different, reusable ID. */
  localStudio?: { key: string; variant?: string; sizeBytes?: number };
  id: string;
  name: string;
  api?: ModelApi;
  reasoning: boolean;
  input: Array<"text" | "image">;
  cost: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
  };
  contextWindow: number;
  maxTokens: number;
  headers?: Record<string, string>;
  compat?: ModelCompatConfig;
};

export type LocalToolMode = "off" | "read" | "full";

export type ModelProviderConfig = {
  baseUrl: string;
  apiKey?: string;
  auth?: ModelProviderAuthMode;
  api?: ModelApi;
  headers?: Record<string, string>;
  authHeader?: boolean;
  /** Tool ceiling for a tested local endpoint, intersected with the normal tool policy. */
  localTools?: LocalToolMode;
  models: ModelDefinitionConfig[];
};

export type BedrockDiscoveryConfig = {
  enabled?: boolean;
  region?: string;
  providerFilter?: string[];
  refreshInterval?: number;
  defaultContextWindow?: number;
  defaultMaxTokens?: number;
};

export type LiveModelDiscoveryConfig = {
  // Query each provider's /models endpoint at catalog-build time so the picker
  // reflects what the provider actually serves (retired snapshots gone, newer-
  // than-SDK models present) instead of the vendored pi-ai catalog. Default on;
  // set false to fall back to the vendored/curated list only. Failures always
  // degrade to the vendored list, so this is safe to leave enabled.
  enabled?: boolean;
  // Per-provider probe timeout in milliseconds (default 6000).
  timeoutMs?: number;
};

export type ModelsConfig = {
  mode?: "merge" | "replace";
  providers?: Record<string, ModelProviderConfig>;
  bedrockDiscovery?: BedrockDiscoveryConfig;
  liveDiscovery?: LiveModelDiscoveryConfig;
  /** Pin inference to an approved local endpoint, independently of model aliases. */
  localOnly?: {
    provider: string;
    model: string;
    baseUrl: string;
    api: "ollama" | "openai-completions";
    digest?: string;
  };
};
