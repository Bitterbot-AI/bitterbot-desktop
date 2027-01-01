/**
 * PLAN-57 Phase 0: the compute backend seam.
 *
 * The agent's `compute` tool and the static "Compute" prompt section only
 * exist when a backend is registered here. The Soapbox plugin registers one
 * when it loads; with no backend there is no tool, no prompt text and no
 * cost, which is the zero-cost invariant of the plan.
 *
 * Everything the agent sees goes through `ComputeSnapshot`, a narrow,
 * secret-free view. Bearer tokens, RPC URLs, escrow addresses and wallet
 * secrets never enter it: `snapshotFromSoapboxStatus` copies named fields
 * only, never whole objects.
 */

export type ComputeWorkloadKind = "sha256" | "embeddings";

/** Inputs per submitted job; the coordinator enforces the same cap. */
export const COMPUTE_MAX_INPUTS = 128;

export type ComputeWorker = {
  id: string;
  online: boolean;
  paused: boolean;
  gpu: boolean;
  cpuThreads: number;
  memoryMib: number;
  /** Pool and project ids this worker accepts work from. */
  pools: string[];
  projects: string[];
  modes: string[];
  /** Pinned embedding model this worker runs, when it runs one. */
  model?: string;
  modelDigest?: string;
  /** How the worker is isolated, as it reports it (not attested). */
  isolation?: string;
  gpuUnavailableReason?: string;
};

export type ComputePool = {
  id: string;
  kind: "private" | "collective";
  /** The owner's trust level for this pool (PLAN-57 §4.6). `local` is this machine. */
  trust: "local" | "trusted" | "untrusted";
  workersOnline: number;
  workersTotal: number;
  gpuWorkersOnline: number;
};

export type ComputeJobSummary = {
  id: string;
  status: string;
  mode: string;
  /** Pool or project id for private/collective jobs. */
  scope?: string;
  workload: ComputeWorkloadKind | "workflow";
  items: number;
  attempts: number;
  /** Set when the coordinator reports a worker for the job. */
  worker?: string;
  /** Which check the result passed: recomputed, shape_only_trusted_worker, redundant. */
  verification?: string;
  error?: string;
  /** Paid jobs waiting on the owner: amount in test USDC, never funded by the agent. */
  awaitingUsdc?: number;
};

export type ComputeCredits = {
  available: number;
  reserved: number;
  currency: string;
};

export type ComputeSnapshot = {
  /** Monotonic per process; a new snapshot always has a higher version. */
  version: number;
  /** Epoch ms the snapshot was taken. */
  asOf: number;
  /** False when the backend is configured but the coordinator is unreachable. */
  reachable: boolean;
  settlement?: string;
  credits?: ComputeCredits;
  /**
   * Whether the coordinator accepts paid (USDC) jobs from this node: the
   * invite flag. Absent means no. `compute.paid.enabled` must also be on.
   */
  paid?: { available: boolean; reason?: string };
  pools: ComputePool[];
  workers: ComputeWorker[];
  jobs: ComputeJobSummary[];
};

export type ComputeResult = {
  id: string;
  status: string;
  /** JSON-serialisable result, already stripped of anything the agent must not see. */
  result: unknown;
  receipt: unknown;
  verification?: string;
  error?: string;
};

/**
 * PLAN-57 Phase 2: what the agent may submit. Phase 4 adds `paid_usdc`, which
 * only reaches a coordinator when `compute.paid.enabled` is on and the
 * backend reports paid work as available; the job then stops at
 * `awaiting_payment` until the owner funds it (see payment.ts).
 */
export type ComputeSubmitRequest = {
  mode:
    | { kind: "private"; poolId: string }
    | { kind: "collective"; projectId: string }
    | { kind: "paid_usdc"; maxCostUsdc: number };
  workload: ComputeWorkloadKind;
  inputs: string[];
  /** Embedding model and digest; required for embeddings. */
  model?: string;
  modelDigest?: string;
  /** Idempotency key so a retried tool call never submits twice. */
  idempotencyKey: string;
};

export type ComputeSubmitResult = {
  id: string;
  status: string;
};

/**
 * PLAN-57 §4.8: what a paid job is waiting for. `quoteHash` binds the exact
 * amount and payee; an approval is for this hash and nothing else.
 */
export type ComputeQuote = {
  jobId: string;
  /** Amount in USDC the escrow needs, as the coordinator quoted it. */
  amountUsdc: number;
  /** Who is paid: the operator or escrow address the coordinator names. */
  payee: string;
  network?: string;
  /** When the coordinator stops honouring the quote, epoch ms. */
  expiresAt?: number;
  quoteHash: string;
};

