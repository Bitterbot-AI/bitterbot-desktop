import { Type } from "@sinclair/typebox";
import type { BitterbotConfig } from "../../config/config.js";
import { canonicalLedgerEnabled } from "../../config/feature-switches.js";
import type { MemoryCitationsMode } from "../../config/types.memory.js";
import { normalizeCanonicalKey, normalizeCanonicalScope } from "../../memory/canonical-facts.js";
import {
  DECISION_PREFIX,
  parseDecisionRule,
  validDecisionKey,
  type Observation,
} from "../../memory/counterfactual-learning.js";
import {
  DecisionEvidenceSchema,
  isServiceSource,
  learnsEvidenceTrust,
  needsCallerCase,
} from "../../memory/decision-evidence-contract.js";
import { localEvidenceReader } from "../../memory/decision-evidence-sources.js";
import { acquireDecision } from "../../memory/decision-evidence.js";
import { recordDecisionUse } from "../../memory/decision-observation.js";
import type { HybridChannels } from "../../memory/hybrid.js";
import { getMemorySearchManager } from "../../memory/index.js";
import { resultIsQuiet } from "../../memory/quiet-results.js";
import { isLocalOwnerSession } from "../../memory/session-trust.js";
import type { MemorySearchResult } from "../../memory/types.js";
import { parseAgentSessionKey } from "../../routing/session-key.js";
import { getActiveTaskStore } from "../../tasks/store.js";
import { resolveAgentDir, resolveSessionAgentId } from "../agent-scope.js";
import { resolveActiveProjectName } from "../canonical-facts-block.js";
import { resolveMemorySearchConfig } from "../memory-search.js";
import type { AnyAgentTool } from "./common.js";
import { jsonResult, readNumberParam, readStringParam } from "./common.js";

const MemorySearchSchema = Type.Object({
  query: Type.String(),
  maxResults: Type.Optional(Type.Number()),
  minScore: Type.Optional(Type.Number()),
});

const MemoryGetSchema = Type.Object({
  path: Type.String(),
  from: Type.Optional(Type.Number()),
  lines: Type.Optional(Type.Number()),
});

// PLAN-33 Phase 1: canonical facts ledger operations.
const MemoryPinSchema = Type.Object({
  action: Type.Union([
    Type.Literal("pin"),
    Type.Literal("list"),
    Type.Literal("get"),
    Type.Literal("retire"),
  ]),
  key: Type.Optional(Type.String()),
  value: Type.Optional(Type.String()),
  statement: Type.Optional(Type.String()),
  category: Type.Optional(Type.String()),
  // PLAN-55 Phase 1: where the fact came from (a short quote of the user's
  // words or a session line ref) and where it applies. Stored on the fact
  // for display and audit; never trusted for tier decisions.
  evidence: Type.Optional(Type.String()),
  scope: Type.Optional(Type.String()),
});

const DecisionPinSchema = Type.Object({
  ...MemoryPinSchema.properties,
  action: Type.Union([...MemoryPinSchema.properties.action.anyOf, Type.Literal("check")]),
  revision: Type.Optional(Type.String()),
  observations: Type.Optional(
    Type.Record(Type.String(), Type.Union([Type.Boolean(), Type.Integer({ minimum: 0 })])),
  ),
});

const AcquisitionSchema = Type.Object({
  ...DecisionPinSchema.properties,
  action: Type.Union([...DecisionPinSchema.properties.action.anyOf, Type.Literal("acquire")]),
  caseId: Type.Optional(Type.String()),
});
const acquisitionGuidance =
  " Use get to see configured sources. For configured decisions use acquire with the exact key before asking the owner. " +
  "If get says requiresCaseId, include the actual caseId (period or entity). Never guess it. " +
  "Configured service checks can read external APIs. Never provide credentials or URLs. " +
  "Omit observations. The host reads only configured sources. Unknown is unresolved. " +
  "Use question only when present. Cite the source IDs and times in evidence. Routing previews are never evidence.";

