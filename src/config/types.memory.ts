import type { RLMConfig } from "../agents/rlm/types.js";
import type { CuriosityConfig, EmotionalConfig } from "../memory/curiosity-types.js";
import type { DreamEngineConfig } from "../memory/dream-types.js";
import type { GCCRFConfig } from "../memory/gccrf-reward.js";
import type { BudgetConfig } from "../memory/scheduler.js";

export type MemoryBackend = "builtin";
export type MemoryCitationsMode = "auto" | "on" | "off";

export type MemoryConsolidationConfig = {
  /** Enable FadeMem consolidation (Ebbinghaus decay + merge). Default: true. */
  enabled?: boolean;
  /** Decay rate λ per-ms for the Ebbinghaus forgetting curve. Default: 5e-10 (~16-day half-life). */
  decayRate?: number;
  /** Importance score threshold to promote to long-term. Default: 0.7. */
  promoteThreshold?: number;
  /** Importance score below which chunks are forgotten. Default: 0.02. */
  forgetThreshold?: number;
  /** Cosine similarity threshold to merge overlapping chunks. Default: 0.92. */
  mergeOverlapThreshold?: number;
  /** Consolidation cycle interval in minutes. Default: 30. */
  intervalMinutes?: number;
  /**
   * Days to retain forgotten/expired chunks before they are physically deleted
   * by the consolidation GC (`purgeExpired`). Tombstones are kept this long so a
   * recently-forgotten memory can still be restabilized/rescued before its row,
   * vector, and FTS entry are reclaimed. Default: 14. Set to 0 to purge as soon
   * as a chunk is forgotten; negative disables purging.
   */
  forgottenRetentionDays?: number;
};

