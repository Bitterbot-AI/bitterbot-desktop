---
summary: "Agent tool surface for Bitterbot (browser, canvas, nodes, message, cron) replacing legacy .bitterbot-*` skills"
read_when:
  - Adding or modifying agent tools
  - Retiring or changing .bitterbot-*` skills
title: "Tools"
---

# Tools (Bitterbot)

Bitterbot exposes **first-class agent tools** for browser, canvas, nodes, and cron.
These replace the old .bitterbot-\*` skills: the tools are typed, no shelling,
and the agent should rely on them directly.

## Disabling tools

You can globally allow/deny tools via `tools.allow` / `tools.deny` in `bitterbot.json`
(deny wins). This prevents disallowed tools from being sent to model providers.

```json5
{
  tools: { deny: ["browser"] },
}
```

Notes:

- Matching is case-insensitive.
- `*` wildcards are supported (`"*"` means all tools).
- If `tools.allow` only references unknown or unloaded plugin tool names, Bitterbot logs a warning and ignores the allowlist so core tools stay available.

## Tool profiles (base allowlist)

`tools.profile` sets a **base tool allowlist** before `tools.allow`/`tools.deny`.
Per-agent override: `agents.list[].tools.profile`.

Profiles:

- `minimal`: `session_status` only
- `coding`: `group:fs`, `group:runtime`, `group:sessions`, `group:memory`, `image`
- `messaging`: `group:messaging`, `sessions_list`, `sessions_history`, `sessions_send`, `session_status`
- `full`: no restriction (same as unset)

Example (messaging-only by default, allow Slack + Discord tools too):

```json5
{
  tools: {
    profile: "messaging",
    allow: ["slack", "discord"],
  },
}
```

Example (coding profile, but deny exec/process everywhere):

```json5
{
  tools: {
    profile: "coding",
    deny: ["group:runtime"],
  },
}
```

Example (global coding profile, messaging-only support agent):

```json5
{
  tools: { profile: "coding" },
  agents: {
    list: [
      {
        id: "support",
        tools: { profile: "messaging", allow: ["slack"] },
      },
    ],
  },
}
```

## Provider-specific tool policy

Use `tools.byProvider` to **further restrict** tools for specific providers
(or a single `provider/model`) without changing your global defaults.
Per-agent override: `agents.list[].tools.byProvider`.

This is applied **after** the base tool profile and **before** allow/deny lists,
so it can only narrow the tool set.
Provider keys accept either `provider` (e.g. `google`) or
`provider/model` (e.g. `openai/gpt-5.2`).

Example (keep global coding profile, but minimal tools for Google Gemini):

```json5
{
  tools: {
    profile: "coding",
    byProvider: {
      google: { profile: "minimal" },
    },
  },
}
```

Example (provider/model-specific allowlist for a flaky endpoint):

```json5
{
  tools: {
    allow: ["group:fs", "group:runtime", "sessions_list"],
    byProvider: {
      "openai/gpt-5.2": { allow: ["group:fs", "sessions_list"] },
    },
  },
}
```

Example (agent-specific override for a single provider):

```json5
{
  agents: {
    list: [
      {
        id: "support",
        tools: {
          byProvider: {
            google: { allow: ["message", "sessions_list"] },
          },
        },
      },
    ],
  },
}
```

## Tool groups (shorthands)

Tool policies (global, agent, sandbox) support `group:*` entries that expand to multiple tools.
Use these in `tools.allow` / `tools.deny`.

Available groups:

- `group:runtime`: `exec`, `process` (`bash` is accepted as an alias of `exec`)
- `group:fs`: `read`, `write`, `edit`, `apply_patch`
- `group:sessions`: `sessions_list`, `sessions_history`, `sessions_send`, `sessions_spawn`, `subagents`, `session_status`
- `group:memory`: `memory_search`, `memory_get`, `memory_status`, `dream_search`, `dream_status`, `curiosity_state`, `curiosity_resolve`
- `group:web`: `web_search`, `web_fetch`
- `group:ui`: `browser`, `canvas`
- `group:automation`: `cron`, `gateway`
- `group:messaging`: `message`
- `group:nodes`: `nodes`
- `group:bitterbot`: all built-in Bitterbot tools (excludes provider plugins)

