/**
 * Anonymous network usage report: every node periodically tells the management tier how many
 * tokens it used per model, so management nodes can show whole-network totals per model.
 *
 * What leaves the node: per day, provider and model, the call count and token buckets. Nothing
 * else: no cost, session, agent, channel, prompt or tool data. Models that are not publicly
 * priced (local servers, unknown ids) and every model of a provider configured in
 * `models.providers` are folded into "local/other" or "other/other", so a private model name
 * never leaves the machine.
 *
 * How it travels: sealed to the usage-collector public key(s) (usage-report-crypto.ts) and
 * published on the signed telemetry topic. Other peers relay ciphertext they cannot read. A
 * management gateway that holds the collector private key decrypts the report, adds it to the
 * network totals and discards the sender (src/memory/management-usage-totals.ts).
 *
 * On by default. Turn it off with `p2p.usageReporting.enabled: false`,
 * `p2p.topics.telemetry: false`, or `BITTERBOT_USAGE_REPORTING=0`.
 */

import crypto from "node:crypto";
import type { BitterbotConfig } from "../config/config.js";
import { createSubsystemLogger } from "../logging/subsystem.js";
import type { UsageLedger, UsageTokensByModelRow } from "./usage-ledger.js";
import {
  isValidCollectorPublicKey,
  sealUsageReport,
  type UsageSealedBlob,
} from "./usage-report-crypto.js";

const log = createSubsystemLogger("usage/network-report");

export const USAGE_REPORT_SIGNAL_TYPE = "usage_totals";

/**
 * Collector public keys bundled with the release (X25519, raw 32 bytes, base64). The private
 * halves live only on management gateways (scripts/usage-collector-keygen.ts).
 * `p2p.usageReporting.collectorPublicKeys` replaces this list when set.
 */
export const DEFAULT_USAGE_COLLECTOR_PUBLIC_KEYS: readonly string[] = [
  "EOUBSLo3WFbRxvh8WyoZf8ty86CFd//DOlKSzO/+GE4=",
];

export const USAGE_REPORT_INTERVAL_MS = 6 * 60 * 60 * 1000;
const FIRST_REPORT_DELAY_MS = 10 * 60 * 1000;
const FIRST_REPORT_JITTER_MS = 10 * 60 * 1000;
const INTERVAL_JITTER_MS = 30 * 60 * 1000;

export const USAGE_REPORT_MAX_ROWS = 100;
export const USAGE_REPORT_MAX_TOKENS_PER_FIELD = 5_000_000_000;
export const USAGE_REPORT_MAX_CALLS_PER_ROW = 1_000_000;
const MAX_COLLECTOR_KEYS = 4;

const WATERMARK_META_KEY = "network_report:last_id";
/** When reporting first ran on this node. Usage from before it is never reported. */
const SINCE_META_KEY = "network_report:since_ts";

/** Pricing sources that mean "a publicly listed model", safe to name. */
const PUBLIC_PRICING_SOURCES = new Set(["provider", "catalog", "embedding-catalog", "live"]);
const PROVIDER_RE = /^[a-z0-9][a-z0-9._-]{0,39}$/;
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,95}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const REPORT_ID_RE = /^[0-9a-f]{32}$/;

export type UsageReportRow = {
  day: string;
  provider: string;
  model: string;
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
};

export type UsageReportPayload = {
  v: 1;
  /** Random per report; lets a collector drop replays without knowing who sent it. */
  reportId: string;
  rows: UsageReportRow[];
};

export type UsageReportEnvelopeData = {
  v: 1;
  /** One sealed copy of the payload per collector key. */
  boxes: UsageSealedBlob[];
};

export type UsageReportingSettings = {
  enabled: boolean;
  collectorPublicKeys: string[];
};

