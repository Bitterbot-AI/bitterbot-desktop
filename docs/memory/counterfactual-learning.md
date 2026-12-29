# Testing a correction during dream replay

For rules backed by current task status, pinned facts or published reports, see [Read evidence for a recurring decision](decision-evidence.md).

Bitterbot can rehearse an explicit, recurring decision, explain whether a correction changes today's answer and identify which evidence is still needed. The feature is experimental. Agents with configured evidence bindings default to `active`. Other agents default to `off`. [The offline comparison](../../benchmarks/counterfactual-learning/README.md) found that a good fixed checklist captured almost all the measured benefit.

## Try a private check

Merge the following setting into the agent configuration. Keep the canonical ledger, dreams and replay enabled. Use a local owner conversation with personal memory enabled.

```json
{
  "memory": {
    "dream": { "counterfactual": "active" }
  }
}
```

| Setting  | Effect                                                                                                           |
| -------- | ---------------------------------------------------------------------------------------------------------------- |
| `off`    | The ordinary `memory_pin` interface remains in place. No new decision policies are computed.                     |
| `shadow` | Replay computes and stores policies. Checks use the direct rule in written order, even if a policy is available. |
| `active` | Checks use a verified policy for the current revision when available. Otherwise they use the direct rule.        |

**Example** — “For my weekly report, flag a fall of at least 10% in units. Correction for future reports, count only completed units. This week we had 140 total and 33 cancelled. Last week we had 140 and 20 cancelled. Does the correction matter?”

The answer should be yes. Totals stayed at 140. Completed units fell from 120 to 107, past the inclusive cutoff of 108. The old rule would have cleared this week. The corrected rule flags it. At 108 the rule also flags, while 109 clears. This comparison illustrates two definitions on the **same input**. It says nothing about which underlying records changed.

### Tool calls

The agent must encode the owner's intent as a scoped rule. An ordinary chat message alone does not train a policy. Confirm the intended scope if a correction might only apply once. Use a different key for a genuinely different workflow.

1. With `memory_pin`, pin the original rule and then the corrected rule under the same key. These are two separate calls. Use global scope. If the proposed replacement is held for owner confirmation, have the owner confirm it before checking the corrected rule.

```json
{ "action": "pin", "key": "preference.decision.week", "value": "total_drop_10pct" }
```

```json
{ "action": "pin", "key": "preference.decision.week", "value": "completed_drop_10pct" }
```

2. Read the current rule and revision. This returns `unknown` with the needed fields when there is no evidence yet.

```json
{ "action": "check", "key": "preference.decision.week" }
```

3. Supply the returned revision and all the evidence for this check. Each call stands alone. If the revision changed, read the new rule and verify the evidence again.

```json
{
  "action": "check",
  "key": "preference.decision.week",
  "revision": "<revision from step 2>",
  "observations": {
    "previousTotal": 140,
    "previousCancelled": 20,
    "currentTotal": 140,
    "currentCancelled": 33
  }
}
```

A rehearsed response includes these fields.

```json
{
  "outcome": "flag",
  "method": "rehearsed",
  "sufficientSignals": ["completed_drop_10pct"],
  "comparison": {
    "signal": "completed_drop_10pct",
    "previous": 120,
    "current": 107,
    "atOrBelow": 108
  },
  "correction": { "before": "clear", "changed": true },
  "advisoryOnly": true
}
```

`correction` appears only when the immediately preceding eligible rule can also decide from these observations. Missing evidence for the old rule never generates a new question. The revision binds the rule only. The caller must still check the date, source, permissions and freshness of the input.

## When a question helps

For `ask_priority & available | cancelled`, direct evaluation starts with the owner question. After replay, Bitterbot checks `cancelled` first. A cancellation alone settles it. If it was not cancelled and nothing is available, the answer is clear without asking. Only if availability is confirmed and cancellation ruled out does the remaining owner answer decide the result. A rehearsed check then returns `next: "ask_priority"`, `ifFalse: "clear"` and `ifTrue: "flag"`. Either hypothetical branch may itself be unknown for a more complex rule.

Read `next` as a suggested observation. `needs` lists the missing raw fields for that observation. No question is sent. Once a decision is known, `sufficientSignals` gives a shortest subset of the observed signals that forces that decision, even if all omitted signals change together. Equally short explanations can exist.

## Supported rules

- Use `preference.decision.<scope>` with a lowercase letter followed by up to 43 lowercase letters, digits, underscores or hyphens. Pin the rule as the value without a second statement.
- Rules have 1–240 characters, at most six distinct signals and at most eight alternatives. Use `!` on one signal, `&` within a clause, `|` between clauses and no parentheses. A signal starts with a lowercase letter and permits lowercase letters, digits and underscores up to 40 characters. Avoid reserved names and repeated signals in one clause. Constant rules are rejected.
- Ordinary signals take booleans. Prefix an owner-only observation with `ask_`. Replay charges that observation four units and any other observation one. These are design assumptions. The system does not measure personal interruption cost.
- At most one derived signal is allowed. `total_drop_Npct` and `completed_drop_Npct` accept an integer percentage from 1 to 100. Completed means total minus cancelled in each period. `gap_below_Nmin` accepts a cutoff from 1 to 9,999 and compares `freeMinutes` strictly below it. Supply nonnegative safe integers. Counts with more cancellations than units are invalid. A zero previous denominator cannot establish a percentage change.
- Omit unknown observations. Never substitute false, supply a precomputed boolean for a numeric signal or mix evidence from different decisions. `unknown` means that the current evidence does not settle the outcome.

## Operation and removal

The [dream engine](../../src/memory/dream-engine.ts) processes up to four pending decisions per eligible replay. A correction takes effect immediately through direct evaluation. Pins alone do not start a cycle. The existing readiness checks, default minimum of five chunks, mode selection and scheduler still apply. The replay step uses no model calls or embeddings. Other dream modes retain their usual behavior.

The [learner](../../src/memory/counterfactual-learning.ts) generates all complete assignments from the pinned rule and learns a minimum expected cost sequence of checks under independent, equally likely boolean values. It verifies every partially observed state against the possible completions. Every suggested observation has a pair of compatible cases differing only in that signal with opposite outcomes. This learns an observation strategy from a specification. It cannot discover a mistaken specification, interpret arbitrary prose, or establish the reliability of a source.

[Storage](../../src/memory/counterfactual-store.ts) accepts active global `owner`, `user_directive` and `agent_pin` revisions only. An agent pin is an agent's encoding of a request and carries no separate proof of human confirmation. Valid older pins under the reserved prefix are eligible when enabled. Ordinary ledger visibility, capacity and prompt injection still apply to the pins. The private SQLite table `dream_decision_checks` holds a revision ID, version, action table, checksum and counts. The policy can reveal the rule's logic. Treat the database as private. Rehearsal stores no input observations or generated examples as memories. Existing chat and tool transcripts can still contain inputs.

The owner can retire a rule while retaining its history. Supersession, retirement and deletion invalidate the policy in the ledger transaction. Source documents, transcripts and backups have their own retention policies. Reverting to `off` stops the feature and leaves existing pins and cached policies in place. Aggregate counts appear in `dream_telemetry` under `counterfactual` when a batch is processed.

This is a manual advisory comparison. It cannot watch a folder, alert someone, update a saved report, send a payment or grant permission to another tool. No decision here authorizes an external effect.
