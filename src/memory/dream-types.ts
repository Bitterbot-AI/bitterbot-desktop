/**
 * Dream Engine types: state machine, dream modes, clustering,
 * synthesis, and configuration.
 *
 * PLAN-45 Phase 1 retired the `mutation` and `research` modes (the legacy
 * skill producers). A user config that still names them is ignored with a
 * one-line log, see the DreamEngine constructor.
 */

import { canonicalLedgerEnabled } from "../config/feature-switches.js";
import type { SkillsEvolutionConfig } from "../config/types.skills.js";

export type DreamState = "DORMANT" | "INCUBATING" | "DREAMING" | "SYNTHESIZING" | "AWAKENING";

/** @deprecated Use DreamMode instead */
export type DreamCreativityMode = "associative" | "convergent" | "cross_domain";

// ── Dream Modes ──
export type DreamMode =
  | "replay" // Strengthen important memory pathways
  | "extrapolation" // Predict future patterns
  | "compression" // Generalize into higher abstractions
  | "simulation" // Cross-domain creative recombination
  | "exploration" // Gap-filling from curiosity targets
  | "interceptor_harvest" // PLAN-20: mine intervention records → propose new interceptors
  | "relationship_reconsolidation" // PLAN-23 SABM: adjudicate flagged belief contradictions, close losers post-labile-window
  | "harness_evolve" // PLAN-25: mine harness-level failures → propose + validate + promote HarnessPolicy edits
  | "relationship_mining" // PLAN-28 A2: offline LLM mining of typed triples from fact chunks → populate the graph
  | "canonical_promotion" // PLAN-33 Phase 3: offline promotion of stable key-value facts into the canonical ledger
  | "hygiene" // PLAN-40 Lane 2: embedding backfill + near-duplicate merge + canonical staleness questions
  | "distillation" // PLAN-40 Lane 1: verified-success workflow distillation (AWM/Voyager shape)
  | "anticipation"; // PLAN-40 Lane 3: grounded briefs for predictable next questions

export type DreamModeConfig = {
  enabled: boolean;
  weight: number; // Relative frequency (0-1)
  maxChunks: number; // Chunks per cycle for this mode
  requiresLlm: boolean; // Whether this mode needs LLM calls
};

export const DEFAULT_MODE_CONFIGS: Record<DreamMode, DreamModeConfig> = {
  replay: { enabled: true, weight: 0.18, maxChunks: 20, requiresLlm: false },
  compression: { enabled: true, weight: 0.18, maxChunks: 30, requiresLlm: false },
  simulation: { enabled: true, weight: 0.14, maxChunks: 10, requiresLlm: true },
  extrapolation: { enabled: true, weight: 0.09, maxChunks: 15, requiresLlm: true },
  // Token-efficiency pass (2026-09-19): exploration asked near-identical
  // questions every cycle (28 of 30 frontier targets already explored) and
  // the live config had already switched it off. Opt back in via
  // memory.dream.modes.exploration.enabled.
  exploration: { enabled: false, weight: 0.09, maxChunks: 10, requiresLlm: true },
  // PLAN-45 Phase 1 (2026-09-05): `mutation` (PLAN-40 E2: 206 unread
  // paraphrases of one skill) and `research` (PLAN-34: unfueled, ungated
  // direct-write) were deleted outright; the verified-success distillation
  // lane is the replacement for "improve skills from execution data".
  // PLAN-40 HOLDS: these three are well-built but structurally unfueled
  // (evaluation E5: 0/25 held-out executions, 0/10 outcome-tagged records,
  // 12/100 relationships). Leaving them enabled burned softmax slots on
  // guaranteed no-ops (adversarial F10). The doctor's dream-utility section
  // shows each hold's live counter vs its wake threshold; re-enable when
  // the counter crosses it.
  interceptor_harvest: { enabled: false, weight: 0.09, maxChunks: 25, requiresLlm: true },
  relationship_reconsolidation: { enabled: false, weight: 0.09, maxChunks: 25, requiresLlm: true },
  harness_evolve: { enabled: false, weight: 0.05, maxChunks: 24, requiresLlm: true },
  relationship_mining: { enabled: true, weight: 0.09, maxChunks: 30, requiresLlm: true },
  canonical_promotion: { enabled: true, weight: 0.07, maxChunks: 30, requiresLlm: true },
  // PLAN-40 Lane 2: embedding backfill + canonical staleness questions. No
  // model calls. (The 1b near-duplicate merge was deleted 2026-08-14 after
  // failing its pre-registered D2 gate — 0/23 top-5 changes; see
  // docs/reviews/plan40-phase-adversarial-2026-08-11.md.)
  hygiene: { enabled: true, weight: 0.15, maxChunks: 200, requiresLlm: false },
  // PLAN-40 Lane 1: skips silently when no NEW verified successes exist
  // since its cursor — expected common early while execution volume grows.
  distillation: { enabled: true, weight: 0.1, maxChunks: 10, requiresLlm: true },
  // PLAN-40 Lane 3: at most 1 brief/cycle, 5 open; skips when context is quiet.
  anticipation: { enabled: true, weight: 0.1, maxChunks: 12, requiresLlm: true },
};