const decisionGuidance =
  " For an explicit private recurring decision or correction, use pin with key preference.decision.<scope> and a rule as value. " +
  "Use up to six lowercase boolean signals, ! for not, & for and, | for or. Prefix owner-only questions ask_. " +
  "One optional numeric signal: completed_drop_10pct or total_drop_10pct (at least 1–100 percent), or gap_below_45min. " +
  "Use check with the exact key to read the revision, then check with revision and current observations. " +
  "Supply known booleans and requested integer fields only. Unknown means gather evidence or wait. " +
  "Use ifFalse and ifTrue to explain why a missing signal matters. They are hypothetical. " +
  "Advisory only. Never infer permission or claim a watch was scheduled.";

// PLAN-24 HORMA Phase 0: resolve an evidence_ref (surfaced on memory_search
// results as `evidenceRefs`) back to verbatim raw source.
const MemoryExpandSchema = Type.Object({
  kind: Type.Union([Type.Literal("session"), Type.Literal("journal")]),
  path: Type.Optional(Type.String()),
  line: Type.Optional(Type.Number()),
  runId: Type.Optional(Type.String()),
  seq: Type.Optional(Type.Number()),
  window: Type.Optional(Type.Number()),
});

function resolveMemoryToolContext(options: { config?: BitterbotConfig; agentSessionKey?: string }) {
  const cfg = options.config;
  if (!cfg) {
    return null;
  }
  const agentId = resolveSessionAgentId({
    sessionKey: options.agentSessionKey,
    config: cfg,
  });
  if (!resolveMemorySearchConfig(cfg, agentId)) {
    return null;
  }
  return { cfg, agentId };
}

const GUEST_REFUSAL =
  "Not available in this conversation: the person messaging is not the owner, and this would show the owner's private memory.";

