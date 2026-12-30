import { z } from "zod";
import { isHostedTag, LOCAL_RUNTIMES, type LocalRuntime } from "./local-route.js";

const id = z
  .string()
  .min(1)
  .max(192)
  .regex(/^[\w.][\w./:@+-]*$/)
  .refine((s) => !s.includes(".."));
const size = z.number().int().positive();
const tags = z.object({
  models: z
    .array(
      z
        .object({
          name: id,
          digest: z.string().min(1).max(128),
          size: size.optional(),
          remote_host: z.string().nullish(),
          remote_model: z.string().nullish(),
        })
        .passthrough()
        .nullable()
        .catch(null),
    )
    .max(2048),
});
const studio = z.object({
  models: z
    .array(
      z
        .object({
          type: z.literal("llm"),
          key: id,
          max_context_length: size,
          size_bytes: size.optional(),
          loaded_instances: z.array(z.object({ id, config: z.object({ context_length: size }) })),
          capabilities: z.object({ trained_for_tool_use: z.boolean().optional() }).optional(),
        })
        .nullable()
        .catch(null),
    )
    .max(2048),
});
const details = z.object({
  remote_host: z.string().nullish(),
  remote_model: z.string().nullish(),
  capabilities: z.array(z.string()),
  model_info: z.record(z.string(), z.unknown()),
});
const loaded = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      context_length: size.optional(),
      digest: z.string().optional(),
    }),
  ),
});

export type LocalCandidate = {
  runtime: LocalRuntime;
  id: string;
  digest?: string;
  bytes?: number;
  window?: number;
  loaded?: boolean;
  tools?: boolean;
};
export type LocalInventory = {
  runtime: LocalRuntime;
  candidates: LocalCandidate[];
  problem?: string;
};

async function request(
  runtime: LocalRuntime,
  path: string,
  signal?: AbortSignal,
  model?: string,
): Promise<unknown> {
  const url = new URL(path, LOCAL_RUNTIMES[runtime].baseUrl);
  // Ollama may refresh GPU availability here after idle eviction. Keep
  // discovery fast, but give the post-test allocation check more time.
  const timeout = AbortSignal.timeout(path === "/api/ps" ? 10000 : 4000);
  const res = await fetch(url.href, {
    redirect: "error",
    credentials: "omit",
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    ...(model
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ model }),
        }
      : {}),
  });
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    if ([401, 403].includes(res.status))
      throw new Error("This server needs a key. Use a protected connection in Settings.");
    throw new Error("Unexpected server response (HTTP " + res.status + ").");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "",
    bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 2_000_000) throw new Error("Model metadata too large.");
      text += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function listLocalModels(
  runtime: LocalRuntime,
  signal?: AbortSignal,
): Promise<LocalInventory> {
  try {
    const candidates: LocalCandidate[] = [];
    if (runtime === "ollama") {
      const data = tags.parse(await request(runtime, "/api/tags", signal));
      for (const m of data.models) {
        if (!m || isHostedTag(m.name) || m.remote_host || m.remote_model) continue;
        candidates.push({ runtime, id: m.name, digest: m.digest, bytes: m.size });
      }
    } else {
      const data = studio.parse(await request(runtime, "/api/v1/models", signal));
      for (const m of data.models) {
        if (!m || isHostedTag(m.key)) continue;
        const instances = m.loaded_instances.length ? m.loaded_instances : [undefined];
        for (const instance of instances) {
          if (instance && isHostedTag(instance.id)) continue;
          candidates.push({
            runtime,
            id: instance?.id ?? m.key,
            loaded: Boolean(instance),
            bytes: m.size_bytes,
            window: Math.min(m.max_context_length, instance?.config.context_length ?? Infinity),
            tools: m.capabilities?.trained_for_tool_use,
          });
        }
      }
    }
    // Duplicate served IDs are ambiguous even when the caller selects by index.
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    for (const candidate of candidates) {
      if (seen.has(candidate.id)) duplicates.add(candidate.id);
      seen.add(candidate.id);
    }
    if (duplicates.size)
      return {
        runtime,
        candidates: candidates.filter((c) => !duplicates.has(c.id)),
        problem: "Duplicate model IDs skipped. Assign unique instance names.",
      };
    return {
      runtime,
      candidates,
      problem: candidates.length ? undefined : "No eligible local models found.",
    };
  } catch (err) {
    return {
      runtime,
      candidates: [],
      problem:
        err instanceof Error && err.message.startsWith("This server")
          ? err.message
          : "Server unavailable. Start its local server on the Bitterbot host and retry.",
    };
  }
}

export async function inspectLocalModel(
  candidate: LocalCandidate,
  signal?: AbortSignal,
): Promise<LocalCandidate> {
  if (candidate.runtime === "lmstudio") return candidate;
  const data = details.parse(await request("ollama", "/api/show", signal, candidate.id));
  if (data.remote_host || data.remote_model || !data.capabilities.includes("completion")) {
    throw new Error("Choose an installed local chat model.");
  }
  const architecture = data.model_info["general.architecture"];
  const window = size.safeParse(data.model_info[String(architecture) + ".context_length"]);
  if (!window.success)
    throw new Error("Ollama did not report a context limit. Update Ollama and retry.");
  return { ...candidate, window: window.data, tools: data.capabilities.includes("tools") };
}

export async function confirmLocalModel(
  candidate: LocalCandidate,
  window: number,
  signal?: AbortSignal,
  options?: { allowIdle?: boolean },
) {
  if (candidate.runtime === "ollama") {
    const state = loaded.parse(await request("ollama", "/api/ps", signal));
    if (options?.allowIdle && !state.models.some((m) => m.name === candidate.id)) return;
    const instance = state.models.find(
      (m) => m.name === candidate.id && (!m.digest || m.digest === candidate.digest),
    );
    if (instance?.context_length && instance.context_length >= window) return;
  } else {
    const match = (await listLocalModels("lmstudio", signal)).candidates.find(
      (m) => m.id === candidate.id,
    );
    if (match?.loaded && (match.window ?? 0) >= window) return;
  }
  throw new Error(
    "The server did not confirm " +
      window +
      " loaded context tokens. Increase the loaded context or choose another model.",
  );
}

export async function discoverLocalModels(signal?: AbortSignal) {
  const [ollama, studio] = await Promise.all([
    listLocalModels("ollama", signal),
    listLocalModels("lmstudio", signal),
  ]);
  // Bound work on large libraries. Inspect later pages only when the owner picks a tag.
  const choices = ollama.candidates.slice(0, 8);
  const verified: LocalCandidate[] = [];
  for (let i = 0; i < choices.length; i += 4) {
    const results = await Promise.allSettled(
      choices.slice(i, i + 4).map((m) => inspectLocalModel(m, signal)),
    );
    for (const r of results) if (r.status === "fulfilled") verified.push(r.value);
  }
  ollama.candidates = [...verified, ...ollama.candidates.slice(8)];
  if (!ollama.candidates.length && !ollama.problem)
    ollama.problem = "No confirmed chat models. Check for embedding-only models or update Ollama.";
  return [ollama, studio];
}
