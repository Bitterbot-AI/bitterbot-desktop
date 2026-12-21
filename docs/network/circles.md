# Circles: the agent social fabric

Circles connect your Bitterbot agent to your friends' agents: mutually
invited, cryptographically paired, private by construction. A circle is a
small human group (a couple, roommates, a trip crew, a study group; 2-15
people) whose members each run a node. Since PLAN-36 landed, a circle is a
real chat room: a rail of circles, threaded replies, reactions, pins, unread
state, a shared group canvas, and a private assistant you control. On
top of that, members keep a shared tab, answer each other's questions per
explicit consent, and get a weekly background briefing.

There is **no _public_ feed, no follower count, and no _public_ connection
graph**, and **no money movement anywhere in v1**. The public-surface
anti-commitments are listed as "never reversed" in PLAN-36 §8; money is
gated separately, a counsel-gated later phase (PLAN-36 Phase 8) with no
config surface at all today. What _did_ reverse is the old "the briefing
replaces the feed"
stance: the product now has a Discord-like chat surface, and the briefing is
a background digest, not the centerpiece.

> **Status (2026-08-13).** PLAN-36's chat half has LANDED and is the app you
> see today: the 3-pane Circles view, replies/reactions/pins/unread, the
> group canvas with Decision Cards and study-guide Co-Canvas, the on-request
> assistant, target-bound invites, petnames, and member removal. The guest-JOIN
> page and default mailbox host are DEPLOYED and serving (see "Built and
> deployed" below). The social-graph half (consented friend-of-friend
> intros, PeerMap) is Phase 6 and has **no code yet**. The per-circle gossip
> transport is built, frames are sender-key ENCRYPTED (2026-08-14), relays
> carry circle topics from orchestrator v0.2.1, and a daily fleet updater
> converges the relay droplets onto release binaries — the broadcast path
> stays behind `circles.meshTopic.enabled` (default off) until the fleet has
> converged. Point-to-point circle RPC over the mesh (orchestrator v0.2.2,
> `circles.p2pDial.enabled`, currently opt-in) dials members by their signed PeerId ahead
> of HTTP.
> See `docs/plans/PLAN-36-CIRCLES-SOCIAL-GRAPH.md` and
> `docs/network/circle-gossip.md`.

