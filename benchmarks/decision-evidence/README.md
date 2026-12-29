# Does acquiring evidence improve Bitterbot?

**28 December 2026 · Offline comparison · Keep acquisition opt-in**

Bitterbot can now check an explicit recurring rule against approved sources in a single `memory_pin` call. That removes the need for an agent to copy observations between successive tool calls. Recovery during an outage improved. The primary gain across all conditions was **4.95 percentage points**, below the eight-point target. The evidence supports the value of having a current structured source. There is little evidence here for a large additional benefit from adaptive ordering. Real user experience remains unmeasured.

[Setup and example](../../docs/memory/decision-evidence.md) · [Evaluation plan](protocol.md) · [Eight workflows](results.json) · [Generated rules](stress.json) · [Archived conversations](archive.json) · [Host timing](timing.json)

## What the new path does

The [planner](../../src/memory/decision-evidence-plan.ts) enumerates the possible completions of up to six signals. A signal qualifies only when changing it alone can change the decision in a compatible case. The planner considers bundles returned by each source and the remaining number of probes. It first maximizes the number of worlds resolved under the budget, then minimizes remaining evidence cost, then reads. It assumes independent equally likely signal values and successful future reads. A failed or partial response triggers a new plan. No rule is inferred from prose.

[Acquisition](../../src/memory/decision-evidence.ts) binds the check to an active rule revision and exact local session. [Adapters](../../src/memory/decision-evidence-sources.ts) read an explicit pin, a current task status or a scoped published report. Every accepted source is checked again. The result includes a sufficient set of observations or the missing inputs. These checks cannot establish the truth of a dishonest source or create a cross-database atomic snapshot.

## Main test

A result counts only if it is definite, agrees with an independently specified predicate and follows from the observations actually read. An unavailable source cannot establish a negative result. The original `check` tool alone retrieves nothing. We gave it a lookup assistant to avoid an artificially weak comparison.

| Strategy                                               | Two sources |      Clean | One unavailable | Three sources |      Clean | One unavailable |
| ------------------------------------------------------ | ----------: | ---------: | --------------: | ------------: | ---------: | --------------: |
| Existing rehearsed check with ideal next-signal lookup |      57.03% |     82.81% |          31.25% |        61.13% |     91.02% |          31.25% |
| Optimized fixed order with fallback                    |      61.98% |     82.81% |          41.15% |        69.08% |     91.02% |          47.14% |
| New acquisition                                        |  **61.98%** | **82.81%** |      **41.15%** |    **69.08%** | **91.02%** |      **47.14%** |

- **Two probes, the primary endpoint.** Acquisition resolved 26 additional cases and lost zero against assisted lookup. The whole gain came from cases with a failed source. The optimized fixed order resolved the same cases. The gain in the outage condition was 9.90 points. An actual deployment with fewer outages should expect less improvement on these workflows.
- **Three probes, the default limit.** Acquisition gained 62 cases and lost zero against assisted lookup. The mean lift was 7.94 points. The new and fixed approaches reached the 69.08% ceiling imposed by the available evidence. Remaining cases required unavailable or owner-only information.
- There were **no unsupported definite answers** in the scored enumerations. The result applies to the rules and observations tested. A case left unresolved still counts against completion.

### Where it helped

The same eight [workflows](../counterfactual-learning/scenarios.ts) as the previous study supply 188 complete assignments. Each assignment is repeated with all sources and then one outage per source. This gives 724 trials per budget. The two acquisition strategies matched on each primary workflow. The table gives the assisted and adaptive rates.