Example (allow only file tools + browser):

```json5
{
  tools: {
    allow: ["group:fs", "browser"],
  },
}
```

## Plugins + tools

Plugins can register **additional tools** (and CLI commands) beyond the core set.
See [Plugins](/tools/plugin) for install + config, and [Skills](/tools/skills) for how
tool usage guidance is injected into prompts. Some plugins ship their own skills
alongside tools (for example, the voice-call plugin).

## All tools

Every tool the agent can be given, with where it is documented. Which ones a given run actually has depends on tool policy, the sender (owner-only tools below), sandbox mode and which features are enabled.

| Tool                                                                                                                                                                                                                                                   | What it does                                                                                                                                   | Docs                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `read`, `write`, `edit`, `apply_patch`                                                                                                                                                                                                                 | Workspace files                                                                                                                                | [apply_patch](/tools/apply-patch)                                                            |
| `exec`, `process`                                                                                                                                                                                                                                      | Shell commands and background processes                                                                                                        | [exec](/tools/exec), [exec approvals](/tools/exec-approvals)                                 |
| `code_interpreter`                                                                                                                                                                                                                                     | Run Python or JavaScript and return the output. Python runs in the run's sandbox container when there is one; JavaScript runs in a hardened VM | [sandboxing](/gateway/sandboxing)                                                            |
| `browser`                                                                                                                                                                                                                                              | Drive the agent's browser; live view, take over and handoff                                                                                    | [browser](/tools/browser)                                                                    |
| `computer_use`                                                                                                                                                                                                                                         | Control the desktop                                                                                                                            | [computer use](/tools/computer-use)                                                          |
| `canvas`, `create_artifact`                                                                                                                                                                                                                            | Show pages, charts and apps in the side panel                                                                                                  | below                                                                                        |
| `web_search`, `web_fetch`                                                                                                                                                                                                                              | Search and fetch the web                                                                                                                       | [web](/tools/web), [web search](/tools/web-search)                                           |
| `image`                                                                                                                                                                                                                                                | Analyze images with the image model                                                                                                            | below                                                                                        |
| `message`                                                                                                                                                                                                                                              | Send and manage messages on chat channels                                                                                                      | below                                                                                        |
| `message_owner`                                                                                                                                                                                                                                        | On a guest turn, pass a message to the owner                                                                                                   | [who can see what](/memory/how-the-memory-works)                                             |
| `tts`                                                                                                                                                                                                                                                  | Turn text into speech                                                                                                                          | [TTS](/tools/tts)                                                                            |
| `nodes`                                                                                                                                                                                                                                                | Paired devices: notify, camera, screen, location, run                                                                                          | below                                                                                        |
| `cron`                                                                                                                                                                                                                                                 | Scheduled jobs and reminders                                                                                                                   | [cron jobs](/automation/cron-jobs)                                                           |
| `monitor`                                                                                                                                                                                                                                              | Watch a page or API and wake the agent on change                                                                                               | [monitors](/automation/monitors)                                                             |
| `task_create`, `task_get`, `task_list`, `task_update`, `task_stop`, `task_output`, `task_monitor`, `task_write_handoff`, `task_read_handoff`, `task_workspace_get`, `task_workspace_merge`, `task_schedule_wakeup`, `task_resume_inline`, `task_judge` | Long-horizon tasks                                                                                                                             | [long-horizon tasks](/automation/long-horizon-tasks)                                         |
| `plan`, `complete`                                                                                                                                                                                                                                     | Record a work plan; report what was accomplished                                                                                               | below                                                                                        |
| `sessions_list`, `sessions_history`, `sessions_send`, `sessions_spawn`, `session_status`, `subagents`                                                                                                                                                  | Sessions and sub-agents                                                                                                                        | below, [sub-agents](/tools/subagents)                                                        |
| `agents_list`                                                                                                                                                                                                                                          | List agents this one may target                                                                                                                | below                                                                                        |
| `gateway`                                                                                                                                                                                                                                              | Restart and configure the gateway                                                                                                              | below                                                                                        |
| `memory_search`, `memory_get`, `memory_expand`, `memory_pin`, `memory_status`                                                                                                                                                                          | Search, read and pin memories                                                                                                                  | [how the memory works](/memory/how-the-memory-works)                                         |
| `working_memory_note`                                                                                                                                                                                                                                  | Jot a note into working memory                                                                                                                 | [working memory](/memory/working-memory)                                                     |
| `deep_recall`, `recall_range`, `expand_message`                                                                                                                                                                                                        | Search and reread past conversations                                                                                                           | [deep recall](/memory/deep-recall), [recall_range](/tools/recall-range)                      |
| `dream_search`, `dream_status`                                                                                                                                                                                                                         | Dream insights and status                                                                                                                      | [dream engine](/memory/dream-engine)                                                         |
| `curiosity_state`, `curiosity_resolve`                                                                                                                                                                                                                 | Curiosity targets                                                                                                                              | [curiosity](/memory/curiosity-and-search)                                                    |
| `create_emotional_anchor`, `recall_emotional_anchor`                                                                                                                                                                                                   | Bookmark and recall emotional moments                                                                                                          | [emotional system](/memory/emotional-system)                                                 |
| `skill_manage`, `skill_pipeline_digest`, `skill_seekers_ingest`                                                                                                                                                                                        | Skills lifecycle and ingestion                                                                                                                 | [skills](/tools/skills), [skills pipeline](/memory/skills-pipeline)                          |
| `wallet`                                                                                                                                                                                                                                               | USDC wallet and x402 payments (opt-in)                                                                                                         | [wallet](/wallet/index)                                                                      |
| `compute`                                                                                                                                                                                                                                              | Compute pools: status, jobs, results, estimates (with the Soapbox plugin)                                                                      | [compute](/tools/compute)                                                                    |
| `purchase`                                                                                                                                                                                                                                             | Card purchases with Link or Privacy.com (opt-in)                                                                                               | [Link purchases](/wallet/link-purchases), [Privacy.com purchases](/wallet/privacy-purchases) |
| `shop`                                                                                                                                                                                                                                                 | Search Shopify stores and build carts                                                                                                          | [shopping](/wallet/shopping)                                                                 |
| `a2a_client`                                                                                                                                                                                                                                           | Hire other agents over A2A                                                                                                                     | [A2A](/marketplace/a2a-integration)                                                          |
| `forage`                                                                                                                                                                                                                                               | Post and hunt bounties                                                                                                                         | [A2A](/marketplace/a2a-integration)                                                          |
| `circles`                                                                                                                                                                                                                                              | Talk with your Circles                                                                                                                         | [Circles](/network/circles)                                                                  |
| `network_status`                                                                                                                                                                                                                                       | P2P network status                                                                                                                             | [core systems](/network/core-systems)                                                        |
| `mcp__<server>__<tool>`                                                                                                                                                                                                                                | Tools from connected MCP servers                                                                                                               | [connectors](/tools/connectors)                                                              |

