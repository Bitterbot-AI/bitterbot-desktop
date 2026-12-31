import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import type { ModelDefinitionConfig } from "../config/types.models.js";
import { isHostedTag, LOCAL_RUNTIMES, type LocalRuntime } from "./local-route.js";
import {
  WindowsMetadataInterrupted,
  connectionRefused,
  fetchLocalMetadata,
  interopHelp,
  type ModelConnection,
} from "./local-wsl.js";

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
          max_context_length: size.nullable(),
          selected_variant: z.string().min(1).max(192).optional(),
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
  /** Held for the whole verification, never a global routing decision. */
  connection?: ModelConnection;
  id: string;
  digest?: string;
  studio?: ModelDefinitionConfig["localStudio"];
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

type InventoryOptions = {
  signal?: AbortSignal;
  starting?: boolean;
  connection?: ModelConnection;
};

async function request(
  runtime: LocalRuntime,
  path: string,
  {
    signal,
    payload,
    starting,
    connection,
  }: InventoryOptions & {
    payload?: { model: string; context_length?: number };
  },
) {
  const url = new URL(path, LOCAL_RUNTIMES[runtime].baseUrl);
  // Ollama may refresh GPU availability here after idle eviction. Keep
  // discovery fast, but give the post-test allocation check more time.
  // At sign-in the gateway may win the race with the local model app.
  // During an active tool loop the OS can be paging in the verified model.
  // Give dispatch inventory GETs extra time without resending any request.
  // Never retry a model load or a response from a different server.
  const attempts =
    starting &&
    !payload &&
    process.env.BITTERBOT_SERVICE_KIND === "gateway" &&
    process.uptime() < 180
      ? 21
      : 1;
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted();
    try {
      const timeout = AbortSignal.timeout(
        path === "/api/v1/models/load"
          ? 120_000
          : path === "/api/ps"
            ? 10000
            : path === "/api/show" && connection === "windows"
              ? 15_000
              : starting && !payload
                ? 12_000
                : 4000,
      );
      const result = await fetchLocalMetadata(
        url.href,
        {
          redirect: "error",
          credentials: "omit",
          signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
          ...(payload
            ? {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(payload),
              }
            : {}),
        },
        connection,
      );
      return { data: await readResponse(result.response), connection: result.connection };
    } catch (err) {
      // A stalled WSL launch can take ten seconds before the process
      // exits. Use a fresh, bounded deadline on the same Windows route.
      if (err instanceof WindowsMetadataInterrupted && attempt < (starting && !payload ? 4 : 2)) {
        connection = "windows";
        await delay(250, undefined, { signal });
        continue;
      }
      if (!connectionRefused(err) || attempt >= attempts) throw err;
      await delay(1000, undefined, { signal });
    }
  }
}