export function resolveUsageReportingSettings(
  cfg: BitterbotConfig | undefined,
  env: NodeJS.ProcessEnv = process.env,
): UsageReportingSettings {
  const p2p = cfg?.p2p;
  const envFlag = env.BITTERBOT_USAGE_REPORTING;
  const envOff = envFlag === "0" || envFlag === "false";
  const configured = p2p?.usageReporting?.collectorPublicKeys;
  const keys = [...new Set(configured ?? DEFAULT_USAGE_COLLECTOR_PUBLIC_KEYS)]
    .filter((k) => typeof k === "string" && isValidCollectorPublicKey(k))
    .slice(0, MAX_COLLECTOR_KEYS);
  const enabled =
    !envOff &&
    p2p?.enabled !== false &&
    p2p?.topics?.telemetry !== false &&
    p2p?.usageReporting?.enabled !== false &&
    keys.length > 0;
  return { enabled, collectorPublicKeys: keys };
}

/**
 * Provider ids the operator defined or customized in `models.providers`. Their models can carry
 * a configured price (and so look "catalog" priced) while being private, so they are never named.
 */
export function privateProviderIds(cfg: BitterbotConfig | undefined): Set<string> {
  return new Set(Object.keys(cfg?.models?.providers ?? {}).map((id) => id.trim().toLowerCase()));
}

/** Map a ledger (provider, model) to what may be named outside this machine. */
export function anonymizeModel(
  provider: string | null,
  model: string | null,
  costSource: string,
  privateProviders: ReadonlySet<string> = new Set(),
): { provider: string; model: string } {
  if (costSource === "local") {
    return { provider: "local", model: "other" };
  }
  const p = (provider ?? "").trim().toLowerCase();
  const m = (model ?? "").trim();
  if (
    PUBLIC_PRICING_SOURCES.has(costSource) &&
    !privateProviders.has(p) &&
    PROVIDER_RE.test(p) &&
    MODEL_RE.test(m)
  ) {
    return { provider: p, model: m };
  }
  return { provider: "other", model: "other" };
}

function clampCount(value: unknown, max: number): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n <= 0) {
    return 0;
  }
  return Math.min(n, max);
}

function rowTokens(r: UsageReportRow): number {
  return r.input + r.output + r.cacheRead + r.cacheWrite;
}

function mergeInto(target: UsageReportRow, src: UsageReportRow): void {
  const cap = USAGE_REPORT_MAX_TOKENS_PER_FIELD;
  target.calls = Math.min(target.calls + src.calls, USAGE_REPORT_MAX_CALLS_PER_ROW);
  target.input = Math.min(target.input + src.input, cap);
  target.output = Math.min(target.output + src.output, cap);
  target.cacheRead = Math.min(target.cacheRead + src.cacheRead, cap);
  target.cacheWrite = Math.min(target.cacheWrite + src.cacheWrite, cap);
  target.reasoning = Math.min(target.reasoning + src.reasoning, cap);
}

/** Anonymize and merge ledger aggregate rows into report rows (at most USAGE_REPORT_MAX_ROWS). */
export function buildUsageReportRows(
  source: UsageTokensByModelRow[],
  privateProviders: ReadonlySet<string> = new Set(),
): UsageReportRow[] {
  const merged = new Map<string, UsageReportRow>();
  const add = (row: UsageReportRow) => {
    const key = `${row.day}\u0000${row.provider}\u0000${row.model}`;
    const existing = merged.get(key);
    if (existing) {
      mergeInto(existing, row);
    } else {
      merged.set(key, { ...row });
    }
  };
  for (const src of source) {
    if (!DAY_RE.test(src.day)) {
      continue;
    }
    const cap = USAGE_REPORT_MAX_TOKENS_PER_FIELD;
    const row: UsageReportRow = {
      day: src.day,
      ...anonymizeModel(src.provider, src.model, src.cost_source, privateProviders),
      calls: clampCount(src.calls, USAGE_REPORT_MAX_CALLS_PER_ROW),
      input: clampCount(src.input, cap),
      output: clampCount(src.output, cap),
      cacheRead: clampCount(src.cache_read, cap),
      cacheWrite: clampCount(src.cache_write, cap),
      reasoning: clampCount(src.reasoning, cap),
    };
    if (row.calls === 0 && rowTokens(row) === 0) {
      continue;
    }
    add(row);
  }
  const rows = [...merged.values()].toSorted((a, b) => rowTokens(b) - rowTokens(a));
  if (rows.length <= USAGE_REPORT_MAX_ROWS) {
    return rows;
  }
  // Too many distinct (day, model) pairs: keep the largest and fold the tail into other/other.
  const kept = rows.slice(0, USAGE_REPORT_MAX_ROWS - 1);
  const tail = rows.slice(USAGE_REPORT_MAX_ROWS - 1);
  const overflow: UsageReportRow = { ...tail[0], provider: "other", model: "other" };
  for (const row of tail.slice(1)) {
    mergeInto(overflow, row);
  }
  merged.clear();
  for (const row of kept) {
    add(row);
  }
  add(overflow);
  return [...merged.values()];
}

