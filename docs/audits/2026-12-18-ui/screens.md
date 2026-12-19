# Screen-by-screen audit

[Decision brief](README.md) · [Finding IDs](findings.md) · [Research](research.md) · [Plan](plan.md)

## Scope and notation

The [navigation manifest](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/nav-manifest.ts) and [shell](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/layout/AppShell.tsx) resolve to Chat, four other work views and 18 Control Center views in six groups. Management is conditional. All 23 were rendered in both themes at six widths in populated, empty and primary-read failure states. This includes Management with its capability present. The screen checks do not exercise every nested button or live service.

Each entry links to the relevant renderer and a gateway or extension entry point at the pinned commit. A source link identifies where to start a change. Some features span several handlers. **Current** combines observed behavior and implementation review. **Change** is a design recommendation. **Verify** describes a future acceptance test. F numbers link the proposed work to the [evidence register](findings.md).

## Daily work

### 01 · Chat

[ChatView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/chat/ChatView.tsx) · [chat.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/chat.ts) · F01 F03 F11 F15

**Current** — Composer, model override, reply details, reasoning display when supplied, voice, attachments, streaming, Stop, find, history retry, jumps, unsent and uncertain delivery, and background replies. Table/chart switching and a small CSV output work well.

**Change** — The final sentence can outrun the evidence. Keep the reading column. Add a compact result row with affected items and source links only when relevant. Offer a visible draft-only action before running generated work.

**Verify** — Switch chats mid-run, receive a late result and retry after disconnect. Each output opens its own source chat and retains the newer draft. A stale file must not look current.

### 02 · Memory

[MemoryView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/memory/MemoryView.tsx) · [memory.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/memory.ts) · F04

**Current** — Own memories and indexed excerpts, text search, detail, correction and forget preview, export, settled facts, learned preferences, audit and Practices. Scope, retire, restore and merge are distinct operations.

**Change** — The difference between a remembered statement, settled fact, source file and standing practice requires too much reading. Put source, effective scope and last inclusion on each row. Replace Export everything with a contents and exclusions review.

**Verify** — Retire a fact and correct a linked statement. Preview affected links, preserve history, explain residual copies and prevent guest or project access to personal evidence.

### 03 · Automations

[CronView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/cron/CronView.tsx) · [cron.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/cron.ts) · F07 F14 F15

**Current** — Scheduled jobs with enable, run, remove, delivery and history. Monitors can check pages or APIs. Tasks lists longer work across chats with stop controls.

**Change** — The setup form dominates even when a job has failed. Lead with the next run and exceptions. Add From this chat, a simple schedule builder, preflight result and a collapsed advanced cron editor.

**Verify** — Refuse a save, repair a failing provider and resume the intended version. Keep the form and prove exactly one delivery to the chosen destination.

### 04 · Files

[WorkspaceView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/workspace/WorkspaceView.tsx) · [workspace.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/workspace.ts) · F13

**Current** — Workspace tree, filter, tabs, breadcrumbs, syntax view and editing, quick open, regex and case-sensitive search, refresh, change events, copy and Computer files pane.

**Change** — The blank selection pane helps with shortcuts but does not connect a file to an agent change. Offer Recent changes grouped by task, Compare and Open originating chat. Distinguish workspace files, extracted attachments and project references.

**Verify** — Race a dirty tab with a remote edit. Both versions survive. Test rename or disappearance, binary content, large files and narrow navigation.

### 05 · Circles

[CirclesView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/circles/CirclesView.tsx) · [circles.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/circles.ts) · F09 F12 F15

**Current** — Human-led threads, search, pinning, reactions, templates, people, invitations, private drafts and a shared canvas. Chat, Canvas and Members switch to separate views at phone width.

**Change** — A small shared space can expose a rail, chat toolbar, private assistant and canvas tools simultaneously. Default to the thread with one visible next action. Make Private, Pending and Published persistent audience labels.

**Verify** — Start from a template, draft privately, redact and publish a decision. Verify what a second member sees and that dismissed or stale drafts do not publish.

## Agent

### 06 · Agents

[AgentsView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/agents/AgentsView.tsx) · [agents.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/agents.ts) · F01 F13

**Current** — Select an agent, inspect model and workspace, review identity, agent-maintained memory, operating procedures and other files. Editable files support save and cancel.

**Change** — File groups speak to maintainers. Add a plain summary of this agent’s effective model, skills, memory and execution permissions, each linking to its actual owner. Make manual edits visually distinct from automatic updates.

