# Connect a recurring decision to a service

A private local owner can ask Bitterbot to check a pinned rule against specific records. For example, it can check whether a pull request has merged while the expected npm version still differs from the latest tag. The planner can skip a service when another signal already settles the rule. A result is advice only. The connectors never send mail, post reactions, edit documents, merge changes or schedule events.

Use this when the provider has the relevant state and maintaining a local export is inconvenient or unreliable. If an exporter is available, [hybrid acquisition](hybrid-evidence.md) can check a recent publication or use older observations to prioritize service reads. See the [paired evaluation](../../benchmarks/service-evidence/README.md) and the [local source guide](decision-evidence.md).

## Run a public check

Merge this example into the gateway configuration for agent `main`. Leave the canonical ledger, dreams and replay enabled. With a binding, the counterfactual mode defaults to `active`. You can select `shadow` for written-order checks. Both permit external reads on an explicit `acquire` call. No services are enabled by default.

```json
{
  "memory": {
    "dream": { "counterfactual": "shadow" },
    "decisionEvidence": [
      {
        "agentId": "main",
        "key": "preference.decision.merge",
        "sources": [
          {
            "kind": "github_pull",
            "id": "code",
            "signal": "merged",
            "owner": "microsoft",
            "repo": "TypeScript",
            "number": 57465,
            "test": "merged"
          }
        ]
      }
    ]
  }
}
```

After the gateway loads the configuration, ask the local agent to remember a decision called `merge` that flags when this pull request has merged. Ask it to check now. The corresponding `memory_pin` calls are below, in order.

```json
{ "action": "pin", "key": "preference.decision.merge", "value": "merged" }
```

```json
{ "action": "get", "key": "preference.decision.merge" }
```

```json
{ "action": "acquire", "key": "preference.decision.merge" }
```