| Workflow      | Trials | Assisted, two | Acquired, two | Assisted, three | Acquired, three |
| ------------- | -----: | ------------: | ------------: | --------------: | --------------: |
| Weekly counts |     12 |        62.50% |        75.00% |          62.50% |          75.00% |
| Agenda        |     24 |        50.00% |        62.50% |          50.00% |          62.50% |
| Release       |     64 |        62.50% |        62.50% |          68.75% |          75.00% |
| Delivery      |     48 |        56.25% |        62.50% |          56.25% |          62.50% |
| Routing       |    128 |        50.00% |        50.00% |          50.00% |          56.25% |
| Travel        |    128 |        66.67% |        75.00% |          72.92% |          82.29% |
| Readiness     |     64 |        54.17% |        54.17% |          66.67% |          75.00% |
| Triage        |    256 |        54.17% |        54.17% |          61.98% |          64.06% |

For instance, a missing sales export can leave the old method waiting for counts. Checking the pause preference can prove that there is no flag this week. If the preference instead says reporting is active, the counts remain necessary.

Each workflow gets equal weight. Within each, clean trials and outages get half the total weight each. Thus raw trial gains cannot be divided by 724 to recover the reported difference. The assisted strategy receives the entire bundle when looking up its next signal. When a source is inaccessible, the old checker continues to request that signal, so the simulation stops. A live agent might independently recover. The fixed comparator skips irrelevant checks and continues after failures. It gets the best permutation for the two-read objective on the full distribution, breaking ties by probe count. The same order is reused for three reads. At three reads it may differ from an order optimized directly for three.

### Effort and experience

| Two-source limit | Mean initial reads | Mean rechecks | Suggested owner questions per 100 decisions |
| ---------------- | -----------------: | ------------: | ------------------------------------------: |
| Assisted         |              1.531 |         1.208 |                                        4.95 |
| Fixed            |              1.729 |         1.406 |                                       10.42 |
| Acquired         |              1.729 |         1.406 |                                       10.42 |

The number of unresolved cases fell, while proposed questions **increased**. Recovery can reach an owner-only decision where the existing method stops at a failed lookup. The new path suggests an owner question only if at least one answer can settle the rule and a useful machine check is not held back by the limit. It sends no questions. Neither a reduction in interruptions nor faster human review follows from these results.

The comparison budgets distinct probes. Rechecks for the assisted and fixed controls are charged at one per accepted report. The acquisition code actually does those rechecks. On two warm local files with both reports needed, median elapsed host time was **7.007 ms** for acquisition versus **6.228 ms** for three successive checks with assisted reads. The respective p95 times were 8.937 and 7.619 ms. Both paths read the two reports twice. The [timing script](timing.ts) alternates method order over 100 measured pairs after ten warm-ups. It excludes model latency, dispatch, installation, data publishing and human effort.

## Exploratory stress test

After observing the primary tie, we reused the previous study's 128 seeded rules. Four machine inputs were divided into three or four reports, plus one owner signal. Each budget covers 18,432 trials. These generated rules have no established frequency among users.

| Distinct source limit | Assisted |  Fixed | Acquired | Gains / losses vs assisted | Gains / losses vs fixed |
| --------------------- | -------: | -----: | -------: | -------------------------: | ----------------------: |
| Two                   |   32.16% | 32.86% |   33.15% |                  640 / 496 |               166 / 118 |
| Three                 |   43.17% | 43.82% |   46.27% |                  968 / 128 |                450 / 42 |

The two-probe improvement over assisted lookup fell to 0.99 points. The adaptive method gained 0.29 points over the fixed order. Different orderings benefit different cases under a cutoff. In particular, 496 previously resolved cases became unresolved. The three-probe results are exploratory and the fixed comparator was tuned for two.

## Archived conversational evidence

The [archive test](archive.mjs) replays public speech and already-shared reports. It reconstructs the existing telecom speech parser at each customer turn and compares it with direct projection of the latest public record and the acquisition path. Each field is tested as a separate one-signal rule. The report adapter supplies the case ID and simulated receipt time of the replay. Original publication latency, stale reports in a live connector and changes in conversation behavior are not measured.

The original 18 conversations contained 216 customer turns and **zero structured reports**. Acquisition could establish none of the four fields through the report source. The speech parser had 77 signal or MMS observations across those turns. Those observations cannot be evaluated against an absent structured record. Discarding speech in workflows without a report would lose coverage.

