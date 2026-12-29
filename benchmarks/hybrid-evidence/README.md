# Does hybrid acquisition improve decisions?

**Fixed-window evaluation.** These results predate [default per-source learning](../evidence-trust/README.md). Hybrid helped most when reliable recent reports and live services covered different gaps. It saved network requests and reduced waiting compared with direct reads in the timing sample. A reliable local publisher remained faster. A positive trust window introduced errors when changes arrived faster than the publisher. Neither prespecified gate passed.

[Configuration](../../docs/memory/hybrid-evidence.md) · [Protocol](protocol.md) · [Results](results.json) · [Separate failure experiment](crossed.json) · [Timing](timing.json) · [Public check](live.json)

## What we measured

A supported completion requires a definite answer that agrees with an independent predicate and follows from the **current** values of the acquired signals for every possible assignment of the remaining inputs. A lucky answer based on insufficient current evidence fails. Wrong answers are a subset of unsupported answers. An unknown result counts as unresolved. No owner-only values were supplied. The term “questions” counts proposed questions, never messages sent.

The [harness](harness.ts) ran the actual rule store, replay, planner, local files, service clients, guarded transport and second reads. The service responses and DNS were controlled fixtures. We reused the [previous study's cases and graders](../service-evidence/fixtures.ts) for release tracking, issue triage, focus time, weekly reporting, review and scheduling. All 44 complete truth assignments were enumerated across six workflows, including an owner-only input in review. Each logical source gets one slot from the same three-source budget. A hybrid source can also incur a local preview. The harness checks the number of reads, service calls, attempts, routing decisions and logical slots.

- **Local** uses the existing files with a one-hour publication lifetime.
- **Direct** reads the service clients without files.
- **Hybrid** accepts matching files up to 30 seconds old, using older files up to an hour old only as hints. Calendar windows always require a live check.
- **Hints only** runs the same router with `trustSeconds` set to zero. Files can influence which service is read first. Their values cannot establish an answer.

The main run covered 1,288 distinct constructed cases with four arms each. Panels reuse several conditions, so their counts cannot be added. Each condition gets equal weight, then each workflow, assignment and affected source within it. Wins and losses below are raw pair counts. The two existing arms reproduced all previously published completion, error, unknown, question and read rates. The main study and earlier service study each reproduced byte for byte on rerun.

## Results

| Panel                          | Cases |  Local | Direct | Hybrid | Hints only | Hybrid HTTP reduction vs direct |
| ------------------------------ | ----: | -----: | -----: | -----: | ---------: | ------------------------------: |
| Original workload              |   404 | 73.96% | 87.33% | 87.33% |     87.33% |                           9.89% |
| Availability                   |   568 | 83.80% | 76.74% | 82.87% |     76.74% |                          38.96% |
| Silent changes                 |   480 | 44.44% | 76.74% | 61.98% |     76.74% |                          48.70% |
| Mixed ages                     |   240 | 71.18% | 97.92% | 97.92% |     97.92% |                          65.17% |
| Separate failures, exploratory |   216 | 55.56% | 55.56% | 92.36% |     55.56% |                          64.47% |

**Original workload.** This repeats the [previous comparison](../service-evidence/README.md) with 60-second-old reports, one missing report, one silently changed value or one service down. Hybrid tied direct on all 404 pairs and had 103 gains and 46 losses against local. It had no unsupported decisions. Average API calls fell from 3.23 to 2.91. Total physical reads increased from 3.23 to 5.24 because of the previews. The 9.89% reduction missed the 10% target. Unknowns and proposed questions were unchanged at 12.67% and 2.60%.

**Availability.** All published values were correct. We crossed five-second-old files, 60-second-old files and one missing file with otherwise 60-second-old files against healthy APIs and a 503 from one API. When a file was missing, the outage hit the same signal. Hybrid gained 42 cases and lost none against direct, a weighted gain of 6.13 points. It gained 46 and lost 50 against local, a weighted loss of 0.93 points. Calendar windows accounted for the difference in the focus and scheduling workflows. Results tied local on the other four. There were zero unsupported hybrid decisions. The 25% HTTP reduction target passed. The required improvement of five points over **each** baseline failed.

| Availability measure    |  Local | Direct | Hybrid | Hints only |
| ----------------------- | -----: | -----: | -----: | ---------: |
| Unknown                 | 16.20% | 23.26% | 17.13% |     23.26% |
| Proposed owner question |  2.78% |  3.13% |  2.78% |      3.13% |
| Mean HTTP requests      |      0 |   3.21 |   1.96 |       2.83 |
| Mean physical reads     |   3.22 |   3.21 |   4.59 |       5.15 |

**Silent changes.** One local value was flipped while still within its one-hour publication lifetime. We crossed both ages with and without an outage for the changed signal. With a five-second-old changed file, 35.76% of hybrid answers were wrong as a fraction of all such trials. With a 60-second-old changed file, hybrid made zero wrong decisions. Across the full stress panel, wrong answers were 41.32% for local, 17.88% for hybrid and zero for both direct and hints only. The caller cannot infer an unpublished change from two identical reads. For fast-changing inputs keep trust at zero. Accurate provider data was assumed whenever the simulated service responded.

**Mixed ages.** One report was 60 seconds old and the rest were five seconds old. In half the conditions the older value had changed. The newer reports were always correct and services were healthy. Hybrid matched direct and gained 57 cases over local with no losses. This advantage depends on the relationship between age and freshness.

**Separate failures.** After scoring the main tests, we added a separate experiment. One report was absent and a different service returned 503. The other reports were five seconds old and accurate. We tried every ordered pair of different sources and every assignment, adding 216 scenarios. Hybrid gained 77 cases and lost three against local. It gained 74 with no losses against direct. It settled **27 cases neither baseline could resolve** and issued no unsupported answers. Proposed questions fell from 4.17% to 2.08%. This deliberately favorable scenario illustrates what combining evidence can enable. It does not change the primary gates.

## Waiting time and live checks

The [timing runner](timing.ts) used a 40 ms injected delay per HTTP call, actual file I/O, one warmup per workflow and arm, then 44 assignments per condition with rotated arm order. Each arm ran 220 times. Timings include unresolved answers. These are raw samples with a different mix from the weighted panels above. A missing report had older peers. In the outage condition all reports were recent. The mixed condition had one older report. No stale values were injected here.

| Arm    | Supported completions |    Median |      Mean |       p95 | API calls |
| ------ | --------------------: | --------: | --------: | --------: | --------: |
| Local  |               188/220 |  10.36 ms |  13.66 ms |  31.96 ms |         0 |
| Direct |               188/220 | 151.40 ms | 165.90 ms | 290.02 ms |       747 |
| Hybrid |               208/220 |  97.57 ms |  84.63 ms | 217.67 ms |       324 |

The median hybrid wait was 35.6% shorter than direct overall. With only older reports, median wait was 112.29 ms for hybrid and 106.19 ms for direct. With one missing report it was 111.98 and 109.87 ms respectively. Preview overhead can outweigh saved requests. Local reads remained the fastest when the answers were available.

The [public smoke test](live.ts) checked [TypeScript PR 57465](https://github.com/microsoft/TypeScript/pull/57465) on 2026-12-29 UTC. A deliberately incorrect 60-second-old publication made local answer clear. Both direct and hybrid verified the merge with two HTTP 200 responses each. With an accurate five-second-old publication, hybrid verified locally in 8 ms and made no HTTP requests. Direct took 272 ms on that check. These are individual observations, with public anonymous requests only. The local files were constructed for the test.

## Limits and reproduction

The cases are correlated enumerations. The data do not estimate production failure rates, model tool selection, account setup effort, publisher costs, private service behavior, user satisfaction or time to complete a conversation. Service freshness, real network variability and correlated outages can all affect deployment results. Treat the timing and proposed-question changes as UX indicators. A field study should measure corrections, interruptions, setup effort and end-to-end successful task time.

Run these from the repository root with the installed dependencies. Node 22.19.0 on Windows was used here. The last command performs six anonymous requests to the fixed public PR. Omit `--save` to preserve the recorded measurements.

```sh
node --import tsx benchmarks/service-evidence/run.ts --save
node --import tsx benchmarks/hybrid-evidence/run.ts --save
node --import tsx benchmarks/hybrid-evidence/timing.ts --save
node --import tsx benchmarks/hybrid-evidence/live.ts --save
```

The targeted regression suite passed 427 unit and 37 end-to-end tests across 43 files. It included 34 [hybrid tests](../../src/memory/decision-evidence-hybrid.test.ts), one of which checked 648 combinations of partial observations and competing hints. Safety tests covered revision changes, cancellation, expiry, batch and case scope, unsupported fields, authentication failures and tight budgets. The [tool test](../../src/agents/tools/memory-decision.test.ts) exercised one configured fixed target using a real file and mocked service. TypeScript diagnostics covered 25 implementation, integration and benchmark files. The whole repository suite was outside this evaluation.
