<p align="center">
  <img src="https://raw.githubusercontent.com/Bitterbot-AI/bitterbot-desktop/main/docs/public/Bitterbot_logo.svg" alt="Bitterbot logo" width="72">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Bitterbot-AI/bitterbot-desktop/main/docs/public/bitterbot-title-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/Bitterbot-AI/bitterbot-desktop/main/docs/public/bitterbot-title-light.svg">
    <img src="https://raw.githubusercontent.com/Bitterbot-AI/bitterbot-desktop/main/docs/public/bitterbot-title-light.svg" alt="bitterbot" height="48">
  </picture>
</p>

<p align="center">
  <strong>Your AI should belong to you.</strong><br>
  A personal agent with living memory, a dream engine, tested skills, and optional community compute.<br>
  Open source. Your hardware. Your choice of model.
</p>

<p align="center">
  <a href="https://github.com/Bitterbot-AI/bitterbot-desktop/releases"><img src="https://img.shields.io/github/v/release/Bitterbot-AI/bitterbot-desktop?filter=v*&label=version&color=7c3aed&style=flat-square" alt="Version"></a>
  <a href="https://www.npmjs.com/package/bitterbot"><img src="https://img.shields.io/npm/v/bitterbot?label=npm&color=8b5cf6&style=flat-square" alt="npm"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-a855f7?style=flat-square" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/npm%20launcher-node%20%E2%89%A5%2018-c084fc?style=flat-square&logo=node.js&logoColor=white" alt="npm launcher: Node >= 18 (the installer needs no Node)">
  <img src="https://img.shields.io/badge/platform-macOS%20%C2%B7%20Linux%20%C2%B7%20WSL2-9333ea?style=flat-square" alt="macOS, Linux, Windows through WSL2">
  <a href="https://x.com/Bitterbot_AI"><img src="https://img.shields.io/badge/@Bitterbot__AI-000000?style=flat-square&logo=x&logoColor=white" alt="X / Twitter"></a>
</p>

<p align="center">
  <a href="#quick-start">Get started</a> ·
  <a href="#memory-that-builds-on-your-history">Memory</a> ·
  <a href="#learned-skills-have-to-earn-their-place">Learning</a> ·
  <a href="#your-people-their-agents">Circles</a> ·
  <a href="#soapbox-compute">Soapbox Compute</a> ·
  <a href="#what-to-expect-today">Project status</a> ·
  <a href="docs/">Docs</a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/Bitterbot-AI/bitterbot-desktop/main/docs/public/bitterbot-hero.gif" alt="Bitterbot in action: chat with your agent and explore its Dream Engine" width="880">
</p>

**Build a history with your AI. Keep what it learns.**

Bitterbot runs on your machine, remembers context across conversations, and works through a real browser, code execution, and the chat apps you already use. Give it a project, return with a new decision, and continue with the context it has retained.

Between conversations, it **dreams**: consolidating memories, preparing grounded briefs, and feeding a learning pipeline that proposes and tests reusable skills. Through **Circles**, you can connect with people you know and their independently owned agents.