The separate 60-episode confirmation archive contained 792 customer turns, 739 reports and 165 nonempty reports.

| Field               | Published and acquired | Also established by speech on that turn | Speech only |
| ------------------- | ---------------------: | --------------------------------------: | ----------: |
| Mobile data enabled |                    104 |                                       0 |           0 |
| Roaming enabled     |                    103 |                                       0 |           0 |
| Strong signal       |                    104 |                                       0 |          17 |
| MMS blocked         |                    102 |                                      67 |          28 |
| **Total**           |                **413** |                                  **67** |      **45** |

Of the 413 explicitly available observations, the new method recovered all 413, including 346 missing from the speech parser. A simple structured reader recovered exactly the same 413. Speech-only claims remain unverified against that turn's publication. Records can recur across overlapping turns. This comparison cannot establish 346 new facts or 346 avoided interruptions. The strongest opportunity is to arrange for current, trustworthy sources to be available in the first place.

## Verification and reproduction

One repeat under concurrent test load stopped because three expected source rechecks were absent. The initial assertion did not capture the source statuses, so the exact cause is unknown. The fixture now timestamps synthetic observations one second before receipt, inside the same 60-second window, and checks every initial status. The production freshness guard and deadlines are unchanged. The subsequent full run reproduced the primary, stress and archive JSON results byte-for-byte. Timing measurements are machine dependent.

The 383 targeted checks comprise 24 acquisition tests, 322 related unit tests and 37 integration tests. They cover source validation, local session restrictions, exact task ownership, TTL, missing inputs, batch conflicts, changed revisions, withdrawal, cancellation, timeouts, file size and hardlink handling. The manager fixture uses SQLite, the actual memory tool and a temporary report directory, with the embedding service, watcher and vector extension mocked. The task adapter is tested against the real task store. No live accounts, paid models or user sessions were exercised. Population confidence intervals would be misleading for exhaustive repeated synthetic assignments and overlapping turns.

From the repository root with dependencies installed, run the following commands. Omit `--save` to preserve the reports. The archive script separately requires the local telecom host and frozen episode data under `benchmarks/learning-strategy`. The archives are outside the tracked base checkout and their public-conversation digests are in [archive.json](archive.json). The hardlink fixture requires a filesystem that allows temporary hardlink creation.

```sh
node --import tsx benchmarks/decision-evidence/run.ts --stress --save
node --import tsx benchmarks/decision-evidence/archive.mjs --save
node --import tsx benchmarks/decision-evidence/timing.ts --save
node node_modules/vitest/vitest.mjs run --config vitest.unit.config.ts --maxWorkers 2 --testTimeout 30000 src/memory/decision-evidence.test.ts
node node_modules/vitest/vitest.mjs run --config vitest.unit.config.ts --maxWorkers 2 --testTimeout 30000 src/memory/counterfactual src/agents/tools/memory-decision.test.ts src/memory/canonical-facts.test.ts src/memory/learning-strategy-reminders.test.ts src/memory/prospective-dream-prediction.test.ts src/memory/migrations.rollback.test.ts src/memory/dream- src/agents/tools/task-tool.test.ts src/tasks/store.test.ts src/memory/session-trust.test.ts
node node_modules/vitest/vitest.mjs run --config vitest.e2e.config.ts --maxWorkers 2 --testTimeout 30000 src/agents/tools/memory-tool.e2e.test.ts src/memory/dream-insight-promotion.e2e.test.ts src/memory/canonical-facts.e2e.test.ts
```

**Recommendation** — Keep this an opt-in feature. Pilot it on a recurring workflow with an existing publisher. Compare the acquisition tool and a simple fixed fallback plan on the same evidence feed. Count decisions accepted without repair, missed changes, actual owner messages, time to verify, publication failures and reversals. Track consent and source quality separately from planning performance.
