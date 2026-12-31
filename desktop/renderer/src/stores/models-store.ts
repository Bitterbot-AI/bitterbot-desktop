import { create } from "zustand";
import { useGatewayStore } from "./gateway-store";

export type ModelTier = "frontier" | "mid" | "workhorse";

export interface ModelCatalogEntry {
  id: string;
  name: string;
  provider: string;
  contextWindow?: number;
  reasoning?: boolean;
  input?: Array<"text" | "image">;
  /** Selectable under the node's model policy. Absent = allowed (old gateway). */
  allowed?: boolean;
  /** Promoted in the lean curated picker. Absent on older gateways. */
  featured?: boolean;
  /** Curated tier for grouping the featured set. */
  tier?: ModelTier;
  /** The single recommended everyday default. */
  isDefault?: boolean;
}

export interface SessionModelInfo {
  /** Effective model id for the session (override or default). */
  model: string;
  provider: string;
  /** True when the session carries a stored model override. */
  overridden: boolean;
}

interface SessionsListRow {
  key: string;
  model?: string;
  modelProvider?: string;
  modelOverridden?: boolean;
}

interface SessionsListResult {
  sessions?: SessionsListRow[];
  defaults?: { model?: string | null; modelProvider?: string | null };
}

export interface ProviderProfileStatus {
  profileId: string;
  type: "api_key" | "token" | "oauth";
  email?: string;
  inCooldown: boolean;
  disabledUntil?: number;
  errorCount?: number;
  lastUsed?: number;
}

export interface ProviderAuthStatus {
  provider: string;
  profiles: ProviderProfileStatus[];
  envPresent: boolean;
  envSource?: string;
  configKeyPresent: boolean;
  keyless?: boolean;
  localTools?: "off" | "read" | "full";
  restricted?: boolean;
  winningSource: string | null;
  /** Provider removed upstream; listed only so a stale profile can be deleted. */
  retired?: string;
}

export interface AuthProbeResult {
  ok: boolean;
  status?: number;
  latencyMs?: number;
  model?: string;
  error?: string;
  unsupported?: boolean;
}

interface ModelsState {
  catalog: ModelCatalogEntry[];
  catalogLoaded: boolean;
  catalogLoading: boolean;
  /** Effective model per chat session key, as last fetched/patched. */
  sessionModels: Record<string, SessionModelInfo>;
  switching: Record<string, boolean>;
  /** Per-provider credential status from models.auth.list. */
  authStatus: ProviderAuthStatus[];
  authError: string | null;
  authLoading: boolean;
  /** The node's default model ("provider/model") from sessions.list defaults. */
  defaultModel: string | null;

  loadCatalog: (opts?: { force?: boolean }) => Promise<void>;
  loadSessionModel: (sessionKey: string) => Promise<void>;
  setSessionModel: (sessionKey: string, modelRef: string | null) => Promise<SessionModelInfo>;
  loadAuthStatus: () => Promise<void>;
  loadDefaultModel: () => Promise<void>;
  setDefaultModel: (modelRef: string) => Promise<void>;
  testKey: (
    params: {
      provider: string;
      apiKey?: string;
      profileId?: string;
      baseUrl?: string;
    },
    timeoutMs?: number,
  ) => Promise<AuthProbeResult>;
  saveKey: (params: {
    provider: string;
    name?: string;
    credentialType?: "api_key" | "token";
    value: string;
  }) => Promise<{ profileId: string }>;
  deleteProfile: (profileId: string) => Promise<void>;
}

/**
 * Group catalog entries by provider, preserving catalog order within
 * each provider. Returned as [provider, entries] pairs sorted by name.
 */
export function groupCatalogByProvider(
  catalog: ModelCatalogEntry[],
): Array<[string, ModelCatalogEntry[]]> {
  const groups = new Map<string, ModelCatalogEntry[]>();
  for (const entry of catalog) {
    const list = groups.get(entry.provider);
    if (list) {
      list.push(entry);
    } else {
      groups.set(entry.provider, [entry]);
    }
  }
  return [...groups.entries()].toSorted((a, b) => a[0].localeCompare(b[0]));
}