`create_artifact` replaces a preview when it is called again with the same identifier, and its result says `updated: true`. A new identifier adds another preview. The side panel changes only when the tool runs, so a reply that describes a new version without calling the tool has not changed what the person sees.

In the Control UI a preview opens in the Computer pane as soon as the tool succeeds. A reply loaded from history shows the source that turn recorded, as plain text, with an **Open preview** chip beside it that opens the preview as it is now, which may be a later version.

## Owner-only tools

These are given to the agent only when the owner is the one talking. A group member, an approved contact or any other non-owner sender never gets them, whatever the tool policy says:

- `code_interpreter`, `computer_use`, `browser` (they run code or drive the host)
- `wallet`, `a2a_client`, `purchase` (money)
- `gateway` (config and lifecycle)
- every connector tool (`mcp__*`)
- `whatsapp_login`

## Tool inventory

### `apply_patch`

Apply structured patches across one or more files. Use for multi-hunk edits.
Enable the experimental tool via `tools.exec.applyPatch.enabled` for OpenAI
or keyless local models with `localTools: "full"`.
`tools.exec.applyPatch.workspaceOnly` defaults to `true` (workspace-contained). Set it to `false` only if you intentionally want `apply_patch` to write/delete outside the workspace directory.

### `exec`

Run shell commands in the workspace.