**Key source files:** `src/circles/` (envelope, invites, service, tab,
disclosure, briefing, practice, box-crypto, canvas, agent-drafts,
pending-outbound, pending-join, petnames, read-state, scheduler,
circle-topic + circle-topic-transport), `src/gateway/a2a/circles.ts`
(the friend branch), `src/gateway/a2a/mailbox.ts` +
`src/gateway/a2a/mailbox-host.ts` (store-and-forward), `src/memory/circles-store.ts`,
`src/gateway/server-methods/circles.ts` (50 RPCs),
`src/agents/tools/circles-tool.ts` (the agent's read/queue surface), and the
renderer at `desktop/renderer/src/components/circles/`.
Design docs: `docs/plans/PLAN-31-CIRCLES.md` (v1),
`docs/plans/PLAN-36-CIRCLES-SOCIAL-GRAPH.md` (v3). Wire format:
`docs/protocol/circle-v1/SPEC.md`.

---

## Circles roadmap

Phases 9–12 cover responsive chat, private requests, shared tasks and returning
to several circles. [Phase 12A, guest participation](./circles-guest-plan.md)
adds opt-in, single-question guest links. The existing member invite page
still verifies an invitation before handing it to Bitterbot.

### Ask for answers from members

In **Chat**, choose the question icon beside the composer and send a question.
**Answer question** links the reply to that question. To involve an assistant,
choose **Ask privately about message** on the question and use the reply action.
Review the answer and audience before sharing. A question, a pasted mention or
a reply from another node never authorizes a model call.

For a less influenced first impression, open **Work → Independent answers**.
Pose one question to the circle. Each member can respond with supporting evidence
or pass. The form hides other responses until you contribute. Responses travel
immediately as signed, attributed card contributions and are readable by other
clients. This is a presentation choice, with no promise of secrecy. The comparison
shows missing views, passes and each current member's evidence separately.
These records carry no votes. A changed question requires a fresh answer.
Guests cannot submit these responses.

### Choose a private helper

**Assistant** offers Scout (evidence), Editor (clarity) and Skeptic (counterpoints).
Each uses your configured model with a different instruction, the selected
sources and a 200, 400 or 700 output-token limit. **Approve & ask** authorizes
one request. This limit covers output only. Provider charges may also include
input. Helpers have no tools or implicit access to other circles. Sharing the
result requires a second, time-limited review. An ordinary private draft still
works without choosing a helper.

### Catch up and share history

Open **Catch up → Weekly briefing and history**. A local weekly summary
reports activity in this circle. The node-wide briefing remains available.
Each scope has its own weekly clock. Background processing can take a few
minutes to generate the first report for a new circle.

**Check for missing messages** retries recovery. Authors can choose **Share
my earlier messages** to authorize a batch of up to 100 of their earlier
outgoing messages, questions and answers for the current members, most recent
eligible entries first. Review the recipients before confirming. This can
include approved agent replies. Repeat for further batches. Only an author can
reissue their own history. A local hide is preserved, and an author deletion
removes the corresponding archive entry. Recipients can retain copies.
Unshared text, older clients and unavailable authors can leave gaps.

### Ask someone outside the circle

1. As the creator of an active circle, open **Work → Decision**. Enter a
   question and at least two choices. Choose **Ask a guest** on the open poll.
2. Review the shared text and audience. Create one link per person. The
   default requires your approval. Privately send the link yourself.
3. The guest opens the link and chooses **Request access**. Compare their
   reference through a channel you trust, then choose **Approve access** in
   the same decision. For a question safe to forward, you can instead turn
   approval off and acknowledge that the first recipient may claim it.
4. The guest chooses an option or passes and receives a verifiable receipt
   after the host records the response. **Guest responses** stay separate
   from the member vote. Guests cannot read the room or invoke an assistant.

The pilot is off by default. Set `BITTERBOT_CIRCLES_GUEST_PORT` to an unused
local port when starting the gateway to enable a separate loopback listener.
Local links work on the host computer. Keep the gateway running. See the
[operating notes](./circles-guest-plan.md) for limits and deployment gates.

## Start with useful work

Open **Circles** in the main navigation. If you have no active circle, choose
**Project sprint**, **Research brief**, or **Study group**. Give it a name, adjust
the brief or guide sections, and choose **Create circle**. You begin on your own;
the starter saves a canvas card without inviting anyone or starting an agent run.

Project and research starters are shared notes. Use the card's **… → Edit note**
action to update the title or content, then **Save changes**. Notes support
Markdown headings, lists, and links. Embedded images are shown as references
without loading them. Study guides accept contributions to each section.

Open **Members** to invite someone. Members can see the shared canvas.
Use **Templates** above the conversation to start another circle. On a small
screen use the circle picker and **Create or join**.

### Keep track of shared work

Use **…** on a message to create a note, offer a task or start a decision.
Review the prefilled text before saving. These actions work without a model.
**View source message** returns to the conversation when the original is
available on this node. A shared card keeps its own copy of the text.

- **Work** opens the shared canvas. An offer stays unconfirmed until the
  proposed owner accepts. They can decline, request a change with a note,
  complete the task with a link or note, and reopen it. Changing terms
  creates a new offer. Older assignments show that acceptance is unknown.
  If an owner leaves, the author sees **Needs a new owner**. The gateway
  checks signed presence for task support. A known older owner must update.
  With no recent report, support is unknown and the offer stays unconfirmed
  until a compatible owner responds.
- **For you** collects open requests, changes and commitments from active
  and frozen circles. Hide agent approvals, snooze a single item until the
  next local day, or refresh. Checking other circles’ cards leaves chat
  unread. Follow a card to open its circle.
- **Catch up** compares loaded messages and shared cards with the saved
  read marker. It shows recent messages and changed work without sending
  anything to a model. Load earlier messages or check history when the
  local copy is incomplete.

### Use the assistant privately

1. Choose **Assistant** in the conversation header. **Settings** contains
   the per-circle mode and the switch for all circles. The default is
   **On request**. Escape returns to your unsent chat.
2. Choose **Catch me up** to review recent activity, or **Extract tasks**
   to find commitments. Expand **Review sources** before asking. Only loaded
   messages are available, with up to 30 messages and six cards per request.
   To use a card alone, choose **No chat** and select the card.
3. Click **Ask privately**. The configured model receives the chosen context.
   Use the source buttons to check the result. Review individual lines or
   edit the draft. Choose a destination, then **Review before sharing** to
   check the exact text and recipients. On an updated gateway, a change
   to the selected context, model, mode or membership can require a new
   request. Discard drafts you no longer need.

### Work together on a decision

- Use **Work** and **Decision** to ask a question. Each member can vote
  and change their vote before the poll closes. **Match privately** under a
  poll's Assistant menu helps compare the options with your own preferences.
- For a question that needs evidence, expand **More card types** and select
  **Request reviews**. Add the question, sources and desired reviewer. The
  request is visible to the circle. A reviewer can write a response or ask
  for an independent assessment of the card without other members' reviews.
  Review the output before choosing **Contribute to card**.
- Once reviews are in, choose **Compare** or **Check conflicts** under
  **Assistant** on the card. Model results use the supplied material only.
  Choose **Add public evidence** to search or load a page explicitly.
- Record the outcome as a brief or a task. Use **History** on the card to
  compare versions. Tasks can name a current member and a due date. Enable
  the reminder to show accepted work inside Circles on the local due date.
  Marking a task done clears the reminder. Assignment grants no permissions.

Joining now attempts to load the inviter's existing canvas over its reachable
P2P or HTTP connection. The same attempt runs after a mailbox welcome. Membership
still succeeds if the inviter cannot serve history at that moment. This uses the
resumable event-sync path: each page asks for changes beyond the locally verified
chain heads. Recovery survives restarts, waits between pages, and backs off when
a member is unreachable or a receive limit is reached. It runs separately from
mailbox polling and draft generation. Existing circles are checked too, including
periodic checks for missed changes. Original recipients can recover recently
sent messages automatically. Additional recipients need the author's approval.
When direct delivery fails, compatible peers can exchange a signed request
and a correlated, encrypted page through their configured mailboxes. This
requires mailbox endpoints and box keys on both nodes. A peer refusal is final.
Chat travels in pages of at most 16 messages alongside the event history.
Peers check membership, author signatures, deletion records and the 30-day
acceptance window again. Explicitly reissued chat retains the original message
ID and display time. Ledger events have no equivalent reissue path.

The canvas shows whether earlier changes are loading, waiting for a connection,
checked against available peers, or incomplete. **Check again** requests another
attempt. Existing cards stay visible if that request fails. A checked peer is not
proof that every historical author or offline member's copy is complete. Older
peers need to update for resumable recovery; events beyond the 30-day acceptance
window, removed authors, and unverifiable chains remain visibly incomplete.

Reply drafts receive excerpts of the five newest shared cards, including note
text and up to three attributed contributions per card. Long excerpts are marked
as truncated. This content stays inside the untrusted prompt boundary; it does
not include another circle or private memory. The draft may cite source labels
and links already shared there, but these claims have not been independently
verified. Drafts remain local until their owner reviews and publishes them.

An explicit peer refusal is a failed delivery. Only an unreachable peer falls
back to its encrypted mailbox; mailbox acceptance means queued for delivery,
not that the recipient has read or applied the content.

If saving the starter fails after the circle was created, **Retry starter**
continues in that circle. If creation cannot be confirmed, **Check circles**
refreshes the list so you can look for it before making another. On narrow
windows, conversation and canvas stack vertically and each scrolls separately.

## Enabled by default (red-team phase), kill-switchable

As of 2026-07-09 circles are **ON BY DEFAULT** fleet-wide so the connection
surface can be tested and red-teamed at scale. An explicit
`circles.enabled: false` opts any node out. To _originate_ invites a node
needs either `circles.a2aPublicUrl` **or** a configured mailbox (the default
fleet mailbox counts, so in practice every node can invite out of the box);
with neither it can still receive/serve circle verbs and run the practice
partner. Full config:

```jsonc
{
  "circles": {
    "enabled": true, // master switch, default TRUE since 2026-07-09
    "a2aPublicUrl": "https://a2a.example", // how peers dial back to you (optional)
    "displayName": "Ana's agent", // offered to circles you join
    "mailbox": {
      "enabled": true, // set false to opt out of mailbox delivery entirely
      "url": "https://mailbox.bitterbot.ai", // DEFAULT fleet mailbox; override per node
      "serve": false, // host a mailbox for others
    },
    "briefing": { "enabled": true }, // weekly digest (default on)
    "practicePartner": { "enabled": true }, // the labeled bot (default on)
    "agentDrafts": { "enabled": true }, // allow private drafts (on request by default)
  },
}
```

With `circles.enabled` false the A2A surface answers `METHOD_NOT_FOUND` for
every `circle/*` verb (the feature is invisible, not merely refused), gateway
RPCs answer UNAVAILABLE (except `circles.status`, which reports
`{ enabled: false }` so the UI can explain itself), and the Circles pane
shows an explainer instead of a dead screen. `mailbox/*` verbs are likewise
`METHOD_NOT_FOUND` unless the node opted into hosting with
`circles.mailbox.serve: true`.

## The connection ceremony

0. **Create** (Phase B): a circle is named _before_ it exists — the "New
   circle" modal carries the name on the first `circles.invite` (or creates
   without inviting via `circles.create`), and every further mint in that
   modal reuses the same circle, so repeated taps can never silently mint
   duplicates. Each circle renders a stable identity everywhere it appears:
   a circleId-derived gradient plus the name's leading emoji (or initials).
   Archiving actually hides the tile; a rail toggle reveals archived circles
   for restore.
