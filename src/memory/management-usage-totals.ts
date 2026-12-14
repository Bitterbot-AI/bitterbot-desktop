/**
 * Management-side store for the anonymous network usage report.
 *
 * Receives `usage_totals` telemetry (sealed by usage-network-report.ts), opens it with the
 * usage-collector private key, and adds the numbers to whole-network totals per day, provider
 * and model. Nothing that identifies the sending node is written to disk: the sender's peer id
 * is used only for an in-memory rate limit, and replays are dropped by the report's random id.
 */

import type { DatabaseSync } from "node:sqlite";
import {
  parseUsageReportPayload,
  USAGE_REPORT_SIGNAL_TYPE,
  type UsageReportEnvelopeData,
  type UsageReportPayload,
} from "../infra/usage-network-report.js";
import { openUsageReport, type UsageCollectorKeyPair } from "../infra/usage-report-crypto.js";
import { createSubsystemLogger } from "../logging/subsystem.js";

const log = createSubsystemLogger("memory/management-usage");

const DAY_MS = 24 * 60 * 60 * 1000;
/** One accepted report per peer per hour; honest nodes send one every six hours. */
export const MIN_REPORT_GAP_MS = 60 * 60 * 1000;
const MAX_ROW_AGE_DAYS = 14;
const REPORT_ID_RETENTION_MS = 30 * DAY_MS;
const MAX_BOXES = 8;
const MAX_TRACKED_PEERS = 50_000;

export type NetworkUsageModelTotal = {
  provider: string;
  model: string;
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
  /** input + output + cacheRead + cacheWrite (reasoning is a subset of output). */
  total: number;
};

export type NetworkUsageSummary = {
  days: number;
  sinceDay: string;
  models: NetworkUsageModelTotal[];
  daily: Array<{ day: string; calls: number; total: number }>;
  /** Reports accepted in the window. A coverage signal, not a node count. */
  reportsReceived: number;
  collectorPublicKey: string;
};

export type UsageIngestResult =
  | "accepted"
  | "not-usage"
  | "undecryptable"
  | "invalid"
  | "replay"
  | "rate-limited";

