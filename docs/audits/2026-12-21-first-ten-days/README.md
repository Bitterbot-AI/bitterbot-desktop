# Bitterbot first ten days · candidate qualification

**Hold broad rollout.** The testable outcome is a private weekly comparison with inspectable rows and a reversible correction. No retention, adoption, speed advantage over Hermes or native Windows support has been established.

The candidate starts at [main 8e229285](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8e22928547f4a456de6a22b08cb7da0628434382), rechecked against upstream after implementation. It is 24 commits past [Bitterbot 1.18.0](https://github.com/Bitterbot-AI/bitterbot-desktop/releases/tag/v1.18.0). The reference for the next matched trial is [Hermes Agent 1.0.8](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.8). No participant or matched Hermes run took place here.

> **Update, 2026-12-22.** The merged change keeps the existing network defaults. The audited candidate held peer networking until setup finished and recommended Local-only on a fresh install; that startup hold and recommendation were removed before merge. A gateway with no finished setup still starts the P2P mesh, Circles, agent-to-agent HTTP and the update check as in 1.18.0, and setup preselects the current `p2p.enabled` value. The statements below about the candidate logging no peer start, the wizard test checking saved Local-only flags, and the P0 "Peer networking before setup choice" row describe the audited candidate, not the merged code. That finding stays open.

## Try the result

[Released first screen](shipped-setup.png) · [Candidate on the same gateway](candidate-setup.png) · [Corrected report at 390 px](sample-390.png)

Open **Set up Bitterbot** or an empty **New chat** in the candidate Control UI. Choose **Try a private report**. Expand **Inspect rows and calculation**, preview the correction, then choose **Apply correction** or **Keep revision 1**. Test the missing row, restore it and undo the correction. Closing the dialog resets this demonstration. If tips are hidden, use the setup route on a disposable profile.

The browser calculates the two bundled fixtures. It has no file picker, provider, wallet, scheduling or send path. The gateway still serves the page and runs its normal setup or chat session. The data is synthetic. This demonstration cannot establish a learned preference or a successful second weekly run.

| Version    |   Week 1 |   Week 2 | Difference | Explanation                                   |
| ---------- | -------: | -------: | ---------: | --------------------------------------------- |
| Original   |      140 |      140 |          0 | Count every row                               |
| Corrected  |      120 |      132 | +12 (+10%) | Exclude 20 and 8 cancelled units respectively |
| Missing B3 | withheld | withheld |   withheld | The expected row is absent                    |

[Fixture reader](../../../desktop/renderer/src/components/sample/service-report.ts) · [Evidence view](../../../desktop/renderer/src/components/sample/ReportSample.tsx) · [Input and calculation tests](../../../desktop/renderer/src/components/sample/service-report.test.ts)

## Days 1–2 · release claims and first step

The [manifest](release.json) records the GitHub release asset inventory with sizes and digests. The [support table](../../start/install-script.md#supported-machines) derives the platform selection and launcher floor from source. A normal release still requires signature verification by the installer. The snapshot is documentation, never the installer's trust root.

- **This computer** uses a release archive for Apple silicon, Intel macOS or glibc 2.28+ Linux x64/arm64. Windows requires a WSL2 distribution for this installer. npm launches the archive with Node 18+ installed by the user. Its application runtime is bundled. A source checkout needs Node 22.12+ and pnpm.
- **Existing server** opens the server's web UI. Skip the local installer and service. Use a trusted HTTPS endpoint or SSH tunnel.
- **Server deployment** uses the separate Docker path or a supported host archive. Neither macOS notarization nor a native signed Windows package follows from archive verification.

The released first screen says everything stays on the machine. That statement is unsafe for cloud models or a remote host. Main already explains those boundaries. On the disposable first boot with no configuration, the 1.18.0 gateway made outbound peer relay reservations before wizard consent. Launching with the prior Local-only flags suppressed peers but still fetched the public price list. The candidate now applies the Local-only preset during initial startup, recommends it in the wizard and includes the live pricing switch. Configured installations keep their settings. A profile with a setup-in-progress marker receives temporary startup restrictions until setup completes. Cloud providers and integrations still receive explicitly initiated requests. Disabling live pricing can leave newer models unpriced.

### Compatibility

Both package manifests say 1.18.0. The isolated development gateway reported `dev` in its handshake. Capability checks must use the methods in the gateway handshake. The [two-renderer harness](../../../desktop/scripts/ui-screenshots/qualify.mjs) takes 12 selected methods from each gateway source and serves synthetic replies. It runs the shipped renderer extracted from the verified archive and the new production renderer. It exercises the setup note and empty chat on all four pairs. Candidate cases also exercise restricted mode availability, the sample, desktop and phone acknowledgment loss, and provider refusal. The phone fixture uses the candidate mobile template.

| UI        | Gateway contract | Result                                                     | Remaining exposure                                           |
| --------- | ---------------- | ---------------------------------------------------------- | ------------------------------------------------------------ |
| Release   | Release          | First step and legacy chat open                            | No enforced draft option                                     |
| Release   | Candidate        | First step and legacy chat open                            | Old UI cannot surface the new controls                       |
| Candidate | Release          | Sample works. Draft control visibly disabled               | No restricted draft, review or persisted recent-work API     |
| Candidate | Candidate        | Draft control enabled. Sample and both recovery paths pass | Full worker cancellation and durable unsent text remain open |

Both gateways advertise chat history, chat delivery lookup and task Stop. Only the candidate advertises restricted chat drafting, review, receipts, tree stop, schedule preview, private samples and scheduling, versioned workspace save and reviewed Circle publication. Advertising a method does not authorize it. Do not enable restricted workflows on legacy clients.

## Days 3–4 · installation and connection

[Local trace](baseline.json) records the signed Linux x64 installer with a fresh temporary WSL home containing a space and an accented character. The archive was 442,386,493 bytes. The install took 122.932 seconds including download, verification and extraction. The installed application occupied approximately 1.37 GB by apparent size. The printed command split the home path at the space. The candidate shell-quotes it and tests both the target path and the checkout path.

This was an existing Windows machine with WSL2 already provisioned. No user profile, startup service or running gateway was replaced. The timed command skipped onboarding and shell edits. A separate disposable gateway served setup. A preconfigured temporary loopback admin credential let both clients render the actual first step without a provider. On the release gateway the release UI took 1,827 ms and candidate code took 1,447 ms from navigation in single warm observations. The latter used the gateway's real HTML and substituted candidate assets. Replacing the top-level document in the browser test triggered Chrome's local network protection and was removed from the harness. No statistical speed claim follows. There is no clean-device upgrade, reboot, provider or full first-use timing yet.

### Live candidate cross-check

The Windows-built gateway bundle ran under Node 22.22.1 in a second temporary Ubuntu WSL2 home with the release's Linux runtime dependencies. Only loopback was used. Channels, Gmail, browser control, automatic orchestrator download and bundled plugin loading were disabled. The temporary gateway had no prior configuration, real accounts or provider credentials. It advertised 351 methods. Both UIs reached the setup note. The candidate also opened the private report and displayed the initial totals. For the released client the harness substituted the old assets under the live gateway HTML.

| UI        | Release gateway, 341 methods | Candidate gateway, 351 methods |
| --------- | ---------------------------: | -----------------------------: |
| Released  |                     1,827 ms |                       2,233 ms |
| Candidate |                     1,447 ms |                       4,092 ms |

The first screens of each UI had identical PNG hashes on both gateways at 1280 × 850. These are individual navigation times on a shared machine under variable build load. The candidate logged no peer orchestrator start, relay reservation or live price refresh through the two tests. These log checks cannot establish zero network access. The exercise did not test a public endpoint, remote TLS, an independent device or a fully packaged candidate. Keep the opt-in and signed-install tests open.

Native Windows startup from source exceeded 210 seconds. The Windows bundle built successfully but did not start listening within 95 seconds on that host. The last observed step completed plugin loading. Readiness after that step still needs profiling on a quiet host. Keep WSL2 as the documented Windows installation path.

## Days 5–6 · private calculation

The [sample](#try-the-result) has a read-only view of each source row, the included units, both sums and the difference. The input parser rejects invalid headers, identities, statuses and quantities. The report refuses incomplete input. The rule preview leaves the current result intact. A correction changes the rule for both weeks together. Undo restores the original calculation. The two CSV fixtures are embedded for this exercise. A real file import, permission to save a preference and a fresh third week are separate work.

## Days 7–8 · recovery and Stop

- The [receipt store](../../../src/gateway/run-evidence.ts) reuses the existing SQLite history. The [chat handlers](../../../src/gateway/server-methods/chat.ts) reserve the run ID for established owner sessions before dispatch. On reconnect, both delivery queries bind the answer to the current session and project. Missing, deleted, expired, interrupted or mismatched evidence cannot authorize an automatic resend. A cached answer cannot follow a changed session or project.
- Two child-process tests exit before acknowledgment, with and without a committed reply. The handler test drops its memory cache, looks up the same request through both methods and observes one synthetic provider effect. Separate loopback browser tests drop the socket before acknowledgment and preserve another draft on both desktop and the mobile page. A gateway reply proves neither external submission nor receipt by another person.
- Protection is bounded by the existing seven-day, 512-row store, deletion and the presence of a stable session ID. First messages without a bound session, non-admin callers, old clients, deleted records and fully reloaded unsent mobile text require care. Previously accepted work with no receipt remains uncertain. The owner path now declines an established-session request when storage cannot reserve the ID. Restore storage and inspect existing work before retrying.
- Released Stop and upstream main use the same task status update. The separate October worktree has an in-process abort listener and different task parameters. Its worker lifecycle and API were not copied across the incompatible contract. The candidate keeps the current `{id}` input, reports remaining wakeups and distinguishes a stopped record from worker exit. [Isolated wakeups](../../../src/cron/task-wakeup-guard.ts) recheck the task before starting and before announcing. Missing or terminal tasks do not start. Stops observed before submission suppress the announcement. A skipped one-shot stays disabled through restart. Running tools, child agents and effects already submitted require separate reconciliation.

### Separate comparison with the October checkout

The existing working copy based on `aad4e0e9` had uncommitted task changes. Its three suites passed 45 tests covering lifecycle, task RPC and persisted wakeups. Those checks belong to that working copy only. They exercise cooperative cancellation, late dispatch rejection and capacity deferral across restart. The candidate still lacks those guarantees. For example, a storage failure in the candidate blocks dispatch and follows the ordinary error policy, which can disable a one-shot job without a retry window. The older implementation defers it. Retain this as a regression case when porting worker lifecycle handling.

Run the following only in that separate working copy with its task changes present.

```bash
node node_modules/vitest/vitest.mjs run src/tasks/run-lifecycle.test.ts \
  src/gateway/server-methods/tasks.test.ts src/cron/task-wakeup.integration.test.ts --maxWorkers=1
```

## Days 9–10 · release decisions

The first observed setup blockers were a broken launch hint and cold gateway readiness. In controlled tests a refused provider was distinguishable from a dropped connection. The calculator ran before provider setup. These observations cannot tell us which failure is most common across users. Prioritize the impact of an error until the [trial](trials.md) can measure where people get stuck.

| Priority | Finding                                                          | Decision                                                                                                                                      |
| -------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| P0       | Peer networking before setup choice                              | Keep the startup fix and test signed fresh-install, interrupted setup and explicit opt-in on each OS before rollout.                          |
| P0       | Worker exit and external delivery remain independently uncertain | Hold claims of full cancellation and exactly-once external delivery. Require worker and transport receipts, including crash and revoke cases. |
| P1       | Cold startup can exceed the wizard deadline                      | Profile plugin discovery, source loading and readiness separately on a quiet machine. Offer an existing server without installing locally.    |
| P1       | Recovery needs an existing owner session and retained evidence   | Cover the first turn, bounded deletion and device consent before promising cross-device persistence.                                          |
| P1       | The correction is temporary                                      | Store a scoped, versioned rule only after an explicit save. Replay on an unseen week and verify undo and unrelated reports.                   |
| P2       | Device support and usability remain unmeasured                   | Run the [six moderated sessions](trials.md), then the frozen matched study.                                                                   |

**Trial status** is 0 of 6. Keyboard activation, focus return, accessibility-tree checks and emulated viewports are automated checks. They cannot replace real screen-reader users, physical devices or consenting participants. No messages were sent to prospective participants. See [the blank score sheet](trial-scores.csv).

## Checks and reproduction

Counts describe individual runs. Some suites overlap. These were targeted checks on the affected paths, with provider and inbox simulations. No live spend, publication or customer delivery was required.

| Environment                  | Area                                                           | Passing checks |
| ---------------------------- | -------------------------------------------------------------- | -------------: |
| Windows, Node 22.19          | Setup, gateway, receipts, launcher, docs and task RPC          |            151 |
| Windows                      | Cron and task routing, including stop and restart              |             96 |
| Windows                      | Review, spending grants, revisions, artifacts and Circles      |            182 |
| Windows, renderer            | Sample, setup, chat, outbox, cron, gateway state and Circles   |            272 |
| WSL2 Linux x64, Node 22.22.1 | Shell installer, launcher and first boot                       |            103 |
| Windows                      | Focused rerun after final handler and generator edits          |             69 |
| Chrome                       | Connection, responsive layouts, themes and protected workflows |             21 |
| Chrome                       | [UI and gateway contract combinations](browser-checks.json)    |              4 |

The Windows shell tests are platform-skipped, so the installer suite ran in WSL with a detached terminal. The WSL source snapshot used the available Linux dependency tree with Vitest 4.0.18. The Windows checkout used Vitest 4.1.11. The first wizard run exposed a mismatch in the expected network defaults. The updated test checks the saved Local-only flags. A sandbox restriction blocked a hard-link fixture in the protection suite. The rerun with filesystem access passed. Both TypeScript checks and the production renderer build passed. The renderer build still warns about large chunks.

### Rerun the targeted suites

Use a checkout with the pinned release commit available to Git, project dependencies installed and a disposable test profile. Run the last command on Linux. Keep the full installer test separate from any real service.

```bash
node node_modules/vitest/vitest.mjs run \
  src/wizard/setup-wizard.test.ts \
  src/gateway/server-methods/chat.send-generated-note.test.ts \
  src/gateway/run-evidence.test.ts \
  src/gateway/server-chat.agent-events.test.ts \
  src/gateway/chat-abort.test.ts \
  src/gateway/server-methods/tasks.test.ts \
  src/gateway/protocol/chat-send-params.test.ts \
  src/wizard/onboarding.first-boot.test.ts \
  src/wizard/onboarding.p2p.test.ts \
  src/wizard/setup-steps.docs.test.ts \
  src/gateway/setup-token.test.ts \
  src/commands/onboard-browser.test.ts \
  src/infra/release-support.test.ts \
  src/infra/install-docs.test.ts \
  src/launcher/platform.test.ts \
  src/gateway/server-methods/cron.test.ts --maxWorkers=2

node node_modules/vitest/vitest.mjs run \
  src/cron/ \
  src/gateway/server-methods/tasks.test.ts \
  src/gateway/server-methods/cron --maxWorkers=2

node node_modules/vitest/vitest.mjs run \
  src/review/ \
  src/gateway/server-methods/spend-grants \
  src/gateway/server-methods/file-revisions.test.ts \
  src/agents/tools/artifact-tool.revisions.test.ts \
  src/circles/service.test.ts \
  src/circles/agent-drafts.test.ts --maxWorkers=2

(cd desktop && node node_modules/vitest/vitest.mjs run \
  renderer/src/components/sample \
  renderer/src/components/cron \
  renderer/src/components/chat \
  renderer/src/components/setup \
  renderer/src/stores/outbox.test.ts \
  renderer/src/lib/chat-send.test.ts \
  renderer/src/components/circles/ \
  renderer/src/stores/gateway-store.test.ts --maxWorkers=2)

node node_modules/vitest/vitest.mjs run \
  src/infra/install-sh.test.ts \
  src/launcher \
  src/wizard/onboarding.first-boot.test.ts --maxWorkers=2
```

### Reproduce the compatibility matrix

Build the browser renderer using the repository capture command. Set `BITTERBOT_UI_CHROME_PATH` if Chrome is outside the normal search path. Extract the released Control UI from a verified v1.18.0 archive into a separate folder. Set `RELEASE_UI` to that folder containing its index.html. The release pass needs both the old assets and the old gateway source. Reruns write their own screenshots and JSON under the output directory.

```bash
node desktop/scripts/ui-screenshots/capture.mjs --check --out .tmp/browser
node desktop/scripts/ui-screenshots/capture.mjs --no-build --qualify --out .tmp/qualify
BITTERBOT_UI_DIST="$RELEASE_UI" node desktop/scripts/ui-screenshots/capture.mjs \
  --no-build --qualify --released-ui --out .tmp/qualify
node --import tsx scripts/release-support.ts
```

The last command regenerates the [install guide](../../start/install-script.md#supported-machines) from the pinned [asset inventory](release.json). Update the snapshot and release source pin together when qualifying another version. Keep the currently observed data intact when running the next experiment.
