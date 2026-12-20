---
summary: "Browser-based control UI for the Gateway (chat, nodes, config)"
read_when:
  - You want to operate the Gateway from a browser
  - You want Tailnet access without SSH tunnels
title: "Control UI"
---

# Control UI (browser)

The Control UI is a small **Vite + React** single-page app served by the Gateway:

- default: `http://127.0.0.1:19001` (served by the gateway; Vite on 5173 is the dev workflow)
- optional prefix: set `gateway.controlUi.basePath` (e.g. `/bitterbot`)

It speaks **directly to the Gateway WebSocket** on the same port.

## Quick open (local)

If the Gateway is running on the same computer, open:

- [http://127.0.0.1:19001](http://127.0.0.1:19001) (served by the gateway)

If the page fails to load, start the Gateway first: `bitterbot gateway`.

Auth is supplied during the WebSocket handshake via:

- `connect.params.auth.token`
- `connect.params.auth.password`
  The dashboard settings panel lets you store a token; passwords are not persisted.
  The onboarding wizard generates a gateway token by default, so paste it here on first connect.

## Device pairing (first connection)

When you connect to the Control UI from a new browser or device, the Gateway
requires a **one-time pairing approval** — even if you're on the same Tailnet
with `gateway.auth.allowTailscale: true`. This is a security measure to prevent
unauthorized access.

**What you'll see:** "disconnected (1008): pairing required"

**To approve the device:**

```bash
# List pending requests
bitterbot devices list

# Approve by request ID
bitterbot devices approve <requestId>
```

Once approved, the device is remembered and won't require re-approval unless
you revoke it with `bitterbot devices revoke --device <id> --role <role>`. See
[Devices CLI](/cli/devices) for token rotation and revocation.

**Notes:**

- Local connections (`127.0.0.1`) are auto-approved.
- Remote connections (LAN, Tailnet, etc.) require explicit approval.
- On a fresh remote gateway with `gateway.controlUi.bootstrapPairing: true` (or
  `BITTERBOT_BOOTSTRAP_PAIRING=1`, which the Fly, VPS and Compose setups set), the
  first Control UI that proves the gateway token is paired automatically, once,
  while no device is paired. See [Docker and always-on hosting](/platforms/docker).
- Each browser profile generates a unique device ID, so switching browsers or
  clearing browser data will require re-pairing.

## Recover work and review replies

Open **Needs you** in the chat header to see pending approvals, browser handoffs,
unsent messages, background replies and interrupted runs. The button appears
when something needs attention. **Computer → Activity** opens the same list.
A failed scheduled job links to its run history in **Automations**.

If a connection drops during Send, keep the window open. On reconnect, gateways
advertising `chat.delivery` can look up the original run without submitting a
second message. A missing receipt can mean the gateway restarted. **Delivery
unconfirmed** means you should check the chat and any external action before
trying again. Unconfirmed sends and file attachments only live in the current
window.

**Recover text drafts** is off by default. On a trusted device, open the menu
at the bottom of the sidebar to enable it. The browser can restore up to 50
unsent text drafts, each up to 64,000 characters, on the same gateway and
credential. It skips and removes copies older than 24 hours when it loads them.
Turning recovery off clears the saved copies. This requires a token and browser
support for Web Crypto. Anyone with access to the same browser profile and
credential can read the drafts. Reattach files before sending.

In a project conversation, **Ctrl+K** or **Cmd+K** searches that project's
titles and messages. Open a conversation outside a project for global search.
An older gateway that cannot confirm the filter shows only local project titles.
Project instructions, files and project chat history require an administrator.
The gateway checks the conversation's saved membership before using project
instructions and again when a queued reply starts. Project chats use the
current conversation, project instructions and read-only reference files.
They require an embedded model. Personal recall, workspace files, browser,
shell, messaging, scheduling and payment tools are unavailable in these chats.
The configured model provider still receives your message and project context.
Moving a chat carries its history with it. A transcript that has been in a
project stays excluded from personal indexing after removal. Moving a chat
does not erase facts or summaries learned before the move.

Raw memory, audit history, deletion previews and per-session usage reports
require `operator.admin`. Clients with only read or write access should hide
those views. The desktop's default owner connection already has this scope.

New uploads are checked against their saved content hash before use. A linked
or modified file is skipped. To replace it, remove the reference and upload
the new version. Older uploads lack hashes until you upload them again.

Expand a **memory result** to inspect snippets returned by a recorded search.
These are historical results. Other context may also have influenced the reply.
Administrators can select **Check saved memory** on eligible results. If the
agent still has one matching editable memory, use **Correct** or **Forget** and
review the effects before confirming. Earlier transcripts keep their original
text. Open **Manage memories** to investigate partial or changed matches.

Short numeric CSV replies can display a chart inline. Choose **View table** for
exact values or open the file card to download the data.

## What it can do (today)

- Chat with the model via Gateway WS (`chat.history`, `chat.send`, `chat.abort`, `chat.inject`)
- Chat layout: a 56px header with the conversation title (click it to rename, `sessions.patch`), a **Usage** button (context used, this conversation's cost, cache state, current 5-hour block) and the **Computer** toggle for the side panel. Replies are set directly on the page; your messages sit in a neutral bubble on the right. Under a finished reply, **Copy** and **Reply details** (time, prompt and reply tokens, cost when the ledger recorded one) appear on hover or keyboard focus. Code blocks carry a language label and a Copy button.
- The transcript follows a streaming reply only while you are within about 48px of the end. Scroll up and it stays put, with a **Jump to latest** button above the composer. Each conversation keeps its own unsent draft and reading position for the life of the window.
- Switch the conversation's model on the fly from the composer (`models.list`, `sessions.patch`): the model name next to the Send button opens a searchable catalog grouped by provider; picking a model applies a per-session override live (no gateway restart), and "Reset to default" returns the session to the node's configured default. Enter sends, Shift+Enter adds a line, and Send becomes Stop while a reply streams.
- Attach images to a message: use the **+** button in the composer, paste an image, or drop one anywhere on the chat. PNG, JPEG, WebP and GIF are accepted, up to 20 per message and 25 MB each. Images over 1 MB are scaled to at most 2048px on the long side and sent as JPEG, and one message carries about 5 MB of images in total; anything that does not fit, or is not an image, stays in the composer marked **Not attached** with the reason. An image can be sent with or without text, and the selected model must accept image input to read it. If a send fails, the text and images return to the composer.
- Pending approvals (spend, posts, new contacts, connector changes, shell commands, browser handoffs) appear as cards just above the composer. If the gateway connection drops mid-conversation, a banner there says so; the draft stays editable and Send waits for the connection.
- Models & Keys panel (Settings group): change the node default model (`models.setDefault`, applies next turn, no restart), see per-provider credential status including which source wins (profile vs env var vs config) and cooldown warnings (`models.auth.list`), test a key live before saving (`models.auth.test`), and add/rotate/delete keys (`models.auth.set`, `models.auth.delete`). Secrets are write-only: the UI never receives stored key material back.
- Stream tool calls + live tool output cards in Chat (agent events)
- Side panel ("Computer", opened from the chat header, or automatically on the preview when the agent makes or updates one with `create_artifact`; other tool calls do not open it; drag its left edge to resize): a **Browser** tab with a live view of the agent's page and a **Take over** control (see [Live view and take over](/tools/browser#live-view-and-take-over)), and a terminal view for shell commands. While the panel is open the window holds a tool output lease (`tools.output.subscribe`, `operator.admin`), so command output and file contents are shown there. The lease applies to that one connection: other clients and chat channels still get tool events without output unless the session runs at verbose `full`. One result is sent to every recipient of the run regardless: a successful `create_artifact` result, which holds the preview's id, title, type, version and revision hash and not its content. The panel opens from that receipt, so a new preview shows up while the panel is closed.
- Channels: WhatsApp/Telegram/Discord/Slack/Signal status + QR login + per-channel config (`channels.status`, `web.login.*`, `config.patch`)
- Channels on/off mid-session (`channels.update`): each account row has an enable/disable switch; the gateway flips the config flag and stops/starts just that account in-process - no gateway restart, other channels untouched. Channels the gateway host cannot run (wrong OS, missing binary like signal-cli) render greyed with the reason ("Requires a darwin gateway host...") via the `channelCapabilities` block in `channels.status`. Note the capability check reflects the GATEWAY host's OS, not the machine running the browser.
- Bundled channels (Telegram, WhatsApp, Discord, Slack, Signal, Email, X) appear on the Channels tab out of the box, even on a fresh node with nothing configured - registration is boot-time only and nothing connects until credentials exist and the account is enabled. Set `plugins.entries.<id>.enabled=false` to hide one. Twitch is bundled but opt-in (`plugins.entries.twitch.enabled=true`).
- Guided channel setup ("Set up" / "Edit setup" on each card): a per-channel credential form (Telegram bot token with BotFather help, Discord bot token, Slack bot + app tokens, Signal number/cli/daemon) with **Validate** - `channels.validate` probes the draft live against the provider without persisting anything - and **Save & Enable** - `channels.configure` writes the fields, hot-restarts just that channel, and returns a post-save probe. Redacted placeholders never overwrite stored secrets.
- QR device linking for WhatsApp AND Signal (`web.login.start` / `web.login.wait` now accept a `channel` param): the dialog renders the QR, waits for the phone scan, and brings the channel up. Signal drives `signal-cli link` under the hood and reports the linked number.
- Instances: presence list + refresh (`system-presence`)
- Sessions: list + per-session thinking/verbose overrides (`sessions.list`, `sessions.patch`)
- Cron jobs: list/add/run/enable/disable + run history (`cron.*`)
- Skills: status, enable/disable, install, API key updates (`skills.*`)
- Nodes: list + caps (`node.list`)
- Exec approvals: edit gateway or node allowlists + ask policy for `exec host=gateway/node` (`exec.approvals.*`)
- Config: view/edit `~/.bitterbot/bitterbot.json` (`config.get`, `config.set`)
- Config: apply + restart with validation (`config.apply`) and wake the last active session
- `config.patch` is restart-aware: it diffs the changed paths against the reload rules and only schedules a gateway restart when a changed path actually requires one (gateway/plugins/discovery/canvasHost). Hot and no-op paths (models, agents, per-channel prefixes) apply via the config watcher with `restart: null` and a `reload` summary in the response - no gateway blackout.
- Config writes include a base-hash guard to prevent clobbering concurrent edits
- Config schema + form rendering (`config.schema`, including plugin + channel schemas); Raw JSON editor remains available
- The Settings form shows the effective value of every labelled key: a key you have not set renders its real default and wears a `default` badge; a key in your file renders without one. Booleans are switches, enumerated values are drop-downs, numbers are number inputs, and `meta.*` is read-only. "Add setting" lists every labelled key that is unset and has no default (daily/weekly/monthly budgets, the four review policies, sandbox mode, wallet caps and so on); an added row stays empty until you set it. "Show advanced" reveals tuning and transport knobs. Deprecated keys are never offered, show read-only with the reason when your file still sets them, and are warned about at gateway start.
- Debug: status/health/models snapshots + event log + manual RPC calls (`status`, `health`, `models.list`)
- Logs: live tail of gateway file logs with filter/export (`logs.tail`)
- Update: run a package/git update + restart (`update.run`) with a restart report. In a container the update is refused; pull a newer image instead (VPS: `/opt/bitterbot/update.sh`, Fly: `fly deploy`)

Cron jobs panel notes:

- For isolated jobs, delivery defaults to announce summary. You can switch to none if you want internal-only runs.
- Channel/target fields appear when announce is selected.
- New job form includes a **Notify webhook** toggle (`notify` on the job).
- Gateway webhook posting requires both `notify: true` on the job and `cron.webhook` in config.
- Set `cron.webhookToken` to send a dedicated bearer token, if omitted the webhook is sent without an auth header.

## Chat behavior

- `chat.send` is **non-blocking**: it acks immediately with `{ runId, status: "started" }` and the response streams via `chat` events.
- Re-sending with the same `idempotencyKey` returns `{ status: "in_flight" }` while running, and `{ status: "ok" }` after completion.
- `chat.inject` appends an assistant note to the session transcript and broadcasts a `chat` event for UI-only updates (no agent run, no channel delivery).
- Stop:
  - Click **Stop** (calls `chat.abort`)
  - Type `/stop` (or `stop|esc|abort|wait|exit|interrupt`) to abort out-of-band
  - `chat.abort` supports `{ sessionKey }` (no `runId`) to abort all active runs for that session
- Abort partial retention:
  - When a run is aborted, partial assistant text can still be shown in the UI
  - Gateway persists aborted partial assistant text into transcript history when buffered output exists
  - Persisted entries include abort metadata so transcript consumers can tell abort partials from normal completion output

## Talking to the agent

Click the microphone in the chat box to talk instead of type. Voice mode keeps
listening until you click it again:

- When you stop talking (about a second of silence), what you said is turned into
  text and sent as a chat message.
- The reply is read aloud sentence by sentence as it streams in, so the agent starts
  talking before it has finished writing. Code blocks are skipped and links are
  read as "a link".
- Talk over it to interrupt: its voice stops and the run is stopped (`chat.abort`),
  and what you say next becomes the new message.

Speech to text uses the same providers as voice notes from chat apps: an OpenAI,
Groq, Deepgram or Google key, or whatever `tools.media.audio` names. Speech uses
your [text-to-speech](/tools/tts) settings; Edge TTS works with no key. The browser
asks for microphone access the first time, which needs `https` or `localhost`.

Voice mode uses `talk.transcribe` and `talk.speak`, which need `operator.write`.

## Tailnet access (recommended)

### Integrated Tailscale Serve (preferred)

Keep the Gateway on loopback and let Tailscale Serve proxy it with HTTPS:

```bash
bitterbot gateway --tailscale serve
```

Open:

- `https://<magicdns>/` (or your configured `gateway.controlUi.basePath`)

By default, Serve requests can authenticate via Tailscale identity headers
(`tailscale-user-login`) when `gateway.auth.allowTailscale` is `true`. Bitterbot
verifies the identity by resolving the `x-forwarded-for` address with
`tailscale whois` and matching it to the header, and only accepts these when the
request hits loopback with Tailscale’s `x-forwarded-*` headers. Set
`gateway.auth.allowTailscale: false` (or force `gateway.auth.mode: "password"`)
if you want to require a token/password even for Serve traffic.

### Bind to tailnet + token

```bash
bitterbot gateway --bind tailnet --token "$(openssl rand -hex 32)"
```

Then open:

- `http://<tailscale-ip>:19001/` (or your configured `gateway.controlUi.basePath`)

Paste the token into the UI settings (sent as `connect.params.auth.token`).

## Insecure HTTP

If you open the dashboard over plain HTTP (`http://<lan-ip>` or `http://<tailscale-ip>`),
the browser runs in a **non-secure context** and blocks WebCrypto. By default,
Bitterbot **blocks** Control UI connections without device identity.

**Recommended fix:** use HTTPS (Tailscale Serve) or open the UI locally:

- `https://<magicdns>/` (Serve)
- `http://127.0.0.1:19001/` (on the gateway host)

**Downgrade example (token-only over HTTP):**

```json5
{
  gateway: {
    controlUi: { allowInsecureAuth: true },
    bind: "tailnet",
    auth: { mode: "token", token: "replace-me" },
  },
}
```

This disables device identity + pairing for the Control UI (even on HTTPS). Use
only if you trust the network.

See [Tailscale](/gateway/tailscale) for HTTPS setup guidance.

## Building the UI

The Gateway serves static files from `dist/control-ui`. Build them with:

```bash
pnpm install # at the repo root, once
pnpm build
```

To serve the UI under a path prefix, set `gateway.controlUi.basePath` (for
example `/bitterbot`); the build itself uses relative asset URLs.

To run the Control UI locally:

```bash
pnpm install # at the repo root, once
cd desktop && pnpm dev
```

Then point the UI at your Gateway WS URL (e.g. `ws://127.0.0.1:19001`).

## Connecting to a remote Gateway

The Control UI is static files; the WebSocket target is derived from the page's
own origin, so when the gateway serves the UI (the default) there is nothing to
configure — local or over an SSH tunnel/Tailscale Serve, the UI always talks to
the gateway that served it.

To point a UI at a _different_ gateway, use the first-run screen: open the UI,
choose "Connect to a remote gateway", and enter the `ws(s)://` URL and token.
The values are stored in the browser's localStorage; clearing site data resets
them.

> A previous revision documented a `?gatewayUrl=` URL parameter. It was never
> implemented and has been removed from these docs; the first-run screen and
> the same-origin token handoff replace it.

For cross-origin dev setups (`pnpm dev:all`, Vite on 5173, gateway on 19001),
add the dev origin to `gateway.controlUi.allowedOrigins`:

```json5
{
  gateway: {
    controlUi: {
      allowedOrigins: ["http://localhost:5173"],
    },
  },
}
```

Remote access setup details: [Remote access](/gateway/remote).
