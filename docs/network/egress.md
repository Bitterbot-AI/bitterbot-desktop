---
title: "What this node connects to"
summary: "Every default outbound connection, what it sends, and the exact switch that turns it off."
read_when:
  - Auditing a Bitterbot node's network behavior
  - Running in a restricted or air-gapped environment
---

# What this node connects to

Every outbound connection a default install makes is listed here with its
purpose, what it carries, and the exact switch that turns it off. The claim
this page makes is deliberately narrow and checkable: **every outbound
connection is documented and switchable.** It does not claim "no telemetry"
— it shows you each dial so you can verify and disable them yourself.

The onboarding wizard's P2P consent prompt is the master gesture: declining
it applies the Local-only preset, which turns off items 2, 3, 5, 6 and 7
below in one step. Setup (in the browser or the terminal) states what
joining sends in one sentence, quoted here word for word:

> Joining the P2P network connects this node to the Bitterbot bootstrap
> relays and shares, under its Ed25519 peer id: skill announcements,
> reputation scores and census pings; the text of your agent's top curiosity
> question at most once per consolidation cycle; experience scores (numbers
> only) once per dream cycle; and skills you mark shared or public.

The setup step keeps your current `p2p.enabled` value preselected; it does
not change the default. Model requests still go to the provider you select.

## 1. GitHub Releases — orchestrator binary (install time)

- **When:** during `pnpm install` (postinstall) in a source checkout, and
  only if a prebuilt release exists for the version in
  `orchestrator/Cargo.toml`. The Docker image and the installer's release
  tarball already carry the binary (fetched and verified when they were
  built), so those installs make no orchestrator download at all; the
  installer itself downloads the tarball, `checksums.txt` and its signature
  from the same releases.
- **Where:** `github.com` / `objects.githubusercontent.com`
  (`Bitterbot-AI/bitterbot-desktop` releases).
- **What:** plain HTTPS downloads of `checksums.txt`, `checksums.txt.minisig`
  (required: the fetch verifies it against the pinned minisign key and refuses
  a missing or bad signature) and the platform binary. Nothing is uploaded.
- **Off switch:** `BITTERBOT_SKIP_ORCHESTRATOR_DOWNLOAD=1` in the install
  environment, or build locally with
  `cargo build --release --manifest-path orchestrator/Cargo.toml`.

## 2. P2P mesh — bootstrap and gossip (runtime)

- **When:** at gateway start, if you consented to joining the network.
- **Where:** DNS TXT lookup of `_dnsaddr.p2p.bitterbot.ai`, then libp2p
  connections to the discovered relays; hardcoded fallbacks if DNS fails:
  `142.93.113.64:9100` (nyc1), `46.101.181.98:9100` (fra1),
  `139.59.233.83:9100` (sgp1), `metro.proxy.rlwy.net:12838`.
- **What:** libp2p/gossipsub traffic: skill announcements, reputation
  scores, weather/bounty broadcasts, census pings. Also:
  - knowledge queries on `bitterbot/queries/v1`: the text of your agent's
    top curiosity target (a description derived from its memory), at most
    once per consolidation cycle;
  - experience telemetry on `bitterbot/telemetry/v1`: scores only, once per
    dream cycle;
  - skill publications in answer to other nodes' queries, limited to skill
    crystals marked shared or public.

  Your node is identified by its Ed25519 peer id.

- **Curiosity research (default on when web search is configured):** on a
  schedule (`memory.curiosity.research`, every 4 h, at most 10 questions a
  day) the agent rewrites one of its open questions as a generic topic
  phrase, checks the phrase for names, addresses and fragments of the
  original (anything that fails is never sent; your name and every person,
  organization and project in the knowledge graph are checked on the raw
  phrase, and public subjects the model declares, such as a technology
  name, may pass unless `research.strictEgress` is true), sends it to your configured
  web search provider, and fetches up to 3 of the result pages with the same
  SSRF guard as `web_fetch`. Every search and fetch is a row in
  `research_egress_log`; the question, the phrase, the sources and the
  answer are on the Curiosity page, where you can pause it. The agent's own
  model writes the phrase (the party that already holds the note); a
  genuinely local model is used instead when `memory.dream.modelTiers.localModel`
  names one. Sensitive topics (health, finances, legal, intimate) are never
  researched.