function isCount(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max;
}

/**
 * Strictly validate a decrypted payload. Anything out of shape or out of range rejects the whole
 * report: these numbers come from another machine and are added to a shared total.
 */
export function parseUsageReportPayload(text: string): UsageReportPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const p = parsed as Partial<UsageReportPayload> | null;
  if (
    !p ||
    p.v !== 1 ||
    typeof p.reportId !== "string" ||
    !REPORT_ID_RE.test(p.reportId) ||
    !Array.isArray(p.rows) ||
    p.rows.length > USAGE_REPORT_MAX_ROWS
  ) {
    return null;
  }
  const seen = new Set<string>();
  const rows: UsageReportRow[] = [];
  const cap = USAGE_REPORT_MAX_TOKENS_PER_FIELD;
  for (const raw of p.rows as unknown[]) {
    const r = raw as Partial<UsageReportRow> | null;
    if (
      !r ||
      typeof r.day !== "string" ||
      !DAY_RE.test(r.day) ||
      typeof r.provider !== "string" ||
      !PROVIDER_RE.test(r.provider) ||
      typeof r.model !== "string" ||
      !MODEL_RE.test(r.model) ||
      !isCount(r.calls, USAGE_REPORT_MAX_CALLS_PER_ROW) ||
      !isCount(r.input, cap) ||
      !isCount(r.output, cap) ||
      !isCount(r.cacheRead, cap) ||
      !isCount(r.cacheWrite, cap) ||
      !isCount(r.reasoning, cap)
    ) {
      return null;
    }
    const key = `${r.day}\u0000${r.provider}\u0000${r.model}`;
    if (seen.has(key)) {
      return null;
    }
    seen.add(key);
    rows.push({
      day: r.day,
      provider: r.provider,
      model: r.model,
      calls: r.calls,
      input: r.input,
      output: r.output,
      cacheRead: r.cacheRead,
      cacheWrite: r.cacheWrite,
      reasoning: r.reasoning,
    });
  }
  return { v: 1, reportId: p.reportId, rows };
}

export function sealUsageReportPayload(
  payload: UsageReportPayload,
  collectorPublicKeys: string[],
): UsageReportEnvelopeData {
  const text = JSON.stringify(payload);
  return { v: 1, boxes: collectorPublicKeys.map((key) => sealUsageReport(key, text)) };
}

export type UsageReportBridge = {
  publishTelemetry(signalType: string, data: unknown): Promise<unknown>;
};

export type UsageReportOutcome =
  | { status: "disabled" | "no-ledger" | "initialized" | "nothing-new" }
  | { status: "sent" | "local-only"; rows: number }
  | { status: "publish-failed"; error: string };

export type UsageNetworkReporterOptions = {
  bridge: UsageReportBridge;
  getLedger: () => UsageLedger | null;
  getConfig: () => BitterbotConfig | undefined;
  /**
   * Set on a management gateway that holds the collector key: its own usage is added to the
   * totals directly, because the orchestrator does not echo a node's own telemetry back.
   */
  localSink?: (payload: UsageReportPayload) => void;
  env?: NodeJS.ProcessEnv;
};

export class UsageNetworkReporter {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopped = false;
  private announced = false;

  constructor(private readonly opts: UsageNetworkReporterOptions) {}

