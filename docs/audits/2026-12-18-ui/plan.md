# Delivery plan

[Decision brief](README.md) · [Evidence register](findings.md) · [Screen guide](screens.md) · [Research](research.md)

## Product target

A person can delegate a recurring job, see the exact authority it has, verify the outcome and correct what the agent remembers. Returning to the job should take seconds, even from a phone or another conversation. The everyday UI stays quiet until there is a decision, a result or a problem.

Build one end-to-end example first. Use the existing release-report fixtures, synthetic activity and a private project. Test a second path in a personal chat to show memory. Never import personal history into a project to make the demo work.

### The pilot experience

| Step | Proposed interaction | Safety and failure behavior |
| --- | --- | --- |
| 1 · Start | A new user sees “Compare two files”, “Diagnose a problem” and “Draft a weekly brief”. Choosing one prefills a prompt or opens a local example. Returning users can dismiss these. | No starter sends data. Preview the provider, what leaves the gateway and included files before the first send. |
| 2 · Establish context | In a project, show “Release reports · Project only” and a small Sources control. Inspect instructions and the two reference files. In personal chat, show a separate memory source when it is retrieved. | Never claim which facts caused the answer. Label search results, model input and citations accurately. A restricted source stays inaccessible everywhere. |
| 3 · Delegate | Default to a draft for this example. A compact strip says “Comparing 2 files · No messages will be sent”. Detailed actions open in Computer. Stop remains available. | Only make the no-send promise when capabilities enforce it. Otherwise disable that mode with an explanation. No automatic command to verify a draft. |
| 4 · Verify | Result shows headline, change from last week, table/chart, highlighted rows and “Report v2 · Saved”. View changes opens a comparison with v1. | A no-write turn says the report was unchanged. A failed viewer shows the saved revision and Retry preview. Copy and download resolve to the displayed revision. |
| 5 · Improve | A person changes “Compare downloads” to “Compare downloads and unique cloners.” Offer to update the current project rule or an eligible personal practice, respecting scope. | Show before/after and affected links. The old answer remains historical. No blanket write to profile or another project. |
| 6 · Repeat | “Run again weekly” opens a private draft, time zone, next three runs, expected provider usage and exception policy. “Test without sending” produces a sample. | A preview cannot trigger external delivery. Missing permissions, disconnected channels and unknown price are explicit. A refused save preserves the draft. |
| 7 · Return and share | Needs you shows “Weekly report · 2 changes · Draft ready”. Open the exact result, edit lines privately, preview the named Circle, then choose Publish. | A changed audience or source invalidates the review. Retrying a failed run cannot publish twice. The receiving member sees only the reviewed content. |

## Sequencing and owners

Planning estimate for **two full-stack engineers with part-time product design, accessibility and test support**. Effort is engineering person-days including targeted tests. Estimates are order-of-magnitude assumptions, not delivery commitments. One workstream can handle the client while the other handles gateway policy and storage. Schedule the next phase only after its dependencies pass. Reserve additional time for native verification, actual provider behavior and rollout.

| Phase | Work | Effort | Exit decision |
| --- | --- | --- | --- |
| 0 · Reproduce and contain | A1–A6 | 15–24 days | No expansion of standing authority, unsupported privacy or preview promises, or lost inputs in the tested failures. |
| 1 · Verify a finished task | B1–B4 | 20–32 days | One file workflow has enforced scope, evidence, versioned results and a way back. |
| 2 · Return to useful work | C1–C4 | 17–29 days | A weekly private job survives a failure and a device change without an unreviewed send. |
| 3 · Prove what was learned | D1–D4 | 17–29 days | Personal learning, project context and a reviewed Circle handoff pass isolation and usefulness tests. |
| 4 · Finish operator workflows | E1–E5 | 20–35 days | Each enabled advanced capability passes its real integration gate. Release independent improvements as ready. |

Total **89–149 person-days**. At eight effective engineering days per week across two people, this is roughly **11–19 working weeks** before additional release contingency. The smaller decision is whether to fund phases 0–1, **35–56 person-days**, then reassess with pilot data. Make F04 and the immediate consent, form and keyboard repairs the first patch while the runtime investigation proceeds. Never block a safe copy or accessibility fix on building the full task system.

### Phase 0 · Correct misleading or unsafe states

