import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { z } from "zod";
import type { CanonicalFactsStore } from "./canonical-facts.js";
import {
  decisionFields,
  readView,
  type CounterfactualMode,
  type Observation,
} from "./counterfactual-learning.js";
import {
  DecisionEvidenceSchema,
  hasEvidenceBatch,
  isServiceSource,
  learnsEvidenceTrust,
  needsCallerCase,
  evidenceCaseId,
  sourceSignals,
  type EvidenceBinding,
  type EvidenceSource,
  type ServiceSource,
} from "./decision-evidence-contract.js";
import { evidencePlanner, type Routing } from "./decision-evidence-plan.js";
import { ServiceReadError, type ServiceFailure } from "./decision-evidence-services.js";
import type { EvidenceReader } from "./decision-evidence-sources.js";
import {
  trustTarget,
  type TrustTarget,
  type TrustChoice,
  type TrustComparison,
} from "./decision-evidence-trust.js";
import { verifiedKey, type PublicationKey } from "./decision-publications.js";
import { isLocalOwnerSession } from "./session-trust.js";

const report = z
  .object({
    agentId: z.string(),
    key: z.string(),
    sourceId: z.string(),
    caseId: evidenceCaseId.optional(),
    batchId: evidenceCaseId.optional(),
    observedAt: z.number().int().nonnegative().safe(),
    version: z.string().min(1).max(200),
    observations: z.record(
      z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/),
      z.union([z.boolean(), z.number().int().nonnegative().safe()]),
    ),
  })
  .strict();
type Report = z.infer<typeof report>;
type Failure =
  | ServiceFailure
  | "unavailable"
  | "invalid"
  | "scope"
  | "stale"
  | "incomplete"
  | "timeout"
  | "no-baseline";
type Attempt = {
  sourceId: string;
  status: Failure | "used" | "mixed-batches";
  signals: string[];
  observedAt?: number;
};
type Preview = {
  sourceId: string;
  mirrorId: string;
  origin?: "verified";
  status: Failure | "local" | "hint" | "mixed-batches";
  learning?: TrustChoice & { comparison?: TrustComparison };
};
type Snapshot = Extract<EvidenceSource, { kind: "snapshot" }>;
type PairedRead = {
  target: TrustTarget;
  local: Snapshot;
  row: Report;
  started: number;
  learning: NonNullable<Preview["learning"]>;
};
type Request = {
  store: CanonicalFactsStore;
  binding: EvidenceBinding;
  mode: CounterfactualMode;
  sessionKey: string;
  caseId?: string;
  revision?: string;
  read: EvidenceReader;
  /** Set only by the host for trusted, built-in readers. */
  publishVerified?: boolean;
  /** Host-only one-shot preparation. Never consumes trust or teaches from its own prediction. */
  preparation?: { expected: number; authorized: () => boolean };
  signal?: AbortSignal;
};

function expired(row: Report, source: EvidenceSource, now: number) {
  if (isServiceSource(source)) {
    const ttl = source.kind === "npm_latest" ? (source.maxAgeSeconds ?? 30) : 30;
    return row.observedAt > now || now - row.observedAt > ttl * 1000;
  }
  return (
    row.observedAt > now ||
    (source.kind !== "task" && now - row.observedAt > source.maxAgeSeconds * 1000)
  );
}

/** The data source cannot choose a new source, path, signal or tool. The
 * actor cannot supply observations to this path. */
