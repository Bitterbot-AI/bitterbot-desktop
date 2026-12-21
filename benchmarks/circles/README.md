# Circles comparative beta

Open [index.html](./index.html) in a browser. The observation tool works offline with
the adjacent study.js file. It has no account, chat connection, automatic analytics
or network submission. Export a study before closing the tab. Resume it in a fresh
tab by importing that JSON file. Treat study numbers and results as sensitive.
Keep the link between participant numbers and people outside the export. Restrict
access to the study team and agree on deletion dates before recruiting.

## Protocol

1. Obtain consent for observation, local record keeping and any follow-up. Use
   synthetic questions, group names and answers. Stop if anyone withdraws. Never
   enter a name, invitation, public key, chat text, recording, prompt or token.
2. Assign group and participant numbers once. Counterbalance system order across
   groups. Compare the current member journey, the original member flow and Buzz
   using the same synthetic meeting task. Record the exact versions, dates, device
   class and task order in a separate study log with no identifying data. Keep one
   export per device or accessibility condition. Use a separate file for each
   additional peer. Record missing capabilities as such in the study log.
3. Read the script in **Set up a trial**. Start on opening the invitation. For a
   member, stop on verified owner acceptance or explicit abandonment. For a guest,
   stop on a confirmed answer, a recorded pass or exit. Measure approval delays
   separately. For a revoked invitation, expected behavior is refusal with no
   disclosure. Keep this separate from ordinary completion. Do not compare guest
   participation with a member signup as if they were equivalent.
4. Record whether the person needed coaching and whether they correctly understood
   the audience and limits. Retain missing responses and dissent in the comparison.
   A page view is never a completed task. Treat access, duplicate, tally or
   unsolicited model-call errors as incidents and stop expansion for review.
5. Export and reopen the same data after at least 14 calendar days. Repeat with
   the same participant and group numbers, system, journey and condition. Ask the
   participant to find what changed, open the source and identify the owner.
   Report loss to follow-up explicitly. Compare paired outcomes and times,
   with denominators for each system and journey. The observer enforces pairing
   by UTC day and rejects duplicate observations.

## Device and rollout checks

- Run on physical iOS and Android devices with the software keyboard, IME,
  landscape, 200% zoom, VoiceOver or TalkBack, keyboard navigation, and reduced
  motion. Verify visible focus, readable status changes and reachable actions.
  Check an old reader, offline owner, delayed join, reconnect after a lost
  receipt, revoked access, and a changed audience.
- Run the guest cohort only within the [pilot boundaries](../../docs/network/circles-guest-plan.md).
  This study does not provision public access. The guest pilot specifies 30 first-time
  guests in 10 real groups, at least 90% unassisted participation, a p90 below
  60 seconds for normal preauthorized attempts and at least 95% audience comprehension.
  Record assisted completions, intentional passes and failures separately. No
  real-world figures have been measured by the synthetic checks.

## Reproducible checks

After a desktop production build, run `node benchmarks/circles/check-ui.mjs`
from the repository root for the real React surface with isolated, in-memory RPC
fixtures. Run `node benchmarks/circles/check.mjs` for the study recorder.
Both use Playwright. Set `CIRCLES_TEST_CHANNEL=msedge` to use installed Edge.
These checks cover seven viewport widths, named helper selection, absence of
implicit model calls, independent views, catch-up, consent, export, import,
cohort separation and follow-up timing. No real participants are involved.