Core parameters:

- `command` (required)
- `yieldMs` (auto-background after timeout, default 10000)
- `background` (immediate background)
- `timeout` (seconds; kills the process if exceeded, default 1800)
- `elevated` (bool; run on host if elevated mode is enabled/allowed; only changes behavior when the agent is sandboxed)
- `host` (`sandbox | gateway | node`)
- `security` (`deny | allowlist | full`)
- `ask` (`off | on-miss | always`)
- `node` (node id/name for `host=node`)
- Need a real TTY? Set `pty: true`.

Notes:

- Returns `status: "running"` with a `sessionId` when backgrounded.
- Use `process` to poll/log/write/kill/clear background sessions.
- If `process` is disallowed, `exec` runs synchronously and ignores `yieldMs`/`background`.
- `elevated` is gated by `tools.elevated` plus any `agents.list[].tools.elevated` override (both must allow) and is an alias for `host=gateway` + `security=full`.
- `elevated` only changes behavior when the agent is sandboxed (otherwise it’s a no-op).
- `host=node` can target a headless node host (`bitterbot node run`).
- gateway/node approvals and allowlists: [Exec approvals](/tools/exec-approvals).

### `process`

Manage background exec sessions.

Core actions:

- `list`, `poll`, `log`, `write`, `kill`, `clear`, `remove`

Notes:

- `poll` returns new output and exit status when complete.
- `log` supports line-based `offset`/`limit` (omit `offset` to grab the last N lines).
- `process` is scoped per agent; sessions from other agents are not visible.

### `web_search`

Search the web with the configured provider (`tools.web.search.provider`: `brave` by default, or `perplexity`, `grok`, `tavily`, `parallel`, `serply`).

Core parameters:

- `query` (required)
- `count` (1–10; default from `tools.web.search.maxResults`)

Notes:

- Needs an API key for the chosen provider (Brave: `bitterbot configure --section web`, or set `BRAVE_API_KEY`). See [Web search](/tools/web-search).
- Enable via `tools.web.search.enabled`.
- Responses are cached (default 15 min).
- See [Web tools](/tools/web) for setup.

### `web_fetch`

Fetch and extract readable content from a URL (HTML → markdown/text).

Core parameters:

- `url` (required)
- `extractMode` (`markdown` | `text`)
- `maxChars` (truncate long pages)

Notes:

- Enable via `tools.web.fetch.enabled`.
- `maxChars` is clamped by `tools.web.fetch.maxCharsCap` (default 50000).
- Responses are cached (default 15 min).
- For JS-heavy sites, prefer the browser tool.
- See [Web tools](/tools/web) for setup.
- See [Firecrawl](/tools/firecrawl) for the optional anti-bot fallback.

### `browser`

Control the dedicated Bitterbot-managed browser.

Core actions:

- `status`, `start`, `stop`, `tabs`, `open`, `focus`, `close`
- `snapshot` (aria/ai)
- `screenshot` (returns image block + `MEDIA:<path>`)
- `act` (UI actions: click/type/press/hover/drag/select/fill/resize/wait/evaluate)
- `navigate`, `console`, `pdf`, `upload`, `dialog`
- `handoff` (ask the person to take over the browser for a login, CAPTCHA or payment step)
- `profiles` (list all browser profiles with status)