export async function acquireDecision(request: Request) {
  const { store, sessionKey, caseId, mode, signal } = request;
  const [binding] = DecisionEvidenceSchema.parse([request.binding]);
  const preparation = request.preparation;
  function verifyGrant() {
    if (preparation && (Date.now() >= preparation.expected || !preparation.authorized()))
      throw Error("Preparation cancelled");
  }
  verifyGrant();
  if (!isLocalOwnerSession(sessionKey) || sessionKey.split(":")[1] !== binding.agentId)
    throw new Error("Decision evidence requires the configured local agent");
  const usesReport = needsCallerCase(binding);
  if (usesReport ? !evidenceCaseId.safeParse(caseId).success : caseId !== undefined)
    throw new Error(
      usesReport
        ? "A specific caseId is required for this report"
        : "This decision does not accept caseId",
    );
  signal?.throwIfAborted();
  const initial = store.checkDecision(mode, binding.key, {}, request.revision);
  const { revision, rule, key } = initial;
  const planner = evidencePlanner(rule);
  const facts: Observation = {};
  const undefinedDrops = new Set<string>();
  const attempts: Attempt[] = [];
  const previews: Preview[] = [];
  const learningPairs = new Map<string, PairedRead>();
  const trusted = new Map<string, TrustTarget>();
  const used: { source: EvidenceSource; row: Report }[] = [];
  let pending = binding.sources.filter((s) =>
    sourceSignals(s).every((name) => planner.rule.names.includes(name)),
  );
  const budget = binding.maxReads ?? 3;
  const routing: Routing | undefined = pending.some((s) => isServiceSource(s) && s.mirror)
    ? { previewed: new Set(), hints: new Map() }
    : undefined;
  const deadline = performance.now() + (pending.some(isServiceSource) ? 12_000 : 2500);
  let batch: string | undefined;
  let reads = 0;
  let serviceReads = 0;
  const automatic = new Map<string, PublicationKey>();
  const publications: string[] = [];
  const startedAt = Date.now();
  const publicationKey = (source: ServiceSource) =>
    verifiedKey(
      trustTarget(revision, binding.agentId, binding.mirrorCaseId ?? caseId, source, {
        observedAt: 0,
        version: "",
      }),
    );
  const canPublish = (source: ServiceSource) =>
    request.publishVerified && learnsEvidenceTrust(source) && source.mirror?.autoPublish !== false;
  function readPublished(id: string, scope: PublicationKey) {
    const saved = store.publications.get(scope);
    if (!saved) return;
    return {
      ...saved,
      key,
      agentId: binding.agentId,
      caseId: binding.mirrorCaseId ?? caseId,
      batchId: saved.batchId ?? saved.version,
      sourceId: id,
    };
  }
  const base = () => ({
    key,
    revision,
    rule,
    caseId,
    advisoryOnly: true,
    method: "acquired" as const,
    attempts,
    ...(publications.length ? { publications } : {}),
    reads,
    ...(routing ? { routing: { previews, serviceReads, localReads: reads - serviceReads } } : {}),
  });
  const abstain = (reason: string) => ({
    ...base(),
    outcome: "unknown" as const,
    reason,
    missing: planner.rule.names,
  });

  async function probe(source: EvidenceSource): Promise<Report | Failure> {
    signal?.throwIfAborted();
    verifyGrant();
    const time = Math.min(isServiceSource(source) ? 4000 : 800, deadline - performance.now());
    if (time <= 0) return "timeout";
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancel: (() => void) | undefined;
    const controller = new AbortController();
    try {
      const timeout = Symbol();
      const stop = new Promise<typeof timeout>((resolve) => {
        cancel = () => {
          resolve(timeout);
          controller.abort();
        };
        timer = setTimeout(cancel, time);
        signal?.addEventListener("abort", cancel, { once: true });
      });
      reads++;
      if (isServiceSource(source)) serviceReads++;
      const prior = automatic.get(source.id);
      const raw = prior
        ? readPublished(source.id, prior)
        : await Promise.race([request.read(source, controller.signal), stop]);
      if (raw === timeout || performance.now() > deadline) return "timeout";
      if (raw === undefined) return "unavailable";
      const parsed = report.safeParse(raw);
      if (!parsed.success) return "invalid";
      const row = parsed.data;
      if (row.agentId !== binding.agentId || row.sourceId !== source.id || row.key !== key)
        return "scope";
      if (
        hasEvidenceBatch(source) &&
        (row.caseId !== (binding.mirrorCaseId ?? caseId) || !row.batchId)
      )
        return "scope";
      if (expired(row, source, Date.now())) return "stale";
      return row;
    } catch (error) {
      if (error instanceof ServiceReadError) return error.status;
      return "unavailable";
    } finally {
      clearTimeout(timer);
      if (cancel) signal?.removeEventListener("abort", cancel);
      signal?.throwIfAborted();
    }
  }

  // Probe the approved alternate only for a pivotal signal. A preview
  // reserves its logical source slot until it settles or is skipped. No
  // report text or predicted value is returned as evidence via this path.
  async function preview(
    source: ServiceSource,
    mirror: NonNullable<ServiceSource["mirror"]>,
    route: Routing,
  ) {
    const local: Snapshot = {
      kind: "snapshot",
      id: mirror.id,
      signals: [source.signal],
      maxAgeSeconds: mirror.maxAgeSeconds,
    };
    route.previewed.add(source.id);
    let learning: Preview["learning"];
    const record = (status: Preview["status"]) => {
      previews.push({
        sourceId: source.id,
        mirrorId: local.id,
        ...(automatic.has(local.id) ? { origin: "verified" as const } : {}),
        status,
        ...(learning ? { learning } : {}),
      });
    };
    let row = await probe(local);
    store.checkDecision(mode, key, {}, revision);
    // A fresh, scoped operator report takes precedence. Its training history
    // must never confer trust on the separate service-derived projection.
    if (
      canPublish(source) &&
      (row === "unavailable" ||
        row === "stale" ||
        (typeof row !== "string" && Date.now() - row.observedAt > mirror.trustSeconds * 1000))
    ) {
      const scope = publicationKey(source);
      automatic.set(local.id, scope);
      const saved = await probe(local);
      if (typeof saved === "string") automatic.delete(local.id);
      else row = saved;
    }
    if (typeof row === "string") return record(row);
    if (batch !== undefined && batch !== row.batchId) return record("mixed-batches");
    const fields = decisionFields(source.signal);
    if (Object.keys(row.observations).some((k) => !fields.includes(k))) return record("invalid");
    if (!fields.every((k) => Object.hasOwn(row.observations, k))) return record("incomplete");
    let value: boolean | undefined;
    try {
      value = readView(planner.rule, row.observations)[planner.rule.names.indexOf(source.signal)];
    } catch {
      return record("invalid");
    }
    if (value === undefined) return record("no-baseline");
    // Free time is relative to the current instant. A previously measured
    // gap cannot attest to the window starting now, even a few seconds later.
    let allowed = mirror.trustSeconds;
    if (learnsEvidenceTrust(source)) {
      const target = trustTarget(
        revision,
        binding.agentId,
        binding.mirrorCaseId ?? caseId,
        source,
        row,
      );
      const started = Date.now();
      const scope = automatic.get(local.id);
      if (scope) target.scope = scope.scope;
      learning = store.evidenceTrust.choose(target);
      allowed = learning.reason === "local" ? learning.windowSeconds : 0;
      if (allowed) trusted.set(local.id, target);
      else if (started - row.observedAt <= target.cap * 1000 && learning.reason !== "unavailable") {
        learningPairs.set(source.id, { target, local: { ...local }, row, started, learning });
      }
    }
    local.maxAgeSeconds = allowed;
    if (source.kind !== "google_calendar" && allowed && !expired(row, local, Date.now())) {
      record("local");
      return { local, row };
    }
    route.hints.set(source.signal, value);
    record("hint");
  }

  const plan = () => planner.plan(facts, pending, budget - attempts.length, routing);
  let state = plan();
  while (state.source && attempts.length < budget) {
    let source = state.source;
    let cached: Report | undefined;
    if (routing && isServiceSource(source) && source.mirror && !routing.previewed.has(source.id)) {
      if (preparation) {
        // Never consume a local use or postpone an audit in the background.
        // Skip work if an operator report or publication covers the prediction.
        const m = source.mirror;
        const row = await probe({
          kind: "snapshot",
          id: m.id,
          signals: [source.signal],
          maxAgeSeconds: m.maxAgeSeconds,
        });
        if (typeof row === "string" && row !== "unavailable" && row !== "stale")
          return abstain("operator-report");
        const prior = store.publications.get(publicationKey(source));
        if (
          (typeof row !== "string" &&
            preparation.expected - row.observedAt <= m.trustSeconds * 1000) ||
          (prior && preparation.expected - prior.observedAt <= m.trustSeconds * 1000)
        )
          return abstain("already-prepared");
        routing.previewed.add(source.id);
      }
      const hit = preparation ? undefined : await preview(source, source.mirror, routing);
      if (hit) {
        cached = hit.row;
        source = hit.local;
      } else if (pending.length <= budget - attempts.length) {
        // All remaining logical slots fit. Another local source might
        // settle the question before we pay for a service request.
        state = plan();
        continue;
      }
    }
    const selectedId = state.source.id;
    pending = pending.filter((s) => s.id !== selectedId);
    const row = cached ?? (await probe(source));
    store.checkDecision(mode, key, {}, revision);
    if (typeof row === "string") {
      attempts.push({ sourceId: source.id, status: row, signals: [] });
    } else {
      const supplied = sourceSignals(source);
      const allowed = new Set(supplied.flatMap(decisionFields));
      let status: Attempt["status"] = "incomplete";
      const signals: string[] = [];
      const accepted: Observation = {};
      try {
        if (Object.keys(row.observations).some((k) => !allowed.has(k)))
          throw new Error("Unexpected field");
        const view = readView(planner.rule, row.observations);
        for (const name of supplied) {
          const fields = decisionFields(name);
          if (view[planner.rule.names.indexOf(name)] === undefined) {
            if (fields.every((k) => Object.hasOwn(row.observations, k))) {
              status = "no-baseline";
              undefinedDrops.add(name);
            }
            continue;
          }
          signals.push(name);
          for (const field of fields) accepted[field] = row.observations[field];
        }
      } catch {
        status = "invalid";
        signals.length = 0;
      }
      if (signals.length) {
        if (hasEvidenceBatch(source)) {
          if (batch !== undefined && row.batchId !== batch) {
            attempts.push({ sourceId: source.id, status: "mixed-batches", signals: [] });
            return abstain("mixed-batches");
          }
          batch = row.batchId;
        }
        status = "used";
        used.push({ source, row });
        Object.assign(facts, accepted);
      }
      attempts.push({ sourceId: source.id, status, signals, observedAt: row.observedAt });
    }
    state = plan();
  }
  // Reread successful sources without trusting revision labels alone. A
  // disappearing or changed source invalidates the entire in-flight answer.
  const comparisons: { pair: PairedRead; matched: boolean }[] = [];
  for (const { source, row } of used) {
    const current = await probe(source);
    store.checkDecision(mode, key, {}, revision);
    // Live reads carry a new receipt time. The subject, projected values,
    // provider revision and (where applicable) batch still have to match.
    if (
      typeof current === "string" ||
      JSON.stringify(
        isServiceSource(source) ? { ...current, observedAt: row.observedAt } : current,
      ) !== JSON.stringify(row)
    )
      return abstain("source-changed");
    // Only a stable, independently verified service result can teach the
    // learner. A changed mirror cannot invalidate a valid live answer.
    const pair = learningPairs.get(source.id);
    if (pair && isServiceSource(source)) {
      pair.learning.comparison = "skipped";
      if (
        row.observedAt < pair.started ||
        current.observedAt < pair.started ||
        (hasEvidenceBatch(source) && row.batchId !== pair.row.batchId)
      )
        continue;
      const local = await probe(pair.local);
      store.checkDecision(mode, key, {}, revision);
      if (typeof local === "string" || JSON.stringify(local) !== JSON.stringify(pair.row)) continue;
      const matched = decisionFields(source.signal).every(
        (k) => row.observations[k] === local.observations[k],
      );
      comparisons.push({ pair, matched });
    }
  }
  signal?.throwIfAborted();
  const final = store.checkDecision(mode, key, facts, revision);
  verifyGrant();
  if (preparation && final.outcome === "unknown") return abstain("missing-evidence");
  if (used.some(({ source, row }) => expired(row, source, Date.now())))
    return abstain("source-expired");
  if (final.outcome !== "unknown" && state.outcome !== final.outcome)
    return abstain("decision-mismatch");
  for (const { pair, matched } of comparisons) {
    pair.learning.comparison = store.evidenceTrust.compare(pair.target, pair.started, matched);
  }
  // Publish last. Only a subsequent acquisition can validate this sample.
  // Local hits, unsuccessful verification and pre-existing HTTP caches cannot
  // advance the publication clock.
  for (const { source, row } of used) {
    if (
      isServiceSource(source) &&
      canPublish(source) &&
      row.observedAt >= startedAt &&
      store.publications.publish(publicationKey(source), row)
    )
      publications.push(source.id);
  }
  if (
    used.some(({ source }) => {
      const target = trusted.get(source.id);
      return target && !store.evidenceTrust.stillTrusted(target);
    })
  )
    return abstain("trust-revoked");
  const proof = final.sufficientSignals ?? state.proof;
  const evidence = used.flatMap(({ source, row }) => {
    const values: Observation = {};
    for (const name of sourceSignals(source)) {
      if (proof.includes(name))
        for (const field of decisionFields(name)) values[field] = facts[field];
    }
    if (!Object.keys(values).length) return [];
    return [
      {
        sourceId: source.id,
        ...(automatic.has(source.id) ? { origin: "verified" as const } : {}),
        ...(isServiceSource(source) ? { kind: source.kind } : {}),
        observedAt: row.observedAt,
        values,
        reference: createHash("sha256").update(JSON.stringify(row)).digest("hex").slice(0, 24),
      },
    ];
  });
  if (state.outcome === "unknown") {
    const limited = pending.some((s) => sourceSignals(s).some((n) => state.missing.includes(n)));
    return {
      ...base(),
      evidence,
      outcome: state.outcome,
      missing: state.missing,
      needs: state.missing.filter((name) => !undefinedDrops.has(name)).flatMap(decisionFields),
      reason: limited
        ? "read-limit"
        : state.question
          ? "owner-input"
          : state.missing.every((n) => undefinedDrops.has(n))
            ? "zero-baseline"
            : "missing-evidence",
      question: limited ? undefined : state.question,
    };
  }
  return {
    ...base(),
    outcome: state.outcome,
    missing: [],
    evidence,
    sufficientSignals: proof,
    comparison:
      final.comparison && proof.includes(final.comparison.signal) ? final.comparison : undefined,
    correction: final.correction,
  };
}
