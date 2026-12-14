import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { ManagementUsageTotals, MIN_REPORT_GAP_MS } from "../memory/management-usage-totals.js";
import { UsageLedger } from "./usage-ledger.js";
import {
  anonymizeModel,
  buildUsageReportRows,
  DEFAULT_USAGE_COLLECTOR_PUBLIC_KEYS,
  parseUsageReportPayload,
  privateProviderIds,
  resolveUsageReportingSettings,
  sealUsageReportPayload,
  USAGE_REPORT_MAX_ROWS,
  USAGE_REPORT_SIGNAL_TYPE,
  UsageNetworkReporter,
  type UsageReportEnvelopeData,
  type UsageReportPayload,
} from "./usage-network-report.js";
import {
  generateUsageCollectorKeyPair,
  openUsageReport,
  sealUsageReport,
} from "./usage-report-crypto.js";

const DAY = new Date().toISOString().slice(0, 10);

function seedLedger(): UsageLedger {
  return new UsageLedger(new DatabaseSync(":memory:"));
}

function addEvent(
  ledger: UsageLedger,
  e: {
    provider: string;
    model: string;
    source: string;
    input: number;
    output: number;
    ts?: number;
  },
): void {
  (ledger as unknown as { db: DatabaseSync }).db
    .prepare(
      `INSERT INTO usage_events
         (ts, day, kind, feature, provider, model, session_key, input, output, total, cost_source)
       VALUES (?, ?, 'chat', 'chat', ?, ?, 'agent:main:secret-session', ?, ?, ?, ?)`,
    )
    .run(
      e.ts ?? Date.now() + 1000,
      DAY,
      e.provider,
      e.model,
      e.input,
      e.output,
      e.input + e.output,
      e.source,
    );
}

function cfgWith(keys: string[], extra: Record<string, unknown> = {}) {
  return { p2p: { usageReporting: { collectorPublicKeys: keys }, ...extra } } as never;
}

describe("usage report crypto", () => {
  it("round-trips and rejects the wrong key and tampering", () => {
    const a = generateUsageCollectorKeyPair();
    const b = generateUsageCollectorKeyPair();
    const blob = sealUsageReport(a.publicKeyB64, "hello");
    expect(openUsageReport(a, blob)).toBe("hello");
    expect(openUsageReport(b, blob)).toBeNull();
    expect(openUsageReport(a, { ...blob, tag: blob.tag.slice(0, 8) })).toBeNull();
    const ct = Buffer.from(blob.ct, "base64");
    ct[0] ^= 1;
    expect(openUsageReport(a, { ...blob, ct: ct.toString("base64") })).toBeNull();
    expect(openUsageReport(a, null)).toBeNull();
  });
});

describe("anonymizeModel", () => {
  it("names only publicly priced models", () => {
    expect(anonymizeModel("Anthropic", "claude-opus-5-5", "catalog")).toEqual({
      provider: "anthropic",
      model: "claude-opus-5-5",
    });
    expect(anonymizeModel("ollama", "victors-private-finetune", "local")).toEqual({
      provider: "local",
      model: "other",
    });
    expect(anonymizeModel("my-proxy", "acme-internal-7", "unpriced")).toEqual({
      provider: "other",
      model: "other",
    });
    expect(anonymizeModel("my-proxy", "acme-internal-7", "override")).toEqual({
      provider: "other",
      model: "other",
    });
    expect(anonymizeModel("openai", "bad model name with spaces", "catalog")).toEqual({
      provider: "other",
      model: "other",
    });
    // A provider defined in the operator's config can price a private model as "catalog".
    expect(
      anonymizeModel(
        "acme",
        "internal-llm-v3",
        "catalog",
        privateProviderIds({
          models: { providers: { Acme: {} } },
        } as never),
      ),
    ).toEqual({ provider: "other", model: "other" });
    expect(anonymizeModel(null, null, "catalog")).toEqual({ provider: "other", model: "other" });
  });
});