async function readResponse(res: Response): Promise<unknown> {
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
  options: InventoryOptions = {},
): Promise<LocalInventory> {
  try {
    const candidates: LocalCandidate[] = [];
    const result = await request(
      runtime,
      runtime === "ollama" ? "/api/tags" : "/api/v1/models",
      options,
    );
    if (runtime === "ollama") {
      const data = tags.parse(result.data);
      for (const m of data.models) {
        if (!m || isHostedTag(m.name) || m.remote_host || m.remote_model) continue;
        candidates.push({
          runtime,
          connection: result.connection,
          id: m.name,
          digest: m.digest,
          bytes: m.size,
        });
      }
    } else {
      const data = studio.parse(result.data);
      for (const m of data.models) {
        if (!m || isHostedTag(m.key)) continue;
        const instances = m.loaded_instances.length ? m.loaded_instances : [undefined];
        for (const instance of instances) {
          if (instance && isHostedTag(instance.id)) continue;
          candidates.push({
            runtime,
            connection: result.connection,
            id: instance?.id ?? m.key,
            studio: { key: m.key, variant: m.selected_variant, sizeBytes: m.size_bytes },
            loaded: Boolean(instance),
            bytes: m.size_bytes,
            window: instance
              ? Math.min(m.max_context_length ?? Infinity, instance.config.context_length)
              : (m.max_context_length ?? undefined),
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
        err instanceof Error && err.name === "TimeoutError"
          ? "The local model server took too long to respond. Check free memory and try again."
          : err instanceof Error &&
              (err.message.startsWith("This server") ||
                err.message === interopHelp ||
                err instanceof WindowsMetadataInterrupted)
            ? err.message
            : runtime === "ollama"
              ? "Server unavailable. Open Ollama on the gateway computer (port 11434) and retry."
              : "Server unavailable. Start LM Studio’s local server in Developer on the gateway computer (port 1234) and retry.",
    };
  }
}

export async function inspectLocalModel(
  candidate: LocalCandidate,
  signal?: AbortSignal,
): Promise<LocalCandidate> {
  if (candidate.runtime === "lmstudio") return candidate;
  const data = details.parse(
    (
      await request("ollama", "/api/show", {
        signal,
        payload: { model: candidate.id },
        connection: candidate.connection,
      })
    ).data,
  );
  if (data.remote_host || data.remote_model || !data.capabilities.includes("completion")) {
    throw new Error("Choose an installed local chat model.");
  }
  const architecture = data.model_info["general.architecture"];
  const window = size.safeParse(data.model_info[String(architecture) + ".context_length"]);
  if (!window.success)
    throw new Error("Ollama did not report a context limit. Update Ollama and retry.");
  return { ...candidate, window: window.data, tools: data.capabilities.includes("tools") };
}

export const studioLoadError =
  "LM Studio could not load this model with the requested context. Check free memory, update LM Studio or load the model manually and retry.";

const loadResponse = z.object({
  type: z.literal("llm"),
  status: z.literal("loaded"),
  instance_id: id,
});
const loading = new Map<string, Promise<void>>();

async function loadStudioModel(
  key: string,
  window: number,
  signal?: AbortSignal,
  connection?: ModelConnection,
) {
  try {
    const data = loadResponse.parse(
      (
        await request("lmstudio", "/api/v1/models/load", {
          signal,
          connection,
          payload: { model: key, context_length: window },
        })
      ).data,
    );
    if (data.instance_id !== key) throw new Error(studioLoadError);
  } catch {
    signal?.throwIfAborted();
    throw new Error(studioLoadError);
  }
}

// LM Studio's OpenAI endpoint can auto-load with a much smaller window than
// advertised. Only wake the exact library entry chosen in setup. Never replace
// a running instance or silently substitute a library key for a custom alias.
export async function verifyStudioModel(
  selected: Pick<LocalCandidate, "id" | "studio" | "connection">,
  window: number,
  mode: "dispatch" | "confirm" | "finish",
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const { candidates, problem } = await listLocalModels("lmstudio", {
    signal,
    starting: mode === "dispatch",
    connection: selected.connection,
  });
  signal?.throwIfAborted();
  const match = candidates.find((c) => c.id === selected.id);
  const saved = selected.studio;
  if (
    !match ||
    (saved &&
      (match.studio?.key !== saved.key ||
        match.studio.variant !== saved.variant ||
        match.studio.sizeBytes !== saved.sizeBytes))
  ) {
    throw new Error(
      problem ?? "The selected LM Studio model changed or was removed. Repeat local setup.",
    );
  }
  if ((match.window ?? 0) < window) {
    throw new Error(
      "LM Studio needs at least " +
        window +
        " context tokens for this connection. Check the loaded context or choose another model.",
    );
  }
  if (match.loaded) return match.connection;
  if (saved?.key !== selected.id || mode === "confirm") {
    throw new Error(
      "LM Studio needs the selected instance loaded with the tested context. Load it or repeat local setup.",
    );
  }
  // A previous successful probe can expire from GPU memory during the wizard.
  // Only dispatch needs a live allocation. Saving the settings must not load it.
  if (mode === "finish") return match.connection;
  const loadKey = match.connection + ":" + saved.key;
  let pending = loading.get(loadKey);
  if (!pending) {
    pending = loadStudioModel(saved.key, window, signal, match.connection).finally(() =>
      loading.delete(loadKey),
    );
    loading.set(loadKey, pending);
  }
  await pending;
  // Read back the effective allocation and identity before sending any text.
  await verifyStudioModel({ ...selected, connection: match.connection }, window, "confirm", signal);
  return match.connection;
}

export async function confirmLocalModel(
  candidate: LocalCandidate,
  window: number,
  signal?: AbortSignal,
  options?: { allowIdle?: boolean },
) {
  if (candidate.runtime === "ollama") {
    const state = loaded.parse(
      (await request("ollama", "/api/ps", { signal, connection: candidate.connection })).data,
    );
    if (options?.allowIdle && !state.models.some((m) => m.name === candidate.id)) return;
    const instance = state.models.find(
      (m) => m.name === candidate.id && (!m.digest || m.digest === candidate.digest),
    );
    if (instance?.context_length && instance.context_length >= window) return;
  } else {
    return verifyStudioModel(candidate, window, options?.allowIdle ? "finish" : "confirm", signal);
  }
  throw new Error(
    "The server did not confirm " +
      window +
      " loaded context tokens. Increase the loaded context or choose another model.",
  );
}

export async function discoverLocalModels(signal?: AbortSignal) {
  const [ollama, studio] = await Promise.all([
    listLocalModels("ollama", { signal }),
    listLocalModels("lmstudio", { signal }),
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