**Verify** — Changing agent with a dirty document prompts a safe choice. A protected file never appears editable. Stale writes receive comparison and recovery.

### 07 · Skills

[SkillsView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/skills/SkillsView.tsx) · [skills.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/skills.ts) · F06

**Current** — Installed filters, readiness, enablement, prerequisites, key entry, metrics, per-agent allowlist, Incoming, import, quarantine and peer decisions, editor, validation, publication, Trust settings and Evolution.

**Change** — The skills list is legible but a user must connect origin, permissions and evidence. Add a review sheet per version with capabilities, changed files, checks, model coverage, canary status and local reversal options.

**Verify** — Preview a quarantined update and compare to the incumbent. Test failure, unavailable evidence, model drift and rollback. Keyboard users can leave every editor and overlay.

### 08 · Connectors

[ConnectorsView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/connectors/ConnectorsView.tsx) · [MCP extension](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/extensions/mcp/index.ts) · F05

**Current** — Local program or remote MCP server, optional key or sign-in, tool list, read/write classification, refresh, sign-out, removal and connector-wide trust.

**Change** — New connections compete with existing connections. Put connected accounts and effective scope first. Move setup behind Add. Preview changed capabilities at refresh and before trusting writes.

**Verify** — Approving one operation cannot grant standing access. A sign-in failure preserves non-secret inputs. Removing a connector updates the next task’s capability summary.

### 09 · Curiosity

[CuriosityView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/curiosity/CuriosityView.tsx) · [curiosity.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/curiosity.ts) · F04

**Current** — Exploration state, daily questions, learned count, cost, run now, pause/resume, submit/dismiss a question, sourced findings and refused prompts.

**Change** — Allocated budget and learning are visible, but the reason to care is in another conversation. Add source date, origin of the question and evidence of subsequent use. Distinguish queued, researched, included and user-confirmed.

**Verify** — Queue a question, reach a budget limit, pause and resume. Explain next eligible time and show an actual source when a finding is later used.

### 10 · Dreams

[DreamsView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/dreams/DreamsView.tsx) · [dream.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/dream.ts) · F04

**Current** — Embedded dashboard with Status, Utility, History, Analytics, Emotional, Curiosity, Retrieval and Live. Earnings and Forage are conditional. Trigger Dream is an operator action.

**Change** — The first view leads with counts and internal state. Lead with what changed, what was skipped, model cost and what later proved useful. Keep raw cycle detail for diagnosis. Explain mood as internal state.

**Verify** — Compare a skipped cycle, a cost-free maintenance cycle, a failed model call and a promoted insight. No success claim for an unverified idea. Keep focus and theme inside the frame.

## Models and usage

### 11 · Models & Keys

[ModelsView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/models/ModelsView.tsx) · [models-auth.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/models-auth.ts) · F04

**Current** — Search and set a default model, inspect active credential source, add a key or token, test, rotate and remove where allowed. Chat can override the default or reset it.

**Change** — Present model readiness by intended task, account source, local/cloud routing, vision, tool capability and price coverage. Carry a provider failure straight to the affected row.

**Verify** — Test missing key, environment override, expired key and an unpriced local model. A default change leaves explicit chat overrides intact. Never show the secret in logs or results.

### 12 · Usage

[UsageView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/usage/UsageView.tsx) · [usage.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/usage.ts) · F15

**Current** — Date windows, Overview, Models, Features, Sessions and Live. Cost by model, feature, task and outcome, energy estimates, budget alerts, cache, burn, price origin, explanations and what-if comparisons.

**Change** — At desktop width seven summary cards compete. On a phone the chart and outcomes start low. Lead with total, budget remaining and the change driver. Split estimates from reports. Let the user inspect one expensive run.

**Verify** — Navigate from a spike to the right run and back with filters intact. Missing price stays unknown. Simulations are labeled and cannot change the default model.

## Channels and network

### 13 · Channels

[ChannelsView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/channels/ChannelsView.tsx) · [channels.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/channels.ts) · F09 F14

**Current** — Provider status, last traffic, expand, probe all, account configuration and update, validation, QR pairing where supported and logout. Features follow gateway capabilities.

**Change** — A green connection does not prove delivery. Show account, recipient scope and last verified round trip separately. Add guided diagnostics and a clearly addressed optional test.

**Verify** — Check a QR timeout, invalid credential, incoming-only setup and a revoked account. No message goes out merely to inspect connectivity.

