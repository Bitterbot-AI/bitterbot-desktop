# Bitterbot UI rollout record

The [December audit](README.md) examined release 1.17.0. The five changes below started from a clean worktree at `origin/main` release 1.18.0, commit `d968e51e`. Review them in order. The [product plan](plan.md) includes pilot and release criteria that require real people and hardware.

| Scope                         | Implementation                                                                                                                                                            | Remaining boundary                                                                                                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Phase 0](phase-0.md) · A1–A6 | Restricted drafting, explicit spend authority, versioned canvas, setup, invite expiry, mobile recovery, connector review, form accessibility and schedule acknowledgments | Select the restricted mode explicitly for guarantees. Prompt recognition is heuristic. A draft can still reach the model provider. Historic artifacts share canvas retention and access rules.                          |
| [Phase 1](phase-1.md) · B1–B4 | Propose, compare, save, stop, inspect execution evidence, retain an optional recovery copy and submit feedback                                                            | Review supports a single text replacement. Comparisons are line-based and bounded. Recovery covers selected local files only. Older clients and independent filesystem writers remain outside the concurrency contract. |
| [Phase 2](phase-2.md) · C1–C4 | Prioritized attention, scoped run history and filters, private sample and weekly scheduling, starters and mobile resume                                                   | Older receipts return to the conversation and timestamp. Exact historical tool offsets, version replay of arbitrary jobs and recovery after a full phone-page reload are incomplete.                                    |
| [Phase 3](phase-3.md) · D1–D4 | Search evidence, correction and temporary suppression, practice history, Circle copy approval and skill lineage                                                           | Recorded retrieval cannot prove inclusion or influence. Historical version evidence depends on stored hashes. Circle copies remain available to earlier recipients.                                                     |
| [Phase 4](phase-4.md) · E1–E5 | Connection checks, settings conflicts, payment decisions, peer receipts, desktop installation safeguards, performance measurements and a nightly UI job                   | Service activity is shown only where recorded. Test transports and mocked native installation leave independent peer settlement, real devices and signed builds open.                                                   |

## Inspect a release candidate

- Pair the new UI and gateway on a disposable profile. Repeat with the previous gateway. Verify unsupported actions remain disabled. Confirm that guest, owner, separate project and restricted accounts see only authorized history. Keep a backup of the existing state before switching versions.
- Complete the two-report scenario with synthetic input. Confirm the provider, select a draft, inspect the proposed change, compare the prior bytes, save and restore a supported file. Switch conversations and reconnect with an unanswered request. Verify one result. Correct a personal practice without moving it into a project. Schedule a private sample, then send only reviewed text to a fixture Circle. Match the receiving copy and audience.
- Run the [moderated tasks and decision gates](plan.md#validation-and-release) twice with six participants per round. Include keyboard-only and screen-reader users. Test on actual phones and signed Windows, macOS and Linux builds. With consent measure first success, verified completion, return time, authority comprehension, repeated corrections and second useful runs. The branch adds no automatic pilot telemetry or third-party analytics. Collect only consented, de-identified counts during the pilot.
- Start the pilot with private drafts and simulated payments. Hold an affected capability on any access leak, duplicate side effect, unrequested execution, misleading completion or lost input. Preserve approved work and receipt data, pause affected schedules and keep recovery available. Revert dependent changes newest first if needed. Rolling back a client cannot recall a published message or reverse a charge.
- Before broadening access, review the first full weekly cycle and four-week follow-up. No participants were recruited, production accounts changed, real funds transferred or signed packages installed during this implementation.

## Evidence

Each phase page lists its checks and limitations. Counts from repeated runs overlap. Browser screenshots, isolated SQLite fixtures and generated build output are excluded from source control. Reproduce the route sweep from the root after building the renderer.

```powershell
$env:BITTERBOT_SCREEN_WIDTHS = "1440,1280,1024,820,390,320"
node desktop/scripts/ui-screenshots/capture.mjs --no-build --check --out reports/workflows
node desktop/scripts/ui-screenshots/capture.mjs --no-build --screens --out reports/screens
node desktop/scripts/ui-screenshots/capture.mjs --no-build --benchmark --out reports/benchmark
```

The benchmark uses a simulated gateway. The [measurement table](phase-4.md#performance-check) and [raw samples](benchmark.json) provide a comparison point for future changes. Use the same compiler, lockfile and browser. Repeat on a quiet target device before setting a shipping budget.