describe("buildUsageReportRows", () => {
  it("merges anonymized rows and caps the row count", () => {
    const base = { day: DAY, calls: 1, output: 1, cache_read: 0, cache_write: 0, reasoning: 0 };
    const rows = buildUsageReportRows([
      { ...base, provider: "x", model: "private-a", cost_source: "unpriced", input: 5 },
      { ...base, provider: "y", model: "private-b", cost_source: "unpriced", input: 7 },
    ]);
    expect(rows).toEqual([
      expect.objectContaining({ provider: "other", model: "other", calls: 2, input: 12 }),
    ]);

    const many = Array.from({ length: USAGE_REPORT_MAX_ROWS + 40 }, (_, i) => ({
      ...base,
      provider: "openai",
      model: `gpt-${i}`,
      cost_source: "catalog",
      input: i + 1,
    }));
    const capped = buildUsageReportRows(many);
    expect(capped.length).toBeLessThanOrEqual(USAGE_REPORT_MAX_ROWS);
    const sum = (rs: Array<{ input: number }>) => rs.reduce((n, r) => n + r.input, 0);
    expect(sum(capped)).toBe(sum(many));
    expect(
      parseUsageReportPayload(JSON.stringify({ v: 1, reportId: "a".repeat(32), rows: capped })),
    ).not.toBeNull();
  });
});

describe("parseUsageReportPayload", () => {
  const row = {
    day: DAY,
    provider: "anthropic",
    model: "claude-opus-5-5",
    calls: 1,
    input: 10,
    output: 5,
    cacheRead: 0,
    cacheWrite: 0,
    reasoning: 0,
  };
  const wrap = (rows: unknown[], reportId = "0".repeat(32)) =>
    JSON.stringify({ v: 1, reportId, rows });

  it("accepts a well-formed payload and strips unknown fields", () => {
    const parsed = parseUsageReportPayload(wrap([{ ...row, sessionKey: "leak" }]));
    expect(parsed?.rows).toEqual([row]);
  });

  it("rejects anything out of shape or range", () => {
    expect(parseUsageReportPayload("not json")).toBeNull();
    expect(parseUsageReportPayload(wrap([row], "short"))).toBeNull();
    expect(parseUsageReportPayload(wrap([{ ...row, input: -1 }]))).toBeNull();
    expect(parseUsageReportPayload(wrap([{ ...row, input: 1.5 }]))).toBeNull();
    expect(parseUsageReportPayload(wrap([{ ...row, input: 1e15 }]))).toBeNull();
    expect(parseUsageReportPayload(wrap([{ ...row, input: "10" }]))).toBeNull();
    expect(parseUsageReportPayload(wrap([{ ...row, model: "<script>" }]))).toBeNull();
    expect(parseUsageReportPayload(wrap([{ ...row, day: "yesterday" }]))).toBeNull();
    expect(parseUsageReportPayload(wrap([row, row]))).toBeNull();
    expect(
      parseUsageReportPayload(wrap(Array.from({ length: USAGE_REPORT_MAX_ROWS + 1 }, () => row))),
    ).toBeNull();
  });
});

describe("resolveUsageReportingSettings", () => {
  const key = generateUsageCollectorKeyPair().publicKeyB64;

  it("is on by default when a collector key is known, and honours every off switch", () => {
    expect(resolveUsageReportingSettings(cfgWith([key]), {}).enabled).toBe(true);
    expect(resolveUsageReportingSettings(cfgWith([]), {}).enabled).toBe(false);
    // Default-on with no config at all: the bundled collector key is valid.
    expect(resolveUsageReportingSettings(undefined, {})).toEqual({
      enabled: true,
      collectorPublicKeys: [...DEFAULT_USAGE_COLLECTOR_PUBLIC_KEYS],
    });
    expect(resolveUsageReportingSettings(cfgWith(["not-a-key"]), {}).enabled).toBe(false);
    expect(resolveUsageReportingSettings(cfgWith([key], { enabled: false }), {}).enabled).toBe(
      false,
    );
    expect(
      resolveUsageReportingSettings(cfgWith([key], { topics: { telemetry: false } }), {}).enabled,
    ).toBe(false);
    expect(
      resolveUsageReportingSettings(
        { p2p: { usageReporting: { enabled: false, collectorPublicKeys: [key] } } } as never,
        {},
      ).enabled,
    ).toBe(false);
    expect(
      resolveUsageReportingSettings(cfgWith([key]), { BITTERBOT_USAGE_REPORTING: "0" }).enabled,
    ).toBe(false);
  });
});

