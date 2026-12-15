---
title: "Anonymous Usage Totals"
summary: "What the network usage report sends, who can read it, and how to turn it off"
---

# Anonymous Usage Totals

Bitterbot nodes on the P2P mesh share one small statistic with the network management tier:
how many tokens they used per model. Management nodes add these numbers into whole-network
totals per model. It is on by default and can be turned off with one setting.

## What is sent

Every six hours a node sends, for each day, provider and model it used since the last report:

- the number of calls
- input, output, cache-read, cache-write and reasoning token counts

That is all. The report does not contain prompts, replies, tool calls, costs, session or agent
names, channels, wallet addresses or anything from memory.

Model names are sent only for publicly priced models (for example `anthropic/claude-opus-5-5`).
Local models, any model Bitterbot has no public price for, and every model of a provider you
defined or customized under `models.providers` are reported as `local/other` or `other/other`,
so a private model name never leaves your machine.

Usage from before reporting first ran on a node is never sent.

## Who can read it

The report is encrypted on your machine to the usage-collector public key that ships with the
release. Only a management gateway holding the matching private key can open it. It travels on
the mesh telemetry topic, so other peers relay it, but they see ciphertext only.

## What "anonymous" means here

Mesh telemetry is signed, so a management node can see which peer sent a report at the moment
it arrives. Management nodes use that only to rate-limit senders, in memory. They store
network totals per day, provider and model, plus a random report id used to drop duplicates.
No peer id, address or per-node number is written to disk, and the `management.usage` method
returns totals only.

This is a policy enforced by the management code, not a cryptographic guarantee: you are
trusting management-node operators to run the published code.

## Turning it off

Any one of these stops a node from sending reports:

```json5
{
  p2p: {
    usageReporting: { enabled: false },
  },
}
```

- `p2p.topics.telemetry: false`
- `p2p.enabled: false` (leaves the mesh entirely)
- environment variable `BITTERBOT_USAGE_REPORTING=0`

The local usage ledger ([Usage tracking](/concepts/usage-tracking)) is unaffected either way.

## Limits

- Numbers are self-reported. A modified node can send false numbers or none. Management nodes
  bound each report (row count, per-field ceiling, one report per peer per hour) but cannot
  verify it. Treat totals as an estimate, not as billing data.
- A report is delivered only if a management node holding the key is reachable when it is
  sent. A node with no mesh peers keeps its numbers and retries at the next interval.
- Only nodes running a release that includes this feature report.
- Each management node keeps its own totals. They are not merged across management nodes.

## For management-node operators

Reading reports needs the usage-collector private key at `<keyDir>/usage-collector.json`
(default `~/.bitterbot/keys/usage-collector.json`) on a gateway running with
`p2p.nodeTier: "management"`.

```bash
npx tsx scripts/usage-collector-keygen.ts
```

The script creates the key if none exists (it never overwrites one) and prints the public key.
Nodes seal reports to the keys in `DEFAULT_USAGE_COLLECTOR_PUBLIC_KEYS`
(`src/infra/usage-network-report.ts`) or, when set, to `p2p.usageReporting.collectorPublicKeys`
(up to four). To let a second management gateway read reports, copy the key file to it over a
secure channel. If the key is lost, past totals stay in the database but new reports cannot be
read until a release ships a new public key.

Totals are available from:

- the `management.usage` gateway method (`{ days }`, default 30, max 365), which needs the
  operator read scope and fails on non-management nodes
- the **Model Usage** tab of the management dashboard (`/management`, also shown under
  **Management** in the Control UI): headline totals, tokens per day, and a per-model table
  with each model's share, over 7 days to one year

The relay droplets run the orchestrator only and do not decrypt or store reports.