### 14 · Nodes

[NodesView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/nodes/NodesView.tsx) · [nodes.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/nodes.ts) · F01

**Current** — Connected and paired node information, platform and commands, pending pairing events, approve and reject. Long command lists collapse to a remainder count.

**Change** — Explain the device and capabilities being approved, show all commands on demand, and expose a verifiable identity and where to remove access. Avoid conflating a device with a network peer.

**Verify** — Test two devices with the same name and an expired pairing request. A decision applies only to the selected request. Show disconnected and unpaired states separately.

### 15 · P2P Network

[P2pDashboard](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/p2p/P2pDashboard.tsx) · [skills.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/skills.ts) · F05

**Current** — Mesh switch with restart indication, peer map and ID, skill exchange counts, contributions, network census, historical growth, diagnostics and link to Compute.

**Change** — Keep the recent split. Give a concise reason for offline, disabled, waiting for census and no discovered peers. Explain what the mesh shares before restart. Link quarantine to Incoming.

**Verify** — Simulate a missing sidecar, zero peers and stale census. No zero count masquerades as a healthy sample. Return from Compute without losing diagnostic context.

### 16 · Compute

[ComputeView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/compute/ComputeView.tsx) · [soapbox.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/soapbox.ts) · F10 F15

**Current** — Buyer/operator setup, profiles, runtime and wallet setup, workloads, worker resources and pause, quotes, payment states, temporary artifacts, peer access, batch distribution, cancellation, results and receipts.

**Change** — Role separation is a strength. Keep Overview, Peer access and Batches. Make role, resource route, input exposure, price unit, eligibility and retention explicit before submit. Label what a paused worker still runs.

**Verify** — Try a grant in one direction, stale capacity, paused worker, partial batch, missing model and expired quote. Verify job completion, settlement and refund independently.

## Money

### 17 · Wallet

[WalletView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/wallet/WalletView.tsx) · [wallet.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/wallet.ts) · F10

**Current** — Disabled or incomplete setup, balance and activity, testnet indicator, crypto details, copy address, explorer and funding route. Extra funding page is separate.

**Change** — Explain which account pays, how this balance differs from the compute account, available funds, network and fee treatment. Deep-link pending decisions and spending rules. Keep test state prominent through external handoff.

**Verify** — Check disabled, missing credentials, wrong network and an unverified return. Never infer a completed top-up from an open widget or display stale data as zero.

### 18 · Spend Grants

[SpendGrantsView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/spend-grants/SpendGrantsView.tsx) · [spend-grants.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/spend-grants.ts) · F02 F06 F12

**Current** — Policy enablement, pending requests, high-value step-up dialog, allowance, optional per-charge cap, period, expiry and revoke.

**Change** — The highest-risk policy toggle is prominent and the authorization form is dense. Put pending decisions before policy administration. Always show the source task and effective scope. Preview the grant as a sentence.

**Verify** — Check wildcard, fractional period, per-payment ceiling, expiry, revocation, changed payee, threshold boundary and duplicate approvals.

## Safety

### 19 · Active Guards

[ActiveGuardsView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/guards/ActiveGuardsView.tsx) · [guards.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/guards.ts) · F01 F12

**Current** — Registered pre-action interceptors, live interventions, historical records, outcome/latency metrics and conditional recovery actions such as clearing strikes or promoting a candidate.

**Change** — Technical registration status is hard to read. Group by protected action and effective state, link to the affected run and explain the consequence of re-enabling a guard. Keep raw identifiers secondary.

**Verify** — A blocked action shows what happened and a safe alternative. Separate a never-fired guard from a disabled or failing one. A disconnected feed shows its last update.

## System

### 20 · Overview

[OverviewView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/overview/OverviewView.tsx) · [health.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/health.ts) · F04 F15

**Current** — Setup checklist, gateway connection, uptime, version, platform, channel health, spend, repairs, temperament, update status and environment-dependent start/restart/shutdown.

**Change** — The operator sees many independent panels. Summarize Ready, Needs attention or Offline with reason and next step. Link to the failing check. De-emphasize static build metadata.

**Verify** — Test clean install, missing model, upgrade mismatch, pending repair, failed start and reconnect. Do not offer unsupported environment controls. Preserve interrupted work.

### 21 · Settings

[ConfigView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/config/ConfigView.tsx) · [config.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/config.ts) · F05 F13