export type ComputeFundRequest = {
  jobId: string;
  quoteHash: string;
  amountUsdc: number;
  /**
   * The approval token minted by the review rail. The backend's signer must
   * verify it with `verifyComputeApprovalToken` before building a transaction,
   * even though core has already done so: the signer trusts nothing upstream.
   */
  approvalToken: string;
  /** Stable per (job, quote); a retried approval never funds twice. */
  idempotencyKey: string;
};

export type ComputeFundResult = {
  txHash: string;
  status: string;
};

export type ComputeBackend = {
  /** Current view. Implementations should serve a cached snapshot; the tool never polls. */
  snapshot(): Promise<ComputeSnapshot>;
  /** Jobs visible to this node, newest first. */
  jobs(opts?: { limit?: number; status?: string }): Promise<ComputeJobSummary[]>;
  job(id: string): Promise<ComputeJobSummary | null>;
  result(id: string): Promise<ComputeResult | null>;
  /** Optional: backends that cannot submit leave these out and the tool stays read-only. */
  submit?(req: ComputeSubmitRequest): Promise<ComputeSubmitResult>;
  cancel?(id: string): Promise<{ ok: boolean; status?: string; error?: string }>;
  /** Optional: the quote a job at `awaiting_payment` is waiting for; null when it is not. */
  quote?(id: string): Promise<ComputeQuote | null>;
  /**
   * Optional: fund a paid job. Called only by `approveComputeFunding` in
   * payment.ts, inside the spend gate, with a verified approval token.
   */
  fund?(req: ComputeFundRequest): Promise<ComputeFundResult>;
  /** Optional: pause or resume one of this node's own workers (owner surfaces only). */
  pauseWorker?(
    workerId: string,
    paused: boolean,
  ): Promise<{ ok: boolean; paused?: boolean; error?: string }>;
};

let registered: ComputeBackend | null = null;

export function registerComputeBackend(backend: ComputeBackend | null): void {
  registered = backend;
}

export function getComputeBackend(): ComputeBackend | null {
  return registered;
}

export function resetComputeBackendForTest(): void {
  registered = null;
}

// ── Soapbox adapter ──
//
// A structural copy of the fields the plugin's `soapbox.status` payload
// carries (see the Soapbox client in the plugin). Kept here, not imported,
// so core has no dependency on the plugin and the plugin can evolve its
// wire type without touching the agent surface.

export type SoapboxStatusLike = {
  enabled: boolean;
  settlement?: string;
  principal?: { id: string; roles: string[]; pools: string[]; projects: string[] };
  account?: { available_credits: number; reserved_credits: number; currency: string };
  nodes?: Array<{
    id: string;
    online: boolean;
    operator_paused?: boolean;
    offer: {
      cpu_threads: number;
      memory_mib: number;
      gpu_observed: boolean;
      modes: string[];
      paused: boolean;
      models?: string[];
      pools?: string[];
      projects?: string[];
      runtime?: { model: string; model_digest: string } | null;
      gpu_unavailable_reason?: string | null;
      isolation?: string | null;
    };
  }>;
  jobs?: SoapboxJobLike[];
};

export type SoapboxJobLike = {
  id: string;
  status: string;
  attempts: number;
  worker?: string | null;
  spec: {
    mode:
      | { kind: "paid"; max_cost_credits: number }
      | { kind: "paid_usdc"; max_cost_microusdc: number; operator: string }
      | { kind: "private"; pool_id: string }
      | { kind: "collective"; project_id: string };
    workload: {
      kind: ComputeJobSummary["workload"];
      texts: string[];
      model?: string;
      model_digest?: string;
    };
  };
  receipt?: unknown;
  error?: string | null;
  payment?: { amount_microusdc: number } | null;
};

let versionCounter = 0;

/** Pool trust levels come from config; unknown pools default to `untrusted`. */
export type PoolTrustResolver = (poolId: string) => ComputePool["trust"];

/**
 * The trust a pool has before the owner says otherwise: `untrusted`, whatever
 * it is called. `local` is never a default or a config value; the snapshot
 * establishes it from who serves the pool (see {@link poolServedLocally}).
 */
export function defaultPoolTrust(_poolId: string): ComputePool["trust"] {
  return "untrusted";
}

/**
 * A pool is `local` while every worker serving it is one this machine runs
 * itself (the local operator's worker): the inputs never leave the box,
 * whatever the pool is called. One foreign member, or no members at all, and
 * the pool is only as trusted as the owner's config says.
 */
export function poolServedLocally(
  members: readonly Pick<ComputeWorker, "id">[],
  localWorkerIds: ReadonlySet<string> | null,
): boolean {
  return (
    localWorkerIds !== null && members.length > 0 && members.every((w) => localWorkerIds.has(w.id))
  );
}