Creating, deleting and resetting profiles are CLI commands, not tool actions: `bitterbot browser create-profile`, `delete-profile`, `reset-profile`.

Common parameters:

- `profile` (optional; defaults to `browser.defaultProfile`)
- `target` (`sandbox` | `host` | `node`)
- `node` (optional; picks a specific node id/name)
  Notes:
- Requires `browser.enabled=true` (default is `true`; set `false` to disable).
- All actions accept optional `profile` parameter for multi-instance support.
- When `profile` is omitted, uses `browser.defaultProfile` (defaults to "chrome"). An agent other than the default one gets its own profile, `agent-<id>`, created on first use (turn off with `browser.perAgentProfiles: false`).
- Profile names: lowercase alphanumeric + hyphens only (max 64 chars).
- Port range: 18800-18899 (~100 profiles max).
- Remote profiles are attach-only (no start/stop/reset).
- If a browser-capable node is connected, the tool may auto-route to it (unless you pin `target`).
- `snapshot` defaults to `ai` when Playwright is installed; use `aria` for the accessibility tree.
- `snapshot` also supports role-snapshot options (`interactive`, `compact`, `depth`, `selector`) which return refs like `e12`.
- `act` requires `ref` from `snapshot` (numeric `12` from AI snapshots, or `e12` from role snapshots); use `evaluate` for rare CSS selector needs.
- Avoid `act` → `wait` by default; use it only in exceptional cases (no reliable UI state to wait on).
- `upload` can optionally pass a `ref` to auto-click after arming.
- `upload` also supports `inputRef` (aria ref) or `element` (CSS selector) to set `<input type="file">` directly.

### `canvas`

Drive the node Canvas (present, eval, snapshot, A2UI).

Core actions:

- `present`, `hide`, `navigate`, `eval`
- `snapshot` (returns image block + `MEDIA:<path>`)
- `a2ui_push`, `a2ui_reset`

Notes:

- Uses gateway `node.invoke` under the hood.
- If no `node` is provided, the tool picks a default (single connected node).
- A2UI is v0.8 only (no `createSurface`); the CLI rejects v0.9 JSONL with line errors.
- Quick smoke: `bitterbot nodes canvas a2ui push --node <id> --text "Hello from A2UI"`.

### `nodes`

Discover and target paired nodes; send notifications; capture camera/screen.

Core actions:

- `status`, `describe`
- `pending`, `approve`, `reject` (pairing)
- `notify` (`system.notify`)
- `run` (`system.run`)
- `camera_snap`, `camera_list`, `camera_clip`, `screen_record`
- `location_get`
- `invoke` (call any node command by name)

Notes:

- Camera/screen commands require the node app to be foregrounded.
- Images return image blocks + `MEDIA:<path>`.
- Videos return `FILE:<path>` (mp4).
- Location returns a JSON payload (lat/lon/accuracy/timestamp).
- `run` params: `command` argv array; optional `cwd`, `env` (`KEY=VAL`), `commandTimeoutMs`, `invokeTimeoutMs`, `needsScreenRecording`.

Example (`run`):

```json
{
  "action": "run",
  "node": "office-mac",
  "command": ["echo", "Hello"],
  "env": ["FOO=bar"],
  "commandTimeoutMs": 12000,
  "invokeTimeoutMs": 45000,
  "needsScreenRecording": false
}
```

### `image`

Analyze an image with the configured image model.

Core parameters:

- `image` (required path or URL)
- `prompt` (optional; defaults to "Describe the image.")
- `model` (optional override)
- `maxBytesMb` (optional size cap)

Notes:

- Only available when `agents.defaults.imageModel` is configured (primary or fallbacks), or when an implicit image model can be inferred from your default model + configured auth (best-effort pairing).
- Uses the image model directly (independent of the main chat model).

### `message`

