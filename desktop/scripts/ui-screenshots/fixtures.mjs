// Canned gateway responses for the PLAN-65 screenshot harness.
//
// Nothing here is real data. The point is a stable, representative picture of
// each screen, so a restyle can be compared before and after. Add a method
// here when the harness reports it under "unanswered methods" and the view
// needs it to render something meaningful.

const NOW = Date.UTC(2026, 10, 27, 15, 0, 0);
const minutesAgo = (n) => NOW - n * 60_000;

export const DEMO_SESSION_KEY = "chat-demo-growth";

const sessions = [
  {
    key: DEMO_SESSION_KEY,
    derivedTitle: "Clone and download numbers, week 47",
    updatedAt: minutesAgo(4),
  },
  {
    key: "chat-demo-2",
    derivedTitle: "Draft the release notes for 1.15",
    updatedAt: minutesAgo(95),
  },
  {
    key: "chat-demo-3",
    derivedTitle: "Why did the nightly backup fail?",
    updatedAt: minutesAgo(60 * 26),
  },
  {
    key: "chat-demo-4",
    derivedTitle: "Plan a three day trip to Lisbon",
    updatedAt: minutesAgo(60 * 24 * 3),
  },
  {
    key: "chat-demo-5",
    derivedTitle: "Summarise the retrieval paper",
    updatedAt: minutesAgo(60 * 24 * 9),
  },
  {
    key: "chat-demo-6",
    derivedTitle: "Compare three standing desks",
    updatedAt: minutesAgo(60 * 24 * 20),
  },
].map((s) => ({ ...s, kind: "direct", label: undefined, sessionId: `sid-${s.key}` }));

const conversation = [
  {
    role: "user",
    timestamp: minutesAgo(6),
    content: "Here are our clone and download numbers for the last two weeks. What changed?",
  },
  {
    role: "assistant",
    timestamp: minutesAgo(5),
    content: [
      {
        type: "text",
        text: [
          "Downloads rose and clones fell. The short version:",
          "",
          "| Metric | Week 46 | Week 47 | Change |",
          "| --- | --- | --- | --- |",
          "| npm downloads | 1,204 | 1,612 | +34% |",
          "| Unique cloners | 88 | 71 | -19% |",
          "| Release page views | 430 | 655 | +52% |",
          "",
          "Two things explain most of it:",
          "",
          "1. **The 1.15.0 release** landed on Thursday. Installs through `npm` jumped that day and stayed up.",
          "2. **Fewer source builds.** People who used to clone and build now install the package.",
          "",
          "If you want the daily series, this reproduces it:",
          "",
          "```bash",
          "gh api repos/OWNER/REPO/traffic/clones --jq '.clones[] | [.timestamp, .uniques] | @tsv'",
          "```",
          "",
          "Want me to chart the two weeks side by side?",
        ].join("\n"),
      },
    ],
  },
  { role: "user", timestamp: minutesAgo(4), content: "Yes, and keep it to one chart." },
  {
    role: "assistant",
    timestamp: minutesAgo(4),
    content: [
      {
        type: "toolCall",
        id: "memory-1",
        name: "memory_search",
        arguments: { query: "report format" },
      },
    ],
  },
  {
    role: "toolResult",
    timestamp: minutesAgo(4),
    toolCallId: "memory-1",
    content: [
      {
        type: "text",
        text: JSON.stringify({
          results: [
            {
              source: "memory",
              path: "memory/reports.md",
              startLine: 3,
              snippet:
                "Put the key finding above the chart and keep the supporting numbers in a table.",
            },
          ],
        }),
      },
    ],
  },
  {
    role: "assistant",
    timestamp: minutesAgo(4),
    content: [
      {
        type: "text",
        text: "Downloads rose by 408 while unique cloners fell by 17. Here’s the weekly comparison.\n\n```csv\nWeek,Downloads,Unique cloners\n46,1204,88\n47,1612,71\n```",
      },
    ],
  },
];

