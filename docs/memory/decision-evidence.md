# Read evidence for a recurring decision

A local owner can ask Bitterbot to check a recurring rule against approved current sources. The new `memory_pin` action `acquire` chooses which source to read first, tries another useful source if a check fails and verifies the evidence before giving a result. Nothing is sent, scheduled or changed.

[Decision rules](counterfactual-learning.md) · [Read live services](service-evidence.md) · [Hybrid acquisition](hybrid-evidence.md) · [Learn trust windows](evidence-trust.md) · [Local benchmarks](../../benchmarks/decision-evidence/README.md) · [Service comparison](../../benchmarks/service-evidence/README.md)

## One working example

Suppose a weekly report should flag a drop of at least 10% in completed orders, except while reporting is paused. The order export supplies the counts. A separate standing preference records whether reporting is paused.

Merge the following into your configuration. Use the agent's own ID. No sources are enabled by default. Keep the canonical ledger, dreams and replay enabled. For agents with configured bindings, the decision tool defaults to `active`. An explicit `off` disables it. In shadow, ordinary `check` continues to use written order. The explicitly invoked `acquire` action plans reads in either mode, including before the first eligible dream.

```json
{
  "memory": {
    "dream": { "counterfactual": "shadow" },
    "decisionEvidence": [
      {
        "agentId": "main",
        "key": "preference.decision.week",
        "maxReads": 2,
        "sources": [
          {
            "kind": "snapshot",
            "id": "orders",
            "signals": ["completed_drop_10pct"],
            "maxAgeSeconds": 3600
          },
          {
            "kind": "pin",
            "id": "pause",
            "signal": "paused",
            "factKey": "project.reporting_paused",
            "maxAgeSeconds": 604800
          }
        ]
      }
    ]
  }
}
```

The owner can give the agent this instruction.

> Remember to flag a decline of at least 10% in completed orders, unless weekly reporting is paused. Reporting is currently active. Check the published export for week-02.

The agent encodes the two durable facts with separate `memory_pin` calls.

```json
{ "action": "pin", "key": "preference.decision.week", "value": "completed_drop_10pct & !paused" }
```

```json
{ "action": "pin", "key": "project.reporting_paused", "value": "false" }
```

The order exporter publishes `decision-evidence/orders.json` under the configured agent directory. By default for this example the directory is `~/.bitterbot/agents/main/agent`. The exporter supplies the original observation time in Unix milliseconds. Replace the example timestamp with the actual measurement time. Never refresh a stale measurement just by changing its timestamp.

```json
{
  "agentId": "main",
  "key": "preference.decision.week",
  "sourceId": "orders",
  "caseId": "week-02",
  "batchId": "weekly-run-42",
  "version": "orders-17",
  "observedAt": 1798502400000,
  "observations": {
    "previousTotal": 140,
    "previousCancelled": 20,
    "currentTotal": 140,
    "currentCancelled": 33
  }
}
```

Ask `memory_pin` for `get` with the rule key to discover the available sources and whether the call needs a case. To run the check, the agent makes one call.

```json
{ "action": "acquire", "key": "preference.decision.week", "caseId": "week-02" }
```

With fresh records the result is `flag`. Last week had 120 completed orders. This week had 107. The inclusive cutoff was 108. If reporting is paused, the result is `clear` even when the export is unavailable. If reporting is active and the export is unavailable, the result is `unknown`.

## Local sources

You can combine these sources with [read-only service connections](service-evidence.md) to GitHub, npm, Gmail, Google Calendar, Google Sheets, Slack and Notion.

| Kind       | What can establish evidence                                                                                           | Limits                                                                                                                                                                                                        |
| ---------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `snapshot` | One local JSON report named `<id>.json` under the fixed publication directory. It can supply several signals at once. | Match the exact key, agent, source, case and batch. Require a version and fresh timestamp. All accepted reports for a check must share a batch. No paths, URLs or file names from tool arguments.             |
| `pin`      | One active, unsuppressed `user_directive` or `agent_pin` with exact value `true` or `false` stored as text.           | Boolean signals only. Age runs from the revision's start. Passive reinforcement does not refresh it. An agent pin represents the agent's interpretation and has no separate proof of owner confirmation.      |
| `task`     | One live Bitterbot task status in the active task store.                                                              | Exact configured task ID and identical owning session. Returns the result of a status comparison. The timestamp is the task's last update. A completed status does not independently verify the work product. |

For example, bind a task to `finished` by adding this entry to a rule's sources, using its real task ID.

```json
{ "kind": "task", "id": "job", "signal": "finished", "taskId": "task-27", "status": "completed" }
```

A missing task store, another session's task, an absent source or an invalid record cannot establish a negative answer. Use a different key for a different standing decision. Configure one logical source per machine signal. A service can also have an explicitly configured local mirror. Signals beginning with `ask_` are reserved for the owner. Supply the specific case ID when `get` returns `acquisition.requiresCaseId` as true. The caller can additionally supply a known rule `revision` to reject a stale request. Caller-supplied observations are rejected by `acquire`.

An operator must connect the exporter and choose sources they trust. Store reports in a directory controlled by the publisher, restrict permissions and replace files atomically. The schema and timestamps check consistency. They cannot authenticate a dishonest publisher or prove that an apparently current export is factually correct. Use globally unique case IDs, such as a year, week and account together. A standing pin applies across that binding's cases.

## Reading the response

- `outcome` is `flag`, `clear` or `unknown`. A successful tool call with `unknown` still needs evidence. Every result is advisory.
- `attempts` lists source IDs, status and usable signals. `reads` includes rechecks. `evidence` contains source ID, observation time, projected values and a short content reference. A settled decision returns only values sufficient to establish it. The reference detects changes and carries no proof of authorship. Avoid logging private evidence. Ordinary transcript retention still applies.
- `missing` lists signals that can individually change the outcome in a compatible case. `needs` lists raw fields required for fresh bundles. `question` is a candidate for the owner only when at least one answer can settle the rule and the machine read limit is not holding back a useful source. It is never sent automatically. Its `ifTrue` and `ifFalse` values are hypothetical. If the owner replies, the agent can use the existing `check` action with the rule revision and current observations for a manual evaluation.
- If a source changes during verification, or reports belong to different batches, acquire a fresh consistent set. Never reuse a failed result. A changed, retired or forgotten rule invalidates the in-flight check. No source results are stored as memories by the acquisition code.

## Scope and limits

The planner considers up to six signals, six sources and three initial reads by default. Set `maxReads` from one to six. Each accepted source gets one additional validation read. Local reads have an 800 ms budget and local-only checks get 2.5 seconds total. Remote reads have a four-second budget and checks with eligible services get twelve seconds total. A timeout stops waiting. An underlying local read can still finish and close its handle. Revalidation checks consistency across sources without an atomic transaction spanning files, databases and services.

Reports are bounded to 32 KiB, regular single-link files, with no extra fields. Source IDs start with a lowercase letter and continue with lowercase letters, digits, underscores or hyphens up to 40 characters. Age limits for reports and pins range from one second to one year. See the [configuration schema](../../src/memory/decision-evidence-contract.ts).

Removing the binding disables acquisition for that rule on the next tool configuration. Turning dream counterfactual mode off restores the ordinary pin interface. Neither action deletes the underlying report, task or pin. Only explicitly configured service sources can make external requests. There is no general web access or background polling in this path.