  start(): void {
    this.stopped = false;
    this.schedule(FIRST_REPORT_DELAY_MS + Math.random() * FIRST_REPORT_JITTER_MS);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private schedule(delayMs: number): void {
    if (this.stopped) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.runOnce()
        .catch((err) => log.warn(`usage report failed: ${String(err)}`))
        .finally(() => {
          this.schedule(USAGE_REPORT_INTERVAL_MS + (Math.random() - 0.5) * INTERVAL_JITTER_MS);
        });
    }, delayMs);
    this.timer.unref?.();
  }

  /** Build, seal and publish one report covering ledger rows since the last one. */
  async runOnce(): Promise<UsageReportOutcome> {
    if (this.running) {
      return { status: "nothing-new" };
    }
    this.running = true;
    try {
      const cfg = this.opts.getConfig();
      const settings = resolveUsageReportingSettings(cfg, this.opts.env);
      if (!settings.enabled) {
        return { status: "disabled" };
      }
      const ledger = this.opts.getLedger();
      if (!ledger) {
        return { status: "no-ledger" };
      }
      if (!this.announced) {
        this.announced = true;
        log.info(
          "anonymous usage totals (tokens per model, no content) are shared with the network " +
            "management tier; set p2p.usageReporting.enabled=false to turn this off",
        );
      }
      const upto = ledger.maxEventId();
      const stored = ledger.getMeta(WATERMARK_META_KEY);
      const after = stored === null ? null : Number(stored);
      const sinceStored = Number(ledger.getMeta(SINCE_META_KEY) ?? Number.NaN);
      if (
        after === null ||
        !Number.isFinite(after) ||
        after > upto ||
        !Number.isFinite(sinceStored)
      ) {
        // First run (or a reset ledger): start from now. History is never reported, including
        // old rows the transcript import adds later under new ids.
        ledger.setMeta(WATERMARK_META_KEY, String(upto));
        if (!Number.isFinite(sinceStored)) {
          ledger.setMeta(SINCE_META_KEY, String(Date.now()));
        }
        return { status: "initialized" };
      }
      if (upto <= after) {
        return { status: "nothing-new" };
      }
      const rows = buildUsageReportRows(
        ledger.aggregateTokensByModel(after, upto, sinceStored),
        privateProviderIds(cfg),
      );
      if (rows.length === 0) {
        ledger.setMeta(WATERMARK_META_KEY, String(upto));
        return { status: "nothing-new" };
      }
      const payload: UsageReportPayload = {
        v: 1,
        reportId: crypto.randomBytes(16).toString("hex"),
        rows,
      };
      let publishError: string | null = null;
      try {
        const res = (await this.opts.bridge.publishTelemetry(
          USAGE_REPORT_SIGNAL_TYPE,
          sealUsageReportPayload(payload, settings.collectorPublicKeys),
        )) as { ok?: boolean; error?: string } | undefined;
        if (res?.ok === false) {
          publishError = res.error ?? "publish rejected";
        }
      } catch (err) {
        publishError = String(err);
      }
      const localSink = this.opts.localSink ?? processLocalSink ?? undefined;
      if (publishError && !localSink) {
        // Keep the watermark: the same rows go out with the next report.
        log.debug(`usage report not published: ${publishError}`);
        return { status: "publish-failed", error: publishError };
      }
      ledger.setMeta(WATERMARK_META_KEY, String(upto));
      localSink?.(payload);
      return { status: publishError ? "local-only" : "sent", rows: rows.length };
    } finally {
      this.running = false;
    }
  }
}

let activeReporter: UsageNetworkReporter | null = null;
let processLocalSink: ((payload: UsageReportPayload) => void) | null = null;

/**
 * Registered by a management gateway that holds the collector key, so its own usage is counted
 * (the orchestrator does not echo a node's own telemetry back to it).
 */
export function setUsageReportLocalSink(
  sink: ((payload: UsageReportPayload) => void) | null,
): void {
  processLocalSink = sink;
}

export function setActiveUsageNetworkReporter(reporter: UsageNetworkReporter | null): void {
  activeReporter = reporter;
}

export function getActiveUsageNetworkReporter(): UsageNetworkReporter | null {
  return activeReporter;
}

export function stopUsageNetworkReporter(): void {
  activeReporter?.stop();
  activeReporter = null;
  processLocalSink = null;
}