const models = [
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", provider: "anthropic", reasoning: true },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", provider: "anthropic" },
  { id: "gpt-5.4-mini", name: "GPT-5.4 mini", provider: "openai" },
];

/**
 * method -> payload, or (params) => payload.
 *
 * HELLO advertises exactly these methods, so components that check
 * `hello.features.methods` before calling (the usage strip, for one) stay
 * quiet instead of receiving an empty object in a shape they do not expect.
 */
const demoMemories = [
  "Weekly reports should compare downloads, unique cloners and page views.",
  "Use Canadian spelling for the release notes.",
  "Put the key finding above the chart and keep the supporting numbers in a table.",
].map((text, i) => ({
  id: "demo-" + i,
  path: "memory/reports.md",
  preview: text,
  text,
  editable: true,
  kind: "own",
  semanticType: "Preference",
  source: "chat",
  updatedAt: minutesAgo(35 + i * 180),
}));

export const RESPONSES = {
  "projects.list": {
    isolation: "references-only",
    projects: [
      {
        id: "research",
        name: "Release reports",
        systemPrompt: "Include a table.",
        knowledgeBase: { files: [], autoRag: true, ragThresholdTokens: 100000 },
      },
    ],
  },
  "workspace.tree": {
    root: "Demo",
    tree: [{ name: "summary.csv", path: "summary.csv", type: "file", size: 28 }],
  },
  "workspace.read": {
    path: "summary.csv",
    content: "Week,Total\n46,1204\n47,1612",
    size: 28,
    modifiedAt: NOW,
  },
  "review.list": { actions: [] },
  "chat.delivery": { status: "unknown" },
  "cron.list": { jobs: [] },
  "cron.runs": { runs: [] },
  "memory.list": (p) => ({
    memories:
      p.kind === "file"
        ? []
        : demoMemories.filter((m) => !p.q || m.text.toLowerCase().includes(p.q.toLowerCase())),
    nextCursor: null,
  }),
  "memory.facts": { facts: [] },
  "memory.preferences": { preferences: [] },
  "memory.audit": { entries: [] },
  "memory.get": (p) => demoMemories.find((m) => m.id === p.id),
  "memory.forgetPreview": { planHash: "fixture-only", counts: { factsRetired: 1, edgesClosed: 2 } },
  "sessions.resolve": (p) => ({ key: p.key }),
  "sessions.search": (p) => ({
    incomplete: false,
    results: conversation.flatMap((message, i) => {
      const text = typeof message.content === "string" ? message.content : message.content[0]?.text;
      return text?.toLowerCase().includes(p.query.toLowerCase())
        ? [
            {
              key: DEMO_SESSION_KEY,
              title: sessions[0].derivedTitle,
              updatedAt: minutesAgo(4),
              through: i + 1,
              snippet: text,
            },
          ]
        : [];
    }),
  }),
  "sessions.list": {
    sessions,
    count: sessions.length,
    defaults: { model: models[0].id, modelProvider: models[0].provider },
  },
  // Accepted and forgotten: enough for the model picker and a rename to
  // behave, and nothing is stored, so the next list refresh puts it back.
  "sessions.patch": {
    ok: true,
    entry: {},
    resolved: { model: models[0].id, modelProvider: models[0].provider },
  },
  "chat.history": (params) => ({
    sessionKey: params?.sessionKey,
    messages: params?.sessionKey === DEMO_SESSION_KEY ? conversation.slice(0, params.through) : [],
  }),
  "models.list": { models },
};

export const HELLO = {
  type: "hello-ok",
  protocol: 3,
  version: "0.0.0-screenshots",
  ts: NOW,
  features: { methods: [...Object.keys(RESPONSES), "projects.create"], events: [] },
  auth: { role: "owner", scopes: ["operator.admin"] },
  policy: { tickIntervalMs: 30_000 },
  snapshot: {},
};
