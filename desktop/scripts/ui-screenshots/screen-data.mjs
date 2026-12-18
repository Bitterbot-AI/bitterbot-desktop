import { HELLO, RESPONSES, DEMO_SESSION_KEY } from "./fixtures.mjs";
const now = HELLO.ts;
const ago = now - 5 * 60000;
const profile = { provider: "anthropic", model: "claude-sonnet-5-5" };
const self = "a".repeat(64);
const friend = "b".repeat(64);
function ledger(full) {
  const calls = full ? 3 : 0;
  const cost = {
    input: full ? 0.04 : 0,
    output: full ? 0.08 : 0,
    cacheWrite: 0,
    cacheRead: 0,
    total: full ? 0.12 : 0,
  };
  const usage = {
    input: calls * 1000,
    output: calls * 300,
    reasoning: 0,
    cacheRead: 0,
    cacheWrite: 0,
    total: calls * 1300,
  };
  const totals = {
    calls,
    errors: 0,
    cost,
    usage,
    costComputed: 0,
    computedCalls: 0,
    costReportedOnComputed: 0,
    reportedCalls: calls,
    cacheHitRate: 0,
    unpricedCalls: 0,
    estimatedCalls: 0,
  };
  const row = { ...totals, key: "chat", label: "Chat" };
  const rate = {
    startMs: now - 3600000,
    endMs: now,
    calls,
    tokens: usage.total,
    cost: cost.total,
    tokensPerMinute: 65,
    costPerHour: cost.total,
    projectedCost: cost.total,
  };
  const daily = full
    ? [
        {
          date: "2026-11-27",
          tokens: usage.total,
          cost: cost.total,
          calls,
          usage,
          byModel: [{ ...profile, ...rate }],
          byKind: [{ kind: "chat", ...rate }],
        },
      ]
    : [];
  return {
    updatedAt: now,
    startMs: now - 30 * 86400000,
    endMs: now,
    startDate: "2026-10-29",
    endDate: "2026-11-27",
    days: 30,
    totals,
    byModel: full
      ? [{ ...totals, ...profile, kinds: ["chat"], pricingSources: ["provider"], lastTs: ago }]
      : [],
    byFeature: full ? [row] : [],
    byProvider: [],
    byAgent: [],
    byKind: full ? [row] : [],
    daily,
    byTask: [],
    bySession: full
      ? [
          {
            ...row,
            key: DEMO_SESSION_KEY,
            label: "Weekly report",
            sessionKey: DEMO_SESSION_KEY,
            lastTs: ago,
            models: [profile.model],
          },
        ]
      : [],
    outcomes: {
      tasks: calls,
      succeeded: calls,
      failed: 0,
      stopped: 0,
      costTotal: cost.total,
      costPerSuccess: full ? 0.04 : null,
      costOnFailures: 0,
      byModel: [],
      byFeature: [],
    },
    energy: { wh: calls, gco2e: calls, bandLow: 0.5, bandHigh: 2, method: "estimated" },
    runawayRuns: [],
    cacheHealth: {
      requests: calls,
      hitRate: 0,
      busts: 0,
      wastedUsd: 0,
      unreadWriteUsd: 0,
      unreadWriteTokens: 0,
      warm: false,
      ttl: null,
      lastChatTs: null,
      reasons: [],
      byModel: [],
    },
    live: { window5h: { ...rate, startMs: now - 18000000 }, lastHour: rate, peak5h: null },
    pricing: { liveSnapshots: 0, liveEntries: 0, liveNewestAt: null, liveError: null },
    unpricedModels: [],
    budgets: { mode: "warn", backgroundPaused: false, budgets: [] },
    ledger: { enabled: true, events: calls, retentionDays: 90, dbBytes: 0 },
    flags: [],
  };
}

