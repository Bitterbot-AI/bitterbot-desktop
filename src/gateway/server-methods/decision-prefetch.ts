import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { listAgentIds, resolveAgentDir } from "../../agents/agent-scope.js";
import { resolveMemorySearchConfig } from "../../agents/memory-search.js";
import { loadConfig, type BitterbotConfig } from "../../config/config.js";
import { createSubsystemLogger } from "../../logging/subsystem.js";
import { DecisionEvidenceSchema } from "../../memory/decision-evidence-contract.js";
import { localEvidenceReader } from "../../memory/decision-evidence-sources.js";
import { acquireDecision } from "../../memory/decision-evidence.js";
import {
  pendingPrefetch,
  type PrefetchJob,
  type Prepared,
} from "../../memory/decision-prefetch.js";
import { getMemorySearchManager } from "../../memory/index.js";

const log = createSubsystemLogger("gateway/decision-prefetch");
type Run = (job: PrefetchJob, signal: AbortSignal) => Promise<void>;
type Slot = { timer: ReturnType<typeof setTimeout>; controller: AbortController };

// No periodic sweep. The last successful owner request arms at most one
// timer. Only the database claim grants permission to spend a read.
export class PrefetchTimers {
  private slots = new Map<string, Slot>();
  private busy = new Set<string>();
  private closed = false;
  constructor(private run: Run) {}
  cancel(agent: string, id: string) {
    const key = agent + "/" + id,
      slot = this.slots.get(key);
    if (slot) {
      clearTimeout(slot.timer);
      slot.controller.abort();
      this.slots.delete(key);
    }
  }
  arm(job: PrefetchJob) {
    const key = job.agent + "/" + job.id;
    if (
      this.closed ||
      job.expected <= Date.now() ||
      job.due <= 0 ||
      job.due >= job.expected ||
      job.due - Date.now() > 8 * 86400000
    )
      return;
    this.cancel(job.agent, job.id);
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          if (
            this.closed ||
            controller.signal.aborted ||
            Date.now() >= job.expected ||
            this.busy.has(job.agent)
          )
            return;
          this.busy.add(job.agent);
          try {
            await this.run(job, controller.signal);
          } finally {
            this.busy.delete(job.agent);
          }
        } catch {
          if (!controller.signal.aborted) log.debug("Skipped predictive evidence read");
        } finally {
          if (this.slots.get(key)?.controller === controller) this.slots.delete(key);
        }
      },
      Math.max(0, job.due - Date.now()),
    );
    timer.unref();
    this.slots.set(key, { timer, controller });
  }
  stop() {
    this.closed = true;
    for (const slot of this.slots.values()) {
      clearTimeout(slot.timer);
      slot.controller.abort();
    }
    this.slots.clear();
  }
}
export async function runPrefetch(
  job: PrefetchJob,
  signal: AbortSignal,
  getConfig: () => BitterbotConfig = loadConfig,
) {
  const { allowDecisionTurn } = await import("./decision-turn.js");
  const { agent: agentId, session: sessionKey } = job;
  const allowed = (cfg: BitterbotConfig) =>
    cfg.memory?.decisionPrefetch !== false &&
    listAgentIds(cfg).includes(agentId) &&
    allowDecisionTurn({ cfg, agentId, sessionKey });
  const cfg = getConfig();
  if (signal.aborted || !allowed(cfg) || Date.now() >= job.expected) return;
  const { manager } = await getMemorySearchManager({ cfg, agentId });
  const store = manager?.canonicalFacts?.();
  if (!store || signal.aborted) return;
  const workflows = store.workflows;
  const resolve = (claimed: boolean) => {
    const current = getConfig();
    if (
      signal.aborted ||
      !allowed(current) ||
      resolveAgentDir(cfg, agentId) !== resolveAgentDir(current, agentId) ||
      resolveMemorySearchConfig(cfg, agentId)?.store.path !==
        resolveMemorySearchConfig(current, agentId)?.store.path
    )
      return;
    const bindings = DecisionEvidenceSchema.parse(current.memory?.decisionEvidence ?? []);
    return workflows.resolvePrefetch(job, bindings, claimed);
  };
  const binding = resolve(false);
  if (!binding || !workflows.prefetch.claim(job)) return;
  let status: Prepared = {};
  try {
    const result = await acquireDecision({
      store,
      binding,
      sessionKey,
      signal,
      revision: job.revision,
      mode: "shadow",
      publishVerified: true,
      preparation: { expected: job.expected, authorized: () => !!resolve(true) },
      read: localEvidenceReader({
        binding,
        store,
        sessionKey,
        agentDir: resolveAgentDir(cfg, agentId),
        tasks: () => null,
      }),
    });
    if (result.outcome !== "unknown" && "evidence" in result && result.publications?.length === 1) {
      status = { publishedAt: result.evidence[0]?.observedAt };
    } else if (
      "reason" in result &&
      (result.reason === "already-prepared" || result.reason === "operator-report")
    ) {
      status = { skipped: true };
    }
  } finally {
    workflows.prefetch.finish(job, status);
  }
}
let timers: PrefetchTimers | undefined;
export function schedulePrefetch(job: PrefetchJob) {
  timers?.arm(job);
}
export function cancelPrefetch(agent: string, id: string) {
  timers?.cancel(agent, id);
}

export function startDecisionPrefetch(cfg: BitterbotConfig) {
  timers?.stop();
  const current = new PrefetchTimers(runPrefetch);
  timers = current;
  if (cfg.memory?.decisionPrefetch !== false && cfg.memory?.decisionWorkflows !== false) {
    for (const agent of listAgentIds(cfg)) {
      // Do not start a memory manager, create a database or reindex a new
      // agent just to find out whether it has any outstanding predictions.
      try {
        const path = resolveMemorySearchConfig(cfg, agent)?.store.path;
        if (!path || !existsSync(path)) continue;
        const db = new DatabaseSync(path, { readOnly: true });
        try {
          for (const job of pendingPrefetch(db)) if (job.agent === agent) current.arm(job);
        } finally {
          db.close();
        }
      } catch {
        log.debug("No recoverable evidence predictions for agent");
      }
    }
  }
  return () => {
    current.stop();
    if (timers === current) timers = undefined;
  };
}