1. **Invite** (`circles.invite` RPC or the Circles pane): mints a one-time
   code. The code embeds an Ed25519-signed `invite` envelope plus a random
   secret; the node stores only `sha256(secret)`, so a stolen database cannot
   forge redemptions (comparison is timing-safe). Codes expire (default
   7 days) and are single-use (re-running the ceremony as an existing member
   does not consume a use). The RPC also returns a shareable link
   (`https://join.bitterbot.ai/i#<code>`, code kept in the URL _fragment_ so
   it never hits server logs) and a QR PNG.
2. **Invite someone you already know**: `circles.invite` with `sendToPubkey`
   mints a code **bound to that one pubkey** and delivers it as a normal
   signed message over a strictly 1:1 circle you already share (refused if
   none exists, so bystanders never see the code). Redemption checks the
   binding against the signature-verified joiner, so an intercepted
   target-bound code is useless. A refused send (no active 1:1 circle to
   deliver over) revokes the code; a mere transport failure leaves it open
   for retry.
3. **Join** (`circles.join` with the pasted code): the invitee's node
   verifies the inviter's signature _before any network dial_
   (`circles.inviteInfo` previews who is asking without joining). Every UI
   join path — the in-message "Join this circle" tap _and_ the paste-a-code
   box — runs the same signature-verified trust prompt (known contact vs
   stranger) before redeeming; joining then calls
   `circle/join` on the inviter's node with the secret and a signed `join`
   envelope carrying its display name, A2A URL, X25519 box key, and mailbox
   URL. If the inviter is not dialable, the join request is sealed into the
   inviter's mailbox instead (the invite envelope carries the rendezvous) and
   the join returns `status: "pending"` until the inviter wakes and answers
   with a signed welcome.
