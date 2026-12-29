# When does direct service evidence help?

**Use it selectively.** Direct reads cleared the prespecified eight-point improvement threshold under an equally weighted mix of four artificial conditions. They helped when a published report was missing or had silently fallen behind. Current reports tied healthy services and kept working during a simulated outage. Ready local files also responded faster. This experiment provides no evidence that a typical person will finish faster or answer fewer questions.

[Setup and limitations](../../docs/memory/service-evidence.md) · [Protocol](protocol.md) · [Paired scores](results.json) · [Live checks](live.json) · [Timing](timing.json) · [Earlier local study](../decision-evidence/README.md)

## Paired results

A completion is a correct definite answer justified by the current values of the signals the system acquired. The grader considers all assignments of the remaining signals, including owner-only input. All must imply that same answer. This prevents a lucky guess from counting. A wrong definite answer is included in the unsupported category. An unresolved answer is counted separately.

| Condition                                           |   Pairs | Existing local reports | Direct service reads | Always-current reports | Difference vs existing |
| --------------------------------------------------- | ------: | ---------------------: | -------------------: | ---------------------: | ---------------------: |
| Current reports, healthy API                        |      44 |                 97.92% |               97.92% |                 97.92% |                0.00 pp |
| One report missing                                  |     120 |                 55.56% |               97.92% |                 97.92% |              +42.36 pp |
| One underlying value changed inside report lifetime |     120 |                 44.44% |               97.92% |                 97.92% |              +53.47 pp |
| One API unavailable, local data current             |     120 |                 97.92% |               55.56% |                 97.92% |              −42.36 pp |
| **Equal-weight mix**                                | **404** |             **73.96%** |           **87.33%** |             **97.92%** |          **+13.37 pp** |

Direct reads gained 103 completions, lost 46 and tied on 255 pairs by raw count. Rates weight each workflow and condition equally, then distribute weight evenly among assignments and affected sources within each cell. Raw counts give extra weight to rules with more inputs. The [protocol](protocol.md) was written after the public smoke checks and before scoring the comparison. It required an eight percentage point gain and zero unsupported service decisions in this mix. Both criteria passed. Against continuously correct reports, direct reads trailed by 10.59 points.

| Weighted measure                            | Existing | Direct | Always current |
| ------------------------------------------- | -------: | -----: | -------------: |
| Wrong definite answer                       |   10.33% |     0% |             0% |
| Unsupported definite answer including wrong |   13.37% |     0% |             0% |
| Unknown                                     |   12.67% | 12.67% |          2.08% |
| Candidate question for the owner            |    2.60% |  2.60% |          2.08% |
| Mean source reads including verification    |     3.23 |   3.23 |           3.25 |

The main benefit was correctness. The existing path gave a wrong definite answer in 41.32% of the changed-value condition. A local timestamp and two identical reads cannot reveal an unreported upstream change. The service arm was given accurate provider responses whenever available. It too can miss a change if the provider serves an outdated but valid response, the wrong target is configured or the record itself is incorrect.

### Sensitivity to the workload

For this rule mix with mutually exclusive conditions, the estimated gain in percentage points is `42.36 × (missing − outage) + 53.47 × changed`, with frequencies expressed as fractions. Break-even is approximately `outage = missing + 1.26 × changed`. At 5% missing reports, 5% silent changes and 1% outages, the gain is **4.37 points**, below the threshold. Those are illustrative inputs. The study collected no real-world failure rates. Correlated faults and multiple failures could change the result.

| Workflow                                    | Services               | Pairs | Existing | Direct |
| ------------------------------------------- | ---------------------- | ----: | -------: | -----: |
| Compare a merge with the latest release tag | GitHub, npm            |    28 |   71.88% | 87.50% |
| Triage an open issue                        | GitHub, Gmail, Slack   |    80 |   83.33% | 93.75% |
| Check focus time                            | Calendar, Notion       |    28 |   71.88% | 87.50% |
| Check a drop in completed orders            | Sheets, Notion         |    28 |   71.88% | 87.50% |
| Review priority with an owner-only input    | GitHub, Gmail, Slack   |   160 |   67.71% | 78.13% |
| Check scheduling pressure                   | Gmail, Calendar, Slack |    80 |   77.08% | 89.58% |

### Test design

The [runner](run.ts) pinned six rules in temporary SQLite, ran replay and enumerated 44 complete assignments. Each assignment got a clean trial and one trial per potentially affected source for each fault. Every pair also got the always-current control, for 1,212 acquisitions total. Each arm used the same planner, three-probe limit, verification reads and order of source declarations. A handwritten predicate per workflow supplied the expected result. The review rule included an owner-only bit that was never supplied to the system, so even the control cannot always decide.