/**
 * The defaults with the owner's per-mode overrides on top. Keys that are not
 * a DreamMode (`mutation` and `research`, retired in PLAN-45 Phase 1) are
 * dropped and reported through `onRetired`, so an old bitterbot.json keeps
 * working. The dream engine and the agent's self-state read modes through
 * this one function.
 */
export function mergeDreamModeConfigs(
  overrides: Partial<Record<string, Partial<DreamModeConfig>>> | undefined,
  onRetired?: (mode: string) => void,
): Record<DreamMode, DreamModeConfig> {
  const resolved = { ...DEFAULT_MODE_CONFIGS };
  if (overrides) {
    for (const [mode, override] of Object.entries(overrides)) {
      const key = mode as DreamMode;
      if (!(key in DEFAULT_MODE_CONFIGS)) {
        onRetired?.(mode);
        continue;
      }
      if (resolved[key] && override) {
        resolved[key] = { ...resolved[key], ...override };
      }
    }
  }
  return resolved;
}

/**
 * Switches outside `memory.dream.modes` that silence a mode. PLAN-33: the
 * canonical_promotion mode writes into the settled-facts ledger, so the
 * ledger kill switch silences it too. The dream engine and the agent's
 * self-state both apply this.
 */
export function applyDreamModeKillSwitches<
  T extends Partial<Record<string, Partial<DreamModeConfig>>> | undefined,
>(modes: T, cfg: { memory?: { canonicalLedger?: { enabled?: boolean } } }): T {
  if (canonicalLedgerEnabled(cfg.memory?.canonicalLedger)) {
    return modes;
  }
  return {
    ...modes,
    canonical_promotion: { enabled: false, weight: 0, maxChunks: 0, requiresLlm: true },
  } as T;
}

export type DreamCluster = {
  id: string;
  chunkIds: string[];
  centroid: number[];
  mode: DreamCreativityMode;
  meanImportance: number;
  keywords: string[];
};

export type DreamInsight = {
  id: string;
  content: string;
  embedding: number[];
  confidence: number;
  mode: DreamCreativityMode | DreamMode;
  sourceChunkIds: string[];
  sourceClusterIds: string[];
  dreamCycleId: string;
  importanceScore: number;
  accessCount: number;
  lastAccessedAt: number | null;
  createdAt: number;
  updatedAt: number;
};

// ── Tiered Compute (Task 9) ──

export type ComputeTier = "none" | "local" | "cloud";

export type ModelTierConfig = {
  localModel?: string;
  cloudModel?: string;
  modeTiers?: Partial<Record<DreamMode, ComputeTier>>;
  fallbackToCloud?: boolean;
};

export const DEFAULT_MODE_TIERS: Record<DreamMode, ComputeTier> = {
  replay: "none",
  compression: "none",
  exploration: "local",
  extrapolation: "cloud",
  simulation: "cloud",
  interceptor_harvest: "cloud",
  relationship_reconsolidation: "cloud",
  harness_evolve: "cloud",
  relationship_mining: "cloud",
  canonical_promotion: "cloud",
  hygiene: "cloud",
  distillation: "cloud",
  anticipation: "cloud",
};

export type DreamCycleMetadata = {
  cycleId: string;
  startedAt: number;
  completedAt: number | null;
  durationMs: number | null;
  state: DreamState;
  clustersProcessed: number;
  insightsGenerated: number;
  chunksAnalyzed: number;
  llmCallsUsed: number;
  error: string | null;
  modesUsed?: DreamMode[];
  tiersUsed?: ComputeTier[];
};

export type DreamStats = {
  cycle: DreamCycleMetadata;
  newInsights: DreamInsight[];
};

export type DreamSynthesisResult = {
  content: string;
  confidence: number;
  keywords: string[];
};

export type SynthesizeFn = (
  clusters: DreamCluster[],
  chunkTexts: Map<string, string>,
) => Promise<DreamSynthesisResult[]>;

export type EmbedBatchFn = (texts: string[]) => Promise<number[][]>;