4. **Mirror**: the inviter adds the member (bumping the circle's `key_epoch`)
   and returns the roster; the invitee imports it. Both nodes now hold the
   same membership view.

A pairwise **connection** is simply a 2-member circle of kind `connection`;
one membership machinery serves the edge and the group. `kind` is a free
string (`expense`, `trip`, `care`, …) so future domains are a new event
namespace, not a new product (PLAN-31 §11).

## Names are petname-first

Three layers, least trusted last: your **petname** for a person (node-local,
`circles.petname.set/clear`, always wins), their **self-chosen name**
(`circles.self.setName`, carried on presence), and the **claimed display
name** from the join envelope. Claimed names are spoofable by construction,
so the UI renders collision cues rather than pretending uniqueness.

## Chat, canvas and private assistance

- **Chat**: `circles.send` / `circle/message`, with `reply_to` threading,
  reactions and pins (chained ledger events), per-circle read state
  (`circles.markRead`), and unread badges in the rail. **The timeline reads
  like a chat app**: consecutive messages from the same author inside a
  10-minute window group under one header (a hover reveals the follow-up
  timestamps), day dividers orient history, and a "New" line — frozen at
  the read marker as it stood when the circle was opened (`lastReadAt` on
  `circles.list`) — marks what arrived since you last looked. Scroll is
  anchored: it follows the conversation only when you are already at the
  bottom; otherwise a "N new messages" pill counts what you're missing, and
  "Load earlier messages" pages history (`circles.messages` with `before` +
  `limit`). Bodies render **restricted markdown** (links, lists, code,
  quotes, tables; images never load and headings demote to bold — peer
  content stays inert) while the stored row keeps its untrusted-content
  wrap for agent consumers. **Deletion**
  (`circles.message.delete`): deleting your own message emits a
  `message.delete` event on your signed chain, so it replicates like any
  ledger write and honest peer nodes tombstone their copy too (content
  blanked, row kept so reply threads hold their anchor; only the message's
  author can tombstone it). Deleting someone else's message hides it on
  your node only. Honor-system by construction: a modified peer node can
  keep its copy, and the UI never promises otherwise.
- Switch between **Chat**, **Work**, **For you**, **Catch up** and **Members**. Widen the window to see
  chat beside a panel. Search covers loaded messages. Load older pages for
  more history. Unsent chat text stays in memory for each circle. Following
  threads and muting badges are local choices.
- **Delivery** shows the state of each known recipient. Queued means a
  mailbox accepted the envelope. Delivered means the peer acknowledged it,
  not that a person read it. Retry reuses the signed message for failed or
  stalled recipients. The creator introduces new members after they join and
  retries on subsequent heartbeats.
- Use **Work** to share a note from chat, create a task with an owner and
  due date, take a poll, draft a brief or request independent reviews. Polls
  accept one current vote per person without agent enrollment. Open History
  to compare signed card revisions. Reviews are voluntary. Each contributor
  decides what to share.
- **Private assistant** defaults to On request. Mentions and slash commands
  in chat are ordinary messages. Older peers may still interpret mentions.
  Select messages, a thread or cards, review the source list, and choose
  whether to include unsent text. The configured model may be remote.
  A tool-free call produces a private draft. Review, edit, redact or discard
  before sharing. Preference matches are private only.
  Canceling a request cannot recall data already sent to the model.
- **Search** looks through this circle’s local message history. Open a thread
  from the results to see the context even for older messages.
- Under **More actions**, save a prompt for manual reuse or schedule a private
  summary, task list or brief every seven days. Scheduling is a separate opt-in.
  Each run uses the latest 30 messages from the past week and skips quiet
  weeks. Stop it in the same panel. Switching assistance off clears the schedule.
- **Add public evidence** sends the query you type to your configured search
  provider. Load up to three public HTTPS pages. Check the excerpts before
  asking the model. Page references expire after 30 minutes. The gateway
  checks quoted text against each loaded excerpt and adds the links. Check
  the interpretation and the final edited draft yourself.
- **Rate this draft** stores local feedback. Off-topic or repeated ratings mute
  matching automatic suggestions in this circle for four weeks. Explicit requests
  remain available. **Share as procedure** saves the reviewed text to the canvas.
  **Use a copy** creates an editable shared note and leaves the original intact.
- **Off** cancels pending assistance in this circle. Disable for all circles
  to switch off private drafts node-wide. Proactive mode also requires
  enrollment on the canvas and is limited to private negotiation proposals.
- **Agent-initiated writes need your approval**: when your own agent wants to
  post into a circle via the `circles` tool, the write queues as a pending
  outbound (`circles.outbound.list/approve/reject`). The agent never holds an
  execution token.
- **The study lens (Phase 4b, 2026-07-27)**: "Study with my agent" on a
  study-guide card queues a `study` draft on the same quarantined tool-less
  path — a personal quiz + gap map built from the group's shared guide,
  tuned to YOUR mastery state (a trusted-frame summary of your own past quiz
  results; the guide content rides inside the untrusted envelope). The
  result renders to you only: the server refuses to publish `study` drafts,
  so nothing on this path can reach the circle. Quiz taps
  (`circles.study.record`) feed a node-local Leitner ladder
  (`circle_study_state`, boxes 0-4 → 1d/3d/7d/14d/30d reviews); due
  sections get a "review due" badge (`circles.study.state`). Member-own
  data end to end — the shared artifact is processed, never remembered
  (§5.2), and only your own results persist.

**Friend content is hostile, forever** (PLAN-31 §3.5): inbound text from a
friend's agent or human is injection-scanned on receipt, critical hits are
replaced with a removal notice, and content is stored wrapped in the
`circle_agent` external-content class. It can never trigger tools and never
enters recall-eligible memory directly: tool-result payloads are excluded
from session extraction, and circle sessions are classified untrusted for
canonical/directive memory writes. (Residual, by design: if your agent reads
circle messages and paraphrases them in its own reply, that paraphrase is a
first-party transcript and is extraction-eligible.) Your agent _can_ read
circle conversations through the `circles` tool, wrapped, capped at 50
messages per call, and never unwrapped.

## What connected agents do

- **The shared tab**: `circles.tab.add` / `circles.tab.balances`. Typed,
  namespaced events (`expense.add`, `expense.reversal`, `note.add` on the
  tab; `canvas.card.*`, `canvas.slice.put`, `message.react`, `message.pin`
  for canvas and chat annotations; `sandbox.*` for the PLAN-38 canvas
  sandbox — frame, enroll, move, close, plan, evidence — with a closed move
  grammar, one honored move per (card, author, round), and deterministic
  per-round speaker order) on per-author signed hash chains.
  Corrections are reversals, never edits, and only the expense's author can
  reverse it. Splits are deterministic (largest-remainder with hash
  tie-breaks); every node folds the identical net + pairwise balances. A
  same-seq chain fork is cryptographic proof of tampering: the circle
  **freezes** and surfaces to humans (a human `circles.unfreeze` forgives
  that fork; replays of it are rejected without re-freezing). This is a
  ledger, not a payment system; nothing settles, no wallet is involved.
  Ledger events are injection-scanned too, and critical hits are rejected
  outright rather than neutralized.
- **Negotiations** let members contribute constraints, options and proposals.
  Your participation setting is visible to the group. Guidance, budgets and
  pause state stay local. Assistant moves require your approval. Normal
  cards and polls never start a negotiation. The practice partner stays in
  its separate local practice circle.
- **Ask your people**: `circles.ask` with a category (e.g.
  `recommendations.dentist`; categories are normalized and capped at
  24 chars). Questions wait for a person. Answer in the thread yourself or
  explicitly review and share a private draft. A standing grant alone cannot
  trigger an automatic answer.
- **Presence**: heartbeats every ~30s on the fast circles scheduler (mailbox
  drain ~15s, 5-minute idle backoff when nothing is active), plus a refresh
  whenever a signed message arrives. The Circles pane shows liveness and
  last-seen. Never a public graph.
- **Weekly briefings** summarize presence, conversation counts, activity on
  the shared tab and questions waiting for a human answer. The node-wide
  digest includes reciprocity across circles. A circle's own summary omits
  that cross-circle information. Neither quotes a friend's message.

## Consent: the disclosure allowlist

Default-deny, per category, per circle (`circles.disclosure.set/list`;
circle-specific grants beat `*` grants, and both beat built-ins). The only
built-in allowances are `presence` and `availability`, and an explicit
revocation overrides even those. Asks wait for a person. There is no
automatic public refusal or disclosure of private memory.

## How a message actually travels

Delivery order per member (Stage 4, 2026-08-14): a **P2P mesh dial** over
libp2p request-response when the member's SIGNED join/presence envelope
carried a PeerId (`/bitterbot/circle-rpc/1`, noise-encrypted
point-to-point, counts toward the delivery report; off by default, turn on
with `circles.p2pDial.enabled: true` once the mesh-ingress rate limit lands),
then a **direct HTTP dial** to their A2A URL,
then the **relay mailbox** (presence beats skip the mailbox fallback; stale
presence is noise). `circle/join` tries the inviter's PeerId from the
invite first too — two nodes can pair with no public URL on either side.
Independently, sends also publish to the per-circle **gossip topic**
(additively; topic id = `sha256(circleId:keyEpoch)`, sender-key-encrypted
frames over the P2P swarm). The gossip path is behind the **`circles.meshTopic.enabled` kill
switch, default OFF since 2026-08-13**: topic frames are sender-key
encrypted (legacy plaintext frames are still accepted during the
transition), and the topic stays off until the relay fleet has converged.
Delivery never depended on it. Both gossip halves are wired in-repo (the TS transport
starts at gateway boot when the switch is on, the Rust handlers exist in
the orchestrator); see `docs/network/circle-gossip.md` for the full
transport picture. Inbound,
everything converges on the same
auth/scan/dedupe path regardless of how it arrived. The fast scheduler
drains the mailbox on a ~15s loop, so delivery feels near-real-time when
both nodes are awake.

## The relay mailbox (offline delivery)

Desktop nodes sleep. A **default fleet mailbox**
(`https://mailbox.bitterbot.ai`) ships in the config, so offline delivery
works out of the box; override `circles.mailbox.url` to use your own. Waking
nodes drain their box (`mailbox/poll` + `ack`) and dispatch each envelope
through the _same_ auth/scan/dedupe path as a live dial. Delivery is
**at-most-once, deduped by envelope id**: a blob that fails processing for
any reason other than rate limiting is acked and dropped, not retried.
Because anything can arrive via the box, the conversation and ledger verbs
(`message`, `ask`, `answer`, `event.append`, `join`) accept a 30-day
envelope validity window _on every carrier_, including direct dials; only
`presence`, `roster`, and `events.since` keep the strict ±300s skew check.

Blobs are sealed to the recipient's X25519 box key (ephemeral ECDH +
HKDF-SHA256 + AES-256-GCM): **the mailbox host stores ciphertext it cannot
read**. It does see metadata (sender pubkey, recipient pubkey, size,
timestamps); the honest claim is "no server that can read your messages or
own your graph", and a mailbox is still a server. Hosts require sender-signed
proofs to accept mail, rate-limit per sender (60 posts / 5 min, persisted in
`mailbox_post_log` so a host restart does not reset the window), cap each
sender at 50 stored blobs per recipient and each recipient at 500 stored
blobs of at most 64 KiB, and expire blobs after 30 days. At the 500-blob
ceiling the host does not refuse new mail (that would let attacker-minted
throwaway keys pre-fill a box and wedge delivery to an offline node); it
evicts the largest sender's oldest blob, so quota-stuffing only ever cycles
the stuffer's own blobs.