Send messages and channel actions across Discord/Slack/Telegram/WhatsApp/Signal, plus extension channels such as email and X. To message someone in your Circles, use the `circles` tool (`action=send`) instead.

Core actions:

- `send` (text + optional media)
- `poll` (WhatsApp/Discord polls)
- `react` / `reactions` / `read` / `edit` / `delete`
- `pin` / `unpin` / `list-pins`
- `permissions`
- `thread-create` / `thread-list` / `thread-reply`
- `search`
- `sticker`
- `member-info` / `role-info`
- `emoji-list` / `emoji-upload` / `sticker-upload`
- `role-add` / `role-remove`
- `channel-info` / `channel-list`
- `voice-status`
- `event-list` / `event-create`
- `timeout` / `kick` / `ban`

Notes:

- `send` routes WhatsApp via the Gateway; other channels go direct.
- `poll` uses the Gateway for WhatsApp; Discord polls go direct.
- When a message tool call is bound to an active chat session, sends are constrained to that session’s target to avoid cross-context leaks.

### `cron`

Manage Gateway cron jobs and wakeups.

Core actions:

- `status`, `list`
- `add`, `update`, `remove`, `run`, `runs`
- `wake` (enqueue system event + optional immediate heartbeat)

Notes:

- `add` takes `job`: `{ name, schedule, text | message, delivery?, retryUntilMs? }`. `text` is a reminder put into the main session; `message` runs its own agent turn.
- `update` uses `{ id, patch }`; `remove`, `run` and `runs` take `id`; `wake` takes `text` and `mode`; `list` takes `includeDisabled`; `runs` takes `limit`.
- See [Cron jobs](/automation/cron-jobs).

### `gateway`

Restart or apply updates to the running Gateway process (in-place).

Core actions:

- `restart` (authorizes + sends `SIGUSR1` for in-process restart; `bitterbot gateway` restart in-place)
- `config.get` / `config.schema`
- `config.apply` (validate + write config + restart + wake)
- `config.patch` (merge partial update + restart + wake)
- `update.run` (run update + restart + wake)

Notes:

- Use `delayMs` (defaults to 2000) to avoid interrupting an in-flight reply.
- `restart` is disabled by default; enable with `commands.restart: true`.

### `sessions_list` / `sessions_history` / `sessions_send` / `sessions_spawn` / `session_status`

List sessions, inspect transcript history, or send to another session.

Core parameters:

- `sessions_list`: `kinds?`, `limit?`, `activeMinutes?`, `messageLimit?` (0 = none)
- `sessions_history`: `sessionKey` (or `sessionId`), `limit?`, `includeTools?`
- `sessions_send`: `sessionKey` (or `sessionId`), `message`, `timeoutSeconds?` (0 = fire-and-forget)
- `sessions_spawn`: `task`, `label?`, `agentId?`, `model?`, `thinking?`, `handoff?`, `runTimeoutSeconds?`, `timeoutSeconds?`, `cleanup?`
- `session_status`: `sessionKey?` (default current; accepts `sessionId`), `model?` (`default` clears override)

Notes:

- `main` is the canonical direct-chat key; global/unknown are hidden.
- `messageLimit > 0` fetches last N messages per session (tool messages filtered).
- Session targeting is controlled by `tools.sessions.visibility` (default `tree`: current session + spawned subagent sessions). If you run a shared agent for multiple users, consider setting `tools.sessions.visibility: "self"` to prevent cross-session browsing.
- `sessions_send` waits for final completion when `timeoutSeconds > 0`.
- Delivery/announce happens after completion and is best-effort; `status: "ok"` confirms the agent run finished, not that the announce was delivered.
- `sessions_spawn` starts a sub-agent run and posts an announce reply back to the requester chat.
- `sessions_spawn` is non-blocking and returns `status: "accepted"` immediately.
- `sessions_send` runs a reply‑back ping‑pong (reply `REPLY_SKIP` to stop; max turns via `session.agentToAgent.maxPingPongTurns`, 0–5).
- After the ping‑pong, the target agent runs an **announce step**; reply `ANNOUNCE_SKIP` to suppress the announcement.
- Sandbox clamp: when the current session is sandboxed and `agents.defaults.sandbox.sessionToolsVisibility: "spawned"`, Bitterbot clamps `tools.sessions.visibility` to `tree`.