const TIER_ORDER: ModelTier[] = ["frontier", "mid", "workhorse"];
export const TIER_LABEL: Record<ModelTier, string> = {
  frontier: "Frontier",
  mid: "Mid",
  workhorse: "Workhorse",
};

/**
 * Group the featured (curated) entries by tier, frontier first, so the picker
 * can show a lean promoted menu. Non-featured entries are ignored here — they
 * remain reachable via search and the "show all" toggle. Returns only tiers
 * that have at least one model.
 */
export function groupFeaturedByTier(
  catalog: ModelCatalogEntry[],
): Array<[ModelTier, ModelCatalogEntry[]]> {
  const groups = new Map<ModelTier, ModelCatalogEntry[]>();
  for (const entry of catalog) {
    if (!entry.featured || !entry.tier) continue;
    const list = groups.get(entry.tier);
    if (list) {
      list.push(entry);
    } else {
      groups.set(entry.tier, [entry]);
    }
  }
  return TIER_ORDER.filter((t) => groups.has(t)).map((t) => [t, groups.get(t) ?? []]);
}

// Monotonic sequence per session key: a slow loadSessionModel (two RPCs)
// must never overwrite the result of a later load or a sessions.patch.
const sessionModelSeq: Record<string, number> = {};

export const useModelsStore = create<ModelsState>((set, get) => ({
  catalog: [],
  catalogLoaded: false,
  catalogLoading: false,
  sessionModels: {},
  switching: {},
  authStatus: [],
  authError: null,
  authLoading: false,
  defaultModel: null,

  loadCatalog: async (opts) => {
    const { catalogLoaded, catalogLoading } = get();
    if (catalogLoading || (catalogLoaded && !opts?.force)) return;
    set({ catalogLoading: true });
    try {
      const { request, client } = useGatewayStore.getState();
      const res = await request<{ models?: ModelCatalogEntry[] }>(
        "models.list",
        opts?.force ? { refresh: true } : {},
      );
      if (client !== useGatewayStore.getState().client) return;
      set({
        catalog: Array.isArray(res?.models) ? res.models : [],
        catalogLoaded: true,
        catalogLoading: false,
      });
    } catch {
      // Error toast is dispatched centrally by gateway-store; keep prior
      // catalog (possibly empty) and allow a later retry.
      set({ catalogLoading: false });
    }
  },

  loadSessionModel: async (sessionKey) => {
    const seq = (sessionModelSeq[sessionKey] = (sessionModelSeq[sessionKey] ?? 0) + 1);
    const { request, client } = useGatewayStore.getState();
    // Resolve the UI's session key (often an alias like "default") to the
    // canonical store key so we can match the sessions.list row.
    let canonicalKey = sessionKey;
    try {
      const resolved = await request<{ ok?: boolean; key?: string }>("sessions.resolve", {
        key: sessionKey,
      });
      if (resolved?.key) canonicalKey = resolved.key;
    } catch {
      // Older gateways, or a brand-new session with no store entry yet:
      // fall back to the raw key (the defaults below still apply).
    }
    try {
      const res = await request<SessionsListResult>("sessions.list", {});
      if (client !== useGatewayStore.getState().client || sessionModelSeq[sessionKey] !== seq) {
        // A later load or a sessions.patch won while we were in flight.
        return;
      }
      const row = res?.sessions?.find((s) => s.key === canonicalKey);
      const model = row?.model ?? res?.defaults?.model ?? "";
      const provider = row?.modelProvider ?? res?.defaults?.modelProvider ?? "";
      if (!model) return;
      set((state) => ({
        sessionModels: {
          ...state.sessionModels,
          [sessionKey]: {
            model,
            provider,
            overridden: row?.modelOverridden === true,
          },
        },
      }));
    } catch {
      // Central toast covers the failure; leave prior state in place.
    }
  },

  setSessionModel: async (sessionKey, modelRef) => {
    // Invalidate any in-flight loadSessionModel so its stale response can't
    // overwrite the patch result we're about to write.
    sessionModelSeq[sessionKey] = (sessionModelSeq[sessionKey] ?? 0) + 1;
    const { request, client } = useGatewayStore.getState();
    set((state) => ({ switching: { ...state.switching, [sessionKey]: true } }));
    try {
      const res = await request<{
        ok?: boolean;
        entry?: { modelOverride?: string };
        resolved?: { model?: string; modelProvider?: string };
      }>("sessions.patch", { key: sessionKey, model: modelRef });
      const info: SessionModelInfo = {
        model: res?.resolved?.model ?? "",
        provider: res?.resolved?.modelProvider ?? "",
        overridden: Boolean(res?.entry?.modelOverride?.trim()),
      };
      if (info.model && client === useGatewayStore.getState().client) {
        sessionModelSeq[sessionKey] = (sessionModelSeq[sessionKey] ?? 0) + 1;
        set((state) => ({
          sessionModels: { ...state.sessionModels, [sessionKey]: info },
        }));
      }
      return info;
    } finally {
      set((state) => {
        const switching = { ...state.switching };
        delete switching[sessionKey];
        return { switching };
      });
    }
  },

  loadAuthStatus: async () => {
    if (get().authLoading) return;
    set({ authLoading: true });
    try {
      const request = useGatewayStore.getState().request;
      const res = await request<{ providers?: ProviderAuthStatus[] }>("models.auth.list", {});
      set({
        authError: null,
        authStatus: Array.isArray(res?.providers) ? res.providers : [],
        authLoading: false,
      });
    } catch (err) {
      set({
        authLoading: false,
        authError: err instanceof Error ? err.message : "Check your gateway connection.",
      });
    }
  },

  loadDefaultModel: async () => {
    try {
      const request = useGatewayStore.getState().request;
      const res = await request<{
        defaults?: { model?: string | null; modelProvider?: string | null };
      }>("sessions.list", {});
      const model = res?.defaults?.model;
      const provider = res?.defaults?.modelProvider;
      set({ defaultModel: model ? (provider ? `${provider}/${model}` : model) : null });
    } catch {
      // Central toast covers failures.
    }
  },

  setDefaultModel: async (modelRef) => {
    const request = useGatewayStore.getState().request;
    const res = await request<{ ok?: boolean; model?: string }>("models.setDefault", {
      model: modelRef,
    });
    if (res?.model) {
      set({ defaultModel: res.model });
    }
    // The allowlist may have gained an entry; keep the catalog view fresh.
    await get().loadDefaultModel();
  },

  testKey: async (params, timeoutMs) => {
    const request = useGatewayStore.getState().request;
    type ProbeResponse = { result?: AuthProbeResult };
    const res = timeoutMs
      ? await request<ProbeResponse>("models.auth.test", params, { timeoutMs })
      : await request<ProbeResponse>("models.auth.test", params);
    return res?.result ?? { ok: false, error: "empty probe response" };
  },

  saveKey: async (params) => {
    const request = useGatewayStore.getState().request;
    const res = await request<{ ok?: boolean; profileId?: string }>("models.auth.set", params);
    // New keys can add providers/models: refresh both the auth panel and the
    // catalog (server already busted its cache; refresh:true keeps the UI in
    // lockstep even if that failed).
    await Promise.all([
      get().loadAuthStatus(),
      (async () => {
        try {
          const fresh = await request<{ models?: ModelCatalogEntry[] }>("models.list", {
            refresh: true,
          });
          if (Array.isArray(fresh?.models)) {
            set({ catalog: fresh.models, catalogLoaded: true });
          }
        } catch {
          // Non-fatal; the stale catalog stays until the next open.
        }
      })(),
    ]);
    return { profileId: res?.profileId ?? "" };
  },

  deleteProfile: async (profileId) => {
    const request = useGatewayStore.getState().request;
    await request("models.auth.delete", { profileId });
    await get().loadAuthStatus();
  },
}));