**Current** — Schema-driven fields, search, advanced and added keys, defaults, dirty count, reload rules and restart badges, raw JSON, refresh, patch and full apply with base hash.

**Change** — Before saving, show only changed values, the affected subsystems and restart consequences, with secrets masked. Reconcile dirty state between form, raw editor and external updates.

**Verify** — Switch modes and refresh with edits. On a stale hash keep unsaved values and show a comparison. Validate and restore focus to the first invalid field.

### 22 · Logs

[LogsView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/logs/LogsView.tsx) · [logs.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/logs.ts) · F15

**Current** — Gateway tail, free-text filter, severity toggles, auto-scroll and clear display.

**Change** — Add follow/pause with unseen count, time range, run filter and a redacted diagnostic copy preview. Label Clear view to remove ambiguity about retention.

**Verify** — Simulate a burst while reading old entries. Keep scroll position and filters, distinguish no entries from no matches and test redaction against synthetic secrets.

### 23 · Management

[ManagementView](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/management/ManagementView.tsx) · [management.ts](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/server-methods/management.ts) · F15

**Current** — Feature-gated network dashboard, separate tab option, Overview, Model Usage, Peers, Anomalies and Economics. Includes network health, counts, history and reports.

**Change** — Separate this network-wide view from the owner’s usage. Show source, denominator, freshness and missing reporters, with a link from anomalies to relevant evidence.

**Verify** — When capability disappears remove access and cached content. Test absent telemetry, delayed reports, narrow tables and the independent dashboard URL.

## Entry points and secondary surfaces

**B** indicates a targeted browser example in addition to route coverage. **S** indicates supporting source review. A row can mix inspected steps and source-only branches. External systems, protected actions and native behavior still need integration testing.

