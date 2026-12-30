# Learn when to recheck local evidence

A [hybrid service binding](hybrid-evidence.md) can learn a different trust window for each local publication source. Bitterbot compares reports with live reads during ordinary owner checks. It always starts with live verification. It earns a local shortcut only after the report and provider have agreed repeatedly. Approving an eligible saved check enables [predictive background reads](decision-prefetch.md) by default.

**Use this for recurring checks where an occasional wrong advisory answer is acceptable.** An upstream change is invisible until a live check or a corrected publication. For fast-changing or consequential facts, keep `trustSeconds` at zero or use the [direct reader](service-evidence.md). Check the [evaluation](../../benchmarks/evidence-trust/README.md) for measured error rates, startup cost and the effect of a sudden publisher failure.

## Configure a mirror

Learning is on by default for eligible mirrors with a positive `trustSeconds`. Set this ceiling to the largest delay you can tolerate. Existing mirrors without a `learnTrust` flag start verifying live, so initial checks may take longer. Explicit `true` and the default share the same history. Calendar gaps and zero-second limits always require live confirmation. For example, the following binding lets a local publication earn up to 90 seconds of trust.

```json
{
  "memory": {
    "decisionEvidence": [
      {
        "agentId": "main",
        "key": "preference.decision.merge",
        "mirrorCaseId": "typescript-pr-57465",
        "sources": [
          {
            "kind": "github_pull",
            "id": "code",
            "owner": "microsoft",
            "repo": "TypeScript",
            "number": 57465,
            "test": "merged",
            "signal": "merged",
            "mirror": {
              "id": "merge-file",
              "maxAgeSeconds": 3600,
              "trustSeconds": 90
            }
          }
        ]
      }
    ]
  }
}
```

After the gateway loads the configuration, pin the rule and check it through the private local agent. The corresponding `memory_pin` calls are below.

```json
{ "action": "pin", "key": "preference.decision.merge", "value": "merged" }
```

```json
{ "action": "acquire", "key": "preference.decision.merge" }
```

By default, [automatic publication](decision-workflows.md#automatic-evidence-reuse) saves verified service observations without requiring a separate publisher. These observations have their own history. To restrict local reuse to operator reports, set `autoPublish` to `false` inside the mirror.

An optional publisher can write `decision-evidence/merge-file.json` under this agent's directory using the [snapshot format](decision-evidence.md). Each new measurement needs its own version and actual observation time. The file must describe exactly the same PR and predicate. Use the configured case ID, a valid batch ID and a boolean `merged` observation. Repeated checks of a single version cannot establish trust. Do not assign a new version to an unchanged measurement just to build history.

## How the window changes

- `maxAgeSeconds` limits how old a report may be to guide planning. `trustSeconds` is the hard ceiling for an answer based on the report. The ceiling ranges from zero to 300 seconds and cannot exceed the planning lifetime. A zero ceiling keeps the report hint-only. Calendar availability is always live because its time window moves.
- Each mirror starts at zero. The learner groups valid comparisons by report age up to 10, 30, 90, 180 and 300 seconds. After 24 distinct matching publications in a group, it can trust reports through that group's upper edge, clipped to the operator's ceiling. This assumes a younger measurement is generally at least as reliable. Shorter ages with outstanding failures block longer windows until they also recover. These thresholds are heuristics, with no statistical guarantee.
- Comparisons require the same local file on two reads, two consistent live responses observed no earlier than the preview, and matching scope. For Sheets the batch must also match. The learner compares the exact projected values, including raw counts. It never promotes a report from a timeout, a denied request, a stale provider response or the agent's own answer. A service the planner can skip produces no sample.
- After four local uses the next eligible check requires live verification. A window also requires a fresh check after a day without confirmation of the supporting age group. A failed audit leaves verification due. A detected mismatch inside the trusted window withdraws **all** earned support for that mirror. A failure beyond the window blocks its age group and longer groups. A known bad publication must go through the service.
- Each age group's support expires after 30 inactive days. An inactive history can remain in the database until reuse, eviction or rule deletion. Learning state stays in agent SQLite, scoped to the current rule revision, agent, service target, mirror settings and case. Dynamic case changes start fresh. Choose a stable case ID only when it genuinely identifies a fixed target. No trust transfers between cases.
- State is bounded to 64 scopes per rule revision. Each holds counters, times, and digests of the most recent 64 distinct publication versions and 64 rejected versions. Older versions can count again after eviction. The table contains no raw reports, account identifiers or provider credentials. The ordinary configuration and tool transcript still need protection.

## Inspect and disable

`memory_pin get` exposes the effective learning setting and ceiling. On acquisition, inspect `routing.previews[].learning` for the window **before** this check, the routing reason and any comparison outcome. `collect` means the chosen age needs more evidence. `audit` requests a live recheck, `local` allows the report, `rejected` marks a previously disagreeing version, and `unavailable` means the learner cannot safely use its store. Cite only the final `evidence` entries. Use the next check to see any changed window.

The learned path can read the mirror twice and the service twice per logical source. Automatic publication can add one local lookup when an operator report is missing or too old. With three sources, the limit is fifteen evidence reads, including up to six service reads, excluding credential exchange. A service failure cannot expand the trust window. Both `shadow` and `active` counterfactual modes support this behavior on `acquire`. Dream replay does not initiate the reads.

**To stop using local answers, set `trustSeconds` to zero.** Set `learnTrust` to `false` to trust the full fixed window immediately. Removing that flag re-enables learning. Removing the mirror restores direct service checks. Superseding, retiring or deleting a decision invalidates its learned state.
