import { listAgentIds, resolveAgentDir } from "../../agents/agent-scope.js";
import {
  isToolAllowedByPolicies,
  resolveEffectiveToolPolicy,
} from "../../agents/agent-tools.policy.js";
import { resolveMemorySearchConfig } from "../../agents/memory-search.js";
import { mergeAlsoAllowPolicy, resolveToolProfilePolicy } from "../../agents/tool-policy.js";
import type { BitterbotConfig } from "../../config/config.js";
import {
  canonicalLedgerEnabled,
  conversationMemoryEnabled,
} from "../../config/feature-switches.js";
import { DecisionEvidenceSchema } from "../../memory/decision-evidence-contract.js";
import { localEvidenceReader } from "../../memory/decision-evidence-sources.js";
import { acquireDecision } from "../../memory/decision-evidence.js";
import { observeDecisionUse } from "../../memory/decision-observation.js";
import { possibleWorkflow, questionKey } from "../../memory/decision-workflows.js";
import { getMemorySearchManager } from "../../memory/index.js";
import { isLocalOwnerSession } from "../../memory/session-trust.js";
import { getActiveTaskStore } from "../../tasks/store.js";
import { cancelPrefetch, schedulePrefetch } from "./decision-prefetch.js";

type Turn = {
  cfg: BitterbotConfig;
  agentId: string;
  sessionKey: string;
  runId: string;
  text: string;
  signal: AbortSignal;
};
type Response = {
  reply?: string;
  note?: string;
  observe?: (dispatch: () => Promise<unknown>) => Promise<string | undefined>;
};

export function allowDecisionTurn({
  cfg,
  sessionKey,
  agentId,
}: Pick<Turn, "cfg" | "sessionKey" | "agentId">) {
  const m = cfg.memory;
  if (
    !isLocalOwnerSession(sessionKey) ||
    sessionKey.split(":")[1] !== agentId ||
    !canonicalLedgerEnabled(m?.canonicalLedger) ||
    !conversationMemoryEnabled(cfg.session) ||
    m?.decisionWorkflows === false ||
    m?.dream?.enabled === false ||
    m?.dream?.counterfactual === "off" ||
    m?.dream?.modes?.replay?.enabled === false ||
    !resolveMemorySearchConfig(cfg, agentId)
  )
    return false;
  const p = resolveEffectiveToolPolicy({ config: cfg, sessionKey });
  return (
    !cfg.gateway?.tools?.deny?.includes("memory_pin") &&
    isToolAllowedByPolicies("memory_pin", [
      p.agentPolicy,
      p.globalPolicy,
      mergeAlsoAllowPolicy(resolveToolProfilePolicy(p.profile), p.profileAlsoAllow),
    ])
  );
}

// Only direct, owner-authored webchat messages reach this handler. Approvals
// are absent from model tools. Only an approved exact question can skip inference.
export async function decisionTurn(t: Turn): Promise<Response> {
  if (!possibleWorkflow(t.text, !!t.cfg.memory?.decisionEvidence?.length)) return {};
  const { cfg, agentId, sessionKey, signal } = t;
  const command =
    /^(?:(?:approve|dismiss|remove|remember|prefetch|stop prefetch) check |saved checks$)/i.test(
      t.text.trim(),
    );
  const unavailable = {
    reply: "This saved check is unavailable. Check the memory settings and the approved source.",
  };
  let executing = false;
  try {
    if (!allowDecisionTurn(t)) return command ? unavailable : {};
    const { manager } = await getMemorySearchManager({ cfg, agentId });
    const store = manager?.canonicalFacts?.();
    if (!store) return command ? unavailable : {};
    const bindings = DecisionEvidenceSchema.parse(cfg.memory?.decisionEvidence ?? []);
    signal.throwIfAborted();
    const allowPrefetch =
      cfg.memory?.decisionPrefetch !== false && listAgentIds(cfg).includes(agentId);
    const action = store.workflows.handle({ ...t, bindings, allowPrefetch });
    if (action.cancelPrefetch) cancelPrefetch(agentId, action.cancelPrefetch);
    if (!action.check) {
      if (
        !action.reply &&
        !action.note &&
        questionKey(t.text) &&
        bindings.some((b) => b.agentId === agentId)
      ) {
        return {
          observe: async (dispatch) => {
            const used = await observeDecisionUse(agentId, sessionKey, dispatch);
            if (!used || signal.aborted) return;
            try {
              return store.workflows.handle({ ...t, bindings, allowPrefetch }, used).note;
            } catch {
              return;
            }
          },
        };
      }
      return action;
    }
    executing = true;
    const { intent, revision, id } = action.check;
    const { binding } = intent;
    const start = Date.now();
    const grant = allowPrefetch ? store.workflows.prefetch.beginDemand(id, start) : undefined;
    if (grant) cancelPrefetch(agentId, id);
    const result = await acquireDecision({
      store,
      binding,
      revision,
      sessionKey,
      signal,
      publishVerified: true,
      mode: cfg.memory?.dream?.counterfactual ?? "active",
      read: localEvidenceReader({
        binding,
        store,
        sessionKey,
        agentDir: resolveAgentDir(cfg, agentId),
        tasks: getActiveTaskStore,
      }),
    });
    if (!store.workflows.active(id, revision) || signal.aborted) return unavailable;
    if (result.outcome === "unknown" || !("evidence" in result) || !result.evidence.length)
      return {
        reply:
          "I couldn’t verify “" +
          intent.label +
          "”. The result is unknown. Check the source or try again.",
      };
    const receipt = result.evidence[0];
    const prepared = grant && receipt.origin === "verified" && grant.receipt === receipt.observedAt;
    if (grant) {
      try {
        const job = store.workflows.prefetch.observe(id, grant.grant_id, binding, {
          start,
          observedAt: receipt.observedAt,
          verifiedLocal: receipt.origin === "verified",
          live: !!receipt.kind,
        });
        if (job) schedulePrefetch(job);
      } catch {
        /* An optional forecast cannot invalidate a verified foreground answer. */
      }
    }
    const sources = result.evidence
      .map((e) => {
        const source = binding.sources.find(
          (s) => s.id === e.sourceId || ("mirror" in s && s.mirror?.id === e.sourceId),
        );
        const kind = source?.kind;
        const label = kind?.startsWith("github_")
          ? "GitHub"
          : kind === "npm_latest"
            ? "npm"
            : (kind?.replaceAll("_", " ") ?? e.sourceId);
        const via = prepared
          ? "prefetched, verified local copy"
          : e.origin === "verified"
            ? "verified local copy"
            : e.kind
              ? "live"
              : "local";
        return label + " (" + via + ") at " + new Date(e.observedAt).toISOString();
      })
      .join(", ");
    const answer = intent.rule
      ? (result.outcome === "flag" ? "Yes. " : "No. ") + "Checked whether " + intent.label
      : intent.label + " returned " + result.outcome;
    return { reply: answer + ". Evidence from " + sources + "." };
  } catch {
    // Never turn a failed management command into an agent instruction.
    return command || executing ? unavailable : {};
  }
}
