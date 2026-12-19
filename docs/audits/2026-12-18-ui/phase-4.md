# Phase 4 · Operator experience

## What to try

1. **Identity and connections.** In Control Center, open **Connection and checks**. Confirm the gateway host, granted role and scopes. Review recent outcomes, open the related panel or request a new status read. Models reports each saved profile's last successful use when available. Channel account activity, connector connection time and node pairing are separate evidence. A gateway reply alone cannot establish a successful action at a provider.
2. **Maintenance.** Check the time and outcome of a read before relying on a status. A later accepted change requires another read. After five minutes, or when disconnected, treat observations as stale. Compare settings before applying. The renderer accepts the current gateway's `hash` and the legacy `baseHash` and keeps raw and form drafts in memory. A refresh with a different revision blocks a stale save. Check the affected keys, restart impact and health after reconnecting. An explicit disconnect, gateway replacement or page reload clears edits. An in-place socket retry keeps the draft.
3. **Cost and authority.** Compare model estimates and pricing coverage in Usage, the wallet's balance and network, the grant limit and counted amount, and the decision in Activity. Pending reservations can count against a grant. Only the gateway can approve the next request. In Wallet, **Find authorizing decision** requires approval access and a unique sent, allowed USDC or x402 decision with the same transaction reference and amount in the latest 100. Missing history, a mismatch and ambiguous evidence stay unresolved. A session or purpose appears only when recorded. Wallet submission alone cannot prove final settlement.
4. **Peers and compute.** Inspect discovery and network health separately from access and resource sharing. Check which peer will see each part, limits, expiry, storage, charges and cancellation before submitting. Compare job IDs, shard outcomes and remote cancellation responses. Revocation affects later access. Existing jobs, copies and unsettled charges need separate checks. The loopback test uses two distinct HTTP workers with a simulated transport and a restarted coordinator. It checks that interrupted polling recovers both receipts without resubmission. It does not exercise real sidecar transport or paid settlement.
5. **Desktop.** In a native build, check the desktop version independently of the gateway. The installer must see the reviewed version again. A completed download cannot mark a build ready before the native install promise succeeds. Failure keeps the app running and hides raw installer errors. The mocked tests cover a changed version, failed signature, successful relaunch and browser exclusion. Check Ctrl+K twice, find, held keys and text composition. The committed nightly job runs the benchmark, protected workflows and the six-width sweep. Hosted CI requires the workflow to reach the default branch.

### What a support export contains

The summary includes the panel, connection and method availability flags, and a fixed set of method names with numeric timing and enumerated states. It omits arguments, response bodies, errors, gateway addresses, tokens, names, device IDs, logs and wallet references. The user reviews the summary and can copy it locally. There is no support upload. Re-authentication resets the observations. Activity separates each connection's replays and payments, including late results from a previous connection.

## Performance check

Run `node desktop/scripts/ui-screenshots/capture.mjs --no-build --benchmark --out <directory>` from the root. Point `BITTERBOT_UI_DIST` at each production renderer directory and use the same Chrome executable. The test serves synthetic data locally, blocks other origins, opens a fresh context per sample and selects a conversation containing 1,000 messages. The [raw samples](benchmark.json) record two groups of five per build on Windows with Chrome 159. The order was main, candidate, candidate, main. For each metric, sort the ten observations and take the eighth. Times include two animation frames. Transfer is uncompressed script and style resource transfer at first sidebar readiness.

| Measurement                               | Main d968e51e p75 | Candidate p75 |
| ----------------------------------------- | ----------------: | ------------: |
| Fresh context to sidebar                  |            504 ms |        354 ms |
| Entry transfer                            |         992,390 B |   1,037,820 B |
| Select conversation to message 1,000      |          1,213 ms |        876 ms |
| Synthetic input event to second frame     |             29 ms |         11 ms |
| Sampled V8 heap after draft input         |      27,429,924 B |  28,146,280 B |
| First entry to Memory                     |            264 ms |        237 ms |
| First entry to Compute via Control Center |            214 ms |        199 ms |

Entry transfer grew by 45,430 bytes (4.6%). Sampled heap grew 2.6%. No measured p75 latency or transfer crossed the 10% investigation threshold. Keep this relative threshold for matched builds while collecting more runs. This is a small diagnostic sample. Concurrent gateway testing, different first-process costs, uncontrolled collection and operating system caching make speedup claims unreliable. These checks do not measure process launch, keyboard hardware, native memory, network latency or leaks. The build still reports a deprecated runner loader and chunks above 500 kB.

## Release verification

Use a disposable gateway, fake credentials, test balances and local messages. Repeat once as a restricted operator. Verify expiry, rotation, pairing, logout, stale writes, restart, replay access and absence of credentials in copied evidence. Compare with the server's own grant and task receipts. Repeat the mesh scenario using two independently operated test nodes. Check a peer expiring during confirmation, a failed shard, cancellation after partial completion, and a restart before retrieval.

On each signed desktop target, test tray Show, close-to-tray, explicit Quit and relaunch. Exercise trusted and invalid deep links, sign-in callback cancellation and a repeated callback. Confirm the updater rejects a damaged package, handles an interrupted install and opens the reviewed version after a valid upgrade. Verify browser teaching, redacted replay, voice interruption and mic denial. Use a real phone to test the software keyboard, system suspend, reconnection, draft recovery and PWA resume. Run keyboard, forced-color, reduced-motion, zoom and screen-reader checks with participants. Record the build, platform, observed result and evidence for each. Leave a release gate open for any unobserved behavior.

## Verification record

The Windows renderer suite passed 626 tests in 115 files. A focused pass after the last connection and model changes passed 22 tests in eight files. These counts overlap. The payment, accounting, identity and compute suites passed 131 tests in 16 files. Mesh work passed 26 tests in six files, including the loopback pair. The deployment uses existing gateway authorization. The fixtures use simulated accounts and no live transfers.

The 23-destination sweep passed 828 route checks across six widths, two themes and three data states. It ran before the last shortcut and account refinements. The final production renderer passed all ten workflow width and theme combinations and protected scenarios. A separate axe-core 4.10.3 pass on that final build found no automated violations across 138 populated cases at 1280, 390 and 320 CSS pixels in both themes. This does not verify screen-reader speech. The four desktop presentation checks passed. The nightly workflow was parsed locally. Hosted CI has not run.

All 34 tests in three gateway end-to-end suites passed in one serial run with a temporary local gateway and mocked provider. This includes 28 authentication checks, direct and forwarded Control UI connections, restricted scopes, revocation, chat history, routing, abort and idempotent completion. An earlier combined type-check and gateway run ran out of host memory. For the final run a single Vitest fork used a 1,900 MiB Node heap limit. Fixture cleanup closes the SQLite journal, task database and default test memory manager before removing its temporary home. Gateway authorization logic was unchanged.

The gateway and desktop type checks, type-aware lint on changed sources, the production renderer build and local documentation links passed. The gateway type check ran separately after the serial gateway tests.
