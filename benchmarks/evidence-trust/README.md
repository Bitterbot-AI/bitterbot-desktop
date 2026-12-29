# Learning when local evidence needs a live check

**Recommendation.** Enable learning selectively on recurring checks with stable identifiers and reliable publishers. In the held-out simulation it cut wrong answers from 363 to 4 compared with a fixed 30-second window. It used 20.71% fewer service reads than direct checks. It still made errors after sudden publisher failures. Keep direct or hints-only operation for cases where stale answers are especially costly.

[Setup](../../docs/memory/evidence-trust.md) · [Evaluation plan](protocol.md) · [Held-out results](holdout.json) · [Development results](streams.json) · [Workflow results](workflows.json) · [Prior hybrid study](../hybrid-evidence/README.md)

## What passed

We set three thresholds before implementing the learner. In the original simulation and again on ten new seeds, all three passed. These are point-estimate gates. They apply to this constructed workload.

| Measure                                   |            Threshold | Development | New seeds |
| ----------------------------------------- | -------------------: | ----------: | --------: |
| Fewer wrong answers vs fixed 30 seconds   |                 ≥50% |      96.33% |    98.90% |
| Fewer service reads vs direct             |                 ≥20% |      22.06% |    20.71% |
| Supported completion difference vs direct | ≥−1 percentage point |    +1.44 pp |  +1.43 pp |

### Held-out comparison

Each policy faced the same 14,400 requests, including startup and audits. The policies differ only in which sources they can use and when. The local arm accepted files up to an hour old. The two fixed policies used the previous hybrid system with the named ceilings. Hints only used local values for ordering and always required service confirmation. The new learner was capped at 300 seconds, the same maximum as the longest fixed policy.

| Policy            | Supported completion |      Wrong |   Unknown | Live reads/check | All reads/check |
| ----------------- | -------------------: | ---------: | --------: | ---------------: | --------------: |
| Local             |               83.57% |     12.56% |     3.88% |            0.000 |           1.961 |
| Direct            |               92.85% |         0% |     7.15% |            1.929 |           1.929 |
| Hints only        |               92.85% |         0% |     7.15% |            1.929 |           2.929 |
| Fixed 30 seconds  |               93.10% |      2.52% |     4.38% |            1.187 |           2.572 |
| Fixed 300 seconds |               87.17% |     12.56% |     0.28% |            0.075 |           2.036 |
| **Learned**       |           **94.28%** | **0.028%** | **5.69%** |        **1.529** |       **3.436** |

The learner gained 1.19 percentage points over fixed 30 seconds while using 28.85% more live reads. It often chose to abstain in situations where fixed trust produced a wrong answer. Direct checks made zero wrong decisions because available simulated services always represented current truth. The learner sometimes answered through an outage. Its gains over direct therefore depend on outages and the availability of correct local data. Local rereads are included in all physical reads.

We resampled the ten paired seed-level differences 10,000 times, keeping whole streams together. The 95% percentile intervals for the learned completion gain were +0.74 to +1.58 points against fixed 30 seconds and +1.24 to +1.60 against direct. The service-read difference against direct was −0.423 to −0.366 per check. The lower savings end is below the 20% target. Ten seeds give limited precision. These intervals describe generator variation only.

### Did it learn different windows?

In each seed we ran four unrelated source identities with different rates of incorrect publication. Every age group was equally likely. The table shows the most common pre-check window over the last 60 requests per source per seed, excluding missing files.

| Simulated source | Probability of stale value at ages 4, 18, 58, 140, 255 seconds | Most common learned window | Final mean service reads |
| ---------------- | -------------------------------------------------------------- | -------------------------: | -----------------------: |
| Stable           | 0.1%, 0.1%, 0.1%, 0.1%, 0.1%                                   |                      300 s |                     0.62 |
| Moderate         | 0.2%, 0.3%, 0.6%, 18%, 32%                                     |                       90 s |                     1.10 |
| Fast changing    | 0.4%, 12%, 22%, 35%, 45%                                       |                       10 s |                     1.59 |
| Noisy            | 18%, 18%, 18%, 18%, 18%                                        |                        0 s |                     1.93 |

Across the first 60 requests per source the learner used 1.93 service reads per check. Across the last 60 it used 1.31. The full held-out run included 8,407 verified matches, 1,676 verified disagreements, 762 audit selections and 2,980 local uses. The learner saw only the selected evidence and verified comparisons. The profile name, simulated rates and grader were unavailable to it.

## Sudden changes and the revision made during testing

The [initial implementation](initial.json) withdrew support for the failed age group and longer groups. It could keep trusting younger reports from the same publisher. In development, when a reliable publisher became noisy, 9.50% of all decisions in the first 60 checks after the switch were wrong. The rate was still 2.00% in the last 60. We changed the learner to remove **all** earned support on an in-window disagreement. We also prevented out-of-window disagreements from postponing audits. The initial run is retained for transparency.