The public example returned `flag` for [the merged PR](https://github.com/microsoft/TypeScript/pull/57465) in the smoke test. Verify `attempts` and `evidence` before relying on an answer. `get` exposes the source IDs, kinds, signals and whether a case ID is required. Only the operator configures the targets. The agent cannot send a URL, token, query, observation or replacement record ID to `acquire`. A pinned rule must use the configured signal names. Reserve `ask_` signals for the owner.

## Bind private accounts

Provide credentials to the **gateway process** through a trusted secret manager or its environment. Keep secrets out of conversation, pins, source definitions and version control. Restrict process and child-process access to that environment. Use separate, narrowly authorized accounts when possible. No account sign-in or channel credentials are imported automatically.

A profile called `WORK` uses the following names. Profiles start with an uppercase letter and use at most 32 uppercase letters, digits or underscores. Google profile names cannot end in `_REFRESH`.

| Provider | Environment variable                   | Access to grant                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub   | `BITTERBOT_EVIDENCE_GITHUB_WORK_TOKEN` | Optional for public repositories. Limit the token to the chosen repositories and read access for [issues](https://docs.github.com/en/rest/issues/issues#get-an-issue) or [pull requests](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request).                                                                                                                                                                                                                              |
| Google   | `BITTERBOT_EVIDENCE_GOOGLE_WORK_TOKEN` | OAuth access token. Keep only the relevant scopes from [Gmail metadata](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get) (`gmail.metadata`), [Calendar](https://developers.google.com/workspace/calendar/api/v3/reference/freebusy/query) (`calendar.freebusy`) or [Sheets](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/get) (`spreadsheets.readonly`). Use different profiles to separate grants. |
| Slack    | `BITTERBOT_EVIDENCE_SLACK_WORK_TOKEN`  | A token allowed to read the selected message with [`reactions:read`](https://docs.slack.dev/reference/methods/reactions.get/).                                                                                                                                                                                                                                                                                                                                                         |
| Notion   | `BITTERBOT_EVIDENCE_NOTION_WORK_TOKEN` | An integration with read content access to the [chosen page](https://developers.notion.com/reference/retrieve-a-page).                                                                                                                                                                                                                                                                                                                                                                 |

For [Google offline access](https://developers.google.com/identity/protocols/oauth2/web-server#offline), omit the static token and set `BITTERBOT_EVIDENCE_GOOGLE_WORK_REFRESH_TOKEN`, `BITTERBOT_EVIDENCE_GOOGLE_WORK_CLIENT_ID` and `BITTERBOT_EVIDENCE_GOOGLE_WORK_CLIENT_SECRET` together. The host exchanges them only if the planner needs that profile and reuses the issued token for that invocation. A static token takes precedence, even when expired. An unavailable named profile never silently falls back to anonymous access.

## Choose a signal

Each object below can be placed in the `sources` array of a decision. Replace sample identifiers with the real, fixed targets. These are individual examples. A rule can bind up to six sources, one source per signal, with up to one numeric comparison. Reuse a binding across cases only when the target still describes that case.

```json
[
  {
    "kind": "github_issue",
    "id": "bug",
    "signal": "open",
    "owner": "microsoft",
    "repo": "TypeScript",
    "number": 1,
    "test": "open"
  },
  {
    "kind": "npm_latest",
    "id": "registry",
    "signal": "at_target",
    "package": "is-number",
    "version": "7.0.0",
    "maxAgeSeconds": 300
  },
  {
    "kind": "gmail_label",
    "id": "inbox",
    "signal": "unread",
    "profile": "WORK",
    "account": "owner@example.org",
    "messageId": "18cabc456",
    "label": "UNREAD"
  },
  {
    "kind": "google_calendar",
    "id": "agenda",
    "signal": "gap_below_45min",
    "profile": "WORK",
    "calendarId": "owner@example.org"
  },
  {
    "kind": "google_sheets",
    "id": "orders",
    "signal": "completed_drop_10pct",
    "profile": "WORK",
    "spreadsheetId": "abcd1234567890",
    "sheet": "Orders",
    "row": 2
  },
  {
    "kind": "slack_reaction",
    "id": "chat",
    "signal": "has_eyes",
    "profile": "WORK",
    "channel": "C1234567",
    "timestamp": "1798000000.123456",
    "reaction": "eyes"
  },
  {
    "kind": "notion_checkbox",
    "id": "tracker",
    "signal": "paused",
    "profile": "WORK",
    "pageId": "d8ac8d21-4274-4245-ac2d-0ef128a01d6e",
    "property": "Paused"
  }
]
```

| Source          | What the observation means                                                                                                                                                                                                                                                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub          | Test an issue for `open` or `closed`, a pull request for `open`, `merged` or `draft`. A closed PR can be unmerged. Issue reads reject PRs. Select a named profile for private repositories.                                                                                                                                                             |
| npm             | Compare the public [registry](https://github.com/npm/registry/blob/main/docs/REGISTRY-API.md) latest tag with one exact version. A different version may be newer or older. This cannot prove a version was never published.                                                                                                                            |
| Gmail           | Check one message by Gmail API ID for `UNREAD`, `STARRED`, `INBOX`, `IMPORTANT` or `TRASH`. The request asks for the ID, labels and history ID.                                                                                                                                                                                                         |
| Google Calendar | Measure the uninterrupted free interval starting at this check, capped at the named number of minutes. Both reads use the same window. A full 45 minutes is clear for `gap_below_45min`. A calendar error is insufficient evidence.                                                                                                                     |
| Google Sheets   | Read one row of unformatted cells. A and B contain the text case ID and batch ID. C holds a boolean for ordinary signals. For `total_drop_10pct` use previous and current totals in C and D. For `completed_drop_10pct` also place previous and current cancellations in E and F. Counts must be nonnegative integers. Numeric strings fail validation. |
| Slack           | Check a named reaction on a fixed message using its channel ID and timestamp string. An explicit reaction list is required. A positive count establishes presence only. It says nothing about identity, actual readership or permission to act.                                                                                                         |
| Notion          | Check one named [checkbox property](https://developers.notion.com/reference/page-property-values) on an accessible page. A missing property, wrong type or trashed page cannot establish a false value.                                                                                                                                                 |

For a weekly alert, use the Sheets and Notion entries together and pin `completed_drop_10pct & !paused`. A row containing `["week-02","export-42",140,140,20,33]` has 120 prior and 107 current completions. When reporting is active this flags the drop. Invoke the rule with the exact case ID.

```json
{ "action": "acquire", "key": "preference.decision.week", "caseId": "week-02" }
```

Every binding containing Sheets or a stand-alone snapshot requires a case ID. With hybrid mirrors, a fixed target can use a configured case instead. Supply a case only when `get` returns `acquisition.requiresCaseId` as true. All accepted rows and files must agree on the batch. The case ID validates the selected row. It cannot select a different row. Use a unique period and account in real case IDs. A recent read of a neglected sheet can still return obsolete business data.

## Failure handling and privacy

- Each accepted source is checked again. A changed projection, revision where available, batch mismatch, or failed verification prevents a definite answer. A first-read failure can still leave another signal that settles the decision. There is no automatic fallback to an older copy of the same signal.
- Inspect `attempts` for `credentials`, `access-denied`, `rate-limited`, `stale`, `timeout`, `unsupported-response` or `provider-unavailable`. An `unknown` result calls for resolving the missing evidence. A service failure cannot by itself clear an alert.
- Remote probes get up to four seconds each and checks involving services get twelve seconds overall. The default budget is three distinct probes. Verification and optional Google token exchange can add requests. There is no polling during dreams or automatic retry loop.
- The client accepts JSON up to 256 KiB from fixed HTTPS hosts through the guarded network client. It refuses redirects. The default HTTP Age limit is 30 seconds. npm alone permits `maxAgeSeconds` from 1 to 300. Respect the delay that a larger limit permits. A visible provider cache limit can shorten it. An absent Age header does not prove freshness.
- Providers receive the requested identifiers and can log access. Some APIs return additional text. The agent receives projected values, source references and timing, with no raw provider text or credentials. Configuration and ordinary tool transcripts can still contain sensitive information. Restrict access accordingly.
- Remove the binding, reload the gateway and revoke unused grants to disconnect. Turning counterfactual mode off disables this interface. See the [schema](../../src/memory/decision-evidence-contract.ts) and [reader implementation](../../src/memory/decision-evidence-services.ts).