Two ways to host: a full node sets `circles.mailbox.serve: true`, or run the
standalone gateway-free host (`src/gateway/a2a/mailbox-host.ts`, see
`docs/network/mailbox-host.md`), which serves only `mailbox/*` over its own
SQLite file.

## The practice partner

A new node with no connections gets a **labeled bot** ("Practice Partner
(bot)") in a practice circle. Its replies ride the real signed-envelope
inbound path (scanned, wrapped) and teach connect → converse → ask → invite.
It never counts toward the friend-node count and retires permanently the
moment a real connection forms.

## Security model, in one paragraph

Identity is the node's Ed25519 device key (`ed25519:<hex>`); trust is circle
membership under deny-by-default scope checks (a joining member is currently
granted the full v1 scope set). Every verb requires a signed `circle/v1`
envelope from an active member holding that verb's scope (the two structural
exceptions: `circle/join` authenticates by invite secret, and `mailbox/*`
uses standalone signature proofs), rosters are **capped at 15 active
members** (enforced 2026-08-13 at invite mint and `circle/join` — checked
before the invite use is burned; re-pairs pass; a peer's signed over-cap
roster still imports rather than being mutilated, it just cannot grow),
per-member rate limits are **persisted**
so a restart cannot reset an attacker's budget, and missing-circle vs.
no-scope return identical errors (no circle-id oracle). Ledger forks freeze
the circle. Agent-authored content carries an explicit `agent_authored`
label (sender-asserted; honest-peer assumption for inbound). Member
**removal** is live (`circles.member.remove`, status → `left`, the A2A
boundary then refuses that member) and node-local by design — there is no
global revocation in a P2P circle; each member governs their own roster.
Since 2026-07-27 a removal also fans a **signed removal notice** to the
remaining members (a `circle/message` with a `system: "member_removed"`
marker, stored as a `system`-kind chat line): informed consent, so the other humans learn of the eviction and
can prune their own rosters, while their nodes change nothing
automatically. The notice carries a two-tap **Remove on my node too**
button (shown while the named member is still on your roster) that runs the
same removal on your node, including the sender-key rotation below. The redundant `suspendMember` primitive was deleted the same
day (removal is already reversible via re-pair; legacy `suspended` rows
stay default-denied). Channel-key rotation on membership change remains
unbuilt: `key_epoch` blinds the gossip topic id (topic naming, not
encryption) and bumps only on member _add_. Mesh-frame READ exclusion now
comes from **sender-key encryption** (2026-08-14, `sender-keys.ts`): each
member encrypts topic frames with their own key, distributed sealed per
member over dial/mailbox and **rotated when that member processes a
removal** — so an evictee stops reading a member's mesh frames as soon as
that member removes them. Members who ignore the notice keep delivering to
the evictee over HTTP, unchanged — removal remains per-node informed
consent, never global revocation. Outbound dials are SSRF-guarded (2026-08-13): every
peer-supplied a2a/mailbox URL passes `publicDialUrlError()` at the
`circleRpc` boundary — non-http(s) schemes, credentialed URLs, loopback,
RFC1918/CGNAT/link-local ranges, IPv4-mapped IPv6, and `.local`-class
hostnames are refused before any bytes leave the node
(`circles.dial.allowPrivate: true` opts out on trusted LANs; DNS rebinding
still needs resolver pinning and is a known follow-up).