Both local arms read real files through the existing reader. Reports were one minute old with a one-hour lifetime. The changed condition flipped one published value relative to current truth. The direct arm used the production clients and guarded fetch path with deterministic DNS and HTTP fixtures. Outages returned 503 on both potential reads of one selected source. The runner checks actual HTTP request counts against the recorded reads and verifies expected attempt statuses. No credential exchanges were needed in the paired run. Offline tests cover Google token exchange separately.

The studied baseline is one published report per service signal. A grouped report can reduce I/O. The earlier manual, fixed-order and planning comparisons answer a [different question](../decision-evidence/README.md). This experiment isolates the source of evidence. It does not measure a smarter planner. The paired scores and the earlier local study reproduced byte for byte on rerun. The finite matrix exhausts its own assignments. These are dependent constructed cases, so treating them as independent users for statistical significance would be misleading.

## Checks against real services

On 2026-12-29 UTC, the [anonymous smoke test](live.ts) exercised two GitHub resources and two npm packages over the public network. Each successful acquisition required two HTTP 200 responses. The [first run](live-30s.json) resolved three of four. The registry returned a cache age of 128 seconds on one response with an advertised 300-second limit. The 30-second client limit withheld that result. We added an explicit npm-only age limit up to 300 seconds and kept the default at 30. The [second run](live.json) allowed 300 seconds for npm and resolved all four. This trades recency for availability. The two npm responses were already 251 and 143 seconds old.

| Public check                                                                     | Expected and observed | One live check | Warm local median | Warm local p95 |
| -------------------------------------------------------------------------------- | --------------------- | -------------: | ----------------: | -------------: |
| [TypeScript issue 1](https://github.com/microsoft/TypeScript/issues/1) closed    | flag                  |         711 ms |           5.67 ms |        7.12 ms |
| [TypeScript PR 57465](https://github.com/microsoft/TypeScript/pull/57465) merged | flag                  |         373 ms |           3.86 ms |        4.47 ms |
| [is-number](https://www.npmjs.com/package/is-number) latest equals 7.0.0         | flag                  |          97 ms |           3.18 ms |        3.89 ms |
| [is-odd](https://www.npmjs.com/package/is-odd) latest equals 1.0.0               | clear                 |         104 ms |           3.80 ms |        4.82 ms |

The [offline timing run](timing.ts) used one warmup and 25 measured acquisitions per target with prepublished local values, two reads each. It excluded report creation and publication delays. Live timings include network I/O, come from a separate run and have only one measurement per target. They illustrate waiting costs. They do not estimate production percentiles. Public package tags and issue states can change.

**Private services used fixtures only.** No Gmail, Calendar, Sheets, Slack or Notion account was connected for this evaluation. Remaining uncertainties include tenant grants, real response variations, rate limits, how often the conversational agent invokes the tool correctly and the effort of maintaining bindings. No model or human usability study ran. A user-facing trial should record setup time, total time to a correct answer, interruptions, retries, corrections and outages for the same recurring tasks.

## Reproduce

Run from the repository root with installed dependencies. We used Node 22.19.0 on Windows. The first two commands are offline. The third makes public GET requests with no user token. Omit `--save` to preserve checked-in measurements.

```sh
node --import tsx benchmarks/service-evidence/run.ts --save
node --import tsx benchmarks/service-evidence/timing.ts --save
node --import tsx benchmarks/service-evidence/live.ts --save
```

The timing script reads the recorded `live.json`. Run it again after replacing live results to compare those observations. The focused regression commands below cover the connectors, guarded network client, local reader and tool. One local safety test requires temporary hardlink creation.

```sh
node node_modules/vitest/vitest.mjs run --config vitest.unit.config.ts --maxWorkers 2 --testTimeout 30000 src/memory/decision-evidence-services.test.ts src/memory/decision-evidence.test.ts src/agents/tools/memory-decision.test.ts src/infra/net/fetch-guard.ssrf.test.ts
```

The broader targeted regression run passed 392 unit and 37 end-to-end tests across 42 files, including 41 connector cases. Coverage included malformed and missing data, case and batch scope, revoked access, cancellation, redirects, blocked DNS, private log fields, changing revisions, OAuth exchange, authentication boundaries, the memory tool and dream replay. The full repository suite was outside this evaluation.