/** Narrow the Soapbox status into the secret-free snapshot the agent sees. */
export function snapshotFromSoapboxStatus(
  status: SoapboxStatusLike,
  opts: {
    now?: number;
    reachable?: boolean;
    poolTrust?: PoolTrustResolver;
    /** Workers this machine runs itself; see {@link poolServedLocally}. */
    localWorkerIds?: Iterable<string>;
  } = {},
): ComputeSnapshot {
  const now = opts.now ?? Date.now();
  const trustOf = opts.poolTrust ?? defaultPoolTrust;
  const localIds = opts.localWorkerIds ? new Set(opts.localWorkerIds) : null;
  const trustFor = (id: string, members: ComputeWorker[]): ComputePool["trust"] =>
    poolServedLocally(members, localIds) ? "local" : trustOf(id);
  versionCounter += 1;

  const workers: ComputeWorker[] = (status.nodes ?? []).map((n) => {
    const w: ComputeWorker = {
      id: n.id,
      online: n.online,
      paused: Boolean(n.operator_paused || n.offer.paused),
      gpu: Boolean(n.offer.gpu_observed),
      cpuThreads: n.offer.cpu_threads,
      memoryMib: n.offer.memory_mib,
      pools: [...(n.offer.pools ?? [])],
      projects: [...(n.offer.projects ?? [])],
      modes: [...(n.offer.modes ?? [])],
    };
    if (n.offer.runtime?.model) {
      w.model = n.offer.runtime.model;
      w.modelDigest = n.offer.runtime.model_digest;
    } else if (n.offer.models?.[0]) {
      w.model = n.offer.models[0];
    }
    if (n.offer.isolation) {
      w.isolation = n.offer.isolation;
    }
    if (n.offer.gpu_unavailable_reason) {
      w.gpuUnavailableReason = clip(n.offer.gpu_unavailable_reason, 120);
    }
    return w;
  });

  // Pools and projects the principal belongs to, with worker counts derived
  // from the offers that accept them.
  const pools: ComputePool[] = [];
  for (const id of status.principal?.pools ?? []) {
    pools.push(poolEntry(id, "private", trustFor, workers, (w) => w.pools.includes(id)));
  }
  for (const id of status.principal?.projects ?? []) {
    pools.push(poolEntry(id, "collective", trustFor, workers, (w) => w.projects.includes(id)));
  }

  const jobs: ComputeJobSummary[] = (status.jobs ?? []).map(summariseSoapboxJob);

  const snapshot: ComputeSnapshot = {
    version: versionCounter,
    asOf: now,
    reachable: opts.reachable ?? true,
    pools,
    workers,
    jobs,
  };
  if (status.settlement) {
    snapshot.settlement = status.settlement;
  }
  if (status.account) {
    snapshot.credits = {
      available: status.account.available_credits,
      reserved: status.account.reserved_credits,
      currency: status.account.currency,
    };
  }
  return snapshot;
}

export function summariseSoapboxJob(j: SoapboxJobLike): ComputeJobSummary {
  const mode = j.spec.mode;
  const s: ComputeJobSummary = {
    id: j.id,
    status: j.status,
    mode: mode.kind,
    workload: j.spec.workload.kind,
    items: j.spec.workload.texts.length,
    attempts: j.attempts,
  };
  if (mode.kind === "private") {
    s.scope = mode.pool_id;
  } else if (mode.kind === "collective") {
    s.scope = mode.project_id;
  }
  if (j.worker) {
    s.worker = j.worker;
  }
  const verification = receiptVerification(j.receipt);
  if (verification) {
    s.verification = verification;
  }
  if (j.error) {
    s.error = clip(j.error, 200);
  }
  if (j.status === "awaiting_payment" && j.payment) {
    s.awaitingUsdc = j.payment.amount_microusdc / 1_000_000;
  }
  return s;
}

function poolEntry(
  id: string,
  kind: ComputePool["kind"],
  trustFor: (id: string, members: ComputeWorker[]) => ComputePool["trust"],
  workers: ComputeWorker[],
  accepts: (w: ComputeWorker) => boolean,
): ComputePool {
  const members = workers.filter(accepts);
  const online = members.filter((w) => w.online && !w.paused);
  return {
    id,
    kind,
    trust: trustFor(id, members),
    workersTotal: members.length,
    workersOnline: online.length,
    gpuWorkersOnline: online.filter((w) => w.gpu).length,
  };
}

function receiptVerification(receipt: unknown): string | undefined {
  if (!receipt || typeof receipt !== "object") {
    return undefined;
  }
  const v = (receipt as { verification?: unknown }).verification;
  return typeof v === "string" ? v : undefined;
}

export function clip(text: string, max: number): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length <= max ? oneLine : `${oneLine.slice(0, max - 1)}…`;
}