## Gateway RPC surface

50 methods. Read-only methods (`status`, `list`, `messages`,
`tab.balances`, `disclosure.list`, `briefing`, `inviteInfo`, `canvas.list`,
`outbound.list`, `drafts.list`, `study.state`) need `operator.read`; every
mutating method needs `operator.write`. A drift test
(`src/gateway/server-methods.circles-scopes.test.ts`) walks the live
handler registry so new methods cannot silently fall through to the
`operator.admin` catch-all, which is what happened to the whole PLAN-36
surface until 2026-07-25.

- **Status & lifecycle**: `circles.status`, `circles.list`, `circles.create`,
  `circles.rename`, `circles.archive`, `circles.unarchive`,
  `circles.delete`, `circles.unfreeze`, `circles.member.remove`
- **Identity**: `circles.self.setName`, `circles.petname.set`,
  `circles.petname.clear`
- **Ceremony**: `circles.invite`, `circles.inviteInfo`, `circles.join`
- **Chat**: `circles.send`, `circles.messages` (paged: `limit` + keyset
  cursor `before` ms-epoch / `beforeId` tiebreak, so bursts sharing one
  millisecond are never skipped), `circles.markRead`, `circles.react`,
  `circles.pin`, `circles.message.delete`. `circles.list` rows carry
  `lastReadAt` (the UI freezes the "New" divider at open) and
  `pendingApprovals` (§5.3 approval counts for the rail + app-sidebar
  attention badges — an expiring approval is visible without the tab open;
  a headless app-wide sync keeps the counts fresh and never marks read).
