# Evidence acquisition evaluation plan

Written before scoring. These are offline engineering checks on this checkout. Report negative results and keep acquisition opt-in.

## Main endpoint

Use the eight prior counterfactual workloads and their independent predicates. Give each strategy the same reports and the same limit of **two distinct sources**. A source can yield a bundle of fields. One revalidation per accepted report is allowed for all strategies, and its cost is reported separately. No strategy sees hidden answers or supplies owner-only signals. Enumerate all 188 complete assignments. Within each workflow give equal weight to a clean regime and a fault regime in which exactly one source is unavailable, chosen uniformly. Do not tell the strategy which one. Repeat with a three-source budget and report clean and fault results separately.

1. The existing explicit check alone cannot fetch an observation. For a stronger comparison give the current rehearsed `check` an ideal lookup of its next signal. Return the whole report. Stop when it decides, would consult the owner, hits an inaccessible signal or exhausts its budget.
2. Give a fixed strategy every possible source permutation and retain the order with the highest mean coverage under the main distribution, breaking ties by fewer reads. Skip sources that cannot matter and continue after failures. This deliberately favors the comparator. Reuse the winning order for sensitivity tests.
3. Run the actual new acquisition API against the same deterministic fixtures. Compare with an unlimited full-recompute upper bound. Gate decisions against every possible completion of the observations actually returned. No premature definite result is acceptable.

The primary measure is correct resolution without human input. Report mean distinct probes, validation reads, outcomes that would need further work, gains and losses including losses against the existing check, and per-workflow results. Count a direct owner question separately from an unresolved case. An unavailable record can require repairing a source, so do not count every unresolved result as a user interruption. Target at least **eight percentage points** more correct autonomous resolution compared with the existing assisted check, with zero unsupported decisions. Require the same gain over the optimized fixed order to claim a material planning advantage. No significance inference from enumerated worlds.

## Additional evidence

- Revisit the 18 frozen conversations from the last experiment. Then replay every customer turn of the separate 60-episode telecom corrected confirmation archive. Compare the existing speech extractor, a direct reader of the latest explicitly published diagnostic fields and the new acquisition method. Use mobile data, roaming, signal strength and MMS status. Use no hidden diagnostics or grader outcomes. A missing record means unverified. A direct latest-record reader should tie on one-source retrieval. Report any gap. No new user speech or diagnostic result will be invented.
- Exercise real local files, the task database and the ledger, including source updates, missing and incomplete reports, TTL, wrong identity, mixed periods, revocation, cancellation, invalid inputs and budget limits. Test the local agent tool path. Measure warmed local elapsed times separately.
- Archive replay measures what can be supported from already shared evidence. It cannot establish real user satisfaction or how people would respond to new questions. Rule and source setup, tool choice by a live model and ongoing data publication are outside the timing study.

## Exploratory extension

After the eight workflows tied the optimized fixed comparator, reuse the previous study's 128 seeded five-signal rules to look for cases where adapting the order matters. Keep all four machine signals in separate sources on even indices and bundle the first two on odd indices. Use identical grading, outages and budgets to the main endpoint. Report any losses. This extension does not change the original target.