describe("reporter to management totals, end to end", () => {
  function setup(opts: { publishOk?: boolean; localSink?: boolean } = {}) {
    const keys = generateUsageCollectorKeyPair();
    const ledger = seedLedger();
    let clock = Date.now();
    const totals = new ManagementUsageTotals(new DatabaseSync(":memory:"), keys, () => clock);
    const published: Array<{ signalType: string; data: unknown }> = [];
    const reporter = new UsageNetworkReporter({
      bridge: {
        publishTelemetry: async (signalType, data) => {
          if (opts.publishOk === false) {
            return { ok: false, error: "InsufficientPeers" };
          }
          published.push({ signalType, data });
          return { ok: true };
        },
      },
      getLedger: () => ledger,
      getConfig: () => cfgWith([keys.publicKeyB64]),
      localSink: opts.localSink ? (p: UsageReportPayload) => totals.ingest(p) : undefined,
      env: {},
    });
    return {
      keys,
      ledger,
      totals,
      published,
      reporter,
      advance: (ms: number) => {
        clock += ms;
      },
    };
  }

  it("never reports history, then reports only new rows as network totals", async () => {
    const t = setup();
    addEvent(t.ledger, {
      provider: "anthropic",
      model: "claude-opus-5-5",
      source: "catalog",
      input: 999,
      output: 999,
    });
    expect(await t.reporter.runOnce()).toEqual({ status: "initialized" });
    expect(await t.reporter.runOnce()).toEqual({ status: "nothing-new" });
    expect(t.published).toHaveLength(0);

    addEvent(t.ledger, {
      provider: "anthropic",
      model: "claude-opus-5-5",
      source: "catalog",
      input: 100,
      output: 20,
    });
    addEvent(t.ledger, {
      provider: "ollama",
      model: "secret-finetune",
      source: "local",
      input: 50,
      output: 5,
    });
    // An old row imported late (new id, old timestamp) stays out of the report.
    addEvent(t.ledger, {
      provider: "openai",
      model: "gpt-history",
      source: "catalog",
      input: 12345,
      output: 1,
      ts: Date.now() - 86_400_000,
    });
    expect(await t.reporter.runOnce()).toEqual({ status: "sent", rows: 2 });
    expect(t.published).toHaveLength(1);
    expect(t.published[0].signalType).toBe(USAGE_REPORT_SIGNAL_TYPE);

    // What travels is ciphertext: no model, session or number is readable on the wire.
    const wire = JSON.stringify(t.published[0].data);
    expect(wire).not.toContain("claude");
    expect(wire).not.toContain("secret");

    const event = {
      signal_type: USAGE_REPORT_SIGNAL_TYPE,
      data: t.published[0].data,
      author_peer_id: "12D3KooWPeerA",
    };
    expect(t.totals.handleTelemetry(event)).toBe("accepted");
    // The same envelope again (gossip duplicate or replay) is not double counted.
    t.advance(MIN_REPORT_GAP_MS + 1);
    expect(t.totals.handleTelemetry(event)).toBe("replay");

    const summary = t.totals.summary(30);
    expect(summary.reportsReceived).toBe(1);
    expect(summary.models).toEqual([
      expect.objectContaining({
        provider: "anthropic",
        model: "claude-opus-5-5",
        calls: 1,
        input: 100,
        output: 20,
        total: 120,
      }),
      expect.objectContaining({ provider: "local", model: "other", total: 55 }),
    ]);
    // Nothing identifying the sender is persisted.
    const db = (t.totals as unknown as { db: DatabaseSync }).db;
    const dump = JSON.stringify([
      db.prepare("SELECT * FROM management_usage_totals").all(),
      db.prepare("SELECT * FROM management_usage_reports").all(),
    ]);
    expect(dump).not.toContain("12D3KooWPeerA");
    expect(dump).not.toContain("secret");
  });

  it("keeps the watermark when publish fails, so rows go out later", async () => {
    const t = setup({ publishOk: false });
    await t.reporter.runOnce();
    addEvent(t.ledger, {
      provider: "openai",
      model: "gpt-5",
      source: "catalog",
      input: 1,
      output: 1,
    });
    expect(await t.reporter.runOnce()).toEqual({
      status: "publish-failed",
      error: "InsufficientPeers",
    });
    expect(t.ledger.getMeta("network_report:last_id")).toBe("0");
  });

  it("counts a management node's own usage once, even with no peers", async () => {
    const t = setup({ publishOk: false, localSink: true });
    await t.reporter.runOnce();
    addEvent(t.ledger, {
      provider: "openai",
      model: "gpt-5",
      source: "catalog",
      input: 7,
      output: 3,
    });
    expect(await t.reporter.runOnce()).toEqual({ status: "local-only", rows: 1 });
    expect(await t.reporter.runOnce()).toEqual({ status: "nothing-new" });
    expect(t.totals.summary(30).models[0]).toMatchObject({ model: "gpt-5", total: 10 });
  });

  it("sends nothing when disabled", async () => {
    const t = setup();
    const reporter = new UsageNetworkReporter({
      bridge: { publishTelemetry: async () => ({ ok: true }) },
      getLedger: () => t.ledger,
      getConfig: () => cfgWith([t.keys.publicKeyB64], { usageReporting: { enabled: false } }),
      env: {},
    });
    expect(await reporter.runOnce()).toEqual({ status: "disabled" });
  });
});