| Surface                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Current behavior and quality judgment                                                                                                                                                                                                                                                   | Next action and test                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B · [FirstRun](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/first-run/FirstRun.tsx)                                                                                                                                                                                                                                                                                                                                                        | A same-origin handoff normally skips credentials. The fallback mixes Docker, source and installer advice above and below URL/token fields. At 390 px the explanatory copy competes with Connect.                                                                                        | Identify Local gateway or Remote gateway first. Keep connection inputs high. Expand instructions by installation method. Simulate denied handoff, expired token, blocked local process and bad URL. Keep secrets masked.                                     |
| B · [Setup](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/setup/SetupWizard.tsx) and [step renderer](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/setup/SetupStepView.tsx)                                                                                                                                                                               | Select and doctor examples rendered. Notes, multiple selection, sensitive text, confirmation, progress, action, first reply, service and completion states are supported. The wizard uses setup-scoped access and can fall back to an admin connection.                                 | Apply F04 and F09. Show which checks block progress, Retry this step and what can wait. Keep non-sensitive choices on failure. Check re-entry, setup expiry, cancel and service restart.                                                                     |
| B · [Sidebar](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/layout/Sidebar.tsx), footer and Control Center                                                                                                                                                                                                                                                                                                                                  | The main split is easy to learn. Two rails on desktop consume useful width. On narrow screens a drawer and destination menu replace them. Theme, version, help, reply cost and draft recovery live in the footer.                                                                       | Preserve placement. Allow a condensed rail for dense operator work, keep the selected section visible and restore focus to the opener after overlays. Test full navigation by keyboard with both rails hidden.                                               |
| B · [Conversation list](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/layout/ConversationList.tsx), [search](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/layout/CommandPalette.tsx) and find                                                                                                                                                            | Recency, rename, pin, archive/restore, project assignment, confirmed delete, title and message search, project scoping, highlighting and title-only fallback. Find in chat is limited to loaded messages.                                                                               | Show search range and scope, distinguish partial results from no result. Offer Continue in older history and filters for files, approvals and unfinished work once permission-aware indexing exists. Never mix private text into a Circle query.             |
| B · [Projects](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/layout/Projects.tsx)                                                                                                                                                                                                                                                                                                                                                           | Instructions and reference files have different commit timing. TXT, Markdown and CSV use a small total budget. Project settings explain personal memory and computer restrictions.                                                                                                      | Show a quota meter, immediate file changes and pending instruction changes separately. Preview what will follow a moved chat. Test removing a file during a run, pinned chats and an older gateway lacking project support.                                  |
| B · [Documents](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/lib/documents.ts), attachments and results                                                                                                                                                                                                                                                                                                                                               | Picker, paste/drop, image chips, attachment errors, CSV table/chart, preview, move to draft and download. TXT, CSV, MD, PDF, DOCX and XLSX become text. Code limits include 5 MB, 40 PDF pages and 64,000 text characters.                                                              | Preview included text, excluded media, rows and pages before send. Offer a smaller range on failure. Keep unreadable items individually removable. Test scanned, corrupt, over-limit and duplicate files, attachment-only messages and a retry after reload. |
| S · [Voice session](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/lib/voice/voice-session.ts)                                                                                                                                                                                                                                                                                                                                                          | The composer toggle coordinates recognition, speech, interruption and the gateway voice mode. It sits near the model selector and Send.                                                                                                                                                 | Persistent listening, processing, speaking, muted and disconnected states. Provide captions, keyboard stop and a text fallback. Verify mic denial, interruption, session change, sensitive speech and device removal.                                        |
| B/S · [Computer](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/chat/ToolCallPanel.tsx)                                                                                                                                                                                                                                                                                                                                                      | Tools supports previous/next, live following and tool-specific output for commands, files, changes, search, crawl, code, browser, questions, completion and generic tools. Browser, Tasks, Files, Activity and conditional Artifact share the pane.                                     | Keep expert logs collapsed beneath goal, current step and affected item. Distinguish current chat from all chats at the tab title. Show a paused-follow indicator. Test skipped events and stop during a long stream.                                        |
| S · [Live browser](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/chat/BrowserLiveView.tsx), [teaching](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/chat/BrowserTeaching.tsx) and [replays](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/chat/BrowserReplays.tsx)     | Take over, hand back, demonstration goal/outcome, draft, check, stage, activate and delete, plus frame replay. Browser handoff already has a separate review card.                                                                                                                      | Keep origin, controller and capture state visible. Distinguish live from recorded with words. Explain what leaves the machine on activation. Test redacted moments, stale draft checks, permission loss and interrupted takeover.                            |
| B/S · [Attention](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/chat/AttentionInbox.tsx), [review](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/chat/ReviewRequests.tsx) and [activity](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/chat/ActivityPanel.tsx)          | The current queue combines failed or uncertain messages, run status, job warnings and pending reviews. Review types include commands, takeover, first contact, posts, connector changes and spends. Activity records results, payments and browser replay links.                        | Keep the domain-specific decisions. Unify location and terminology. Replace generic send confirmation with the actual action, amount or destination. Check competing reviewers, stale quotes, revoked role and an already-resolved item.                     |
| B/S · [Memory evidence](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/chat/MemorySources.tsx) and [Practices](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/memory/PracticesSection.tsx)                                                                                                                                                                  | Reply excerpts represent a search result at that time. Owner edit or forget requires an exact current match and a preview. Practice use counters measure inclusion. Source files and prior transcript copies have distinct retention.                                                   | Let users say “Irrelevant here” without deleting history. Explain correction impact and show a future example. Keep “included”, “followed” and “confirmed useful” separate. Check ambiguous duplicates and changed preview plans.                            |
| B/S · [Invite page](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/deploy/guest-page/index.html), [trust](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/circles/InviteTrustPrompt.tsx), [members](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/circles/CircleMembers.tsx)                               | Verified, recently expired and missing invites were rendered. The app handles local names, unknown signers, personal vs shared names, member removal and shared balances. Removal already warns about local effect.                                                                     | Keep the local-removal warning. Validate collision, frozen group and differing membership views across nodes. Align the signed invite page and app wording. Never treat signature validity as knowledge of the person.                                       |
| S · [Private assistant](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/circles/PrivateAssistant.tsx), [tools](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/circles/AssistantTools.tsx) and pending outbound                                                                                                                                               | Off, request-only or proactive assistance. Conversation range, private prompt, draft edits and redaction, source/search, recurring draft actions, feedback and outbound approval are separate.                                                                                          | Put the audience immediately above Publish and preview exact shared content. Show next run, source scope and stop for a weekly draft. Test when the active Circle changes while a draft is generating.                                                       |
| S · [Shared canvas](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/circles/CircleCanvas.tsx), [work cards](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/circles/WorkCards.tsx), [study](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/circles/StudyLens.tsx)            | Notes, diagrams, proposals, polls/decisions, tasks, due dates, study guides, private quizzes, reviews and live card activity. Templates and additional card types can overwhelm first use.                                                                                              | Start with Note, Decide and Assign. Reveal specialized formats in context. Make shared votes, ownership and private quiz feedback unmistakable. Verify stale history, frozen state, ties, offline contributions and keyboard alternatives to drag.           |
| S · [Circle package catalog](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/circles/SkillCatalog.tsx) and [skill editor](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/skills/SkillEditor.tsx)                                                                                                                                                             | Catalog inspection, differences, evidence, policy, evaluation, adoption, replacement, fork, rollback and publication coexist with general skill validation, workspace vs managed storage, registry upload and P2P broadcast.                                                            | Add one source and audience summary across flows. Differentiate private save, Circle release and broader publishing. Show which version will run, who can obtain it and what a rollback leaves behind. Test a rejected upgrade and retained pin.             |
| S · [Evolution](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/skills/EvolutionPanel.tsx) and [incoming skills](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/skills/IncomingPanel.tsx)                                                                                                                                                                    | Evolution exposes gates, reads, success counts, model changes and canary information. Incoming has quarantine, import, accept, reject and peer-level actions.                                                                                                                           | Separate “works on this benchmark” from “helped you here”. Show held, rejected and rolled-back reasons. Test no evidence, inadequate sample, failed validation and an accepted version later withdrawn.                                                      |
| B/S · [Compute setup](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/compute/ComputeSetup.tsx), [peer batch](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/compute/MeshPanel.tsx) and [payments](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/components/compute/PaymentPanel.tsx) | The operator path offers resources. The buyer path submits work. Local peer grants are directional. Separate test credits, Base Sepolia test USDC, unpriced peer work and the agent wallet are easy to conflate.                                                                        | Explain the selected path above the form. Show peer, pool/project, workload, data leaving, storage life, quote expiry, cancel outcome and receipt. Check inactive membership, stale quote, missing runtime, variable capacity and partial results.           |
| B/S · [Lightweight phone UI](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/mobile-ui-page.ts), [funding](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/gateway/wallet-funding-page.ts) and [canvas](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/canvas-host/server.ts)                                                                            | These have different visual and lifecycle conventions. The default canvas has diagnostic controls. [A2UI](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/src/canvas-host/a2ui/index.html) and generated previews depend on their host. | Apply F08 and F10. Match status, error and action vocabulary. Clearly identify a bridge test page. Test unavailable host and inaccessible or missing output. Avoid implying mobile chat has the full app’s review UI.                                        |
| S · [Tauri](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/src-tauri/src/main.rs), [deep links](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/desktop/renderer/src/lib/deep-link.ts), updates and OAuth return                                                                                                                                                                                                     | The native tray provides Show and Quit, close can hide the window, and links can open an existing process. Gateway updates and native updates have different owners. MCP and Chutes have standalone callback messages.                                                                  | Explain that work can continue when hidden. Show safe quit impact and a route back after an update or sign-in. Test cold and warm links, multiple instances, failed OAuth, invalid invite, stale bundle and restart with work in progress.                   |