export type DreamEngineConfig = {
  counterfactual?: import("./counterfactual-learning.js").CounterfactualMode;
  /** Enable dream engine. Default: true. */
  enabled?: boolean;
  /** Dream cycle interval in minutes. Default: 120. */
  intervalMinutes?: number;
  /** Initial delay in minutes before the first dream cycle. Default: 5.
   * Prevents hot reloads from resetting the 2-hour timer indefinitely. */
  initialDelayMinutes?: number;
  /** PLAN-11 Gap 5: adaptive interval driven by smoothed marketplace activity. */
  adaptiveInterval?: {
    /** Enable adaptive scheduling (default: true; false falls back to the fixed interval). */
    enabled?: boolean;
    /** Minimum interval in minutes (floor). Default: 30. */
    minMinutes?: number;
    /** Maximum interval in minutes (ceiling). Default: 240. */
    maxMinutes?: number;
    /** Rolling-window hours for activity smoothing. Default: 8. */
    windowHours?: number;
    /** Cooldown in minutes between interval changes (anti-flap). Default: 60. */
    cooldownMinutes?: number;
    /** Activity score above which the interval halves. Default: 0.7. */
    highThreshold?: number;
    /** Activity score below which the interval doubles. Default: 0.3. */
    lowThreshold?: number;
  };
  /**
   * Token-efficiency gate (2026-09-19). A SCHEDULED full cycle runs only when
   * all three hold; explicit triggers (`dream.trigger` RPC, CLI) bypass it.
   * Minimum new user turns since the last full cycle. Default: 1.
   */
  minNewSessions?: number;
  /** Minimum minutes since the last live user turn (idle). Default: 60. */
  minIdleMinutes?: number;
  /** Minimum hours since the last completed full cycle. Default: 8. */
  minHoursBetween?: number;
  /**
   * Cooldown between emotional mini-dreams in minutes. Must exceed the
   * consolidation tick (30 min) or a pinned hormone re-fires every tick.
   * Default: 90.
   */
  miniDreamCooldownMinutes?: number;
  /**
   * Mini-dreams and auto-scratch notes fire on a hormonal RISE of at least
   * this much since the previous trigger check, never on an absolute level.
   * Default: 0.15.
   */
  hormonalTriggerDelta?: number;
  /**
   * Output cap for the RLM working-memory synthesis call. The prompt asks for
   * up to ~4.5k tokens across 7 sections; the old 2048 lane cap truncated
   * every call. Default: 6144.
   */
  synthesisMaxTokens?: number;
  /** Max chunks to process per dream cycle. Default: 50. */
  maxChunksPerCycle?: number;
  /** Max LLM calls per dream cycle. Default: 5. */
  maxLlmCallsPerCycle?: number;
  /** Cosine similarity threshold for clustering. Default: 0.65. */
  clusterSimilarityThreshold?: number;
  /** Minimum importance score to be dream-eligible. Default: 0.1. */
  minImportanceForDream?: number;
  /** Synthesis mode. Default: "both". */
  synthesisMode?: "heuristic" | "llm" | "both";
  /** LLM model for synthesis. Default: key-aware — Haiku on Anthropic-only installs, else "openai/gpt-4o-mini" (PLAN-41 p0-22). */
  model?: string;
  /** Maximum stored dream insights. Default: 200. */
  maxInsights?: number;
  /** Minimum chunks required to run a dream cycle. Default: 5. */
  minChunksForDream?: number;
  /** Optional LLM call function for synthesis (cloud). */
  llmCall?: (prompt: string) => Promise<string>;
  /** Optional LLM call function specifically for RLM working memory synthesis. Falls back to llmCall. */
  synthesisLlmCall?: (prompt: string) => Promise<string>;
  /** Model identifier for RLM synthesis (e.g. "openai/gpt-4o"). Falls back to model. */
  synthesisModel?: string;
  /** Optional local LLM call function for local-tier modes. */
  localLlmCall?: (prompt: string) => Promise<string>;
  /**
   * PLAN-42: dedicated call lane for the skill-evolution maintainer /
   * validator (higher output budget than the dream lane's default; honors
   * skills.evolution.judgeModel).
   */
  evolutionLlmCall?: (prompt: string) => Promise<string>;
  /**
   * PLAN-42: dedicated Skill Proposer lane (stronger model for the strict
   * ReAct protocol; honors skills.evolution.proposerModel). Falls back to
   * evolutionLlmCall when unset.
   */
  evolutionProposerLlmCall?: (prompt: string) => Promise<string>;
  /** Per-mode configuration overrides. */
  modes?: Partial<Record<DreamMode, Partial<DreamModeConfig>>>;
  /** Tiered compute routing configuration. */
  modelTiers?: ModelTierConfig;
  /** Disable FSHO oscillator for mode selection (fall back to uniform weights). Used for ablation testing. */
  disableFsho?: boolean;
  /**
   * PLAN-34 Phase 2c: autonomous curiosity research egress controls
   * (mapped from memory.curiosity.autoResearch). enabled default true;
   * maxPerDay default 10 — a persisted UTC-day attempt counter with
   * reserve-then-act semantics. External research additionally requires a
   * local depersonalization model (localLlmCall): without one it fails
   * closed to zero egress.
   */
  autoResearch?: { enabled?: boolean; maxPerDay?: number };
  /**
   * PLAN-34 Phase 2 adversarial fix: set by the manager to true only when
   * localLlmCall was built from a genuinely LOCAL model spec. Gates
   * depersonalization egress so a cloud model named as localModel cannot
   * receive verbatim private notes. Omitted in direct-injection tests.
   */
  localModelIsLocal?: boolean;
  /**
   * PLAN-34 Phase 4: promote qualifying dream insights into searchable
   * chunks (origin='dream', semantic_type='insight') so dreams become
   * rememberable. Default enabled. Kill switch:
   * memory.dream.insightPromotion.enabled.
   */
  insightPromotion?: { enabled?: boolean };
  /**
   * PLAN-15 Phase 1c A-MAC skill curator, run during dream cycles. Was
   * previously read through an untyped cast (PLAN-42 Phase 0 schematized
   * it). enabled default true; kill switch memory.dream.skillCurator.enabled.
   * minIntervalMs default 24h.
   */
  skillCurator?: { enabled?: boolean; minIntervalMs?: number };
  /**
   * PLAN-42: WikiSkill evolution pass, cadence-gated after dream cycles
   * (curator pattern; own LLM budget lane). The manager maps
   * skills.evolution here. Default ON; kill switch skills.evolution.enabled.
   */
  skillEvolution?: SkillsEvolutionConfig;
  /** PLAN-45 Phase 3.5: the agent's primary model spec (`provider/model`) the evolved skills run on. */
  runtimeModelTag?: string;
  /** PLAN-43 Phase 3: attestation exchange settings (a2a.attestation). */
  a2aAttestation?: {
    enabled?: boolean;
    peers?: string[];
    blockedAttesters?: string[];
    trustedAttesters?: string[];
    unknownAttesterWeight?: number;
  };
  /** PLAN-45 4.1: reputation lookup used ONLY to order peer-skill evaluation. */
  attesterPriority?: (authorPubkey: string) => number;
  /** PLAN-45 4.6 (I8): the proposer lane's model spec, recorded as the evolver model. */
  evolutionProposerModelTag?: string;
};