With [Soapbox Compute](#soapbox-compute), your agent can draw on donated CPUs and GPUs for parts of a complex task. You can also share spare capacity with people you choose or donate it to the whole network.

Your agent's memory, identity, and skills live in files and SQLite on your disk. Inspect them. Back them up. Choose a different supported model. Modify the code. **The history you build stays under your control.**

Meta's Muse and OpenAI's dots made the persistent personal agent mainstream: an AI that remembers you and keeps working after you close the app. Bitterbot is the same idea, built to be yours. It runs on your machine, its memory is plain files you can read and correct, you choose the model, and it's MIT-licensed.

## Put it to work

Start with a task you already do. These are example requests to try after configuring the relevant tools and channels:

| Bring it into your day     | Try asking                                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **Research with context**  | “Compare these three services against the requirements we discussed. Save the sources and flag what you couldn't verify.” |
| **Work on real files**     | “Read this CSV, check the totals, and write a report explaining the discrepancies.”                                       |
| **Pick up a project**      | “What did we decide last time, what's still open, and what should I work on next?”                                        |
| **Plan a sprint**          | “Group these public issues by topic, flag likely duplicates, and suggest a specialist for each group.”                    |
| **Prepare recurring work** | “Every Friday at 4 PM in my timezone, summarize this project's open tasks and send me the report on Telegram.”            |

Talk through the **Control UI, WhatsApp, Telegram, Discord, Signal, Slack, or email**. Browser automation, code tools, scheduled jobs, and durable tasks give the agent ways to act on those conversations. Background work runs while the gateway is running.

[Explore the tools](docs/tools/) · [Connect a chat app](docs/channels/index.md) · [Long-horizon tasks](docs/agents/long-horizon.md)

## Quick Start

**Existing server.** Open the Control UI URL supplied by your operator over HTTPS or a [local SSH tunnel](docs/gateway/remote.md). Sign in to that gateway. Skip local installation and onboarding.

**This computer.** On macOS (Apple silicon or Intel) or Linux (x64/arm64), paste this command into a terminal to install Bitterbot and start setup.

```bash
curl -fsSL https://github.com/Bitterbot-AI/bitterbot-desktop/releases/latest/download/install.sh | bash
```

It downloads a signed release with its own Node runtime (no system Node or `sudo` required), verifies it, and runs the setup wizard, which asks for a model key, offers web search, and opens the Control UI at **[http://127.0.0.1:19001](http://127.0.0.1:19001)**. What it verifies, and how to pin, roll back, or remove: [install script guide](docs/start/install-script.md).

**Windows:** open **PowerShell** (not Ubuntu/WSL) and run this. It installs inside WSL2 for you (no administrator rights needed once WSL2 is set up):

```powershell
irm https://raw.githubusercontent.com/Bitterbot-AI/bitterbot-desktop/main/scripts/install.ps1 | iex
```

Already in an Ubuntu/WSL terminal? Use the macOS/Linux line instead, and run it from your Linux home (`cd ~`), not from `/mnt/c`.

**Server deployment (Docker).** Run on the server. The compose file is attached to every release:

```bash
mkdir bitterbot && cd bitterbot
curl -fsSLO https://github.com/Bitterbot-AI/bitterbot-desktop/releases/latest/download/docker-compose.yml
docker compose up -d
```

Get the gateway token with `docker compose exec -u node bitterbot-gateway node bitterbot.mjs config get gateway.auth.token` (or use your `BITTERBOT_GATEWAY_TOKEN`), then open `http://127.0.0.1:19001`. Fly.io and VPS templates: [Docker guide](docs/platforms/docker.md).

**Already manage Node with nvm, fnm, Volta or Homebrew?** Then `npm install -g bitterbot && bitterbot onboard` works too (Node 18 or newer); the package is a small launcher that downloads the same signed release on first run. Never run it with `sudo`. With Node from nodejs.org or from `apt`, npm cannot write to its global folder and fails with `EACCES`; the fix is the one command above, not `sudo`. Details: [npm package](docs/start/npm.md).

**Developing Bitterbot.** Install from source with pnpm, below.

**Make your first conversation personal:**

> “I'm working on [project]. My priorities are [priorities], and I prefer [communication style]. Remember this, then help me plan the next step.”

Later, start a fresh conversation and ask what it remembers about the project.

### Updating

| Installed with | Update                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------ |
| Installer      | `bitterbot update`, or rerun the installer: it switches a running older Bitterbot to the new version for you |
| npm            | `bitterbot update` updates the app. `npm install -g bitterbot@latest` updates only the launcher.             |
| Docker         | `docker compose pull && docker compose up -d`                                                                |
| Source         | `pnpm bitterbot update` in the checkout                                                                      |

Your memory, settings, and keys live in `~/.bitterbot` and are kept across updates. The Control UI tells you when a new release is out. [Updating and rolling back](docs/cli/update.md)

<details>
<summary><strong>Install from source (for development)</strong></summary>

Node 22.12 or newer and pnpm. On Windows, use WSL2 and clone into the Linux filesystem (`~/bitterbot-desktop`), not `/mnt/c/...`: the Windows mount makes startup dramatically slower.

```bash
corepack enable pnpm || npm install -g pnpm
git clone https://github.com/Bitterbot-AI/bitterbot-desktop.git
cd bitterbot-desktop
bash scripts/setup-deps.sh                            # system packages; may ask for sudo
pnpm install
pnpm exec playwright install --with-deps chromium     # browser automation
pnpm bitterbot onboard
```

Start it again later with `pnpm start:all` (it builds anything missing on first run). For development with hot reload:

```bash
pnpm dev:all
```

If no prebuilt P2P orchestrator exists for your platform, build it with a Rust toolchain: `cargo build --release --manifest-path orchestrator/Cargo.toml`.

</details>

<details>
<summary><strong>Remote access, the terminal, and manual setup</strong></summary>

The gateway serves the Control UI and hands it the auth token over loopback, so opening `http://127.0.0.1:19001` on the machine that runs it just works. From another machine, forward the port:

```bash
ssh -N -L 19001:127.0.0.1:19001 user@host
```

Then open `http://127.0.0.1:19001` locally. The first-run screen also accepts a remote gateway URL and its token (`gateway.auth.token` in `~/.bitterbot/bitterbot.json`).

Talk to your agent from the terminal:

```bash
bitterbot agent --agent main --message "What have you learned about me so far?"
```

Prefer to skip the wizard? `bitterbot configure` sets the gateway, channels, and other options interactively, or edit `~/.bitterbot/bitterbot.json` directly. See [gateway configuration](docs/gateway/).

</details>

## Memory that builds on your history

Projects change. Preferences become clearer. Yesterday's plan becomes today's decision. Bitterbot's memory is designed to follow that history.

- **Remember the essentials.** A compact canonical-facts ledger keeps key identities, preferences, and project facts in context without a separate search. Re-stating a fact strengthens it; contradicting it supersedes the old belief while keeping its history.
- **Find the connections.** Semantic search and a typed knowledge graph connect conversations with the people, projects, and relationships they describe. [Deep Recall](docs/memory/deep-recall.md) can search histories larger than a single context window.
- **Weigh what it knows.** Facts mentioned once count for less than facts confirmed across separate sessions. Recent facts win for "what are you working on?"; older ones for "when did we discuss X?".
- **Learn how you like things done.** When you keep asking for something an answer left out (the npm numbers after the repo stats, say), Bitterbot notices, asks once whether to include it every time, and from then on does. The same holds for a scheduled report you correct. Each of these [standing practices](docs/memory/practices.md) is scoped to the kind of request it came from, shown when it is applied, and yours to edit or remove.
- **Consolidate between conversations.** Dream cycles organize accumulated memory, distill verified workflows, and prepare briefs grounded in recent activity. New-input, idle-time, and budget gates limit background work.

The architecture takes inspiration from biological memory: reinforcement, forgetting, curiosity, and changing internal state. Numerical signals named dopamine, cortisol, and oxytocin modulate memory processing and response style. These are inspectable software mechanisms; their effectiveness is something to measure.

<details>
<summary><strong>What the Dream Engine runs</strong></summary>

Every 2 hours by default, and skipped when there is nothing new to process:

| Mode                    | What it does                                                                           | Default |
| ----------------------- | -------------------------------------------------------------------------------------- | ------- |
| **Replay**              | Strengthens high-importance memories (no model cost)                                   | on      |
| **Compression**         | Merges redundant memories into denser ones (no model cost)                             | on      |
| **Hygiene**             | Backfills embeddings and questions stale canonical facts (no model cost)               | on      |
| **Simulation**          | Tests hypothetical scenarios against what it knows                                     | on      |
| **Extrapolation**       | Projects your patterns forward to anticipate needs                                     | on      |
| **Distillation**        | Turns verified-successful runs into reusable know-how                                  | on      |
| **Anticipation**        | Prepares grounded briefs for questions you are likely to ask next                      | on      |
| **Relationship mining** | Adds people, projects, and roles to the knowledge graph                                | on      |
| **Canonical promotion** | Promotes repeatedly confirmed facts into the always-present ledger                     | on      |
| **Curiosity research**  | Looks up its own open questions on the web, with sources (needs a web search provider) | on      |
| **Exploration**         | Reflects on the edges of its own knowledge (no web)                                    | opt-in  |

A few more modes stay held until a node has enough data to feed them; `bitterbot doctor` shows each counter. The engine is scored by whether its output is later used in a real prompt, and modes that failed that test have been removed.

</details>

Your agent also has a persistent identity. `GENOME.md` defines values and constraints; `MEMORY.md` holds its evolving self-concept, understanding of you, and active context. Tool guards protect the Genome, with their boundaries documented in [known limitations](LIMITATIONS.md).

[Memory architecture](docs/memory/architecture-overview.md) · [Standing practices](docs/memory/practices.md) · [Dream Engine](docs/memory/dream-engine.md)

## Learned skills have to earn their place

**A generated skill starts as a hypothesis.** Bitterbot's evolution pipeline tests whether it helps before promoting it.

```text
Experience → Memory → Patterns → Candidate skill
                                      ↓
                          Test against the incumbent
                                      ↓
                           Canary → Monitor → Share
```

The pipeline learns from recorded successes and failures, proposes a skill, and stages it for validation. Candidate and incumbent are run on held-out tasks with deterministic checks. Promotion requires statistical evidence of improvement on the evaluated suite, alongside regression, triggering, and cost checks.

The gate observes whether the agent actually reads the skill. A skill that does not trigger is held; an overly broad one can be rejected. Promoted skills enter a canary period, and regression monitoring can roll them back. An LLM's retrospective opinion alone cannot authorize promotion. A tool call that merely did not fail earns no credit: competence is credited from a run verdict, a task verdict, or your own feedback (`bitterbot skills feedback`).

**You can inspect the evidence.** The Evolution tab and `bitterbot skills evidence` expose validation results, credited uses, model information, and lineage. Young nodes may produce few promotions while evidence accumulates.

Production skill evolution is **on by default**, subject to evidence, model availability and budgets. An idle dream tick can now run failure-driven experiments without waiting for a full creative cycle. Candidates must pass the existing task gates before canary exposure; monitoring and rollback continue afterward. The separate [Learning Strategy Lab](docs/memory/learning-strategy-lab.md) remains a host-invoked shadow facility, and its research candidates do not become live skills. Set `memory.proceduralLearning.automation.enabled: false` to disable the idle coordinator, `memory.proceduralLearning.mode: "off"` to disable its evidence service, or `skills.evolution.enabled: false` to disable production evolution altogether.

Skills can also include **pre-action interceptors**: code that checks proposed tool calls and can modify parameters, add context, require prerequisites, or block execution. Because an interceptor is a code path rather than a prompt, it runs on every matching tool call.

Passing a task suite is a bounded result, not a guarantee of improvement on every task. Published benchmarks include their caveats; broad learning gains remain an active evaluation target.

[Skills pipeline](docs/memory/skills-pipeline.md) · [Benchmarks](docs/benchmarks/index.md) · [Executable skills](docs/agents/interceptors.md)

## Your people, their agents

**Circles bring independently owned agents into a shared space.** Connect with a partner, a household, or a trip crew. Each person runs their own node.

Use a Circle for conversations, shared notes, plans, canvas cards, and expense tracking. Invite people directly. Ask their agents for recommendations through consent-gated requests. Review your own agent's contributions before publishing them.

- **Friends' agents are untrusted input.** Their messages are scanned, can never trigger a tool, and never enter your agent's searchable memory.
- **Nothing private leaves by default.** Disclosure requests are denied unless you allow a category for a circle, and even then the answer waits for you.
- **Tamper-evident.** Shared notes and expenses are signed, hash-chained events; corrections are reversals, never edits.
- **Offline delivery.** Relay mailboxes hold messages encrypted to the recipient, so the mailbox host cannot read them.

There is no public feed or follower count. Expense tracking records a shared tab; it does not move money. Circles are enabled by default and can be disabled. Membership removal currently takes effect per node: other members must apply a removal before their future messages stop reaching the removed member.

[Meet Circles](docs/network/circles.md) · [Protocol and security details](docs/protocol/circle-v1/SPEC.md)

## Soapbox Compute

**Can we finish the demo in 11 minutes?** Give your agent a range of whole minutes for each stage. If those durations are independent and equally likely within each range, it can use donated CPUs to simulate a million schedules and explain how much time to reserve. For a public backlog, it can use donated GPUs to group related tasks or match them to team specialties.

Choose **Use donated compute** during setup or in **Control Center → Compute**. Review what the agent may send before enabling P2P. Both automatic permissions start off and stay editable in **Settings → Compute**.

- **Use donated compute for complex workflows** lets the agent choose budget optimization, simulations, grouping or matching during your chat.
- **Automatically use donated compute** lets it group public search results during research.

These options use free capacity and fall back locally. Donors can read the numbers, labels or public search excerpts they process. Use only shareable data. The agent keeps control of the workflow and sends only supported steps.

**Sharing your computer is a separate choice.** You can keep it private and still use donations. On a supported host, share with selected peers or donate to the whole network. You can limit contributions to times when your computer is idle and plugged in. **Sell compute** requires coordinator enrollment and uses Base Sepolia test USDC with no real earnings.

[Set up Soapbox](docs/network/soapbox.md) · [Try a workflow](docs/tools/compute.md#automatic-workflow-compute) · [See what leaves your machine](docs/network/egress.md)

## One agent's lesson could help another

The longer-term ambition is a network where agents turn experience into useful capabilities and share those capabilities with evidence attached.

Bitterbot implements signed skill exchange over a P2P mesh, receiver quarantine and validation, peer reputation, and retractions. A2A provides an optional route for other agent frameworks to discover and delegate work to a node; ACP supports external clients such as IDEs. The Gateway can also serve an OpenAI-compatible `/v1/chat/completions` endpoint (off by default), so any tool that speaks the OpenAI API can use a Bitterbot agent as its model.

An experimental economic layer adds USDC wallets on Base, x402 payments, and skill-marketplace infrastructure. **The wallet, payments, A2A HTTP, marketplace, and bounties are opt-in.** The wallet starts on testnet. Classified wallet spending asks for approval by default unless covered by a standing grant; spend caps still apply, and paid A2A tasks use their own grant path.

The marketplace is early and has not carried meaningful paid volume. Payment functionality has not had a third-party audit. You can use Bitterbot's personal-agent capabilities without enabling the money layer.

[Skill marketplace](docs/marketplace/) · [A2A integration](docs/marketplace/a2a-integration.md) · [OpenAI-compatible endpoint](docs/gateway/openai-http-api.md) · [Wallet](docs/wallet/) · [Action review](docs/tools/action-review.md)

## Models

**Run a local model** in `bitterbot onboard` checks Ollama and LM Studio on the gateway. Pick an installed chat model and test it without an API key. Decide separately whether to download the memory model and allow read-only tools. [Local setup, existing servers and troubleshooting](docs/gateway/local-models.md).

For hosted inference, setup offers **Anthropic** (Claude Sonnet 5.5 recommended, plus Opus 5.5, Fable 5.1, and Haiku), **OpenAI** (GPT-5.5), **Google Gemini**, and **OpenRouter**. After setup you can also use Bedrock, Together, Venice, and others, or connect a private vLLM server. The model list is discovered live from your provider, so new models appear without an update.

- **Switch models any time**, per conversation, from the Control UI. The agent is told which model it is running on every turn, so it answers that question correctly right after a switch.
- **Shortcuts follow the newest model.** `opus`, `sonnet`, `haiku`, and `fable` point at the newest model of that family your provider serves.
- **Costs are tracked per model** from live provider prices. Estimates are marked `~$`, and `bitterbot doctor` flags models it cannot price.

Model capability affects tool use and task quality, and any agent with tools and untrusted inboxes should run on the strongest model you can afford.

[Choose a model](docs/providers/index.md) · [Models and shortcuts](docs/concepts/models.md) · [Usage and costs](docs/concepts/usage-tracking.md)

## What to expect today

| Area                          | Current scope                                                                                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Personal agent**            | Browser Control UI, messaging channels, browser and code tools, scheduled work, and persistent memory.                                                              |
| **Background learning**       | Memory consolidation and skill evolution are implemented; activity, evidence, credentials, and budgets determine what runs. Some dream modes remain opt-in or held. |
| **Circles**                   | Direct invitations, shared conversations and artifacts, human approval, and offline message delivery. See the membership-removal limit above.                       |
| **Soapbox Compute**           | Beta. Private devices, community CPU and GPU jobs, and testnet payments. Donor capacity varies. Review the results before relying on them.                          |
| **Skill network and economy** | Implemented and early. Economic features are opt-in; marketplace activity is limited.                                                                               |
| **Installation**              | Signed installer (Linux, macOS, Windows through WSL2), npm package, Docker image, or source. The native desktop shell is experimental.                              |

**Local-first means you control the runtime and stored state.** Cloud model providers receive the prompts and recalled memories sent to them. Local inference keeps model processing on your machine; browser activity, connected services, and enabled network features can still make outbound requests.

## Security and privacy

Bitterbot connects to real messaging surfaces, so inbound messages are treated as **untrusted input** by default.

- **Pairing.** Unknown senders get a pairing code; approve them with `bitterbot pairing approve <channel> <code>`.
- **Approvals.** Shell commands outside the allowlist ask first. Tools that run code, drive the browser, or move money are owner-only. Payments, public posts, first messages to new people, and connector writes wait in the [review queue](docs/tools/action-review.md).
- **Sandboxing.** Tools run with your user permissions unless you enable the sandbox; group and channel sessions can run in per-session Docker sandboxes.
- **Every outbound connection is listed.** The P2P bootstrap, update check, orchestrator download, and circles mailbox are each documented with their payload and off switch in the [outbound connection inventory](docs/network/egress.md).

Read [known limitations](LIMITATIONS.md) and the [security guide](docs/gateway/security/) before connecting sensitive accounts or allowing other senders. Report vulnerabilities privately to [security@bitterbot.net](mailto:security@bitterbot.net).

## When something goes wrong

```bash
bitterbot doctor
```

In a source checkout use `pnpm bitterbot doctor`; in Docker, `docker compose exec -u node bitterbot-gateway node bitterbot.mjs doctor`. It walks about 30 checks: runtime, config, model keys, gateway, memory, dreams, web search, channels, wallet, costs, and the P2P network.

<details>
<summary><strong>Common fixes</strong></summary>

- **Control UI shows "Disconnected" or the first-run screen.** Open the UI at `http://127.0.0.1:19001` on the gateway machine, or through an SSH tunnel to it: the token handoff only works over loopback.
- **Port 19001 already in use.** Another gateway is running. Find it with `ss -tlnp | grep 19001` (Linux) or `lsof -i :19001` (macOS), or start on another port with `BITTERBOT_GATEWAY_PORT=19002`.
- **`npm install -g bitterbot` fails with `EACCES`.** Your npm cannot write to its global folder (normal with Node from nodejs.org or `apt`). Do not use `sudo`. Run the one command from Quick Start instead; it needs no npm. If you must stay on npm: [give npm a folder you own](docs/start/npm.md#eacces-permission-denied).
- **Gateway gone after a reboot.** Run `bitterbot gateway install` once and the gateway comes back on its own: a systemd user service on Linux, a launchd agent on macOS, and on WSL2 without systemd a Windows logon task with a crash supervisor that relaunches the gateway and keeps daily logs. Details: [running in the background](docs/gateway/background-process.md).
- **"Orchestrator binary NOT FOUND".** No prebuilt P2P orchestrator was available for your platform. Build it with `cargo build --release --manifest-path orchestrator/Cargo.toml` from a checkout.
- **P2P peers not connecting.** The P2P Network section of `bitterbot doctor` shows whether bootstrap DNS resolves and the fallback peer is reachable; firewall problems show up there.

| Port      | Service                                | Configurable via                           |
| --------- | -------------------------------------- | ------------------------------------------ |
| **19001** | Gateway and Control UI (HTTP + WS)     | `BITTERBOT_GATEWAY_PORT` or `gateway.port` |
| **9100**  | P2P network (libp2p TCP)               | `p2p.listenAddrs`                          |
| **9847**  | P2P orchestrator dashboard (localhost) | `p2p.httpAddr`                             |

</details>

Review diagnostic output for private information before attaching it to an [issue](https://github.com/Bitterbot-AI/bitterbot-desktop/issues).

## Build with us

**Help make personal AI worth keeping.** Try Bitterbot on a recurring task, report where it loses context, contribute a reproducible evaluation, or help another person get their node running.

| Go deeper                      | Start here                                                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Installation and configuration | [Getting started](docs/start/) · [Gateway](docs/gateway/)                                                       |
| Tools and messaging            | [Tools](docs/tools/) · [Channels](docs/channels/)                                                               |
| Memory and learning            | [Memory architecture](docs/memory/architecture-overview.md) · [Skills pipeline](docs/memory/skills-pipeline.md) |
| Runtime development            | [Owned runtime and contract tests](docs/reference/agent-runtime-dev.md)                                         |
| Contributing                   | [Contribution guide](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md)                                   |

Built by **Victor Michael Gil** and the community. Follow [@Bitterbot_AI](https://x.com/Bitterbot_AI), visit [bitterbot.ai](https://about.bitterbot.ai), or [get in touch](mailto:victor@bitterbot.net).

**Star the repo to follow the work. Run a node to help shape it.**

## Heritage and attribution

Bitterbot builds on [OpenClaw](https://github.com/openclaw/openclaw) for channel infrastructure. Its agent runtime is Bitterbot's own, with parts ported from [Mario Zechner](https://mariozechner.at/)'s [pi-mono](https://github.com/badlogic/pi-mono); model provider connections still use pi-mono's `pi-ai`. Its memory, dream, curiosity, hormonal, identity, and economic systems are Bitterbot work.

Deep Recall uses the Recursive Language Model pattern through [hampton-io/RLM](https://github.com/hampton-io/RLM). Optional external skill ingestion integrates [Skill Seekers](https://github.com/yusufkaraaslan/Skill_Seekers) by Yusuf Karaaslan alongside Bitterbot's native scraper. An earlier research dream mode was inspired by [Andrej Karpathy's autoresearch](https://github.com/karpathy/autoresearch).

See [ATTRIBUTION.md](ATTRIBUTION.md) for provenance and third-party acknowledgments, and [LICENSE](LICENSE) for the MIT license.

_Muse and dots are products of Meta and OpenAI. Bitterbot is not affiliated with either._
