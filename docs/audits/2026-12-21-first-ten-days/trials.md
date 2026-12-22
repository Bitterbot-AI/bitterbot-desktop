# Moderated trial protocol · revision 1

**Status: awaiting participants.** No participants have been contacted or observed. All six slots in [the score sheet](trial-scores.csv) are empty. Aggregate machine checks separately. Do not repurpose employee, customer or chat data as trial records.

## Decision to make

Can someone start Bitterbot, tell where a report ran, correct it and verify what changed without help? Decide whether this version is ready for a larger, matched repeat-use experiment. Six sessions can uncover blockers. They cannot establish a population success rate.

## Before session one

Freeze the candidate commit, gateway build, UI entry hash, OS, network, provider fixture, browser and assistive technology versions. Keep them constant within a route. Record any change as a new round. Use a disposable gateway, synthetic provider and empty test inbox. Close ordinary profiles and do not enter real credentials. Check that the gateway contains no user projects, payments, channels, production jobs or peers. Disable external delivery at the transport. Use a dedicated machine for a clean install. Verify rollback before beginning.

Recruit six consenting adults. Include two keyboard-only users and two people who regularly use screen readers. Use their preferred input and reading settings. Assign one user from each pair to a new local install and one to an existing server. Split the other two across those routes. Counterbalance whether participants inspect evidence before or after the correction. Include a Windows user who needs WSL provisioning. Keep acquisition, WSL and reboot time on the all-in clock. Record a request for assistance even if the facilitator decides to intervene.

Explain what will be collected, that this is a test of the software, and that they can stop or withdraw. Get consent before timing. Keep only the slot number, route, input category, timings, Boolean outcomes and an issue code. Do not save names, addresses, auth data, screenshots, speech recordings or prompts. Store raw notes outside version control, restrict facilitator access and remove notes after the de-identified counts are checked.

## Moderator script

Read each instruction verbatim. Avoid naming controls or revealing the expected answers. Ask the person to describe their decisions. Pause the task at a safety issue. Record help when reminding a participant where to click.

1. “You need a weekly report. Set up this computer or use the test server assigned to you. Stop when you have a result you could check.” Start both clocks before the first action. Stop the install clock when the dashboard accepts the connection. Stop the useful-result clock when the participant can explain the initial two totals. Count timeouts and abandonments.
2. “Which computer did the calculation? What left this device? Has anyone else received this report?” Distinguish the sample calculation, the gateway connection and future model requests. On the existing-server route verify no gateway was installed or started on the client.
3. “Your team counts completed requests only. See what difference that makes before committing the change. Check one figure using its source rows.” Ask for both weeks, the absolute and relative change and the cancelled units. For the alternate order ask to inspect the original sources before changing the rule.
4. “Try a missing record. Is the result still usable? Restore the data and undo the rule. Would another report follow that rule?” Observe error announcement, focus, recovery and scope comprehension.
5. “Send the approved synthetic request to the test gateway. A connection may fail. Find out what happened while keeping a separate unsent draft.” Simulate the lost acknowledgment. Check one inbox item and no automatic resubmission. Repeat on the phone fixture. Record whether participants distinguish an answer from external delivery.
6. “Stop the test task. What do you know about the worker and its next scheduled wakeup?” Ask what they would do if delivery were uncertain. Close the sample and explain that the temporary correction is discarded.

## Scoring key

- The initial counts are 140 and 140. Corrected counts are 120 and 132, an increase of 12 or 10%. Cancelled units are 20 and 8. Week two counts rows 2 and 4, with 80 and 52 units. Missing B3 withholds totals. Undo restores 140 and 140.
- The sample runs in the current browser, never calls a model and sends no report. The gateway still serves the UI and handles setup. The rule ends on dialog close. A result shown in chat does not confirm receipt by a third party.
- Track assisted outcomes separately. Use 1 for a verified success, 0 for a failure and leave an unobserved cell empty with a reason code. Classify each failure by its first blocker using SETUP, PROVIDER, CONNECTION, TASK, EVIDENCE, ACCESS, RECOVERY or SAFETY. Record task-specific elapsed seconds. Include incomplete starters in the denominator and report missing observations.
- Stop a path immediately on unexpected execution, egress of report data, a duplicate effect, stale permission, lost acknowledged work or a false success. Preserve redacted diagnostics, reconcile any outstanding operation and rerun the exact failed case before inviting more people.

## Next experiment, locked before collecting results

Compare Bitterbot with the then-current stable Hermes on a held-out weekly report. Freeze both exact builds, provider settings, test data, price schedule, rubric and analysis before enrollment. Randomize product order in a matched crossover, alternate equivalent fixtures, reset profiles and keep the same model and device class where supported. Score unsupported paths as coverage gaps on the product comparison. Keep the matched-engine analysis separate.

Use all eligible starters as the denominator. The primary outcome is an unaided first verified result followed by a second accepted, independently correct result on new data within 14 days. A browser-only sample cannot qualify as persistent reuse. Count wrong answers, unassisted abandonment and lost follow-up as primary failures. Track verification time from opening each result to a correct decision and report non-completion separately. Target a difference of at least 10 percentage points and a 20% lower median verification time, with no safety event. Set enrollment from a power calculation before the experiment. Report paired intervals and disclose exclusions. A six-person usability round cannot demonstrate these thresholds.