export const DEFAULT_DREAM_CONFIG: Required<
  Omit<
    DreamEngineConfig,
    | "llmCall"
    | "synthesisLlmCall"
    | "localLlmCall"
    | "evolutionLlmCall"
    | "evolutionProposerLlmCall"
    | "modes"
    | "modelTiers"
    | "autoResearch"
    | "localModelIsLocal"
    | "insightPromotion"
    | "skillCurator"
    | "skillEvolution"
    | "runtimeModelTag"
    | "attesterPriority"
    | "evolutionProposerModelTag"
    | "a2aAttestation"
  >
> & { modes: Record<DreamMode, DreamModeConfig> } = {
  enabled: true,
  counterfactual: "off",
  intervalMinutes: 120,
  initialDelayMinutes: 5,
  adaptiveInterval: {
    enabled: true,
    minMinutes: 30,
    maxMinutes: 240,
    windowHours: 8,
    cooldownMinutes: 60,
    highThreshold: 0.7,
    lowThreshold: 0.3,
  },
  minNewSessions: 1,
  minIdleMinutes: 60,
  minHoursBetween: 8,
  miniDreamCooldownMinutes: 90,
  hormonalTriggerDelta: 0.15,
  synthesisMaxTokens: 6144,
  maxChunksPerCycle: 50,
  // PLAN-34 Phase 4: 5 mode calls + up to 3 claim-decomposition
  // verification calls for insight promotion.
  maxLlmCallsPerCycle: 8,
  clusterSimilarityThreshold: 0.65,
  minImportanceForDream: 0.1,
  synthesisMode: "both",
  model: "openai/gpt-4o-mini",
  synthesisModel: "openai/gpt-4o-mini",
  maxInsights: 200,
  minChunksForDream: 5,
  disableFsho: false,
  modes: { ...DEFAULT_MODE_CONFIGS },
};
