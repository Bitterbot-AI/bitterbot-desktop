# Does rehearsing a correction help Bitterbot?

**28 December 2026 · Offline engineering study · Keep rehearsal opt-in**

The system can show exactly when a correction matters, withhold a decision when facts are missing, and ask for a cheaper fact first. **The measured improvement over an optimized fixed checklist was zero on the primary workload.** The exploratory advantage was less than half a percentage point. No reduction in actual user interruptions or review time has been established.

[Use the feature](../../docs/memory/counterfactual-learning.md) · [Primary plan](protocol.md) · [Primary results](results.json) · [Follow-up plan](supplement.md) · [Generated rules](stress.json) · [Archived conversations](archive.json) · [Timings](timing.json)

## What changed

A local owner can correct a recurring rule through `memory_pin` and check the result on new evidence. The [existing replay mode](../../src/memory/dream-engine.ts) trains a small decision table from the corrected rule. It looks for evidence that could actually change the result, including combinations of observations. The rule supplies the labels. No weights are updated. Example cases stay out of the knowledge store.

The tool returns a short explanation of which signals suffice, the exact cutoff for a count comparison, and the prior decision when it can be established. Before an unresolved question, it shows what each possible answer would imply. These are new capabilities. Whether people find them useful needs direct testing.

**A tested example** — The old rule flagged a 10% fall in totals. The correction specified completed units. Last week 140 units included 20 cancellations. This week 140 included 33. The earlier rule clears. The corrected rule flags 107 completions against a cutoff of 108. Replaying the same check with 28 cancellations clears under both definitions. The rule change invalidates the previous revision immediately. The [manager test](../../src/memory/canonical-facts.e2e.test.ts) exercises real pinning, an initially ineligible dream, ordinary replay after five new chunks, the comparison and forgetting.

## Main comparison

Eight workflows, 188 complete input combinations, 1,494 views including missing observations, and 464 pairs differing in one signal. The benchmark uses the real SQLite schema, ledger, reminder matcher and dream engine. A separate predicate grades each workflow. Both sides must be resolved correctly in at most three observation requests **each**. An unresolved side fails the pair. Effort measures include all reads through resolution, even after the cutoff. Each workflow receives equal weight.

| Strategy                          | Both sides correct | Changed outcome | Stable outcome | Reads per decision | Owner requests per decision | Weighted cost |
| --------------------------------- | -----------------: | --------------: | -------------: | -----------------: | --------------------------: | ------------: |
| Direct rule in written order      |             83.83% |          77.76% |         85.70% |              2.426 |                      0.3125 |         3.363 |
| Best fixed order by expected cost |             87.60% |          77.76% |         91.06% |              2.199 |                      0.0898 |         2.469 |
| Adaptive dream policy             |             87.60% |          77.76% |         91.06% |              2.199 |                      0.0898 |         2.469 |

The direct rule is the new deterministic path available before a dream or in shadow mode. The fixed comparator searches every permutation once per rule, using the same uniform distribution and one-to-four cost ratio as the learner. It skips observations that cannot affect the outcome, even if choosing to skip requires an exhaustive check. It has no access to the current hidden answer. This is a strong offline comparator, and it is more sophisticated than following a checklist literally.

**Relative to written order**, replay gained 3.78 percentage points and reduced simulated owner requests by 71.25%. All of the aggregate completion lift came from triage. The two rules responsible for the question savings started with an expensive owner question. Their order strongly affects the result. Both methods that optimized order captured the entire gain. **Relative to optimized fixed order**, replay gained 0 points and reduced questions by 0%. The primary targets were at least 8 points and 20% fewer requests. Neither was met.

| Workflow      | Pairs | Direct |  Fixed | Rehearsed | Pair gains / losses vs direct |
| ------------- | ----: | -----: | -----: | --------: | ----------------------------: |
| Weekly counts |     4 |   100% |   100% |      100% |                         0 / 0 |
| Agenda        |    12 |   100% |   100% |      100% |                         0 / 0 |
| Release       |    32 | 78.13% | 78.13% |    78.13% |                         0 / 0 |
| Delivery      |    32 | 78.13% | 78.13% |    78.13% |                         7 / 7 |
| Routing       |    80 |   100% |   100% |      100% |                         0 / 0 |
| Travel        |    80 |    80% |    80% |       80% |                         0 / 0 |
| Readiness     |    32 |   100% |   100% |      100% |                         0 / 0 |
| Triage        |   192 | 34.38% | 64.58% |    64.58% |                       79 / 21 |

Compared with direct evaluation, 86 pairs gained and 28 lost timely resolution. Against the fixed comparator there were no pair gains or losses. The shifted tests kept the original policies frozen. With each signal independently true 20% of the time, direct evaluation scored 92.39% and the two optimized methods scored 92.00%. At 80%, the figures were 74.97% and 80.13%. Minimizing expected effort can sacrifice completion under a strict deadline.

### Comparison with the existing system

The existing [StrategyReminderSession](../../src/memory/learning-strategy-reminders.ts) matches host observations and emits reminders. It does not implement a next-observation policy or label every silence as clear or unresolved. We therefore compared its actual positive signals and ran the budget comparisons separately. We supplied the same rule clauses as reminders, precomputed each numeric signal for the matcher and used a fresh session per view.