## Capability boundaries

The renderer does not expose one dedicated page for every backend subsystem. That is reasonable. [Runtime architecture](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/docs/reference/agent-runtime.md), [memory behavior](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/README.md#L171), [limitations](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/LIMITATIONS.md) and [compute controls](https://github.com/Bitterbot-AI/bitterbot-desktop/blob/fcfc47f2a2712357cd051c18514c53af15075967/docs/tools/compute.md) should inform the following choices.

- Surface the effect of consolidation, retention, curiosity research, dream work, identity and temperament through evidence and controls. Keep internal oscillator, embedding, emotional and scoring details in diagnostics. Use effective configuration and observed cycles. Avoid promising a cycle always runs on a fixed clock.
- Distinguish agent tools and protocol capabilities such as A2A, ACP, OpenAI-compatible endpoints, marketplace orders, x402, bounties and delegated purchases from exposed desktop actions. Show enabled routes, principal, last use and relevant review in Overview, Agents or Activity. Add a dedicated screen only after observed repeated work justifies it.
- Channel adapters and platform-specific pairing operate through shared Channels and Nodes. A Telegram fixture does not establish live behavior for WhatsApp, Discord, Signal, Slack, iMessage or other plugins. Require per-adapter acceptance on enabled platforms. Keep unsupported operations explicitly labeled.
- Native operating-system permissions, arbitrary user-generated canvases, installed plugins, external provider pages and terminal-only workflows have no fixed exhaustive screen list. Treat their transitions as integration contracts. The finite route matrix covers the first-party renderer, with the additional page and source checks above.