export function createMemorySearchTool(options: {
  config?: BitterbotConfig;
  agentSessionKey?: string;
  /** PLAN-53 G2: a non-owner sent this turn; recall only what a guest may see. */
  memoryGuest?: boolean;
}): AnyAgentTool | null {
  const ctx = resolveMemoryToolContext(options);
  if (!ctx) {
    return null;
  }
  const { cfg, agentId } = ctx;
  return {
    label: "Memory Search",
    name: "memory_search",
    description:
      "Required for past work, decisions, dates, people, preferences or todos. Search memory and transcripts. Trust canonical facts over snippets. Prefer dated user corrections. For totals, check the full range, count each event once and flag gaps.",
    parameters: MemorySearchSchema,
    execute: async (_toolCallId, args) => {
      const params = args as Record<string, unknown>;
      const query = readStringParam(params, "query", { required: true });
      const maxResults = readNumberParam(params, "maxResults");
      const minScore = readNumberParam(params, "minScore");
      const { manager, error } = await getMemorySearchManager({
        cfg,
        agentId,
      });
      if (!manager) {
        return jsonResult({
          results: [],
          disabled: true,
          error: options.memoryGuest ? GUEST_REFUSAL : error,
        });
      }
      try {
        const citationsMode = resolveMemoryCitationsMode(cfg);
        const includeCitations = shouldIncludeCitations({
          mode: citationsMode,
          sessionKey: options.agentSessionKey,
        });
        const searchOpts = { maxResults, minScore, sessionKey: options.agentSessionKey };
        const rawResults = options.memoryGuest
          ? ((await manager.guestSearch?.(query, searchOpts)) ?? [])
          : (await manager.search(query, { ...searchOpts, caller: "memory_search" })).filter(
              (hit) => !resultIsQuiet(options.agentSessionKey, hit),
            );
        const decorated = decorateCitations(rawResults, includeCitations);
        // PLAN-58: per-channel diagnostics are model input, so their size is
        // a config decision ("ranks" by default); a guest never sees them.
        const diagnostics = options.memoryGuest
          ? "off"
          : (resolveMemorySearchConfig(cfg, agentId)?.query.channelDiagnostics ?? "ranks");
        const results = projectChannelDiagnostics(decorated, diagnostics);
        if (options.memoryGuest) return jsonResult({ results, citations: citationsMode });
        const status = manager.status();
        // PLAN-40 funnel: the tool's return IS model input, so dream-origin
        // hits here are genuine consumption (unlike manager.search() calls
        // from the CLI or deep-recall candidate sweeps, which must never
        // stamp — adversarial F2).
        try {
          const dreamIds = rawResults
            .map((r) => r.crystal)
            .filter((c) => c?.origin === "dream" && c.id)
            .map((c) => c!.id);
          if (dreamIds.length > 0) {
            (
              manager as unknown as {
                markDreamArtifactsConsumed?(ids: readonly string[], kind: "retrieved"): void;
              }
            ).markDreamArtifactsConsumed?.(dreamIds, "retrieved");
          }
        } catch {
          /* funnel unavailable — non-critical */
        }
        // The ledger holds facts about the owner; a guest never sees it.
        const canonical = resolveCanonicalLookup(cfg, manager, query ?? "");
        return jsonResult({
          // PLAN-33 Phase 4: ledger-first — authoritative exact-key hits before
          // the fuzzy semantic results. Omitted entirely when there is no match.
          ...(canonical.length > 0 ? { canonical } : {}),
          results,
          provider: status.provider,
          model: status.model,
          fallback: status.fallback,
          citations: citationsMode,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return jsonResult({
          results: [],
          disabled: true,
          error: options.memoryGuest ? GUEST_REFUSAL : message,
        });
      }
    },
  };
}

export function createMemoryGetTool(options: {
  config?: BitterbotConfig;
  agentSessionKey?: string;
  /** PLAN-53 G2: a non-owner sent this turn; recall only what a guest may see. */
  memoryGuest?: boolean;
}): AnyAgentTool | null {
  const ctx = resolveMemoryToolContext(options);
  if (!ctx) {
    return null;
  }
  const { cfg, agentId } = ctx;
  return {
    label: "Memory Get",
    name: "memory_get",
    description:
      "Safe snippet read from MEMORY.md or memory/*.md with optional from/lines; use after memory_search to pull only the needed lines and keep context small.",
    parameters: MemoryGetSchema,
    execute: async (_toolCallId, args) => {
      const params = args as Record<string, unknown>;
      const relPath = readStringParam(params, "path", { required: true });
      const from = readNumberParam(params, "from", { integer: true });
      const lines = readNumberParam(params, "lines", { integer: true });
      const { manager, error } = await getMemorySearchManager({
        cfg,
        agentId,
      });
      if (!manager) {
        return jsonResult({
          path: relPath,
          text: "",
          disabled: true,
          error: options.memoryGuest ? GUEST_REFUSAL : error,
        });
      }
      try {
        if (options.memoryGuest && !manager.guestMayRead?.(relPath)) {
          return jsonResult({ path: relPath, text: "", disabled: true, error: GUEST_REFUSAL });
        }
        const result = await manager.readFile({
          relPath,
          ...(options.memoryGuest ? { guest: true } : {}),
          from: from ?? undefined,
          lines: lines ?? undefined,
        });
        return jsonResult(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return jsonResult({
          path: relPath,
          text: "",
          disabled: true,
          error: options.memoryGuest ? GUEST_REFUSAL : message,
        });
      }
    },
  };
}

export function createMemoryExpandTool(options: {
  config?: BitterbotConfig;
  agentSessionKey?: string;
  /** PLAN-53 G2: a non-owner sent this turn; recall only what a guest may see. */
  memoryGuest?: boolean;
}): AnyAgentTool | null {
  const ctx = resolveMemoryToolContext(options);
  if (!ctx) {
    return null;
  }
  const { cfg, agentId } = ctx;
  if (cfg.memory?.provenance?.enabled === false) {
    return null;
  }
  return {
    label: "Memory Expand",
    name: "memory_expand",
    description:
      "Drill from a recalled fact back to its verbatim raw source. Pass an evidenceRefs entry from a memory_search result (kind+path+line for session refs, or kind+runId+seq for journal refs) to recover the exact original text — use when a paraphrased memory is load-bearing or you need to verify it.",
    parameters: MemoryExpandSchema,
    execute: async (_toolCallId, args) => {
      if (options.memoryGuest) {
        return jsonResult({ found: false, error: GUEST_REFUSAL });
      }
      const params = args as Record<string, unknown>;
      const kind = readStringParam(params, "kind", { required: true });
      const window = readNumberParam(params, "window", { integer: true });
      let ref: import("../../memory/session-extractor.js").EvidenceRef;
      if (kind === "session") {
        const refPath = readStringParam(params, "path", { required: true });
        const line = readNumberParam(params, "line", { integer: true });
        if (!refPath || line == null) {
          return jsonResult({ found: false, error: "session ref requires path and line" });
        }
        ref = { kind: "session", path: refPath, line };
      } else {
        const runId = readStringParam(params, "runId", { required: true });
        const seq = readNumberParam(params, "seq", { integer: true });
        if (!runId || seq == null) {
          return jsonResult({ found: false, error: "journal ref requires runId and seq" });
        }
        ref = { kind: "journal", runId, seq };
      }
      const { manager, error } = await getMemorySearchManager({ cfg, agentId });
      if (!manager?.expandEvidence) {
        return jsonResult({ found: false, disabled: true, error });
      }
      try {
        const expanded = await manager.expandEvidence(ref, window ?? undefined);
        return jsonResult(expanded);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return jsonResult({ found: false, error: message });
      }
    },
  };
}

/**
 * PLAN-33 Phase 1: the canonical facts ledger tool. Pin exact key-value
 * ground truth ("the repo is X") so it is injected into EVERY future system
 * prompt unconditionally — no similarity retrieval, no cooldown, no decay
 * out of the prompt. Re-pinning the same value strengthens; a new value
 * supersedes (bitemporal — the old belief keeps its validity window).
 */
export function createMemoryPinTool(options: {
  config?: BitterbotConfig;
  agentSessionKey?: string;
  /** PLAN-53 G2: a non-owner sent this turn; the ledger tool is not offered at all. */
  memoryGuest?: boolean;
  /** PLAN-55 Phase 1: the run's workspace; `project:<name>` scopes must name its project. */
  workspaceDir?: string;
}): AnyAgentTool | null {
  const ctx = resolveMemoryToolContext(options);
  if (!ctx) {
    return null;
  }
  const { cfg, agentId } = ctx;
  if (!canonicalLedgerEnabled(cfg.memory?.canonicalLedger)) {
    return null;
  }
  // A guest can neither read the owner's ledger nor write beliefs into it:
  // the tool is absent from a guest turn rather than listed and refusing
  // (PLAN-55 Phase 1 review, item 10).
  if (options.memoryGuest) {
    return null;
  }
  const activeProject = resolveActiveProjectName(options.workspaceDir);
  const dream = cfg.memory?.dream;
  const configured = DecisionEvidenceSchema.safeParse(cfg.memory?.decisionEvidence).data?.filter(
    (b) => b.agentId === agentId,
  );
  const mode = dream?.counterfactual ?? (configured?.length ? "active" : "off");
  const enabled =
    (mode === "active" || mode === "shadow") &&
    dream?.enabled !== false &&
    dream?.modes?.replay?.enabled !== false;
  const decisions = enabled && isLocalOwnerSession(options.agentSessionKey ?? "");
  const bindings = decisions ? configured : undefined;
  const acquisition = Boolean(bindings?.length);
  return {
    label: "Memory Pin",
    name: "memory_pin",
    description:
      "Pin a canonical fact (exact key-value ground truth: repo names, endpoints, identities, standing decisions) into the always-injected ledger. THE tool for corrections and settled facts: use it when the user corrects you, states a durable fact, or says 'remember this'. Actions: pin {key, value, statement?, category?, evidence?, scope?} (add/strengthen/supersede automatically), list (active facts), get {key} (current belief + history), retire {key} (stop injecting; kept for audit). evidence = a short verbatim quote of the user's words. scope = 'global' (default), 'project:<name>' (only for that project) or 'person:<name>'. Replacing a fact you or the owner pinned earlier is held for the owner's confirmation (result.held). Keys are dot-slugs like 'project.repo'; categories: identity|project|infra|preference|relationship." +
      (decisions ? decisionGuidance : "") +
      (acquisition ? acquisitionGuidance : ""),
    parameters: acquisition ? AcquisitionSchema : decisions ? DecisionPinSchema : MemoryPinSchema,
    execute: async (_toolCallId, args, signal) => {
      const params = args as Record<string, unknown>;
      const action = readStringParam(params, "action", { required: true });
      const { manager, error } = await getMemorySearchManager({ cfg, agentId });
      const store = manager?.canonicalFacts?.();
      if (!store) {
        return jsonResult({ ok: false, disabled: true, error: error ?? "ledger unavailable" });
      }
      try {
        if (action === "acquire" && decisions && acquisition) {
          const key = readStringParam(params, "key", { required: true });
          const binding = bindings?.find((b) => b.key === key);
          if (!binding) throw new Error("No evidence sources configured for this decision");
          if (
            Object.keys(params).some(
              (k) => !["action", "key", "revision", "caseId"].includes(k) && params[k] != null,
            )
          )
            throw new Error("Acquisition accepts only a key, revision and caseId");
          const sessionKey = options.agentSessionKey!;
          const read = localEvidenceReader({
            binding,
            sessionKey,
            store,
            agentDir: resolveAgentDir(cfg, agentId),
            tasks: getActiveTaskStore,
          });
          const result = await acquireDecision({
            publishVerified: true,
            binding,
            sessionKey,
            store,
            read,
            mode,
            signal,
            caseId: readStringParam(params, "caseId"),
            revision: readStringParam(params, "revision"),
          });
          if (result.outcome !== "unknown" && "evidence" in result && result.evidence.length) {
            recordDecisionUse(agentId, sessionKey, binding.key, result.revision);
          }
          return jsonResult({ ok: true, ...result });
        }
        if (action === "check" && decisions) {
          const key = readStringParam(params, "key", { required: true });
          const revision = readStringParam(params, "revision");
          const input = params as Record<string, unknown>;
          const facts = input.observations === undefined ? {} : (input.observations as Observation);
          return jsonResult({ ok: true, ...store.checkDecision(mode, key, facts, revision) });
        }
        if (action === "pin") {
          const key = readStringParam(params, "key", { required: true });
          const value = readStringParam(params, "value", { required: true });
          const statement = readStringParam(params, "statement");
          const category = readStringParam(params, "category");
          const evidence = readStringParam(params, "evidence");
          const scope = readStringParam(params, "scope");
          const decisionPin = enabled && normalizeCanonicalKey(key)?.startsWith(DECISION_PREFIX);
          if (decisionPin) {
            if (scope && scope !== "global") throw new Error("Decisions require global scope");
            if (!decisions) throw new Error("Use a local owner session for decision pins");
            if (!validDecisionKey(key)) throw new Error("Expected preference.decision.<scope>");
            if (statement || (category && category !== "preference"))
              throw new Error(
                "Use a decision key and rule alone, without a separate statement or category",
              );
            parseDecisionRule(value);
          }

          // PLAN-55 Phase 1 review (item 6): a project scope must be the
          // active project, or the fact would be invisible everywhere.
          if (scope && /^\s*project\s*:/i.test(scope)) {
            const wanted = normalizeCanonicalScope(scope);
            if (!activeProject) {
              return jsonResult({
                ok: false,
                op: "rejected",
                reason: "no project is active in this workspace; pin it as global or person:<name>",
              });
            }
            if (wanted !== `project:${activeProject}`) {
              return jsonResult({
                ok: false,
                op: "rejected",
                reason: `the active project is "${activeProject}"; a project scope must be project:${activeProject}`,
              });
            }
          }
          const result = store.pin({
            key: key ?? "",
            value: value ?? "",
            statement: statement ?? undefined,
            category: decisionPin ? "preference" : (category ?? undefined),
            confidence: 0.95, // explicit pins carry user/agent intent
            source: "agent_pin",
            scope: scope ?? undefined,
            evidenceRef: evidence ?? undefined,
          });
          if (result.op === "held") {
            // PLAN-55 Phase 1: nothing was written; the owner decides.
            return jsonResult({
              ok: false,
              held: true,
              op: "held",
              reason: result.reason,
              current: {
                key: result.fact.key,
                value: result.fact.value,
                source: result.fact.source,
              },
              proposedValue: result.proposedValue,
            });
          }
          return jsonResult(
            result.op === "rejected" ? { ok: false, ...result } : { ok: true, ...result },
          );
        }
        if (action === "list") {
          const facts = store.listActive();
          return jsonResult({
            ok: true,
            count: facts.length,
            facts: facts.map((f) => ({
              key: f.key,
              value: f.value,
              statement: f.statement,
              category: f.category,
              confidence: f.confidence,
              mentionCount: f.mentionCount,
              lastConfirmedAt: f.lastConfirmedAt,
              source: f.source,
              scope: f.scope,
              evidence: f.evidenceRef,
            })),
          });
        }
        if (action === "get") {
          const key = readStringParam(params, "key", { required: true });
          const current = store.get(key);
          const binding =
            current?.status === "active" &&
            current.scope === "global" &&
            bindings?.find((b) => b.key === key);
          return jsonResult({
            ok: true,
            current,
            history: store.history(key ?? ""),
            ...(binding
              ? {
                  acquisition: {
                    requiresCaseId: needsCallerCase(binding),
                    sources: binding.sources.map((s) => ({
                      id: s.id,
                      kind: s.kind,
                      ...(isServiceSource(s) && s.mirror ? { mirrorId: s.mirror.id } : {}),
                      ...(isServiceSource(s) && s.mirror && learnsEvidenceTrust(s)
                        ? { learnTrust: true, trustCapSeconds: s.mirror.trustSeconds }
                        : {}),
                      signals: s.kind === "snapshot" ? s.signals : [s.signal],
                    })),
                  },
                }
              : {}),
          });
        }
        if (action === "retire") {
          const key = readStringParam(params, "key", { required: true });
          // The agent's retire is soft (PLAN-55 Phase 0): a later same-value
          // pin reactivates it. Only the owner's retire is sticky. Retiring a
          // belief the owner or the agent pinned deliberately is held for
          // the owner (Phase 1 review), like replacing one.
          const result = store.retireAgent(key ?? "");
          if (result.op === "held") {
            return jsonResult({
              ok: false,
              held: true,
              op: "held",
              key,
              reason: result.reason,
              current: {
                key: result.fact!.key,
                value: result.fact!.value,
                source: result.fact!.source,
              },
            });
          }
          return jsonResult({ ok: result.op === "retired", op: result.op, key });
        }
        return jsonResult({ ok: false, error: `unknown action "${action}"` });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return jsonResult({ ok: false, error: message });
      }
    },
  };
}

/**
 * PLAN-33 Phase 4: resolve ledger-first exact-key hits for a memory_search
 * query. Best-effort and non-fuzzy (see CanonicalFactsStore.lookup) — any
 * failure or a disabled ledger yields no hits and leaves semantic recall
 * untouched.
 */
function resolveCanonicalLookup(
  cfg: BitterbotConfig,
  manager: {
    canonicalFacts?: () => import("../../memory/canonical-facts.js").CanonicalFactsStore | null;
  },
  query: string,
): Array<{
  key: string;
  value: string;
  statement: string;
  category: string;
  confidence: number;
  source: string;
  match: "key" | "value";
}> {
  if (!canonicalLedgerEnabled(cfg.memory?.canonicalLedger)) {
    return [];
  }
  try {
    const store = manager.canonicalFacts?.();
    if (!store) {
      return [];
    }
    return store.lookup(query, { limit: 3 }).map((h) => ({
      key: h.fact.key,
      value: h.fact.value,
      statement: h.fact.statement,
      category: h.fact.category,
      confidence: h.fact.confidence,
      source: h.fact.source,
      match: h.matchKind,
    }));
  } catch {
    return [];
  }
}

function resolveMemoryCitationsMode(cfg: BitterbotConfig): MemoryCitationsMode {
  const mode = cfg.memory?.citations;
  if (mode === "on" || mode === "off" || mode === "auto") {
    return mode;
  }
  return "auto";
}

/**
 * PLAN-58: shape the per-channel block for the model. `"ranks"` keeps the
 * fused score and a compact `{v,k,g}` rank map (about 12 tokens per result);
 * `"full"` keeps `channels` as the manager returned it; `"off"` strips both
 * so tool output is byte-identical to pre-PLAN-58.
 */
export function projectChannelDiagnostics(
  results: MemorySearchResult[],
  mode: "full" | "ranks" | "off",
): Array<Omit<MemorySearchResult, "channels"> & { channels?: HybridChannels | CompactRanks }> {
  if (mode === "full") {
    return results;
  }
  return results.map(({ channels, fusion, ...rest }) => {
    if (mode === "off" || !channels) {
      return rest;
    }
    const compact: CompactRanks = {};
    if (channels.vector) {
      compact.v = channels.vector.rank;
    }
    if (channels.keyword) {
      compact.k = channels.keyword.rank;
    }
    if (channels.graph) {
      compact.g = channels.graph.rank;
    }
    return { ...rest, fusion, channels: compact };
  });
}

/** Compact per-channel ranks: v = vector, k = keyword, g = graph. */
export type CompactRanks = { v?: number; k?: number; g?: number };

function decorateCitations(results: MemorySearchResult[], include: boolean): MemorySearchResult[] {
  if (!include) {
    return results.map((entry) => ({ ...entry, citation: undefined }));
  }
  return results.map((entry) => {
    const citation = formatCitation(entry);
    const snippet = `${entry.snippet.trim()}\n\nSource: ${citation}`;
    return { ...entry, citation, snippet };
  });
}

function formatCitation(entry: MemorySearchResult): string {
  if (entry.turnLines?.length)
    return entry.turnLines.map((line) => entry.path + "#L" + line).join(", ");
  const lineRange =
    entry.startLine === entry.endLine
      ? `#L${entry.startLine}`
      : `#L${entry.startLine}-L${entry.endLine}`;
  return `${entry.path}${lineRange}`;
}

function shouldIncludeCitations(params: {
  mode: MemoryCitationsMode;
  sessionKey?: string;
}): boolean {
  if (params.mode === "on") {
    return true;
  }
  if (params.mode === "off") {
    return false;
  }
  // auto: show citations in direct chats; suppress in groups/channels by default.
  const chatType = deriveChatTypeFromSessionKey(params.sessionKey);
  return chatType === "direct";
}

function deriveChatTypeFromSessionKey(sessionKey?: string): "direct" | "group" | "channel" {
  const parsed = parseAgentSessionKey(sessionKey);
  if (!parsed?.rest) {
    return "direct";
  }
  const tokens = new Set(parsed.rest.toLowerCase().split(":").filter(Boolean));
  if (tokens.has("channel")) {
    return "channel";
  }
  if (tokens.has("group")) {
    return "group";
  }
  return "direct";
}