| ID · owner · effort | Scope and dependencies | Required regression |
| --- | --- | --- |
| A1 · Runtime · 4–7 | F01. Convert #442 into a safe scenario, map effective host and approvals, contain implicit verification, and define the restrictive run contract for B1. | No execution or external effect for a write-only request across the accepted test set. Expose a disabled mode on unsupported gateways. |
| A2 · Payments + UI · 3–4 | F02, F06, F10. Require an explicit wildcard, label controls, review amount and lifetime, display real vs test funds, and correct funding-page capability checks. | Scope sent equals scope reviewed. Test expired, changed, denied, duplicate and network-mismatch cases with a fake signer. |
| A3 · Gateway + viewer · 3–5 | F03. Record a revision on successful write. Bind the preview to it and surface missing write evidence. Add separate no-tool and stale-frame tests. | The viewer, saved bytes and download agree on revision. Reopening a historical result never silently shows another version. |
| A4 · UI · 2–3 | F04, F08, F09. Correct setup locality and destinations, fix expiry handling and protect rejected mobile drafts. | Check local, cloud and remote setup, signed expired invite and rejected send with a second draft. |
| A5 · UI + accessibility · 2–3 | F05, F06, F11, F12. Review before broadening trust, use the shared dialog, fix contrast and allow keyboard table navigation. | No outstanding findings in the affected fixtures. Screen reader names and focus order verified manually. |
| A6 · UI · 1–2 | F07. Await cron save outcome, bind response to the submitted draft and move errors beside the relevant field. | Reject, retry, double click and delayed success with a newer draft preserve the correct state. |

### Phase 1 · Make results inspectable

- **B1 · Runtime and policy · 6–10 days · after A1/A5.** Add an optional, server-enforced run policy. Draft permits only approved draft destinations. Review proposes changes and waits at defined boundaries. Existing execution uses effective policy and clearly discloses standing permissions. Intersect role, session, project, tool and host restrictions. Propagate the stricter scope to subagents, connectors and retries. Fail closed when enforcement is unavailable. Verify cancellation across queued and running descendants. Distinguish “Stop requested”, “Stopped” and effects that already happened.
- **B2 · Gateway and storage · 5–8 days · after A3.** Return a typed record of actual operations from tools and gateways. Associate outputs, review decisions, costs and source references with the run. Persist scoped revision metadata and bounded before-images only for supported local writes. Add retention, deletion and redaction rules. Never rely on generated prose for the success badge.
- **B3 · Files and chat · 5–8 days · after B2.** Add Compare for text, tables and generated outputs, then optimistic concurrency for Workspace and agent file saves. Use hashes or server revisions and a conditional write. Restore creates a new revision after a conflict check. Mark external, shell and financial effects as outside restore coverage. Test old, new and out-of-order content under slow loading.
- **B4 · Product UI · 4–6 days · after B1/B2.** Place goal, current step, affected scope, Stop and result summary on the thread. Open details in Computer, anchored to the selected run. Keep raw tool detail inspectable. Show proof beside an action and a scoped “Did this work?” on completed tasks. Test collapsed tools, long output, keyboard operation, handoff and no-action replies.

### Phase 2 · Make delegation easy to resume

- **C1 · Gateway and UI · 5–8 days · after B2.** Extend Needs you with an authorized, durable list of pending decisions, interrupted work, failed deliveries, broken schedules and ready results. Only show a count when there is work. Prioritize expiring decisions, then failures, then completed drafts. Keep source-specific review screens and link directly to the item. Dedupe by gateway, principal, source and stable ID. Suppress stale decisions after another device resolves them. Never store restricted snippets in an unscoped index.
- **C2 · Scheduler · 5–8 days · after A6/B1.** Build presets, plain-language timing, time zone, skip/missed-run rules, upcoming occurrences and explicit delivery. Support test runs with side effects disabled. Mark a dynamic destination as dynamic. Store the task version and provide Retry original or Run current only where safe. Show estimated cost range or Unknown. Guard against duplicate deliveries after a lost acknowledgment.
- **C3 · Workspace UI · 4–7 days · after C1.** Add filters for project, source, owner, output and state. Use direct links to runs, errors and evidence with return position. Offer a compact work list for people supervising multiple sessions. Keyboard navigation and Back must restore drafts, scroll position, focus, filter and panel width. Check hidden drawers and narrow layouts.
- **C4 · Onboarding and mobile · 3–6 days · after A4.** Pilot the three starters. Show a small first-use checklist from Overview in the right context. Prioritize a successful private result before optional channel or skill setup. Align phone and full app delivery state, test PWA resume and review whether the separate lightweight page earns ongoing maintenance.

### Phase 3 · Demonstrate learning and collaboration

