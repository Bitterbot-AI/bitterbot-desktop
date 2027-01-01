# Predictive evidence evaluation on port 19001

**Use prefetch selectively for predictable, low-risk saved checks.** In the regular part of the live test the median time to a final chat reply fell from 1,381.5 ms to 682 ms. Across the entire workload including discovery of the pattern and two late arrivals, the median fell from 1,381.5 ms to 1,149 ms. Preparing ahead of time costs additional service reads. The two live facts were stable. Rapid changes can cause stale answers.

## Live protocol

We ran the existing gateway at `8f27eca0`, the candidate with separate owner approval for each predictive check, and the same candidate with prediction left off. The three trials used the same WSL installation on loopback port 19001, the same two operator-approved bindings and the normal authenticated CLI WebSocket client. Each got a fresh private test session and two temporary saved checks. Each test removed its shortcuts and verified that the list was empty. The original bindings remained in place.

GitHub GraphQL checked whether PR #488 had merged and issue #463 was open in Bitterbot-AI/bitterbot-desktop. Both states were unchanged at the four reference points in each trial. Service reads used GitHub REST. Both mirrors had already earned ten seconds of trust from earlier verified use. The benchmark did not initialize, modify or reset any learning counters directly.

Each trial sent 13 pairs of questions with a five-second offset between targets. The first four requests per target establish the pattern. Each target then has eight regular opportunities at 14-second intervals. The last pair arrived 12.5 seconds later than predicted. This tests expiry. Times include `chat.send` through the corresponding final chat event, including gateway dispatch, evidence acquisition and transcript persistence. Timing excludes client startup, setup, reference queries, inter-request sleeps and teardown. This measures foreground wait, with background work counted separately.

## Live results

| Trial                       | Correct | Median, all 26 | Median, 16 regular | Local answers | Total wait |
| --------------------------- | ------: | -------------: | -----------------: | ------------: | ---------: |
| Existing gateway            |   26/26 |     1,381.5 ms |         1,381.5 ms |             0 |   40.570 s |
| Candidate, prefetch enabled |   26/26 |       1,149 ms |             682 ms |            12 |   25.677 s |
| Candidate, prefetch off     |   25/26 |     1,391.5 ms |           1,407 ms |             2 |   56.820 s |

The candidate prepared 18 observations, nine for each source. It used 12 for local answers. Four requests required live audits and two late arrivals required fresh service reads. The candidate therefore spent 36 background REST reads and 28 foreground REST reads compared with 52 foreground reads on the existing build. These totals are derived from the two-read verification protocol for every successful live result and preparation. They exclude independent reference queries. **Total REST reads increased by 23.1%.** The candidate shifted work out of the foreground. It did not reduce overall traffic.

The median age of the 12 prepared observations when the question arrived was 1.864 seconds. Against the original build, the candidate won 15 of the 16 regular pairs and every one of the eight two-question rounds. The first eight requests had no prefetch hits and took a median of 1,336.5 ms versus 1,282 ms on the original build.

During the control run the gateway logged a 12.088-second event loop stall. One request returned unknown after 18.096 seconds. The next three sends fell behind schedule. Bunched requests allowed two ordinary local answers. The table retains every request. For a sensitivity check, we also compared pairs in which both replies were correct and both starts were within 500 ms of schedule. Against the same build with prediction off, all 14 such regular pairs were faster with prefetch, with a median saving of 677.5 ms. Across all phases, 16 of 22 such pairs were faster, with a median saving of 479 ms.

The trials ran sequentially. The baseline experienced slower responses near its end, and the control stall has no demonstrated connection to prediction. Requests share learned state, service caches and a machine, and repeated checks of two targets are correlated. This scripted, unusually regular cadence favors prediction. Small changes in when a person asks can eliminate the benefit. No human satisfaction scores were collected.

The timed candidate used bundle `8ac31b4f0770` (SHA-256 prefix). Subsequent changes preserve the pending timer across retries, invalidate it when a genuine early request fails, align the UI with disabled prediction and configured-agent policy, and use non-mutating sorting. The benchmark schedule did not exercise early requests or retries. Run `smoke` to exercise one prediction on the final build and verify the stop command. The smoke trial is separate from the 78 timed observations.

