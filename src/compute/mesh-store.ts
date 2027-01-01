import { chmodSync, mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ComputeDescriptor } from "./mesh-protocol.js";
import type { DevicePlacement, WorkflowOperation } from "./mesh-types.js";

export type MeshGrant = {
  donationProfile?: string;
  peerId: string;
  pubkey: string;
  principal: string;
  token: string;
  pools: string[];
  projects: string[];
  enabled: boolean;
};
export type MeshBatch = {
  /** Newly reviewed pool batches recheck the signed offer before every send. */
  policyVersion?: 1;
  /** Set only by the internal owner workflow. These batches require live donation consent on every send. */
  agentDonation?: true;
  workflow?: WorkflowOperation;
  placement?: DevicePlacement;
  id: string;
  intent: string;
  createdAt: number;
  /** Set once, when the batch first reaches a terminal status. */
  finishedAt?: number;
  status: "running" | "succeeded" | "failed" | "cancelling" | "cancelled";
  mode: "private" | "collective";
  scope: string;
  kind: "sha256" | "embeddings" | "workflow";
  model?: string;
  digest?: string;
  inputs: string[];
  cleared?: { at: number; items: number };
  result: unknown;
  peers: string[];
  shards: Array<{
    index: number;
    offset: number;
    count: number;
    peerId: string;
    jobId?: string;
    status: string;
    attempts: number;
    error?: string;
    result?: unknown;
    failures?: number;
    lastTriedAt?: number;
    cancelledRemoteStatus?: "cancelled" | "succeeded" | "failed";
  }>;
};
const TERMINAL_BATCH_STATUSES: ReadonlySet<string> = new Set(["succeeded", "failed", "cancelled"]);
export class ComputeMeshStore {
  readonly db: DatabaseSync;
  constructor(file: string) {
    if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(file);
    if (file !== ":memory:") chmodSync(file, 0o600);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS mesh_peers(peer TEXT PRIMARY KEY,issued INTEGER NOT NULL,expires INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS mesh_donation(profile TEXT PRIMARY KEY,enabled INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS mesh_exclusions(peer TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS mesh_grants(peer TEXT PRIMARY KEY,data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS mesh_batches(id TEXT PRIMARY KEY,intent TEXT UNIQUE NOT NULL,data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS mesh_activity(id INTEGER PRIMARY KEY,at INTEGER NOT NULL,peer TEXT,kind TEXT NOT NULL,items INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS mesh_outcomes(job TEXT PRIMARY KEY,peer TEXT NOT NULL,ok INTEGER NOT NULL,at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS mesh_remote_jobs(job TEXT PRIMARY KEY,peer TEXT NOT NULL,status TEXT NOT NULL,items INTEGER NOT NULL);
    `);
  }
  peer(d: ComputeDescriptor): void {
    this.db.prepare("DELETE FROM mesh_peers WHERE expires<=?").run(Date.now());
    const count = this.db.prepare("SELECT count(*) n FROM mesh_peers").get() as { n: number };
    if (count.n >= 512 && !this.db.prepare("SELECT 1 FROM mesh_peers WHERE peer=?").get(d.peerId))
      return;
    this.db
      .prepare(
        `INSERT INTO mesh_peers VALUES(?,?,?,?) ON CONFLICT(peer) DO UPDATE SET issued=excluded.issued,expires=excluded.expires,data=excluded.data WHERE excluded.issued>mesh_peers.issued`,
      )
      .run(d.peerId, d.issuedAt, d.expiresAt, JSON.stringify(d));
  }
  peers(now = Date.now()): ComputeDescriptor[] {
    this.db.prepare("DELETE FROM mesh_peers WHERE expires<=?").run(now);
    return this.db
      .prepare("SELECT data FROM mesh_peers ORDER BY peer")
      .all()
      .map((r) => JSON.parse(String(r.data)) as ComputeDescriptor);
  }
  donating(profile: string): boolean {
    return (
      this.db.prepare("SELECT enabled FROM mesh_donation WHERE profile=?").get(profile)?.enabled ===
      1
    );
  }
  setDonation(profile: string, enabled: boolean): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare("INSERT OR REPLACE INTO mesh_donation VALUES(?,?)")
        .run(profile, Number(enabled));
      // Close access and journal outstanding coordinator revocations in one commit.
      if (!enabled)
        this.db
          .prepare(
            "UPDATE mesh_grants SET data=json_set(data,'$.enabled',json('false')) WHERE json_extract(data,'$.donationProfile')=?",
          )
          .run(profile);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  excluded(peer: string): boolean {
    return Boolean(this.db.prepare("SELECT 1 FROM mesh_exclusions WHERE peer=?").get(peer));
  }
  exclude(peer: string, blocked: boolean): void {
    this.db
      .prepare(
        blocked
          ? "INSERT OR IGNORE INTO mesh_exclusions VALUES(?)"
          : "DELETE FROM mesh_exclusions WHERE peer=?",
      )
      .run(peer);
  }
  grant(peer: string): MeshGrant | undefined {
    const row = this.db.prepare("SELECT data FROM mesh_grants WHERE peer=?").get(peer);
    return row ? (JSON.parse(String(row.data)) as MeshGrant) : undefined;
  }
  saveGrant(grant: MeshGrant): void {
    this.db
      .prepare(
        "INSERT INTO mesh_grants VALUES(?,?) ON CONFLICT(peer) DO UPDATE SET data=excluded.data",
      )
      .run(grant.peerId, JSON.stringify(grant));
  }
  revoke(peer: string): void {
    this.db.prepare("DELETE FROM mesh_grants WHERE peer=?").run(peer);
  }
  grants(): string[] {
    return this.db
      .prepare("SELECT peer FROM mesh_grants WHERE json_extract(data,'$.enabled')=1")
      .all()
      .map((r) => String(r.peer));
  }
  pendingRevocations(): MeshGrant[] {
    // Disabled grants journal a revoke or an interrupted grant update. Both
    // must be removed from the runtime before they can be enabled again.
    return this.db
      .prepare("SELECT data FROM mesh_grants WHERE json_extract(data,'$.enabled')=0 ORDER BY peer")
      .all()
      .map((row) => JSON.parse(String(row.data)) as MeshGrant);
  }
  permissions(): Array<{ peerId: string; enabled: boolean; pools: string[]; projects: string[] }> {
    return this.db
      .prepare("SELECT data FROM mesh_grants")
      .all()
      .map((row) => {
        const g = JSON.parse(String(row.data)) as MeshGrant;
        return { peerId: g.peerId, enabled: g.enabled, pools: g.pools, projects: g.projects };
      });
  }
  saveBatch(batch: MeshBatch): void {
    // Stamp the end time here so every terminal transition gets one, exactly once.
    if (batch.finishedAt === undefined && TERMINAL_BATCH_STATUSES.has(batch.status))
      batch.finishedAt = Date.now();
    this.db
      .prepare(
        "INSERT INTO mesh_batches VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
      )
      .run(batch.id, batch.intent, JSON.stringify(batch));
  }
  batches(): MeshBatch[] {
    return this.db
      .prepare("SELECT data FROM mesh_batches ORDER BY rowid DESC LIMIT 100")
      .all()
      .map((r) => JSON.parse(String(r.data)) as MeshBatch);
  }
  /** Keep the intent occupied and receipt inspectable. Never remove recovery data mid-flight. */
  clearPayload(id: string): void {
    const batch = this.batch(id);
    if (!batch || batch.id !== id || !TERMINAL_BATCH_STATUSES.has(batch.status))
      throw Error("Only finished batches can be cleared");
    if (batch.cleared) return;
    batch.cleared = { at: Date.now(), items: batch.inputs.length };
    batch.inputs = [];
    batch.result = null;
    for (const shard of batch.shards) delete shard.result;
    this.saveBatch(batch);
  }
  active(): MeshBatch[] {
    return this.db
      .prepare(
        "SELECT data FROM mesh_batches WHERE json_extract(data,'$.status') IN ('running','cancelling')",
      )
      .all()
      .map((r) => JSON.parse(String(r.data)) as MeshBatch);
  }
  batch(id: string): MeshBatch | undefined {
    const r = this.db.prepare("SELECT data FROM mesh_batches WHERE id=? OR intent=?").get(id, id);
    return r ? (JSON.parse(String(r.data)) as MeshBatch) : undefined;
  }
  activity(peer: string, kind: string, items = 0): void {
    this.db
      .prepare("INSERT INTO mesh_activity(at,peer,kind,items) VALUES(?,?,?,?)")
      .run(Date.now(), peer, kind, items);
    this.db.exec("DELETE FROM mesh_activity WHERE id < (SELECT MAX(id)-1000 FROM mesh_activity)");
  }
  recent(): Array<{ at: number; peer: string; kind: string; items: number }> {
    return this.db
      .prepare("SELECT at,peer,kind,items FROM mesh_activity ORDER BY id DESC LIMIT 30")
      .all() as Array<{ at: number; peer: string; kind: string; items: number }>;
  }
  remoteJob(job: string, peer: string, status: string, items: number): void {
    const old = this.db.prepare("SELECT status FROM mesh_remote_jobs WHERE job=?").get(job);
    if (old?.status === status) return;
    this.db
      .prepare(
        "INSERT INTO mesh_remote_jobs VALUES(?,?,?,?) ON CONFLICT(job) DO UPDATE SET status=excluded.status",
      )
      .run(job, peer, status, items);
    this.activity(peer, `incoming_${status}`, items);
    this.db.exec(
      "DELETE FROM mesh_remote_jobs WHERE rowid < (SELECT MAX(rowid)-1000 FROM mesh_remote_jobs) AND status IN ('succeeded','failed','cancelled')",
    );
  }
  outcome(job: string, peer: string, ok: boolean): boolean {
    return (
      this.db
        .prepare("INSERT OR IGNORE INTO mesh_outcomes VALUES(?,?,?,?)")
        .run(job, peer, ok ? 1 : 0, Date.now()).changes > 0
    );
  }
  reliability(peer: string): number {
    const r = this.db
      .prepare("SELECT count(*) n,COALESCE(sum(ok),0) ok FROM mesh_outcomes WHERE peer=?")
      .get(peer) as { n: number; ok: number };
    return (r.ok + 1) / (r.n + 2);
  }
  close(): void {
    this.db.close();
  }
}