- **D1 · Memory · 5–8 days · after B2.** Make a read-only context inspector with a separate record of references retrieved, included, and cited when known. Report scope, source version, freshness and retention. Respect guest grants, project-only boundaries and historical lookup permission. If unavailable, say why without revealing what the source contained. Add current-match correction, narrow suppression and practice scope previews.
- **D2 · Learning · 4–7 days · after D1.** Link a changed fact, question or skill to subsequent use. A small digest can say what changed, evidence, cost and subsequent corrections. Show insufficient evidence and rejected or rolled-back experiments. Never claim that inclusion proves usefulness. Keep dream detail and temperament optional. Use a test set with a known conflicting fact and a corrected preference.
- **D3 · Circles · 5–8 days · after C1/D1.** Make the transition from private work to shared output explicit. Present audience, exact text, references, redactions and any expense. Keep private assistant suggestions and study history private. Simulate revocation, conflicting group history, an invite changing while open and a recipient who never had access to the original project.
- **D4 · Skills · 3–6 days · after B2.** Expose lineage, permission delta, validation sample and adoption status across taught, local, registry, Circle and P2P skills. Link proven results to the version that ran. Verify a held candidate, a model change, an incompatible update, rollback and a user correction without granting arbitrary publication rights.

### Phase 4 · Complete the operator experience

| Work package | Deliver and prove |
| --- | --- |
| E1 · Identity and connections · 4–7 days | Agents, Models, Connectors, Channels and Nodes share account, host, effective scope, repair and last successful use. Verify key rotation, pairing, token expiry, limited roles and logout. Keep credentials out of evidence and support exports. |
| E2 · System maintenance · 4–7 days | Overview, Settings, Logs, Guards and Management link a fault to its owner, redacted evidence, proposed change, restart impact and post-change check. Use stale-state indicators and preserve edits. Verify capability loss and a failed update. |
| E3 · Cost and authorization · 4–7 days | Usage, Wallet, Spend Grants and Activity distinguish model cost, balance, cap, grant, reservation, provider estimate and actual settlement. Link a charge to its authorizing rule and task. Test unknown pricing, denied caps, payout obligations, expired policy and changed quote. |
| E4 · Peer network and compute · 4–7 days | Keep network health separate from resource sharing. Explain each workload path, access direction, data leaving, limits, retention and settlement. Verify pause, revoke, restart, stale peer, partial batch and independent operator receipts on an isolated test network. |
| E5 · Desktop and performance · 4–7 days | Verify tray and quit behavior, deep links, signed update paths, callbacks, keyboard shortcuts, browser teaching, replay, voice, mobile keyboard and reconnect on representative devices. Measure cold launch, large histories and heavy lazy views before setting final budgets. |

## Implementation rules

### A common record of a task

Start by mapping existing `chat.delivery`, session runs, tool results, `review.list`, `review.spends`, task records, cron runs, workspace events and the usage ledger. Add a small server-side read model only for missing joins and durability. Do not introduce a second approval executor. The following fields describe a proposed contract.

| Data | Source and invariant |
| --- | --- |
| Principal, gateway, chat, project or Circle, run, attempt, parent, start and finish | Resolve authorization before returning rows or counts. Separate retries from the original operation. Never join by title or time alone. |
| Task state, next action, blocking reason, deadlines | Separate execution, delivery, approval, display and settlement. A provider response can finish while delivery is unknown or settlement is pending. |
| Action, affected target, policy, authorizer, expiry and outcome | Bind review to exact parameters and current version. Changed terms require another decision. Store minimal references and redacted descriptions. |
| Output ID, revision, parent revision, digest, source location, restore coverage and retention | Resolve read access on every open. Handle expired evidence without replaying a write. Never display the current version under a historical label. |
| Estimated and reported cost, denomination, resource use and feedback | Unknown is distinct from zero. Keep compute credits, test funds and real currency in separate totals. Feedback is optional and cannot bypass skill validation. |

Use gateway capability negotiation so older clients keep working. Make schema additions backward-compatible, gate new facilities individually and test mixed versions. On rollback, disable the new UI and preserve outstanding approvals, restrictive policy, audit history and saved work. Never relax permissions to recover compatibility.

## Visual finish