export function screenData(full) {
  const list = (row) => (full ? [row] : []);
  const total = { learned: full ? 2 : 0, used: full ? 1 : 0, roi: 0, costUsd: 0 };
  const channel = { configured: true, running: true, connected: true };
  const config = full
    ? {
        gateway: { port: 19001 },
        p2p: { enabled: true },
        a2a: {
          payment: { consent: { grantsRequired: true }, escalation: { stepUpThresholdUsd: 5 } },
        },
      }
    : {};
  const file = { name: "TOOLS.md", missing: false, path: "TOOLS.md", size: 62 };
  const data = {
    ...RESPONSES,
    "management.health": { ok: true },
    "memory.practices": { practices: [] },
    "cron.list": {
      jobs: list({
        id: "morning",
        label: "Weekly report",
        text: "Summarise downloads and page views.",
        enabled: true,
        schedule: "0 9 * * 1",
        lastRunStatus: "ok",
        lastRunAt: ago,
        nextRunAt: now + 6 * 86400000,
        delivery: { mode: "none" },
      }),
    },
    "cron.runs": { runs: list({ jobId: "morning", status: "ok", ts: ago, durationMs: 845 }) },
    "tasks.list": { tasks: [] },
    "monitors.list": { monitors: [] },
    "circles.status": { enabled: true, pubkey: self, displayName: "Alex", connectionCount: 1 },
    "circles.list": {
      circles: list({
        circleId: "circle-demo",
        name: "Research group",
        kind: "group",
        status: "active",
        members: [
          { memberPubkey: self, isSelf: true, role: "owner", displayName: "Alex" },
          { memberPubkey: friend, isSelf: false, role: "member", displayName: "Robin" },
        ],
      }),
    },
    "circles.messages": {
      messages: list({
        messageId: "m1",
        envelopeId: "e1",
        authorPubkey: friend,
        direction: "in",
        kind: "text",
        content: "The weekly report is ready for review.",
        createdAt: ago,
      }),
    },
    "circles.tab.balances": { net: {}, pairwise: {}, expenses: 0, reversed: 0, totalCents: 0 },
    "circles.sandbox.state": {},
    "circles.markRead": { ok: true },
    "circles.drafts.list": { drafts: [] },
    "circles.outbound.list": { pending: [] },
    "circles.canvas.list": { cards: [] },
    "agents.list": {
      agents: full
        ? [
            { id: "editor", name: "Report editor", workspace: "reports", isDefault: true },
            { id: "research", name: "Research assistant" },
          ]
        : [],
    },
    "agents.files.list": { files: list(file) },
    "agents.files.get": (p) => ({
      file: {
        ...file,
        content:
          p.agentId === "editor"
            ? "Use the weekly totals for the chart."
            : "Check sources before publishing.",
      },
    }),
    "skills.status": {
      skills: list({
        skillKey: "chart",
        name: "Chart weekly totals",
        source: "Workspace",
        eligible: true,
        description: "Compare release metrics in a single chart.",
      }),
    },
    "skills.metrics": { metrics: [] },
    "skills.incoming.list": { skills: [] },
    "skills.evolution.status": { skills: [] },
    "mcp.list": {
      servers: list({
        name: "Reports",
        transport: "http",
        target: "https://reports.example.invalid",
        reviewId: "fixture-reports",
        state: "connected",
        enabled: true,
        trustWrites: false,
        tools: [
          { name: "read_table", readOnly: true },
          { name: "save_table", readOnly: false },
        ],
      }),
    },
    "curiosity.status": {
      enabled: true,
      paused: false,
      searchConfigured: true,
      intervalMinutes: 60,
      maxPerDay: 4,
      lastRunAt: ago,
      nextRunAt: now + 3600000,
      today: { attempted: 1, budget: 4 },
      openQuestions: full ? 1 : 0,
      totals: total,
      last30d: total,
    },
    "curiosity.list": {
      wondering: list({
        id: "q1",
        description: "How do release days affect downloads?",
        attempts: 0,
        priority: 1,
        createdAt: ago,
        source: "owner",
      }),
      learned: [],
      closed: [],
    },
    "models.setDefault": { ok: true },
    "models.auth.list": {
      providers: list({
        provider: "anthropic",
        profiles: [],
        envPresent: true,
        configKeyPresent: false,
        winningSource: "env",
      }),
    },
    "usage.ledger.summary": ledger(full),
    "usage.ledger.events": { events: [] },
    "channels.status": {
      channelLabels: { telegram: "Telegram" },
      channels: full ? { telegram: channel } : {},
      channelAccounts: { telegram: list({ accountId: "reports", ...channel, enabled: true }) },
    },
    "node.list": {
      nodes: list({
        nodeId: "studio",
        displayName: "Studio laptop",
        connected: true,
        paired: true,
        platform: "linux",
        caps: ["canvas"],
        commands: ["canvas.snapshot"],
      }),
    },
    "node.pair.list": { pending: [], paired: [] },
    "config.get": { config, raw: JSON.stringify(config, null, 2), valid: true, hash: "demo" },
    "config.schema": {
      schema: {
        type: "object",
        properties: {
          gateway: { type: "object", properties: { port: { type: "integer", title: "Port" } } },
        },
      },
      uiHints: { "gateway.port": { label: "Gateway port" } },
    },
    "skills.network": { networkCensus: null },
    "skills.networkHistory": { rows: [], count: 0 },
    "soapbox.mesh.status": {
      ready: true,
      hosting: false,
      peers: list({
        peerId: "12D3KooW" + "A".repeat(44),
        cpuSlots: 2,
        gpuSlots: 0,
        memoryMib: 256,
        models: [],
        accepting: true,
        admitted: false,
      }),
      pools: [],
      projects: [],
      activity: [],
      batches: [],
    },
    "soapbox.status": {
      enabled: full,
      principal: { id: "Reports", roles: ["submitter"], pools: ["reports"], projects: [] },
      account: { available_credits: 12, reserved_credits: 0 },
      jobs: [],
      nodes: [],
    },
    "wallet.getConfig": {
      enabled: full,
      network: "base-sepolia",
      sessionSpendCapUsd: 5,
      perTransactionCapUsd: 2,
      dailySpendLimitUsd: 10,
      x402Enabled: false,
      x402MaxPerRequestUsd: 0,
      stripeOnrampEnabled: false,
      uiDollars: true,
    },
    "wallet.getAddress": { address: "0x" + "a".repeat(40), network: "base-sepolia" },
    "wallet.getBalance": (p) => ({ token: p.token, balance: p.token === "USDC" ? "12.50" : "0" }),
    "wallet.getHistory": { transactions: [] },
    "wallet.getMoneyView": {
      balanceUsd: 12.5,
      totals: { fundedUsd: 12.5, earnedUsd: 0, spentUsd: 0, feesUsd: 0 },
      entries: [],
    },
    "spendGrant.list": {
      grants: list({
        grant_id: "weekly-demo",
        owner_pubkey: self,
        scope: { allowed_payees: ["Reports"] },
        allowance: { amount: "5.00", currency: "USDC" },
        period_seconds: 86400,
        iat: ago / 1000,
        exp: now / 1000 + 86400,
        revokedAt: null,
      }),
    },
    "spendGrant.approvals": {
      approvals: list({
        approvalId: "p1",
        payee: "0x" + "b".repeat(40),
        amountUsd: 6,
        reason: "Weekly dataset",
        status: "pending",
        createdAt: ago,
        resolvedAt: null,
        grantId: null,
      }),
    },
    "guards.status": {
      ok: true,
      registered: list({ id: "review", skill: "Review exports", origin: "workspace", priority: 2 }),
      stats: [],
      recent: [],
      strikes: [],
      candidates: [],
    },
    health: { ok: true, channels: full ? { telegram: channel } : {} },
    status: { runtime: { version: "1.17.0", uptimeMs: 1800000, platform: "linux", arch: "x64" } },
    "genome.temperament.status": { genomeExists: true, present: true, level: "calm", preview: "" },
    "doctor.findings": { findings: [] },
    "logs.tail": (p) => ({
      cursor: 42,
      lines:
        full && p?.cursor == null
          ? [
              "[info] Report ready for review",
              "[warn] Weekly budget nearly reached",
              "[debug] Completed indexing",
            ]
          : [],
    }),
    "dream.status": {
      state: "DORMANT",
      cycleCount: full ? 12 : 0,
      insightCount: full ? 8 : 0,
      nextDreamEta: now + 3600000,
      lastCycle: full
        ? {
            modesUsed: ["replay"],
            durationMs: 3200,
            chunksAnalyzed: 12,
            llmCallsUsed: 1,
            insightsGenerated: 2,
            completedAt: ago,
          }
        : null,
    },
    "dream.history": { cycles: [], total: 0 },
    "dream.utility": {},
    "dream.analytics": {},
    "dream.emotional": {},
    "dream.curiosityReward": {},
    "dream.insights": { insights: [] },
    "memory.retrievalHealth": {},
    "management.census": {
      connectedPeers: full ? 12 : 0,
      networkHealthScore: full ? 0.96 : 0,
      skillsPublishedNetworkWide: full ? 14 : 0,
      peersByTier: full ? { active: 12 } : {},
      peerCountHistory: full
        ? [
            [ago, 6],
            [now, 12],
          ]
        : [],
    },
    "management.economics": {},
    "management.anomalies": { anomalies: [] },
    "management.usage": { available: true, models: [] },
  };
  if (!full) {
    data["memory.list"] = { memories: [], nextCursor: null };
    data["workspace.tree"] = { root: "Demo", tree: [] };
    data["chat.history"] = { messages: [] };
  }
  return data;
}