- On complete information the existing matcher, direct interpreter and learned policy all agreed with the independent predicates on 188 of 188 decisions.
- Across all views, the existing matcher signaled 209 of 210 provable positives, with zero unsupported positives. The learner correctly identified all 210 positives, 606 definite negatives and 678 unresolved cases. The direct path abstained once more than necessary. The missed positive occurs when both branches of the routing rule imply the same result despite an unknown route.
- Ordinary dream replay with the feature off produced no learned tables on a fresh index and no new policies after correction. Enabled replay compiled four revisions per pass, used zero model calls in the isolated study and rejected stale observations. No inference about a language model's ability to select the tool follows from these results.

## Follow-up tests

These checks were designed after seeing the primary tie. They are exploratory.

**Generated conditions.** The seeded generator created 128 distinct five-signal functions. Over 10,240 pairs, replay achieved 66.64% versus 66.19% for fixed order and 51.79% for direct evaluation. The 0.45-point difference represents 104 pairs gained and 58 lost against fixed order. Three rules improved, two regressed and 123 tied. Alternate equal-cost fixed orders span 65.86–66.60%. Both optimized methods requested the owner signal 0.336 times per decision. At 80% true signals the rehearser's weighted cost was slightly higher than fixed order, 3.746 versus 3.743. The adaptive policy settled 1,134 additional partial views over the direct rule. This is the value of exhaustive logical inference on these generated rules, which can contain redundant terms.

**Archived conversations.** We replayed the public speech from all 18 local telecom comparison episodes through the existing host at each of 216 customer turns. The rule asked whether data was unavailable while the switch was enabled. No prefix established the switch state. Two prefixes matched the original ambiguous-status condition and none matched enabled data. Rehearsal yielded 17 clear and 199 unknown outcomes, including two requests for switch evidence and 197 for availability. The next observation always matched the direct rule. These are candidate checks at overlapping conversation prefixes. No one received 199 messages. Observing the switch reliably would be a more promising intervention here than changing check order.

**Verification.** Across both finite suites the evaluator checked 32,598 views, including 4,284 complete states. No definite answer contradicted the oracle. Each explanation was checked for sufficiency and each conditional branch against every compatible completion. A separate six-input test verified minimum explanation size across all 729 views. A further 1,000 count comparisons exercised all integer percentages from 1 to 100 around the boundary. Other tests covered malformed and partial evidence, revision conflicts, cross-scope reuse, access restrictions, cache corruption, database rollback, restart, retirement and erasure. Deterministic result files reproduced byte-for-byte.

**Local cost.** In-memory SQLite, Windows, Node 22.19.0, ten warm-up rounds, 100 batches, 2,000 complete checks per method in alternating order. This isolates the added rehearsal routine and ledger lookup. It excludes cold schema creation, disk, prompt tokens, tool dispatch, evidence acquisition, unrelated dream work and network time.

| Operation                            |   Median |       p95 |
| ------------------------------------ | -------: | --------: |
| Rehearse four six-signal rules       | 7.428 ms | 10.650 ms |
| Check for pending work with none due | 0.111 ms |  0.201 ms |
| Direct lookup                        | 0.069 ms |  0.138 ms |
| Rehearsed lookup with explanation    | 0.095 ms |  0.182 ms |

## What the results support

Keep the direct correction and explanation available for an opt-in pilot. Leave adaptive rehearsal disabled by default. The highest-value next experiment is to make dated, permission-checked observations available to both methods and measure them on new recurring tasks. On the identical observation feed, compare a fixed order with the same logical inference and explanations against the learned order. Test the agent's interpretation of prose separately. A real pilot should count correct second results without restating the correction, active review minutes, repeated questions, missed changes, reversals and unauthorized effects.

The pairs reuse worlds, the rules were supplied, and the finite enumeration covers the same logical inputs used to compile the policies. These are exact results for the specified workloads. There are no independent human participants, conversational model runs, blinded acceptance decisions, live notification side effects, or defensible population confidence intervals. This study cannot establish broad agent capability or a user experience improvement.

## Reproduction

Run from the repository root with the project dependencies installed. Omit `--save` to leave reports untouched. The first command runs standalone with the application code and test dependencies. The archive check also requires the local `benchmarks/learning-strategy/telecom` host and `benchmarks/learning-strategy/results/telecom-conditional-comparison-v2/episode-*.json` fixtures. Those local inputs are outside the tracked base checkout. Only their aggregate results and public-conversation digest are included here. Timing varies by machine.

```sh
node --import tsx benchmarks/counterfactual-learning/run.ts --stress --save
node --import tsx benchmarks/counterfactual-learning/archive.mjs --save
node --import tsx benchmarks/counterfactual-learning/timing.ts --save
```

The targeted regression runs passed 287 unit tests across 33 files and 37 integration tests across three files. The manager fixture uses real SQLite and tools with the embedding provider, vector extension and file watcher mocked. TypeScript reported zero diagnostics for the 14 affected TypeScript files. These checks do not cover the whole repository.

```sh
node node_modules/vitest/vitest.mjs run --config vitest.unit.config.ts --maxWorkers 2 --testTimeout 30000 src/memory/counterfactual src/agents/tools/memory-decision.test.ts src/memory/canonical-facts.test.ts src/memory/learning-strategy-reminders.test.ts src/memory/prospective-dream-prediction.test.ts src/memory/migrations.rollback.test.ts src/memory/dream-
node node_modules/vitest/vitest.mjs run --config vitest.e2e.config.ts --maxWorkers 2 --testTimeout 30000 src/agents/tools/memory-tool.e2e.test.ts src/memory/dream-insight-promotion.e2e.test.ts src/memory/canonical-facts.e2e.test.ts
```