1. **Reading and hierarchy.** Keep Geist, the neutral canvas and a single restrained accent. Use a consistent 16 px reading size, 14 px controls and 12–13 px secondary labels as design targets. Reserve smaller type for redundant detail. Keep prose near 65–80 characters per line. Use tabular numerals for money, dates and comparisons.
2. **Structure.** One heading, a short status sentence when needed and one dominant action. Order pages by the decision a person needs to make. Keep advanced forms and raw diagnostics behind disclosures. Avoid filling quiet space with repeated metrics.
3. **Decision language.** Prefer “Allow this command once”, “Allow future changes”, “Pay 6 test USDC”, “Publish to Research group” and “Save as a new version”. Put destination and impact before the final action. Keep status text alongside icons and color.
4. **Small screens.** Use content width to collapse two-column forms. Stack labels, keep primary controls above the software keyboard, and provide one predictable return action. Use 40–44 px touch targets where possible. At 320 px allow deliberate keyboard-operable scrolling for real tables only where needed.
5. **Every asynchronous control.** Separate loading, empty, unavailable, stale, permission denied, partial, uncertain, complete and retrying. Reserve the input and action positions while loading. A toast may supplement an inline error. Keep a route back to unresolved issues after a toast expires.
6. **Inclusive operation.** Use shared dialogs and named controls. Test focus visibility and return, keyboard shortcuts with composition input, forced colors, reduced motion, zoom, long translations, screen-reader announcements and chart tables. Announce meaningful transitions once. Never read every streamed token aloud.

## Validation and release

### Collect Bitterbot evidence first

Run two moderated rounds of six participants each. Recruit across self-hosting newcomers, returning operators, people doing document work and members of a Circle. Include keyboard-only and screen-reader users throughout. This is a qualitative discovery sample. Counterbalance current and prototype order and use equivalent, distinct fixture tasks. Observe without coaching first, then ask participants what actually happened and how they know.

1. Connect to a prepared gateway. Explain which service receives an attached file. Obtain a useful first answer.
2. Ask for a draft script without running it. Identify exact authority, deny an exception and find where to change it.
3. Compare two reports. Find the source row and the changed revision. Recover from stale content.
4. Start a second conversation while the first runs. Recover an uncertain send after reconnect without duplication.
5. Correct a personal practice, open a project-only chat and predict which information is available. Verify a later answer.
6. Schedule a private draft, repair a failed run and share only approved lines with a Circle. Identify the audience afterwards.
7. For operators, distinguish test credits and USDC, narrow a grant and revoke peer access. Use a fake signer and controlled test devices.

### Proposed gates, with no assumed baseline

| Measure | How to calculate | Initial decision threshold |
| --- | --- | --- |
| Verified task completion | Requests where the participant locates the correct current output and evidence without a repeat prompt, divided by eligible attempts | At least 10 of 12 on the core report task and an improvement over the matched current workflow. Investigate each miss. |
| First success | Time from prepared gateway access to an answer the participant can use. Report cold installation separately. | Pilot median below 3 minutes. No unexplained provider transmission in a test. |
| Return to work | From a notification or app entry to the correct pending item with the right scope | At least 10 of 12 in 15 seconds. No cross-scope disclosure. |
| Reliability | Refusal, timeout, interruption, stale event, reload and duplicate-submit scenarios in automated tests | Zero lost drafts, duplicate side effects, false current-version badges or unauthorized actions in the regression set. |
| Consent comprehension | Correctly name what will happen, recipient, persistence and reversal limits before high-risk actions | Any critical misunderstanding pauses that feature rollout. Investigate and retest. |
| Continued value | Share of activated schedules with a second useful run, and repeat corrections per eligible task over four weeks | Establish baseline first. Improve useful repeat runs without increasing corrections, unwanted notifications or cost per verified result. |
| Visual and runtime quality | Repeat the route matrix, overlay scenarios, accessibility scans and real-device paths. Track input latency, startup and memory under long histories. | No new serious or critical accessibility issues. Fix known regressions. Investigate over 10% regression in p75 latency or entry transfer on matched hardware. |

With consent, collect minimal local counters for entry, attempt, decision, result opened, evidence opened, corrected, resumed and delivery reconciled. Avoid prompt text, memory snippets, filenames, payees, raw URLs, stable cross-device identifiers and secrets. Distinguish opening a result from confirming it was useful. Allow local inspection, deletion and opt-out. Report denominators and missing data. For a larger pilot, size a controlled comparison after observing baseline rates.

**Release path.** Run fixture tests on every change and the full matrix nightly. Add a disposable real gateway, two isolated members, restricted roles and mock provider failures in CI. Follow with signed builds on Windows, macOS and Linux, actual phones, screen readers and an opt-in pilot. Begin with private drafts and no live payments. Expand by capability after reviewing failures and the first complete weekly cycle. Disable any affected capability on a permission leak, duplicate payment, unrequested execution, false completion or data loss. Keep recovery and diagnostic paths available.