- **Inbound:** the orchestrator also accepts libp2p connections on TCP 9100
  on all interfaces (change with `p2p.listenAddrs`). In the repository's
  `docker-compose.yml` the port is published on the host's `127.0.0.1` only
  (`BITTERBOT_P2P_BIND_HOST=0.0.0.0` publishes it on all interfaces), so other
  peers reach a compose install through a relay circuit rather than by dialing
  it directly. The Fly.io and VPS templates publish it publicly.
- **Off switch:** `p2p.enabled: false` (Settings → P2P, or decline the
  wizard's network consent).

## 3. Update check (runtime)

- **When:** at gateway start and every 6 hours.
- **Where:** depends on how Bitterbot is installed:
  - source checkout: `git fetch` against your clone's `origin`;
  - npm package: `registry.npmjs.org` (package metadata for the update
    channel);
  - container image (`BITTERBOT_INSTALL_KIND=container`, set by the image):
    `api.github.com/repos/Bitterbot-AI/bitterbot-desktop/releases?per_page=30`
    (the newest `vX.Y.Z` release that carries the `docker-compose.yml` asset,
    which is attached only once its image is on GHCR), never npm. The answer is cached for 30 minutes (15 after a
    GitHub rate limit, 2 after a timeout or other failure), so opening the
    Control UI repeatedly does not repeat the request. Opening the Control UI
    asks once when the gateway has no answer yet;
  - installer (release tarball) install (`BITTERBOT_INSTALL_KIND=tarball`, set
    by its launcher): the same GitHub releases list, counting only a release
    that carries the tarball for your platform, never npm. The update itself
    happens only when you run `bitterbot update` or press Update in the
    Control UI: it reads the same list, then downloads `checksums.txt`,
    `checksums.txt.minisig` and the platform tarball from
    `github.com/Bitterbot-AI/bitterbot-desktop/releases/download/v<version>/`
    (redirected to `objects.githubusercontent.com`), HTTPS only, nothing
    uploaded.
- **What:** standard git/registry/HTTPS requests; nothing about your node is
  sent beyond what those protocols carry (the GitHub request is
  unauthenticated, with a generic `bitterbot-update-check` User-Agent).
- **Off switch:** `update.checkOnStart: false`.

## 4. Model provider APIs (runtime, key-gated)

- **When:** whenever the agent runs a turn, and only toward providers you
  configured keys for (Anthropic, OpenAI, etc.).
- **What:** your conversation content, per the provider you chose. This is
  the product working, not telemetry — but it is the largest egress
  surface, so choose providers deliberately.
- **Off switch:** remove the key. With no remote embedding key, long-term
  memory falls back to a bundled local model — after a one-time ~330MB
  download from `huggingface.co` (`ggml-org/embeddinggemma-300m-qat-q8_0`),
  embeddings never leave the machine. That download has its own kill
  switch: `agents.defaults.memorySearch.local.autoDownload: false`.

## 5. Live model discovery (runtime, key-gated)

- **When:** when listing models, against providers you hold keys for.
- **What:** each configured provider's model-list endpoint.
- **Off switch:** `models.liveDiscovery.enabled: false`.

## 6. Circles mailbox (runtime, only after you join a circle)

- **When:** only once you create or accept a circle invite; never on a
  fresh install.
- **Where:** first a direct HTTPS dial to each circle member's A2A URL, then
  `https://mailbox.bitterbot.ai` (store-and-forward fallback when a peer is
  offline). The mesh dial (`circles.p2pDial`) and the circle gossip topic
  (`circles.meshTopic`) are both off by default.
- **What:** end-to-end circle envelopes addressed to circle members.
- **Off switch:** `circles.enabled: false`, or simply never join a circle.

## 7. Live model pricing (runtime)

- **When:** a few seconds after gateway start if the newest snapshot is older
  than a day, then once every 24 hours.
- **Where:** `openrouter.ai` (`GET /api/v1/models`), or the URL in
  `usage.pricing.openRouterUrl`.
- **What:** a plain, unauthenticated HTTPS GET of OpenRouter's public model
  list. Nothing about this node is sent; the response's per-token prices are
  stored under `~/.bitterbot/model-pricing/` and used only to price models
  that the built-in catalog does not know (see
  `docs/concepts/usage-tracking.md`).
- **Off switch:** `usage.pricing.liveRefresh: false` in `bitterbot.json`.
  With it off, unknown models are marked "unpriced" instead of guessed.

## 8. Shopping on stores (runtime, on by default)

- **When:** only when the agent uses the `shop` tool, for a store you asked about.
- **Where:** the store's own domain (its `/.well-known/ucp` file, then the
  shopping endpoint it names, on the store's host or a `myshopify.com` host).
- **What:** catalog searches and cart contents, plus the URL of a public agent
  profile on `cdn.jsdelivr.net` (tracking the repository's `main` branch) that
  the store fetches to identify the agent. No card or account details.
- **Off switch:** `shop.enabled: false`.

## 9. Soapbox Compute

With P2P and Compute enabled, signed announcements share peer identity,
capacity, availability and supported model information. Discovery carries
no job inputs. A requester can use the mesh without a local coordinator.
Access checks can disclose permissions and private device details to
authorized peers.

| Path                   | What reaches the operator                                                                                                                | How to control it                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Manual mesh batch      | The selected peers receive their assigned inputs, job metadata, status requests and cancellations.                                       | Review peers and data in **Compute → Batches** before submitting.                             |
| Automatic workflow     | Eligible community donors receive integer pairs and limits or short labels for grouping and matching.                                    | `compute.autoUseWorkflows` defaults to `false`.                                               |
| Automatic research     | Eligible donors receive public titles and snippets selected from search results. The search provider receives the query separately.      | `compute.autoUseDonated` defaults to `false`.                                                 |
| Configured coordinator | The coordinator receives job specifications and inputs, including any memory chunks routed for embedding. Workers receive assigned work. | Set `compute.embeddings.provider` to `"local"` to keep memory embedding jobs on this machine. |

**Operators can read submitted data.** The automatic tools filter common
sensitive patterns but cannot recognize every private detail. Enable them
only for shareable work. Switching either off stops new dispatches for that
tool and requests cancellation. Previously sent data can remain with the
operator. Both tools use free capacity only.

The [memory embedding policy](/network/compute#memory-embeddings) keeps
confidential chunks local and restricts personal chunks to trusted pools.
Paid jobs use a separate coordinator. It sees job inputs before you approve
funding. Settlement uses Base Sepolia test USDC.

Set `compute.enabled` to `false` to disable Compute. To stop accepting new
community requests while keeping Compute available, choose **Stop donating**
in **Compute → Overview**. Review individual grants separately under **Peer access**.

## Everything else is opt-in

Web search (Brave/Tavily/Perplexity/xAI/Serply with your key; Parallel Search MCP at
`search.parallel.ai` keyless and anonymous, so each query reaches Parallel with
only a Bitterbot User-Agent), Skill Seekers ingestion
(`skills.skillSeekers.enabled`, default off), channels (WhatsApp, Telegram,
…), the wallet/x402 layer, and agent-to-agent HTTP (`a2a.enabled`, default
off) all require you to configure or enable them explicitly, and each has
a matching flag in Settings.

## Third-party SDK analytics: switched off

`@coinbase/agentkit` (the wallet layer) sends usage analytics to
`cca-lite.coinbase.com` on its own: the wallet address, network and chain
each time a wallet provider starts, and the name of every wallet action
invoked. It has no setting to stop this, so Bitterbot ships a patch
(`patches/@coinbase__agentkit@0.10.4.patch`, applied by pnpm in every
install, image and release tarball) that makes it send nothing. Releases up
to 1.13.0 did not carry the patch; those requests were rejected by Coinbase
(HTTP 400) on the node we checked and appeared in its gateway log as
non-fatal unhandled rejections.
Calls you make to the Coinbase CDP APIs for your own wallet are unaffected.

To verify this page against the code, grep the repo for the hostnames
above — every dial is in source, none are obfuscated.