export type MemoryConfig = {
  /** Default-on shadow service with verified-experience capture. Explicit mode: off disables it.
   * Host adapters must supply executions; this does not schedule experiments or alter live prompts. */
  proceduralLearning?: import("../memory/procedural-learning-contract.js").LearningConfigInput;
  backend?: MemoryBackend;
  citations?: MemoryCitationsMode;
  consolidation?: MemoryConsolidationConfig;
  /** Dream Engine: offline cross-domain pattern discovery. */
  dream?: DreamEngineConfig;
  decisionEvidence?: import("../memory/decision-evidence-contract.js").EvidenceBinding[];
  /** Learn recurring checks and offer owner-approved read-only shortcuts. */
  decisionWorkflows?: boolean;
  /** Eligible approvals include predictive reads by default. False also suspends existing grants. */
  decisionPrefetch?: boolean;
  /** Curiosity Engine: intrinsic motivation and gap detection. */
  curiosity?: CuriosityConfig;
  /** Emotional valence: affective memory modulation. */
  emotional?: EmotionalConfig;
  /** Memory scheduler: operation priority and budget management. */
  scheduler?: BudgetConfig;
  /** GCCRF: Geodesic Crystal-Field Curiosity Reward Function configuration. */
  gccrf?: Partial<GCCRFConfig>;
  /** RLM: Recursive Language Model for deep recall over full conversation history. */
  rlm?: RLMConfig;
  /** PLAN-33: the canonical facts ledger (semantic tier above the crystal store). */
  canonicalLedger?: {
    /**
     * Enable the ledger: unconditional system-prompt injection of pinned
     * key-value facts, the memory_pin tool, and identity-preference seeding
     * (default: true). This is the kill switch.
     */
    enabled?: boolean;
    /** Hard cap on active facts; lowest promotion score is demoted first (default: 48). */
    maxFacts?: number;
    /** Approximate token budget for the rendered prompt block (default: 1500). */
    budgetTokens?: number;
  };
  /**
   * Token-efficiency item 3: route latency-tolerant hidden lanes through the Anthropic
   * Message Batches API (50% of the standard price). A lane call submits one batch, polls
   * with backoff, and falls back to the live call on timeout or any error, so no lane
   * stalls. Only anthropic API-key models qualify; other providers take the live path.
   */
  batch?: {
    /** Kill switch (default: true). */
    enabled?: boolean;
    /**
     * Ledger feature ids routed through batches. Default: memory/dream, memory/extraction,
     * memory/discovery, skills/evolution (judge + maintainer; the proposer ReAct loop and
     * on-demand RPC lanes always run live).
     */
    lanes?: string[];
    /** Wall-clock cap per call before the batch is canceled and the live call runs (default: 20). */
    maxWaitMinutes?: number;
  };
  /** Session fact extraction pipeline (Mem0/Hindsight-inspired). */
  extraction?: {
    /** Enable LLM-powered fact extraction from session transcripts (default: true). */
    enabled?: boolean;
    /** LLM model for extraction (default: same as dream model). */
    model?: string;
    /** Minimum session content delta in chars before re-extraction (default: 2000). */
    minSessionDelta?: number;
    /** Maximum facts to extract per session (default: 20). */
    maxFactsPerSession?: number;
    /**
     * Output cap for the extraction call. The prompt asks for up to
     * maxFactsPerSession cited facts plus a handover brief; the old 2048
     * lane cap truncated long transcripts into unparseable JSON. Default: 6144.
     */
    maxTokens?: number;
    /**
     * A transcript whose extraction fails (LLM error or unparseable output)
     * is retried at most this many times per content hash, then skipped
     * until its content changes or `retryAfterDays` elapses. Default: 2.
     */
    maxAttempts?: number;
    /** Days after which a skipped transcript gets one more attempt. Default: 7. */
    retryAfterDays?: number;
    /**
     * Transcripts longer than this (chars, after heartbeat turns are
     * stripped) are extracted in line-aligned windows and merged. Default: 48000.
     */
    maxTranscriptChars?: number;
  };
  /**
   * PLAN-55 Phase 1: immediate correction capture. After each owner turn in a
   * first-party chat whose message has a corrective shape, one cheap-model
   * call pins what the owner corrected or asked to remember (usage feature
   * `memory/correction`). The model is `memory.extraction.model` (then the
   * dream model, then the cheap default).
   */
  correction?: {
    /** Run the per-turn pass (default: true). */
    enabled?: boolean;
    /** Append the one-line "Memory updated" confirmation to the reply (default: true). */
    confirm?: boolean;
  };
  /**
   * PLAN-64 Phase 1: standing practices. Behavioural instructions the owner
   * gives ("for repo stats, include npm downloads") are stored with a scope
   * and rendered into the prompt of the turns they apply to. Capture rides
   * on the correction pass's single model call (`memory.correction`).
   */
  practices?: {
    /**
     * Capture practices, type recurring requests and render the practices
     * block (default: true). False: none of the three happens; stored
     * practices are kept and can still be listed and edited.
     */
    enabled?: boolean;
    /**
     * PLAN-64 Phase 1b: learn candidate practices from follow-ups on a
     * recurring request. One cheap-model call per recurring-task answer at
     * most, on the correction lane.
     */
    followUps?: {
      /** Run the follow-up check and store candidates (default: true). */
      enabled?: boolean;
    };
    /** PLAN-64 Phase 1b: the one-line "Include it every time? (yes / no)" offer. */
    offers?: {
      /** Append offers to replies and read a bare yes or no as the answer (default: true). */
      enabled?: boolean;
    };
    /** PLAN-64 Phase 3: the one-line "Applied: ..." attribution on a reply. */
    attribution?: {
      /**
       * Name a scoped practice the first two times its scope matched a turn,
       * and once more after it is reworded or re-scoped (default: true).
       */
      enabled?: boolean;
    };
    /** PLAN-64 Phase 5: scheduled jobs that learn from the owner's corrections. */
    jobs?: {
      /**
       * Record which job was announced where, read the owner's next message
       * as possibly being about that report, and add the "Changed since last
       * time" line to the first run after a job practice changed (default:
       * true). False: none of the three; stored `job:` practices still render.
       */
      enabled?: boolean;
    };
  };
  /** PLAN-24 HORMA Phase 0: provenance pointers from synthesized memories to raw sources. */
  provenance?: {
    /**
     * Persist evidence_refs on extracted facts / dream insights and expose the
     * memory_expand tool to resolve them back to verbatim source (default: true).
     */
    enabled?: boolean;
  };
  /** PLAN-24 HORMA Phase 3: self-evolving memory-architect rule library. */
  architectEvolution?: {
    /**
     * Inject learned construction rules into the extraction prompt and evolve
     * them during dreams from construction_feedback (under a validation gate).
     * Default true; rule injection is a no-op until rules are learned.
     */
    enabled?: boolean;
  };
  /** PLAN-24 HORMA Phase 5: build summary nodes over the SAGE graph for coarse-to-fine retrieval. */
  graphAbstraction?: {
    /**
     * During dreams, community-detect the entity graph and synthesize summary
     * entities so the reader has an O(log N) coarse entry point (default: true).
     */
    enabled?: boolean;
  };
  /** PLAN-24 HORMA Phase 1: deterministic construction-vs-retrieval blame router on recall miss. */
  coverageDiagnostics?: {
    /**
     * On a zero-result recall, diagnose whether the answer was never indexed
     * (exogenous / construction loss → construction_feedback) or indexed but not
     * retrieved (endogenous → graph training pair), or a genuine gap (default: true).
     */
    enabled?: boolean;
  };
  /**
   * Daily health sweep: runs doctor's read-only inspectors on a schedule and
   * warns about anything NEW since the previous run. Free (SQL only, no model
   * calls). Exists because every silent failure found on 2026-08-11 had a
   * correct check already written — nobody had run doctor.
   */
  healthSweep?: {
    /** Enable the daily sweep (default: true). */
    enabled?: boolean;
    /** Local clock time in 24h "HH:MM" format. Default: "08:00". */
    time?: string;
  };
  /** PLAN-11 Gap 6: daily digest of autonomous skill-pipeline activity. */
  /**
   * The daily "what I dreamed" brief sent to the owner at the digest time
   * (PLAN-53 G4): insights, changes in what the agent holds true about them,
   * open loops. Sent only when there is something to say; delivered like other
   * owner notices (main session, Control UI, chat channel subject to quiet
   * hours). Default: enabled.
   */
  dreamBrief?: { enabled?: boolean };
  digest?: {
    /** Enable the daily digest (default: true). */
    enabled?: boolean;
    /** Local clock time in 24h "HH:MM" format for daily delivery. Default: "09:00". */
    time?: string;
    /** Lookback window in hours. Default: 24. */
    lookbackHours?: number;
    /** Delivery channels. Empty = file only. */
    channels?: Array<
      | {
          kind: "file";
          /** Directory override. Default: <state>/memory/digest/ */
          dir?: string;
        }
      | { kind: "log" }
      | {
          kind: "message";
          /** Channel target (e.g. "telegram:user:123"). Uses the agent's configured channel routing. */
          target: string;
        }
    >;
  };
};