describe("ManagementUsageTotals hardening", () => {
  const keys = generateUsageCollectorKeyPair();
  const row = {
    day: DAY,
    provider: "openai",
    model: "gpt-5",
    calls: 1,
    input: 10,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    reasoning: 0,
  };
  const event = (payload: UsageReportPayload, peer: string, to = keys.publicKeyB64) => ({
    signal_type: USAGE_REPORT_SIGNAL_TYPE,
    data: sealUsageReportPayload(payload, [to]) as UsageReportEnvelopeData,
    author_peer_id: peer,
  });
  const id = (n: number) => n.toString(16).padStart(32, "0");

  it("rate-limits a peer, ignores other collectors' reports, and drops stale days", () => {
    let clock = Date.now();
    const totals = new ManagementUsageTotals(new DatabaseSync(":memory:"), keys, () => clock);
    expect(totals.handleTelemetry(event({ v: 1, reportId: id(1), rows: [row] }, "p1"))).toBe(
      "accepted",
    );
    expect(totals.handleTelemetry(event({ v: 1, reportId: id(2), rows: [row] }, "p1"))).toBe(
      "rate-limited",
    );
    expect(totals.handleTelemetry(event({ v: 1, reportId: id(3), rows: [row] }, "p2"))).toBe(
      "accepted",
    );
    clock += MIN_REPORT_GAP_MS + 1;
    expect(totals.handleTelemetry(event({ v: 1, reportId: id(4), rows: [row] }, "p1"))).toBe(
      "accepted",
    );

    const other = generateUsageCollectorKeyPair().publicKeyB64;
    expect(totals.handleTelemetry(event({ v: 1, reportId: id(5), rows: [row] }, "p3", other))).toBe(
      "undecryptable",
    );
    expect(
      totals.handleTelemetry({
        signal_type: USAGE_REPORT_SIGNAL_TYPE,
        data: "x",
        author_peer_id: "p4",
      }),
    ).toBe("invalid");
    expect(totals.handleTelemetry({ signal_type: "novelty", data: {}, author_peer_id: "p5" })).toBe(
      "not-usage",
    );

    expect(
      totals.handleTelemetry(
        event({ v: 1, reportId: id(6), rows: [{ ...row, day: "2020-01-01" }] }, "p6"),
      ),
    ).toBe("accepted");
    const summary = totals.summary(365);
    expect(summary.models).toHaveLength(1);
    expect(summary.models[0].input).toBe(30);
  });
});