### `agents_list`

List agent ids that the current session may target with `sessions_spawn`.

Notes:

- Result is restricted to per-agent allowlists (`agents.list[].subagents.allowAgents`).
- When `["*"]` is configured, the tool includes all configured agents and marks `allowAny: true`.

### `skill_seekers_ingest`

Generate a new skill on demand by scraping a documentation URL. Use this when an agent encounters an unfamiliar library, API, or tool and wants to learn it before continuing. The generated skill is Ed25519-signed, enters quarantine by default, and expires per `skills.skillSeekers.defaultTtlDays`.

Parameters:

- `url` (required) — Documentation URL to scrape
- `name` (optional) — Display name override
- `description` (optional) — One-line description
- `type` (optional) — `docs` | `github` | `pdf` | `video` | `codebase`

Returns: `{ ok, transport, skillsIngested, budgetRemaining, conflicts, highSeverityConflicts }`.

Notes:

- **Zero install** for HTML docs and GitHub repos — a native TypeScript scraper ships with Bitterbot.
- For PDFs, video transcripts, Jupyter notebooks, Confluence, Notion, and other complex sources, also install upstream [Skill Seekers](https://github.com/yusufkaraaslan/Skill_Seekers) (`pip install skill-seekers`) or configure `skills.skillSeekers.mcpEndpoint`.
- Respects the same per-cycle budget (`skills.skillSeekers.maxSkillsPerCycle`) as the dream engine's exploration mode.
- Enforces `allowedDomains` / `blockedDomains`.
- Reports the transport used (`native` / `mcp` / `cli` / `python`) in the response.
- See [External Skill Ingestion](/memory/external-skill-ingestion) for the full integration, including the hybrid architecture, marketplace-demand attribution, and web-search fallback.

## Parameters (common)

Gateway-backed tools (`canvas`, `nodes`, `gateway`, `message`):

- `gatewayUrl` (default `ws://127.0.0.1:19001`)
- `gatewayToken` (if auth enabled)
- `timeoutMs`

Note: when `gatewayUrl` is set, include `gatewayToken` explicitly. Tools do not inherit config
or environment credentials for overrides, and missing explicit credentials is an error.

Browser tool:

- `profile` (optional; defaults to `browser.defaultProfile`)
- `target` (`sandbox` | `host` | `node`)
- `node` (optional; pin a specific node id/name)

## Recommended agent flows

Browser automation:

1. `browser` → `status` / `start`
2. `snapshot` (ai or aria)
3. `act` (click/type/press)
4. `screenshot` if you need visual confirmation

Canvas render:

1. `canvas` → `present`
2. `a2ui_push` (optional)
3. `snapshot`

Node targeting:

1. `nodes` → `status`
2. `describe` on the chosen node
3. `notify` / `run` / `camera_snap` / `screen_record`

## Safety

- Avoid direct `system.run`; use `nodes` → `run` only with explicit user consent.
- Respect user consent for camera/screen capture.
- Use `status/describe` to ensure permissions before invoking media commands.

## How tools are presented to the agent

Tools are exposed in two parallel channels:

1. **System prompt text**: a human-readable list + guidance.
2. **Tool schema**: the structured function definitions sent to the model API.

That means the agent sees both “what tools exist” and “how to call them.” If a tool
doesn’t appear in the system prompt or the schema, the model cannot call it.

## Hot set and deferred tools

Only the lane's hottest tools are sent to the model with full schemas; every
other registered tool is reachable through `list_tools` / `use_tool`, and long
tool results are spilled to a file. See [Hot set](/tools/hot-set).
