# Recurring decision checks on port 19001

**Result.** Once trained, automatic publication cut the time for a burst of repeat checks by about two thirds compared with leaving the existing reports unrefreshed. It eliminated operator refreshes. With a functioning manual publisher, the existing system typically finished a burst faster. The same shortcut gave four stale answers in a controlled abrupt-change test. Use it for low-risk, frequently repeated questions.

## Live service comparison

On December 29, 2026, the loopback WSL gateway ran the existing system (`57aec63c`) and then the candidate on the same port. Each ran authenticated `memory_pin acquire` against the same two configured GitHub checks, PR #488 merged and issue #463 open in Bitterbot-AI/bitterbot-desktop. GitHub GraphQL read the reference state before and after each block. GitHub REST supplied the service observations. All reference pairs stayed unchanged, with the PR unmerged and the issue open.

| System                             | Correct | Service reads | Local answers | Live audits | Manual refreshes |    Total | Median block | Median check |
| ---------------------------------- | ------: | ------------: | ------------: | ----------: | ---------------: | -------: | -----------: | -----------: |
| Existing, reports left to expire   |   72/72 |           144 |             0 |           0 |                0 | 54.710 s |      8.899 s |       743 ms |
| Existing, manual refresh per block |   72/72 |            48 |            48 |          12 |                6 | 34.116 s |      2.362 s |        19 ms |
| Automatic, once trained            |   72/72 |            48 |            48 |          12 |                0 | 18.617 s |      3.063 s |        13 ms |
| Automatic, after restart           |   72/72 |            48 |            48 |          12 |                0 | 19.873 s |      3.108 s |        14 ms |

- Each arm used six blocks of 12 serial checks. The first source alternated by block. Each source was checked six times per block. Blocks were separated by 11 seconds to exceed the ten-second cap. Block time includes the manual GraphQL publication when requested. It excludes reference queries and inter-block waits. Individual check timings exclude publication. Service reads count REST observations, including verification. Each manual refresh was one additional GraphQL query.
- A separate cold run of 54 checks took 42.938 seconds, returned 54 correct results, made 100 service reads and served four local answers. Each source required an initial publication and 24 later comparisons. No counters were seeded. The main timing table excludes warm-up. A user asking once per day with this cap should expect live reads every time.
- Warm runs were faster than the expired-report baseline in all six matched blocks before and after restart, with 66.0% and 63.7% lower total time and 66.7% fewer REST reads. Against manual refresh they won only one block in six. A single 22.655-second manual block, including a 14.125-second check, dominates that arm's total. Its median block is about 0.70 seconds faster than the first automatic run.
- A final 12-check smoke test after the evidence labels and database rebind refinements returned 12 correct answers, eight local answers, two live audits and eight REST reads. It is separate from the timed comparison.
- These are sequential runs on two stable resources. Repeated requests share a cache and cannot be treated as independent accuracy trials. Load, order and network conditions were uncontrolled. This establishes a workload-specific reduction in calls and time. It does not measure general service accuracy or user satisfaction.

## Discovery and approval in real chat

A dedicated evaluation agent received three phrasings of the same PR #495 merge question across three private sessions. Before approval the questions used normal model dispatch on the candidate. One offer appeared after the third question. The same three phrasings were then asked after approval. GitHub GraphQL plus authenticated and anonymous REST agreed the PR had merged before the test.

| Question                       | Ordinary final result              | Assistant model messages | Saved result         | Assistant model messages |
| ------------------------------ | ---------------------------------- | -----------------------: | -------------------- | -----------------------: |
| Has … PR #495 merged?          | Incorrect, reported open           |                        2 | Correct, live GitHub |                        0 |
| Is PR #495 in … merged?        | Correct after two transient errors |                        6 | Correct, live GitHub |                        0 |
| Did … pull request #495 merge? | Correct                            |                        7 | Correct, live GitHub |                        0 |

The ordinary turns produced ten tool-use messages and two intermediate errors across 15 model messages. The saved route gave three correct, timestamped answers without inference. These questions share one target. This is a functional comparison of the ordinary and saved routes on the same gateway, not a separate three-question trial on the old binary. CLI startup and history polling distort elapsed chat times, so the table makes no claim about end-user chat latency.

The test poll initially read a transient error as final and stopped just before the generated offer arrived. Transcript inspection confirmed recovery and the independently appended offer. The test resumed in the same session. The harness now waits for a completed reply and the generated offer. A separate explicit setup test on unmerged PR #488 verified a negative result, active listing, removal and empty listing. All three isolated test agents ended with zero workflow rows.

An earlier test exposed a closed SQLite handle after reindex. The ledger and dependent stores now rebind after a swap or reopened rollback. The original pending offer was successfully approved after restart. The fresh three-session trial also completed approval without restarting. Exact free-form question association with a configured decision was tested using controlled tool observations. Other service providers and unrestricted natural-language discovery were not evaluated live.

## Adverse cases

The paired replay in [decision-publications.test.ts](../../src/memory/decision-publications.test.ts) uses the production acquisition code with a simulated clock and a deterministic service. The control is the same engine without automatic publication and without an operator file. Both arms receive the same 100 observations per scenario. The control made 200 service reads and answered correctly 100 times in every scenario.

| Scenario                        | Automatic service reads | Automatic correct |
| ------------------------------- | ----------------------: | ----------------: |
| Stable every 750 ms             |                      80 |           100/100 |
| Stable every 11 seconds         |                     200 |           100/100 |
| Alternating every 750 ms        |                     200 |           100/100 |
| Flip immediately after check 25 |                     118 |            96/100 |

In the last case, checks 26–29 used the previous value. Check 30 audited live, corrected the result and revoked trust. A ten-second cap limits age, not correctness. For important or fast-changing facts, set `trustSeconds` to zero.

## Reproduce

Run `node benchmarks/decision-workflows/analyze.mjs` for offline analysis of [all 342 timed checks](live-results.csv), including cold start. Each row repeats its parent block duration. The analyzer counts that duration once per block. No credentials are required for this step.

Live scripts are opt-in integration checks. Run from the configured test runtime with its normal local gateway CLI pointing to 19001. `live.mjs` uses the existing deployment-specific `.github-evidence.cjs` helper with the approved definitions, `acquire(binding)` and atomic `publish()`, and the local GitHub environment file. The helper and credentials are intentionally outside source control. Run `baseline` then `manual` on the old build and `warmup` then `automatic` on the candidate. After restart run `repeat`. Existing trust history affects warm-up. These calls train the connected source and the manual arm refreshes its two local files.

`owner-chat.mjs` and `recurring.mjs` use dedicated evaluation agents, persist test conversations and remove the approved test checks. Ordinary turns in the latter can incur model fees. Both scripts assume the reference PR states on the evaluation date. Recheck the targets before repeating. See [the operating guide](../../docs/memory/decision-workflows.md) for the feature controls and supported requests.