## Final build verification

Two [five-question smoke trials](smoke.json) ran on commit `a813d9e1` using the PR target. All ten answers were correct. Each trial made one prediction after four requests.

- The first trial failed its local-hit assertion. A background attempt started but published no result in time. The fifth question fell back to a live answer in 3,688 ms. The gateway logged a 1,513 ms event loop stall around that trial. The cause of the miss is uncertain.
- On repeat, the fifth answer arrived in 539 ms using a verified observation made 4,185 ms before the question. The explicit stop command succeeded. The client checked GitHub again before asserting the publication count in each trial. The first assertion failure prevented the final success marker from being logged.

Both trials removed the temporary check. These two observations show that even predictable demand can miss its preparation deadline. They are excluded from the timing table.

## Controlled changes and service failures

The [gateway replay tests](../../src/gateway/server-methods/decision-prefetch.test.ts) use the real approval, acquisition, SQLite, timer-claim and trust code with a simulated clock and a controlled npm response. Each scenario sends 12 questions through the ordinary and predictive paths. Intervals are one minute unless noted. Except for the cold case, the test first earns trust through 25 ordinary checks. The control makes 24 service reads and gives 12 correct answers except during the outage, when it makes 23 reads, gives 11 correct answers and returns unknown once.

| Controlled workload                                       | Correct with prediction | Local answers | Total service reads |
| --------------------------------------------------------- | ----------------------: | ------------: | ------------------: |
| Regular, stable                                           |                   12/12 |             7 |                  26 |
| Cold, stable                                              |                   12/12 |             0 |                  40 |
| Alternating gaps of 60 and 76 seconds                     |                   12/12 |             0 |                  24 |
| One change after preparation                              |                   11/12 |             7 |                  26 |
| Change after every preparation                            |                    8/12 |             4 |                  32 |
| Outage at the fifth question after successful preparation |                   12/12 |             7 |                  26 |

The single-change test produced one stale answer before the next preparation corrected it. In the repeated-change test, the first four local answers after the pattern formed were stale. The next live audit disagreed and revoked trust. The outage test shows the narrower capability benefit. An answer can survive a brief outage if the already prepared observation remains trusted and fresh.

In a separate hourly replay starting with no earned trust, four requests established timing and the following 24 foreground comparisons earned support. The **29th** question was the first local hit. No trust counters were seeded. The feature is a poor fit for infrequent, unpredictable, or consequential checks.

## Reproduction

The recorded trials predate default-on prefetch. On current builds the candidate and smoke trials verify that approval alone enabled prefetch. The control explicitly stops it on both temporary checks. Run the baseline against the original gateway.

`node benchmarks/decision-prefetch/analyze.mjs` reads the sanitized [trace](results.json) offline. Each record includes target index `i`, round `n`, observed latency in milliseconds, start delay from the target time (`slip`), and observation age at question time (`age`). Negative age means the gateway read the service after the question was sent. Each trial also includes the reference status and cleanup results. The candidate includes per-check attempt, publication, hit and failure totals.

For live reproduction, use a dedicated gateway and authorized test account. The [integration script](live.mjs) expects the two named bindings with learned ten-second mirrors, an empty saved list, the standard WSL gateway configuration and GitHub token, and the CLI's paired device. It creates chat history, makes real service requests and can affect learning and quota. Run the bundled script beside a runtime with the `ws` package. Run `baseline` on the existing version, then `candidate` and `control` on the new build. Allow time for previous publications to expire. The script uses the gateway client from the project.

`node node_modules/esbuild/bin/esbuild benchmarks/decision-prefetch/live.mjs --bundle --platform=node --format=cjs --external:ws --define:import.meta.url=__filename --outfile=live.cjs`

`node live.cjs candidate`

See the [operator guide](../../docs/memory/decision-prefetch.md) for consent, stopping work, limits and data retention.