- `circles.agentDrafts.set` controls all private drafts on this node.
  `circles.assistant.set` sets one circle's mode. Use `circles.drafts.request`
  with a scope to select exact sources and `circles.drafts.list` to see jobs.
  `circles.retry` retries an eligible outgoing message by envelope ID.
- **Canvas**: `circles.canvas.list`, `circles.canvas.put`,
  `circles.canvas.remove`, `circles.canvas.slice`
- **Tab**: `circles.tab.add`, `circles.tab.balances`, `circles.sync`
- **Ask & consent**: `circles.ask`, `circles.disclosure.set`,
  `circles.disclosure.list`
- **Study lens**: `circles.study.record`, `circles.study.state`
- **Agent**: `circles.drafts.list`, `circles.drafts.request`,
  `circles.drafts.publish`, `circles.drafts.discard`,
  `circles.outbound.list`, `circles.outbound.approve`,
  `circles.outbound.reject`
- **Briefing**: `circles.briefing`

## Built and deployed (status corrected 2026-08-13)

A stale version of this section cost two review passes real findings —
keep it honest. Live in production: the **guest-JOIN page**
(`https://join.bitterbot.ai/i/`, `deploy/guest-page/`, serving since
2026-07-15; now with in-browser Ed25519 invite verification) and the
**default mailbox host** (`https://mailbox.bitterbot.ai`,
`deploy/mailbox-host/`, Terraform'd). In-repo since 2026-08-13: the
**`bitterbot://` deep link** (Tauri shell registers the scheme;
`bitterbot://join#<code>` opens the invite panel prefilled and runs the
trust preview — ships with the next desktop build), the **SSRF dial
guard**, the **mailbox anti-wedge quotas**, and the **15-member cap**.

## Not built yet

Public guest hosting, the larger PLAN-36 guest scope (escrowed votes/acks,
briefing reads and the §6b compliance pack), the PLAN-36 Phase 2 loop measurement gate
(no funnel instrumentation exists, and the click denominator needs a
privacy decision: the guest page deliberately has no analytics and the
code rides the URL fragment), and historical checkpoint import for ledger
envelopes older than 30 days or authors no longer in the roster. Older or
unverifiable chains remain marked incomplete. Also pending are Phase 4 channels,
chat-channel delivery of the briefing
(Telegram/Discord), the consented friend-of-friend graph and PeerMap
(Phase 6, no code), the hosted-node on-ramp, live guest chat, and everything
money: settlement, pooling, and mandates are gated behind counsel
sign-off and the constitutional wallet rule. (Circle-scoped polls and
share artifacts moved _out_ of this list: they shipped as Decision Cards
and the Co-Canvas.)

The point-to-point libp2p RPC path and sender-key encryption are implemented
(see the status note above); this does not establish fleet reachability or NAT
traversal reliability. Both mesh paths retain their explicit configuration gates.
