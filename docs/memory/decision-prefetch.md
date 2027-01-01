# Prepare evidence before a recurring question

When you check the same thing at predictable intervals, Bitterbot can make a read shortly before the next question. An eligible answer can then use the verified local observation while it is still fresh. The gateway stays silent until you ask.

## Approve a check

In a private administrator chat, send `Remember check Has Acme/Widget PR #42 merged?`. If the [saved check](decision-workflows.md) is eligible, the offer explains the background reads and daily limit. **Approving the check enables prefetch by default.** Approval makes no service calls. The gateway waits for four regularly spaced requests before making a prediction. To change this later, use the code from the reply or from `saved checks`.

| Message                      | Effect                                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------------------- |
| `prefetch check <code>`      | Resume predictive reads for a stopped check or enable them for an older eligible check.            |
| `saved checks`               | See predictions served, preparation attempts, and the next scheduled read if there is one.         |
| `stop prefetch check <code>` | Cancel background work and clear its timing history. The saved check still works when asked.       |
| `remove check <code>`        | Remove the saved shortcut and its background permission. Existing operator bindings are unchanged. |

Earlier offers and approvals that promised on-demand access keep that scope. Checks you stop stay off across restarts. To suspend predictive reads across the gateway, set `memory.decisionPrefetch` to `false`. Existing grants are preserved. Checks offered or approved while this switch is off stay on demand until explicitly enabled. Stopping prediction does not delete observations that ordinary evidence acquisition is already permitted to use.

## When preparation happens

Bitterbot keeps four successful request start times for the approved check across the agent's private owner chats. Requests less than two seconds apart do not add a sample. The last three gaps must each be between 12 seconds and eight days. Their spread must fit both 20% of the median gap and 75% of the lead time. A cadence with large timing variation stays on demand.

The next prediction uses the median gap. The gateway adjusts its lead using a moving average of observed live acquisition time. It aims for twice that time plus one second, bounded by 2.5–4.5 seconds and capped at 45% of the mirror's configured trust limit. Short trust limits can reduce the lead below 2.5 seconds.

Each qualifying question can schedule one attempt. A missed question does not schedule more work. The gateway can recover an outstanding prediction after restart for configured agents. It skips work past the predicted time. There is no periodic service polling, model inference, unsolicited message or service write.

## Eligibility, limits and costs

- The check must have one fixed service target with a learned, automatically published mirror and a trust ceiling of at least five seconds. This includes eligible GitHub, npm, Gmail label, Slack reaction and Notion checkbox checks. Dynamic cases, Sheets, moving Calendar windows, compound checks, task records and pins stay on demand.
- The gateway checks the current owner grant, rule revision, session policy, source configuration and feature switches again before reading or publishing. A change can invalidate a pending job.
- Each agent database permits 24 preparation attempts per rolling 24 hours, at least two seconds apart. Only one preparation runs for an agent at a time. A failed attempt imposes a 15-minute pause on that check. Successful preparation normally makes two service reads. Credential exchange can require a separate request. The budget covers preparations, not ordinary user requests.
- Foreground decisions retain the [existing trust policy](evidence-trust.md). Preparation cannot grant itself trust or replace the required live audit. A new mirror needs 24 distinct matching comparisons. A cold check may use **more service reads with no immediate speedup** while a subsequent user request verifies an earlier preparation.
- Replies identify a prefetched local copy and show the observation timestamp. If trust is insufficient, the live service still has to answer. A change in the short interval between observation and question can produce an incorrect advisory answer. Use live-only checks for consequential or rapidly changing facts.
- The agent's SQLite database stores the enabling local session identifier, check and grant identifiers, rule revision, recent timestamps, scheduling and receipt times, counts and timing estimates. The normal transcript and evidence policies still apply. The rolling budget survives revocation so re-enabling a check cannot reset it.

See the [gateway evaluation](../../benchmarks/decision-prefetch/README.md) for the tested workload and tradeoffs.
