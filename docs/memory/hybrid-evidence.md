# Choose local or live evidence for a recurring decision

Hybrid acquisition lets a local owner associate a [published report](decision-evidence.md) with a specific [service check](service-evidence.md). Bitterbot chooses where to look each time it runs `memory_pin acquire`. It can combine a local observation with live evidence for another signal in the same rule. This is useful for a release check when a local build report arrives promptly but the package registry changes independently.

**Choose trust deliberately.** A fresh timestamp and two identical reads cannot prove that the publisher has seen the latest change. For volatile or consequential signals, start with `trustSeconds: 0` or a direct service source. Use a positive window only when the publisher is reliable and the resulting delay is acceptable. In the [paired comparison](../../benchmarks/hybrid-evidence/README.md), trusting five-second-old publications sometimes produced wrong answers after a silent change.

[Learned trust](evidence-trust.md) is the default for eligible mirrors with a positive window. The fixed-window examples below keep learning disabled.

## Configure an example

Keep the ledger, dreams and replay enabled. Merge this example into the gateway configuration using the appropriate agent ID. It uses two independent public checks to demonstrate routing. Choose the actual repository, PR, package and version for your own release.

```json
{
  "memory": {
    "dream": { "counterfactual": "shadow" },
    "decisionEvidence": [
      {
        "agentId": "main",
        "key": "preference.decision.release",
        "mirrorCaseId": "release-24",
        "maxReads": 2,
        "sources": [
          {
            "kind": "github_pull",
            "id": "github",
            "owner": "microsoft",
            "repo": "TypeScript",
            "number": 57465,
            "test": "merged",
            "signal": "merged",
            "mirror": {
              "id": "merge-file",
              "trustSeconds": 30,
              "maxAgeSeconds": 3600,
              "learnTrust": false
            }
          },
          {
            "kind": "npm_latest",
            "id": "registry",
            "package": "typescript",
            "version": "5.5.0",
            "signal": "at_target",
            "mirror": { "id": "tag-file", "trustSeconds": 0, "maxAgeSeconds": 600 }
          }
        ]
      }
    ]
  }
}
```

After the gateway loads the binding, ask the local agent to flag a merged change when the latest tag differs from the target. The agent pins the rule and invokes the check.

```json
{ "action": "pin", "key": "preference.decision.release", "value": "merged & !at_target" }
```

```json
{ "action": "acquire", "key": "preference.decision.release" }
```

The publisher writes `decision-evidence/merge-file.json` under the agent directory, for example `~/.bitterbot/agents/main/agent/decision-evidence/merge-file.json`. Here is the expected shape. Use the actual observation time in Unix milliseconds. Never refresh an old measurement by rewriting its timestamp.

```json
{
  "agentId": "main",
  "key": "preference.decision.release",
  "sourceId": "merge-file",
  "caseId": "release-24",
  "batchId": "release-run-42",
  "version": "merge-17",
  "observedAt": 1798502400000,
  "observations": { "merged": true }
}
```

The corresponding `tag-file.json` uses `sourceId` of `tag-file` and one boolean `at_target`. Publish files atomically in a restricted directory. The operator is responsible for ensuring each file and service refer to exactly the same predicate, account and object. Change mirror and case identifiers when repointing a binding. The tool never publishes files, retains service responses as a cache or requests new credentials.

## How the choice works

1. Bitterbot considers only signals that could still change the decision. It compares the possible answers under the remaining read budget. Among plans with equal coverage and remaining evidence needs, it prefers fewer expected service reads, then fewer probes. A mirror with an unknown state is initially treated as a local option.
2. It checks the local report for the selected signal, including the agent, key, source, case, batch, time, exact fields and value types. It can accept a complete observation inside `trustSeconds`. A trusted local `merged: false` in the example settles the rule without contacting either provider.
3. Between the trust limit and `maxAgeSeconds` the publication can only influence which service to check first. For example, a file suggesting a change is unmerged makes GitHub a useful first check. The service must establish the result. A hint never becomes a fact, even if the API fails. With enough read slots, the planner weights possible assignments matching each hint three to one. This is an ordering heuristic. Every assignment remains possible. When slots are scarce it disables this weighting to preserve coverage.
4. If a file is missing or too old, learned mirrors can also use a [verified local service observation](decision-workflows.md#automatic-evidence-reuse). Invalid or out-of-scope files still require live evidence. Other local checks can settle the decision first. An unavailable service cannot turn an old hint into evidence. A previously accepted source that changes, expires or disappears during verification invalidates the answer.
5. Bitterbot rereads each accepted source. Reports used together, including Google Sheets, must agree on the batch. The result stays advisory. A second read cannot guarantee an atomic view across independent systems.

## Configuration and receipts

- `mirror` is optional on any service. With no mirrors in a binding the earlier planner and receipt format are preserved. Stand-alone reports, pins and tasks still work alongside services. The mirror itself must be a single-signal snapshot. Each physical ID must be unique in the binding.
- `trustSeconds` is mandatory in a mirror and ranges from 0 to 300. It cannot exceed the mirror's `maxAgeSeconds`, which ranges from one second to a year. A value of zero never accepts a local answer. A Calendar gap is always a hint because the start of its time window moves. The npm service's own cache-age setting is independent.
- For fixed targets, `mirrorCaseId` pins the local case in operator configuration. An invocation cannot override it. Omit that setting when a decision includes a stand-alone snapshot or a Sheets row. In dynamic bindings use `memory_pin get` and supply the actual `caseId` when `acquisition.requiresCaseId` is true. A case ID cannot change a configured service target.
- `maxReads` limits distinct logical sources, including any previewed sources. Each can cost one file preview, one service probe if needed and one verification of the accepted source. With a budget of three, there can be up to nine physical reads for fixed trust. Learned trust can also recheck each file after a service comparison, raising that total to twelve. Automatic publication can add up to three SQLite lookups, raising that total to fifteen. All allow at most six service reads. A credential exchange can add a separate HTTP request. Existing timeouts and local-owner restrictions remain in force.
- `routing.previews` reports the source and mirror IDs and selection status without exposing predicted values. `routing.localReads` and `routing.serviceReads` include verification. `attempts` describes the actual probes used for the decision. Cite only the final `evidence` receipts. When `outcome` is `unknown`, inspect the missing signals and failure reason.
- Remove `mirror` and any unused `mirrorCaseId` to return to direct reads. A stand-alone snapshot keeps that signal entirely local. No existing binding is upgraded automatically.