function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export class ManagementUsageTotals {
  private readonly lastAcceptedByPeer = new Map<string, number>();

  constructor(
    private readonly db: DatabaseSync,
    private readonly keys: UsageCollectorKeyPair,
    private readonly now: () => number = Date.now,
  ) {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS management_usage_totals (
        day         TEXT NOT NULL,
        provider    TEXT NOT NULL,
        model       TEXT NOT NULL,
        calls       INTEGER NOT NULL DEFAULT 0,
        input       INTEGER NOT NULL DEFAULT 0,
        output      INTEGER NOT NULL DEFAULT 0,
        cache_read  INTEGER NOT NULL DEFAULT 0,
        cache_write INTEGER NOT NULL DEFAULT 0,
        reasoning   INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day, provider, model)
      )
    `);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS management_usage_reports (
        report_id   TEXT PRIMARY KEY,
        received_at INTEGER NOT NULL
      )
    `);
  }

  get publicKeyB64(): string {
    return this.keys.publicKeyB64;
  }

  /** Handle one telemetry event from the mesh. The peer id is never stored. */
  handleTelemetry(event: {
    signal_type: string;
    data: unknown;
    author_peer_id: string;
  }): UsageIngestResult {
    if (event.signal_type !== USAGE_REPORT_SIGNAL_TYPE) {
      return "not-usage";
    }
    const now = this.now();
    const last = this.lastAcceptedByPeer.get(event.author_peer_id);
    if (last !== undefined && now - last < MIN_REPORT_GAP_MS) {
      return "rate-limited";
    }
    const data = event.data as Partial<UsageReportEnvelopeData> | null;
    if (!data || data.v !== 1 || !Array.isArray(data.boxes) || data.boxes.length > MAX_BOXES) {
      return "invalid";
    }
    let text: string | null = null;
    for (const box of data.boxes) {
      text = openUsageReport(this.keys, box);
      if (text !== null) {
        break;
      }
    }
    if (text === null) {
      // Sealed to other collectors only; not ours to read.
      return "undecryptable";
    }
    const payload = parseUsageReportPayload(text);
    if (!payload) {
      log.debug("dropping malformed usage report");
      return "invalid";
    }
    const result = this.ingest(payload);
    if (result === "accepted") {
      this.rememberPeer(event.author_peer_id, now);
    }
    return result;
  }

  private rememberPeer(peerId: string, now: number): void {
    if (this.lastAcceptedByPeer.size >= MAX_TRACKED_PEERS) {
      for (const [peer, ts] of this.lastAcceptedByPeer) {
        if (now - ts >= MIN_REPORT_GAP_MS) {
          this.lastAcceptedByPeer.delete(peer);
        }
      }
      if (this.lastAcceptedByPeer.size >= MAX_TRACKED_PEERS) {
        this.lastAcceptedByPeer.clear();
      }
    }
    this.lastAcceptedByPeer.set(peerId, now);
  }

  /** Add a validated payload to the totals. Also the entry point for this node's own usage. */
  ingest(payload: UsageReportPayload): "accepted" | "replay" {
    const now = this.now();
    const oldest = utcDay(now - MAX_ROW_AGE_DAYS * DAY_MS);
    const newest = utcDay(now + DAY_MS);
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const inserted = this.db
        .prepare(
          `INSERT OR IGNORE INTO management_usage_reports (report_id, received_at) VALUES (?, ?)`,
        )
        .run(payload.reportId, now);
      if (Number(inserted.changes ?? 0) === 0) {
        this.db.exec("ROLLBACK");
        return "replay";
      }
      const upsert = this.db.prepare(
        `INSERT INTO management_usage_totals
           (day, provider, model, calls, input, output, cache_read, cache_write, reasoning)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(day, provider, model) DO UPDATE SET
           calls = calls + excluded.calls,
           input = input + excluded.input,
           output = output + excluded.output,
           cache_read = cache_read + excluded.cache_read,
           cache_write = cache_write + excluded.cache_write,
           reasoning = reasoning + excluded.reasoning`,
      );
      for (const row of payload.rows) {
        if (row.day < oldest || row.day > newest) {
          continue;
        }
        upsert.run(
          row.day,
          row.provider,
          row.model,
          row.calls,
          row.input,
          row.output,
          row.cacheRead,
          row.cacheWrite,
          row.reasoning,
        );
      }
      this.db
        .prepare(`DELETE FROM management_usage_reports WHERE received_at < ?`)
        .run(now - REPORT_ID_RETENTION_MS);
      this.db.exec("COMMIT");
      return "accepted";
    } catch (err) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // already rolled back
      }
      throw err;
    }
  }

  summary(days: number): NetworkUsageSummary {
    const window = Math.max(1, Math.min(Math.floor(days) || 30, 365));
    const now = this.now();
    const sinceDay = utcDay(now - (window - 1) * DAY_MS);
    const models = (
      this.db
        .prepare(
          `SELECT provider, model,
                  SUM(calls) AS calls, SUM(input) AS input, SUM(output) AS output,
                  SUM(cache_read) AS cacheRead, SUM(cache_write) AS cacheWrite,
                  SUM(reasoning) AS reasoning
             FROM management_usage_totals
            WHERE day >= ?
            GROUP BY provider, model`,
        )
        .all(sinceDay) as unknown as Array<Omit<NetworkUsageModelTotal, "total">>
    )
      .map((m) => ({ ...m, total: m.input + m.output + m.cacheRead + m.cacheWrite }))
      .toSorted((a, b) => b.total - a.total);
    const daily = this.db
      .prepare(
        `SELECT day, SUM(calls) AS calls,
                SUM(input + output + cache_read + cache_write) AS total
           FROM management_usage_totals
          WHERE day >= ?
          GROUP BY day
          ORDER BY day`,
      )
      .all(sinceDay) as unknown as Array<{ day: string; calls: number; total: number }>;
    const reports = this.db
      .prepare(`SELECT COUNT(*) AS c FROM management_usage_reports WHERE received_at >= ?`)
      .get(now - Math.min(window * DAY_MS, REPORT_ID_RETENTION_MS)) as { c: number };
    return {
      days: window,
      sinceDay,
      models,
      daily,
      reportsReceived: Number(reports?.c ?? 0),
      collectorPublicKey: this.keys.publicKeyB64,
    };
  }
}
