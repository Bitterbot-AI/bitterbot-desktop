import { randomBytes, randomUUID } from "node:crypto";
import type { SoapboxJob, SoapboxStatus } from "../infra/soapbox-client.js";
import { SoapboxClient } from "../infra/soapbox-client.js";
import { automaticDeadline, DONATED_MODEL, unregisterAgentMesh } from "./donated-runtime.js";
import {
  COMPUTE_TOPIC,
  COMPUTE_METHODS,
  DESCRIPTOR_TTL_MS,
  decodeMesh,
  encodeMesh,
  parseDescriptor,
  peerIdForPublicKey,
  type CancellationReceipt,
  type MeshBridge,
  type ComputeDescriptor,
} from "./mesh-protocol.js";
import { ComputeMeshStore, type MeshBatch, type MeshGrant } from "./mesh-store.js";
import type { ComputeMeshSnapshot, WorkflowOperation } from "./mesh-types.js";
import {
  advanceBatch,
  parseAccess,
  supportsBatch,
  validateBatch,
  type BatchRequest,
} from "./mesh-work.js";
import { privateDevice, chooseDevice, sameDevice, type Candidate } from "./placement.js";
import { decodeTasks } from "./workflow-numeric.js";

export type MeshBackend = {
  networkProfile?: string;
  admin: SoapboxClient;
  client(token: string): SoapboxClient;
};
type RpcReply = { ok: boolean; result?: unknown; error?: string };
export class ComputeMeshService {
  private timer?: ReturnType<typeof setInterval>;
  private unsub?: () => void;
  private stopping = false;
  private cycle?: Promise<void>;
  private lastAdvertised = 0;
  private identity?: { peerId: string; pubkey: string };
  private local?: SoapboxStatus;
  private ready = false;
  private previews = new Map<string, { candidate: Candidate; until: number }>();
  private lastError: string | null = null;
  private incoming = 0;
  private rates = new Map<string, { at: number; count: number; active: number }>();
  private mutations: Promise<unknown> = Promise.resolve();
  private requests = new Set<Promise<RpcReply>>();
  private batchCursor = 0;
  private revocationCursor = 0;
  constructor(
    readonly bridge: MeshBridge,
    readonly store: ComputeMeshStore,
    private readonly backend: () => MeshBackend | null,
    private readonly enabled = true,
    private readonly automaticConsent: () => boolean = () => false,
    private readonly workflowConsent: () => boolean = () => false,
  ) {}
  permitsAutomaticWork(workflow?: WorkflowOperation): boolean {
    if (this.stopping || !this.enabled) return false;
    try {
      return workflow ? this.workflowConsent() : this.automaticConsent();
    } catch {
      return false;
    }
  }
  async start(): Promise<void> {
    // An interrupted agent turn no longer has a caller waiting for the result.
    // Fence in-flight shards on recovery, never replay their inputs.
    for (const batch of this.store.active()) if (batch.agentDonation) this.cancel(batch.id);
    if (!this.enabled) {
      // Retain the receipt store, revocation journal and cancellation transport only.
      for (const batch of this.store.active()) this.cancel(batch.id);
      await this.tick();
      this.timer = setInterval(() => void this.tick(), 2000);
      this.timer.unref();
      return;
    }
    this.identity = await this.bridge.getIdentity();
    this.unsub = this.bridge.onCircleTopicMessage((event) => {
      if (event.topic !== COMPUTE_TOPIC || event.from_peer_id === this.identity?.peerId) return;
      try {
        if (event.data_b64.length > 12_000) return;
        const d = parseDescriptor(decodeMesh(event.data_b64), event.from_peer_id);
        this.store.peer(d);
      } catch {
        /* Invalid, stale or mismatched identities never enter discovery. */
      }
    });
    // Older daemons fail visibly; never advertise capacity without a working signer.
    const subscribed = (await this.bridge.subscribeCircleTopic(COMPUTE_TOPIC)) as { ok?: boolean };
    if (subscribed?.ok !== true) throw Error("Compute topic requires an updated orchestrator");
    await this.tick();
    this.timer = setInterval(() => {
      void this.tick();
    }, 2000);
    this.timer.unref();
  }
  async stop(): Promise<void> {
    this.stopping = true;
    unregisterAgentMesh(this);
    clearInterval(this.timer);
    this.unsub?.();
    await this.cycle;
    await this.mutations.catch(() => {});
    await Promise.allSettled(this.requests);
    if (this.enabled) await this.bridge.unsubscribeCircleTopic(COMPUTE_TOPIC).catch(() => {});
    this.store.close();
  }
  tick(): Promise<void> {
    if (this.stopping) return Promise.resolve();
    if (this.cycle) return this.cycle;
    this.cycle = this.runCycle()
      .catch(() => {
        this.lastError = "Compute mesh temporarily unavailable";
      })
      .finally(() => {
        this.cycle = undefined;
      });
    return this.cycle;
  }
  private async runCycle(): Promise<void> {
    // Retry the durable journal even without discovery or incoming requests.
    await this.reconcileRevocations();
    if (this.enabled && Date.now() - this.lastAdvertised > 30_000) {
      try {
        const backend = this.backend();
        this.local = backend ? await backend.admin.status(3000).catch(() => undefined) : undefined;
        const nodes = (
          this.local?.capabilities?.mesh_admissions && !this.local.host?.reason
            ? (this.local.nodes ?? [])
            : []
        ).filter(
          (n) =>
            n.online &&
            !n.operator_paused &&
            !n.offer.paused &&
            n.offer.isolation === "docker_v1" &&
            n.offer.modes.some((m) => m === "private" || m === "collective"),
        );
        const now = Date.now();
        const unsigned: Omit<ComputeDescriptor, "signature"> = {
          version: 1,
          peerId: this.identity!.peerId,
          pubkey: this.identity!.pubkey,
          issuedAt: now,
          expiresAt: now + DESCRIPTOR_TTL_MS,
          region: "",
          accepting: nodes.length > 0,
          cpuSlots: Math.min(4096, nodes.length),
          gpuSlots: Math.min(
            256,
            nodes.filter((n) => n.offer.gpu_observed && n.offer.runtime).length,
          ),
          memoryMib: Math.min(
            16_777_216,
            nodes.reduce((sum, n) => sum + n.offer.memory_mib, 0),
          ),
          models: [
            ...new Map(
              nodes
                .filter((n) => n.offer.runtime && n.offer.gpu_observed)
                .map((n) => [
                  n.offer.runtime!.model_digest,
                  { model: n.offer.runtime!.model, digest: n.offer.runtime!.model_digest },
                ]),
            ).values(),
          ].slice(0, 16),
        };
        const descriptor = {
          ...unsigned,
          signature: await this.bridge.signComputeDescriptor(unsigned),
        };
        parseDescriptor(descriptor, this.identity!.peerId);
        const published = (await this.bridge.publishCircleTopic(
          COMPUTE_TOPIC,
          encodeMesh(descriptor),
        )) as { ok?: boolean };
        if (published?.ok !== true) throw Error("Compute announcement could not reach peers");
        this.lastAdvertised = now;
        this.ready = true;
        this.lastError = null;
      } catch {
        this.ready = false;
        this.lastError = "Compute discovery is waiting for connected, compatible peers";
      }
    }
    // Round-robin batches prevent an offline peer from starving later work. There
    // are at most four outbound shard steps, even when many batches are queued.
    const active = this.store.active();
    if (active.length) {
      const batch = active[this.batchCursor++ % active.length]!;
      await advanceBatch(this, batch);
    }
  }
  status(): ComputeMeshSnapshot {
    const profile = this.backend()?.networkProfile;
    return {
      ...(profile && this.enabled ? { networkDonation: this.store.donating(profile) } : {}),
      enabled: this.enabled,
      ready: this.ready,
      error: this.store.pendingRevocations().length
        ? "Access disabled; coordinator revocation is pending and will retry automatically"
        : this.enabled
          ? this.lastError
          : "Compute is disabled. Existing receipts and cancellation remain available.",
      peerId: this.identity?.peerId,
      hosting: Boolean(
        this.local?.capabilities?.mesh_admissions && this.local?.principal?.roles.includes("admin"),
      ),
      pools: this.local?.principal?.pools ?? [],
      projects: this.local?.principal?.projects ?? [],
      localWorkers: (this.local?.nodes ?? []).filter((n) => n.online).length,
      peers: (this.enabled ? this.store.peers() : []).map((d) => ({
        ...d,
        admitted: this.store.grant(d.peerId)?.enabled === true,
        reliability: this.store.reliability(d.peerId),
      })),
      batches: this.store.batches().map(({ inputs, result: _result, ...b }) => ({
        ...b,
        items: b.cleared?.items ?? inputs.length,
        shards: b.shards.map(({ result: _result, ...s }) => s),
      })),
      activity: this.store.recent(),
      permissions: this.store.permissions(),
      payments: "base-sepolia-separate-wallet",
      verification:
        "Hashes recomputed. Workflow ranges and feasibility checked. Embeddings checked for shape and reported runtime.",
    };
  }
  async checkAccess(peerId: string) {
    if (
      !this.enabled ||
      !this.store.peers().some((peer) => peer.peerId === peerId && peer.accepting)
    )
      throw Error("Peer unavailable");
    for (const [id, item] of this.previews) if (item.until <= Date.now()) this.previews.delete(id);
    this.previews.delete(peerId);
    const access = parseAccess(await this.call(peerId, "compute/v1/access", {}));
    if (!this.store.peers().some((peer) => peer.peerId === peerId && peer.accepting))
      throw Error("Offer expired during check");
    if (access.device)
      this.previews.set(peerId, {
        candidate: { peerId, device: access.device, pools: access.pools },
        until: Date.now() + 60000,
      });
    return access;
  }
  async setDonation(enabled: boolean): Promise<void> {
    await this.mutate(async () => {
      const backend = this.backend();
      if (!backend?.networkProfile || (enabled && !this.enabled))
        throw Error("Local operator required");
      if (enabled) {
        const status = await backend.admin.status(3000);
        if (
          !status.capabilities?.mesh_admissions ||
          status.host?.version !== 1 ||
          !status.principal?.roles.includes("admin") ||
          !status.principal.projects.includes("community")
        )
          throw Error("Managed community operator required");
      }
      this.store.setDonation(backend.networkProfile, enabled);
    });
    if (!enabled) await this.reconcileRevocations();
  }
  private canDonate(profile: string | undefined, peerId: string): boolean {
    return Boolean(
      profile &&
      this.store.donating(profile) &&
      !this.store.excluded(peerId) &&
      this.store.peers().some((p) => p.peerId === peerId),
    );
  }
  async grant(peerId: string, pools: string[], projects: string[]): Promise<void> {
    await this.issueGrant(peerId, pools, projects, false);
  }
  private async issueGrant(
    peerId: string,
    pools: string[],
    projects: string[],
    donation: boolean,
  ): Promise<MeshGrant> {
    if (!this.enabled) throw Error("Compute is disabled");
    return this.mutate(async () => {
      const peer = this.store.peers().find((p) => p.peerId === peerId);
      const backend = this.backend();
      if (!peer || !backend) throw Error("A discovered peer and local coordinator are required");
      const valid = (s: unknown): s is string[] =>
        Array.isArray(s) &&
        s.length <= 16 &&
        s.every((x) => typeof x === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(x));
      if (!valid(pools) || !valid(projects) || pools.length + projects.length === 0)
        throw Error("Choose at least one pool or project");
      const old = this.store.grant(peerId);
      if (donation) {
        if (!this.canDonate(backend.networkProfile, peerId)) throw Error("Donation unavailable");
        if (old?.enabled && old.donationProfile && old.donationProfile === backend.networkProfile)
          return old;
        if (old) throw Error("Peer already managed");
      }
      if (old?.donationProfile && old.donationProfile !== backend.networkProfile)
        throw Error("Switch back to the owning operator first");
      // Finish an earlier revoke before re-admission, so a stale retry cannot
      // remove a new grant and old queued work cannot be revived by re-granting.
      if (old && !old.enabled) await this.finishRevocation(old, backend);
      const grant: MeshGrant = {
        ...(donation ? { donationProfile: backend.networkProfile } : {}),
        peerId,
        pubkey: peer.pubkey,
        principal: `mesh_${Buffer.from(peer.pubkey, "base64").toString("hex")}`,
        token: randomBytes(32).toString("hex"),
        pools,
        projects,
        enabled: false,
      };
      // Journal local denial before touching the runtime. Interrupted updates
      // are reconciled as revocations before this peer can be re-admitted.
      this.store.saveGrant(grant);
      await backend.admin.request("POST", "/v1/admissions", {
        public_key: Buffer.from(peer.pubkey, "base64").toString("hex"),
        token: grant.token,
        pools,
        projects,
      });
      grant.enabled = true;
      this.store.saveGrant(grant);
      if (!donation) this.store.exclude(peerId, false);
      this.store.activity(peerId, "access_granted");
      return grant;
    });
  }
  async revoke(peerId: string): Promise<void> {
    return this.mutate(async () => {
      const grant = this.store.grant(peerId);
      this.store.exclude(peerId, true);
      if (!grant) return;
      grant.enabled = false;
      this.store.saveGrant(grant);
      const backend = this.backend();
      if (!backend || (grant.donationProfile && grant.donationProfile !== backend.networkProfile))
        throw Error("Access disabled; revocation will retry when the coordinator returns");
      await this.finishRevocation(grant, backend);
    });
  }
  private async finishRevocation(grant: MeshGrant, backend: MeshBackend): Promise<void> {
    await backend.admin.request(
      "POST",
      `/v1/admissions/${Buffer.from(grant.pubkey, "base64").toString("hex")}/revoke`,
      {},
      3000,
    );
    this.store.revoke(grant.peerId);
    this.store.activity(grant.peerId, "access_revoked");
  }
  private reconcileRevocations(): Promise<void> {
    return this.mutate(async () => {
      const backend = this.backend();
      const pending = this.store
        .pendingRevocations()
        .filter((g) => !g.donationProfile || g.donationProfile === backend?.networkProfile);
      if (!backend || pending.length === 0) return;
      // Bound each cycle and rotate failures so one peer cannot starve others.
      const start = this.revocationCursor % pending.length;
      const count = Math.min(4, pending.length);
      this.revocationCursor = start + count;
      for (let i = 0; i < count; i++) {
        try {
          await this.finishRevocation(pending[(start + i) % pending.length]!, backend);
        } catch {
          // Keep the disabled journal entry for the next tick or process restart.
        }
      }
    });
  }
  private mutate<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.mutations.then(fn);
    this.mutations = result.catch(() => {});
    return result;
  }
  handle(peerId: string, method: string, params: unknown): Promise<RpcReply> {
    if (this.stopping) return Promise.resolve({ ok: false, error: "Compute stopping" });
    const task = this.handleRequest(peerId, method, params);
    this.requests.add(task);
    void task.finally(() => this.requests.delete(task)).catch(() => {});
    return task;
  }
  private async handleRequest(peerId: string, method: string, params: unknown): Promise<RpcReply> {
    if (!COMPUTE_METHODS.has(method)) return { ok: false, error: "method not allowed" };
    let grant = this.store.grant(peerId);
    const cancellation = method === "compute/v1/cancel-intent";
    if (!this.enabled && !cancellation && method !== "compute/v1/cancel")
      return { ok: false, error: "Compute disabled" };
    if (
      !cancellation &&
      !grant?.enabled &&
      (grant || (method !== "compute/v1/access" && method !== "compute/v1/submit"))
    )
      return { ok: false, error: "Operator approval required" };
    const now = Date.now();
    for (const [key, r] of this.rates)
      if (now - r.at > 60_000 && r.active === 0) this.rates.delete(key);
    const rate = this.rates.get(peerId) ?? { at: now, count: 0, active: 0 };
    if (this.incoming >= 8 || rate.active >= 2 || rate.count >= 120)
      return { ok: false, error: "Compute request limit reached" };
    this.rates.set(peerId, rate);
    rate.count++;
    rate.active++;
    this.incoming++;
    try {
      if (!params || typeof params !== "object" || Array.isArray(params))
        throw Error("Invalid request");
      const p = params as Record<string, unknown>;
      const backend = this.backend();
      if (!backend) throw Error("Unavailable");
      if (cancellation) {
        // The transport authenticates peerId. Cancellation is confined to its
        // own intent namespace and remains available after access is revoked.
        if (
          typeof p.publicKey !== "string" ||
          peerIdForPublicKey(p.publicKey) !== peerId ||
          typeof p.key !== "string" ||
          !/^mesh-[a-f0-9-]{36}-\d{1,3}$/.test(p.key)
        )
          throw Error("Invalid cancellation identity or intent");
        const result = await backend.admin.request<CancellationReceipt>(
          "POST",
          `/v1/admissions/${Buffer.from(p.publicKey, "base64").toString("hex")}/cancel`,
          { idempotency_key: p.key },
        );
        this.store.activity(peerId, "cancellation_acknowledged");
        return { ok: true, result };
      }
      // A discovery probe never provisions credentials. Only an authenticated,
      // current peer submitting a valid community job can receive a scoped grant.
      if (!grant || grant.donationProfile) {
        const profile = backend.networkProfile;
        if (
          !profile ||
          (grant && grant.donationProfile !== profile) ||
          !this.store.donating(profile) ||
          this.store.excluded(peerId)
        )
          throw Error("Operator approval required");
        if (method === "compute/v1/access" || method === "compute/v1/submit") {
          if (!this.canDonate(profile, peerId)) throw Error("Current peer required");
          if (method === "compute/v1/access")
            return {
              ok: true,
              result: {
                pools: [],
                projects: ["community"],
                donated: true,
                maxEmbeddingItems: 16,
                ...(this.local?.capabilities?.workflow_v1 ? { workflowV1: true } : {}),
              },
            };
        }
      }
      if (method === "compute/v1/access") {
        if (!grant?.enabled) throw Error("Operator approval required");
        const device = grant.pools.length
          ? privateDevice(await backend.admin.status(3000))
          : undefined;
        return {
          ok: true,
          result: { pools: grant.pools, projects: grant.projects, ...(device ? { device } : {}) },
        };
      }
      if (method === "compute/v1/submit") {
        const spec = p.spec as SoapboxJob["spec"] & { idempotency_key?: unknown };
        if (
          !spec ||
          !["private", "collective"].includes(spec.mode?.kind) ||
          typeof spec.idempotency_key !== "string" ||
          !/^mesh-[a-f0-9-]{36}-\d+$/.test(spec.idempotency_key)
        )
          throw Error("Invalid job");
        if (Buffer.byteLength(JSON.stringify(spec)) > 48 * 1024) throw Error("Oversized job");
        const inputs = spec.workload?.texts;
        if (spec.workload?.kind === "workflow") {
          if (
            (grant && !grant.donationProfile) ||
            !this.local?.capabilities?.workflow_v1 ||
            spec.resources?.cpu_threads !== 1 ||
            spec.resources.memory_mib !== 256 ||
            typeof spec.resources.require_gpu !== "boolean" ||
            spec.resources.require_gpu
          )
            throw Error("Invalid CPU workflow");
          decodeTasks(inputs);
        }
        if (
          !Array.isArray(inputs) ||
          inputs.length > 16 ||
          (spec.workload.kind === "embeddings" &&
            inputs.length !== 1 &&
            !(
              (!grant || grant.donationProfile) &&
              spec.mode.kind === "collective" &&
              spec.mode.project_id === "community" &&
              spec.workload.model === DONATED_MODEL.model &&
              spec.workload.model_digest === DONATED_MODEL.digest &&
              spec.resources?.require_gpu === true
            ))
        )
          throw Error("Invalid batch size");
        if (!grant || grant.donationProfile) {
          if (
            spec.mode.kind !== "collective" ||
            spec.mode.project_id !== "community" ||
            spec.target !== undefined ||
            !["sha256", "embeddings", "workflow"].includes(spec.workload.kind) ||
            !inputs.length ||
            !inputs.every((x) => typeof x === "string")
          )
            throw Error("Only community jobs allowed");
          grant ??= await this.issueGrant(peerId, [], ["community"], true);
          if (
            !grant.enabled ||
            !grant.donationProfile ||
            grant.donationProfile !== backend.networkProfile ||
            !this.store.donating(grant.donationProfile)
          )
            throw Error("Donation stopped");
        }
        const job = await backend.client(grant.token).request<SoapboxJob>("POST", "/v1/jobs", spec);
        this.store.remoteJob(job.id, peerId, job.status, inputs.length);
        // Never put workload inputs, runtime tokens or wallet configuration on gossip.
        return { ok: true, result: this.publicJob(job) };
      }
      if (typeof p.id !== "string" || !/^[a-f0-9-]{36}$/.test(p.id)) throw Error("Invalid job id");
      if (!grant?.enabled) throw Error("Operator approval required");
      const job = await backend
        .client(grant.token)
        .request<SoapboxJob>(
          method.endsWith("/cancel") ? "POST" : "GET",
          `/v1/jobs/${p.id}${method.endsWith("/cancel") ? "/cancel" : ""}`,
          method.endsWith("/cancel") ? {} : undefined,
        );
      this.store.remoteJob(job.id, peerId, job.status, job.spec.workload.texts.length);
      return { ok: true, result: this.publicJob(job) };
    } catch {
      return { ok: false, error: "Compute request refused or coordinator unavailable" };
    } finally {
      rate.active--;
      this.incoming--;
    }
  }
  private publicJob(job: SoapboxJob) {
    if (job.status === "succeeded" && job.spec?.target) {
      const receipt = job.receipt as {
        target?: NonNullable<SoapboxJob["spec"]["target"]>;
        worker?: string;
        job_id?: string;
      } | null;
      if (
        receipt?.job_id !== job.id ||
        receipt.worker !== job.spec.target.worker ||
        !sameDevice(job.spec.target, receipt.target) ||
        receipt.target?.expires !== job.spec.target.expires
      ) {
        return { id: job.id, status: "failed", result: null, error: "Executor receipt mismatch" };
      }
    }
    return {
      id: job.id,
      status: job.status,
      result: job.result,
      ...(job.spec?.target ? { target: job.spec.target, worker: job.worker } : {}),
      error: job.error ? "Worker could not complete this job" : null,
    };
  }
  async call<T>(peer: string, method: string, params: unknown): Promise<T> {
    const reply = decodeMesh(
      await this.bridge.circleRequest(peer, encodeMesh({ method, params }), 12_000),
    ) as { ok?: unknown; result?: unknown };
    if (!reply || reply.ok !== true) throw Error("Peer refused request or is unavailable");
    return reply.result as T;
  }
  async cancelRemote(peer: string, key: string): Promise<CancellationReceipt> {
    const identity = this.identity ?? (await this.bridge.getIdentity());
    const receipt = await this.call<CancellationReceipt>(peer, "compute/v1/cancel-intent", {
      publicKey: identity.pubkey,
      key,
    });
    if (
      !receipt ||
      receipt.idempotency_key !== key ||
      !(
        receipt.job_id === null ||
        (typeof receipt.job_id === "string" && /^[a-f0-9-]{36}$/.test(receipt.job_id))
      ) ||
      !["cancelled", "succeeded", "failed"].includes(receipt.status) ||
      (receipt.job_id === null && receipt.status !== "cancelled")
    )
      throw Error("Invalid cancellation acknowledgement");
    return receipt;
  }
  submit(request: BatchRequest): MeshBatch {
    return this.enqueue(request, false);
  }
  submitDonated(
    intent: string,
    inputs: string[],
    peers: string[],
    batched = false,
    workflow?: WorkflowOperation,
  ): MeshBatch {
    if (!this.permitsAutomaticWork(workflow)) throw Error("Automatic community use disabled");
    const numeric = workflow === "allocate" || workflow === "simulate";
    if (numeric && decodeTasks(inputs).some((t) => t.op !== workflow))
      throw Error("Workflow operation mismatch");
    return this.enqueue(
      {
        intent,
        inputs,
        peers,
        mode: "collective",
        scope: "community",
        ...(numeric
          ? { kind: "workflow" as const }
          : { kind: "embeddings" as const, ...DONATED_MODEL }),
      },
      true,
      batched,
      workflow,
    );
  }
  private enqueue(
    request: BatchRequest,
    automatic: boolean,
    batched = false,
    workflow?: WorkflowOperation,
  ): MeshBatch {
    if (!this.enabled) throw Error("Compute is disabled");
    validateBatch(request, automatic && !!workflow);
    const old = this.store.batch(request.intent);
    if (old) {
      if (Boolean(old.agentDonation) !== automatic || old.workflow !== workflow)
        throw Error("Submission origin mismatch");
      if (old.cleared) throw Error("Batch payload cleared. Create a new submission.");
      if (
        JSON.stringify([
          old.mode,
          old.scope,
          old.kind,
          old.model,
          old.digest,
          old.inputs,
          old.peers,
          old.placement,
        ]) !==
        JSON.stringify([
          request.mode,
          request.scope,
          request.kind,
          request.model,
          request.digest,
          request.inputs,
          request.peers,
          request.placement,
        ])
      )
        throw Error("Submission identifier already used for different inputs");
      return old;
    }
    if (request.placement) {
      // Recompute against this gateway's authenticated access responses. Never
      // substitute a different winner after the user has reviewed the destination.
      const x = request.placement;
      const candidates = x.candidates.map((id) => {
        const preview = this.previews.get(id);
        if (!preview || preview.until <= Date.now()) throw Error("Check device access again");
        return preview.candidate;
      });
      const snapshot = this.status();
      const route = chooseDevice(candidates, snapshot.peers, snapshot.batches, request, Date.now());
      if (
        !route ||
        route.peerId !== request.peers[0] ||
        x.name !== route.device.name ||
        !sameDevice(x.target, route.device)
      )
        throw Error("Review the current device before sending");
      const remaining = request.placement.target.expires - Math.floor(Date.now() / 1000);
      if (remaining <= 0 || remaining > 1200)
        throw Error("Device selection expired. Check access again.");
    }
    if (this.store.active().length >= 16) throw Error("Wait for running batches to finish");
    const peers = this.store.peers();
    if (
      request.peers.some((id) => !peers.some((p) => p.peerId === id && supportsBatch(p, request)))
    )
      throw Error("Select online peers with matching capacity and model");
    const batch: MeshBatch = {
      ...request,
      ...(automatic ? { agentDonation: true as const } : {}),
      ...(workflow ? { workflow } : {}),
      policyVersion: 1,
      id: randomUUID(),
      createdAt: Date.now(),
      status: "running",
      result: null,
      shards: [],
    };
    // One isolated launch per donor where possible. Older operators accept
    // a single embedding input. Manual batch fan-out stays unchanged.
    const size =
      automatic && batched
        ? Math.min(16, Math.ceil(request.inputs.length / request.peers.length))
        : request.kind === "embeddings"
          ? 1
          : 16;
    for (let offset = 0; offset < request.inputs.length; offset += size) {
      const index = batch.shards.length;
      batch.shards.push({
        index,
        offset,
        count: Math.min(size, request.inputs.length - offset),
        peerId: request.peers[index % request.peers.length]!,
        status: "pending",
        attempts: 0,
      });
    }
    this.store.saveBatch(batch);
    this.store.activity("", "batch_submitted", request.inputs.length);
    return batch;
  }
  automaticBatchAllowed(batch: MeshBatch): boolean {
    return (
      this.permitsAutomaticWork(batch.workflow) &&
      Date.now() < automaticDeadline(batch) &&
      batch.mode === "collective" &&
      batch.scope === "community" &&
      !batch.placement &&
      (batch.workflow === "allocate" || batch.workflow === "simulate"
        ? batch.kind === "workflow" && batch.model === undefined && batch.digest === undefined
        : batch.kind === "embeddings" &&
          batch.model === DONATED_MODEL.model &&
          batch.digest === DONATED_MODEL.digest)
    );
  }
  cancel(id: string): void {
    const batch = this.store.batch(id);
    if (!batch) throw Error("Unknown batch");
    if (batch.status === "running") {
      batch.status = "cancelling";
      for (const shard of batch.shards) {
        if (!shard.jobId && shard.attempts === 0) {
          shard.status = "cancelled";
          shard.error = undefined;
        }
      }
      if (batch.shards.every((s) => ["succeeded", "failed", "cancelled"].includes(s.status))) {
        batch.status = "cancelled";
        this.store.activity("", "batch_cancelled", batch.inputs.length);
      }
      this.store.saveBatch(batch);
    }
  }
}