On the same seeds, the revised error rates were 8.67% and 0.33%. The more conservative revision also changed the original primary wrong count from 10 to 12 out of 14,400 and slightly increased service traffic. On the ten new seeds, the rate immediately following degradation was 3.50% and fell to zero in the last 60. In the reverse direction, the learner initially continued to check a newly reliable publisher live, then fell to 0.94 service reads per check in the last 60.

Each direction had 3,600 requests per seed set, with reliability reversed after request 180 of 360. Separate identities started cold. Detection has a lag. A service audit can agree by chance while intervening publications are wrong. Periodic or correlated errors can evade a fixed audit schedule. Trust is a heuristic based on historical agreement and can never establish that a source is currently correct.

## Six recurring workflows and waiting time

The [integration runner](workflows.ts) exercised the real SQLite store, replay, planner, files, guarded HTTP clients and second reads across release tracking, triage, focus time, weekly reports, review and scheduling. It used the same [fixtures and independent graders](../service-evidence/fixtures.ts) as the previous comparisons. Network responses, account grants and outages were simulated. No private account or human participant was used.

Each workflow ran 160 sequential cases. The generator sampled complete assignments uniformly, including an owner-only input withheld from the agent. One non-calendar source per workflow had a 4% chance of being missing and, when present, a 25% chance of a silent flip. The other publishers were accurate. Each case used either five- or 60-second-old publications with equal probability. A randomly selected service had a 12% chance of returning 503. A correct definite answer counted only if the current values of the acquired signals determined it across all remaining possible assignments. Unsupported includes wrong and lucky definite answers. Unknown results are separate.

| Policy            | Supported / 960 |  Wrong | Unsupported | Proposed questions | API calls/check | Median ms |  Mean ms |    p95 ms |
| ----------------- | --------------: | -----: | ----------: | -----------------: | --------------: | --------: | -------: | --------: |
| Local             |             826 |  8.75% |      10.42% |              1.56% |            0.00 |       8.7 |     11.0 |      26.0 |
| Direct            |             903 |     0% |          0% |              1.88% |            3.26 |     123.2 |    110.1 |     193.6 |
| Hints only        |             903 |     0% |          0% |              1.88% |            2.83 |      80.0 |    102.8 |     191.5 |
| Fixed 30 seconds  |             868 |  4.48% |       5.73% |              1.67% |            1.55 |      70.1 |     65.1 |     157.5 |
| Fixed 300 seconds |             827 |  8.54% |      11.46% |              1.46% |            0.27 |      10.4 |     18.7 |      79.5 |
| **Learned**       |         **908** | **0%** |      **0%** |          **1.88%** |        **2.16** |  **76.2** | **84.6** | **160.7** |

Timings use 96 paired cases per arm, every tenth case from the beginning, with rotating arm order and 25 ms of injected delay per API call. They include unresolved checks. They exclude publication, OAuth, conversational model time and owner replies. The learned median was 38.1% shorter than direct and 8.7% longer than fixed 30 seconds. The learner made 33.7% fewer HTTP calls than direct across the 960 cases. The 40 extra completions over the 30-second policy represent a useful quality improvement on this workload. The extra five over direct are a small margin. There was no reduction in candidate owner questions versus direct.

## Scope and reproduction

The [stream runner](streams.ts) advances a virtual clock by six minutes per request, supplies validated report-shaped data through the acquisition reader boundary, and uses the production learner and SQLite with isolated source scopes. Every publication has a distinct version. Missing reports (4%), unavailable services (7%), truth, report age and conditional errors are drawn with seeded pseudorandom numbers. Each of ten seeds generates four 360-step primary streams and two 360-step switching streams. The final implementation was scored on 43,200 stream cases across both seed sets, plus the 960 workflow cases. Timing cases are a subset. The updated policy used new held-out seeds from the same generator. They test repeatability under those assumptions, not generalization to a different population.

No win is established for all users. Direct remains preferable when freshness dominates. For low-volume or frequently changing case IDs, 24 distinct comparisons per age group may take too long to earn a shortcut. Real service staleness, quotas, setup and satisfaction need field data.

Commands below run offline from the repository root with installed dependencies. Omit `--save` to keep the recorded files. Results were collected on Windows using Node 22.19.0. The initial snapshot predates the revision and the current runner produces the revised results.

```sh
node --import tsx benchmarks/evidence-trust/streams.ts --save
node --import tsx benchmarks/evidence-trust/streams.ts --holdout --save
node --import tsx benchmarks/evidence-trust/workflows.ts --save
node --import tsx benchmarks/hybrid-evidence/run.ts --save
node node_modules/vitest/vitest.mjs run --config vitest.unit.config.ts --maxWorkers 2 --testTimeout 30000 src/memory/decision-evidence-trust.test.ts src/agents/tools/memory-decision.test.ts
```

Both previous hybrid score files reproduced byte for byte. The broader targeted run passed 454 unit and 37 end-to-end tests across 44 files. It included persistence, invalidation, concurrent revocation, duplicate and changed versions, rollback of trust, age limits, cancellation, tenant and case separation, stale service receipts, audits and owner-tool boundaries. TypeScript diagnostics covered 30 relevant files. The full repository suite was outside this experiment.
