# Phase 0 implementation and verification

The starting point is release 1.18.0 at `d968e51e`. This work uses the December 18 UI audit. Production data, live providers, spendable funds, real user messages and published invites are outside the test fixtures.

## Behavior to verify

| Area                           | What changed                                                                                                                                                                                                                                                                                                  | Important boundary                                                                                                                                                                                                                                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1 · Drafting                  | The desktop sends a restricted turn through `chat.draft`. It keeps the restriction on retries, recovered text drafts and follow-up turns. Ordinary script authoring requests also trigger a conservative English-language default.                                                                            | Explicit selection is the enforcement signal. Recognizing natural language is a convenience with false positives and negatives. The mode permits in-chat text and session history. It has no tools, delegation, client tools or command execution. The model still receives the prompt. Model charges can apply.  |
| A1 · Commands                  | The command review shows the available host, working directory, executable and policy. A review can authorize the current command once or deny it.                                                                                                                                                            | This card does not create a persistent executable allowlist entry. Pre-existing policy still applies outside draft mode. The future rule and argument scope are not fully described by the old approval protocol.                                                                                                 |
| A2 · Payments                  | A standing grant requires a payee list or explicit unrestricted access. The review shows limits, period, lifetime and scope. An edit invalidates the review. A pending payment is checked against current terms and the configured confirmation threshold. Card funding requires a matching live Base wallet. | A spending grant itself has no network restriction. The server checks the confirmation method as recorded by the client. It does not independently verify a WebAuthn assertion. Only simulated signatures and funding sessions were used.                                                                         |
| A3 · Artifacts                 | Each successful save has a version and digest. The viewer, link and download refer to the same file. Loading a version checks its content and skips live reload injection. The UI identifies an unconfirmed save and offers a preview retry.                                                                  | A saved file and a working preview are separate outcomes. Older history can show source when no immutable receipt exists. The prior latest-file location is retained for compatibility. Saved versions currently share the canvas host's existing storage and access boundary. No historical rollback is implied. |
| A4 · Setup and mobile          | Setup describes provider and gateway data flow and points to Control Center. Invites wait for signature verification, compare exact expiry and recheck before use. The mobile page keeps a rejected send in a separate card.                                                                                  | An ambiguous send uses a delivery lookup. Losing the acknowledgement does not resend the request. Mobile recovery lasts while the page stays open.                                                                                                                                                                |
| A5 · Consent and accessibility | Connector review is bound to the current configuration and reported write tools. Revocation needs no extra step. Skill settings use a focus-contained dialog, keep unsaved changes and block saving when the current policy cannot load. Tables and code can receive keyboard focus.                          | Updating a gateway invalidates the connector review. A connector grant covers future tools as well. A browser accessibility check cannot establish usability with every assistive technology.                                                                                                                     |
| A6 · Automations               | The form waits for the submitted save. A duplicate submit is blocked while pending. Errors remain near the inputs. A later edit survives an earlier response.                                                                                                                                                 | This protects form state. A lost acknowledgement still requires checking the saved jobs before retrying. Exactly-once scheduling and delivery require the later scheduler work.                                                                                                                                   |

## Reproduction

Use Node 22.19 or a compatible release and install the frozen workspace lockfile. Run the following from the checkout. Keep an empty test profile and do not configure a live wallet.

```sh
pnpm exec tsgo --noEmit
pnpm --dir desktop exec tsc --noEmit
pnpm --dir desktop exec vitest run --pool=forks --maxWorkers=2
pnpm --dir desktop exec vite build
node desktop/scripts/ui-screenshots/capture.mjs --no-build --check
node desktop/scripts/ui-screenshots/capture.mjs --no-build --screens
```

The browser harness uses synthetic accounts. It refuses writes and intercepts payment and message requests. The new protected-flow checks exercise signed invite expiry, test funds, refused mobile delivery with a newer draft, automatic script restriction, a rejected cron save, blank payees, explicit unrestricted grants, connector cancellation, keyboard focus and Escape.

Run backend tests with the repository Vitest configuration. The scripted runner uses a temporary workspace and a disposable sentinel. No shell cleanup command is part of the test.

```sh
pnpm exec vitest run --config vitest.config.ts --pool=forks --maxWorkers=1 \
  src/agents/embedded-runner.engine.review.test.ts src/agents/embedded-runner.engine.test.ts \
  src/agents/embedded-runner/run.overflow-compaction.test.ts \
  src/gateway/server-methods/chat.send-generated-note.test.ts \
  src/gateway/server-methods/spend-grants.test.ts src/gateway/server-methods/spend-grants.policy.test.ts \
  src/gateway/server-methods/wallet.funding.test.ts src/payments/grants/ \
  src/agents/tools/artifact-tool.revisions.test.ts src/canvas-host/server.test.ts \
  src/circles/guest-page-verify.test.ts extensions/mcp/src/manager.test.ts \
  src/cron/isolated-agent.delivery.test.ts src/cron/isolated-agent.params.test.ts src/review/service.test.ts \
  src/auto-reply/reply/agent-runner.runreplyagent.test.ts \
  src/auto-reply/reply/agent-runner.misc.runreplyagent.test.ts \
  src/auto-reply/reply/get-reply-run.media-only.test.ts \
  src/auto-reply/reply/followup-runner.test.ts src/auto-reply/reply/dispatch-from-config.test.ts
```

## Windows verification on December 18

| Check                              | Observed result                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frozen dependency tree, Node 22.19 | Both type checks and the production renderer build passed. Vite reported its existing large chunk warning and a deprecated config loader.                                                                                                                                                                                                                                                                                   |
| Runtime and gateway                | 200 passes in 22 files. A targeted run after excluding correction capture passed 39 tests across the two affected suites, including two new cases.                                                                                                                                                                                                                                                                          |
| Renderer                           | 599 passes in 106 files. The subsequent setup and spend-grant run passed all 26 tests, including the new inline error case. The counts overlap.                                                                                                                                                                                                                                                                             |
| Chrome                             | Ten width and theme workflow checks plus the protected workflows passed. A separate 23-screen sweep produced 828 captures without reported layout failures across light and dark, populated, empty and failed states at 1440, 1280, 1024, 820, 390 and 320 CSS pixels.                                                                                                                                                      |
| Accessibility                      | An instrumented run of the audit harness with axe-core 4.10.3 found no automated violations in 138 populated fixtures at 1280, 390 and 320 CSS pixels in both themes. I inspected the accessible names and tab sequences of the grant fields and the payment, connector and trust dialogs. Cancel received focus first in each dialog. Escape returned to Trust settings. These checks used the browser accessibility tree. |
| Additional probes                  | A two-version preview fetched two different resources and displayed the revised card. A failed grant produced a redundant floating error that obscured Add key after switching screens. After removing it, the pointer path passed. The grant terms stayed in the form with an inline warning. Setup text and this error change were rebuilt and covered by focused tests after the screen sweep.                           |

## Release checks

Before enabling the feature for others, verify assistive technology announcements and touch targets on actual devices. Recheck signed builds and real provider restrictions on a controlled account. Keep previous clients on compatible methods. On a mixed deployment leave restricted sends disabled until the gateway advertises the required capability. Retain the revision directory and existing approvals when reverting the UI.
