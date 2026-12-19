# Bitterbot UI audit and product plan

**18 December 2026 · Desktop 1.17.0 · [main at fcfc47f2](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/fcfc47f2a2712357cd051c18514c53af15075967)**

[Findings and reproduction steps](findings.md) · [All screens](screens.md) · [User evidence and competitors](research.md) · [Delivery plan and tests](plan.md)

> This audit describes the baseline before implementation. See [the rollout record](rollout.md) for changes based on 1.18.0, test coverage and remaining release checks. The companion screenshot gallery is a separate local audit artifact.

## Decision

Keep the chat workspace, its restrained purple accent, and the separation between everyday work and the Control Center. **Make every delegated task easy to verify.** Someone who leaves Bitterbot working should return to the result, see what actually changed, understand what the agent used and paid for, and decide what happens next. Put that information next to the result. Leave detailed operations in Computer and Control Center.

The best first demonstration is a weekly report. A person gives Bitterbot two files and a standing preference, reviews the comparison and its source rows, corrects one assumption, and schedules a private draft. Next week they open a short list of changes, inspect the new version, and choose whether to share it with their Circle. This demonstrates memory, tools, automation and collaboration in one useful job. It can work without enabling peer compute or a wallet.

### What should ship first

| Decision                                                                    | Why now                                                                                                                                                                                                       | Proof of completion                                                                                                                  |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Separate writing, running and sending. Make durable permissions deliberate. | [#442](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/442) reports an unwanted execution. In the test UI one checkbox requested ongoing connector writes and a blank payee requested any recipient. | A write-only task never runs its output. A user can identify the recipient, scope and duration before authorizing anything.          |
| Tie each preview to a saved revision.                                       | The visible header advanced to v2 while the frame still displayed v1. [#458](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/458) describes a separate case with no attempt to update the preview.   | A claim, a successful write and a loaded preview have distinct states. A stale preview is never presented as current.                |
| Protect drafts, correct setup promises and fix accessible operation.        | The separate phone page and automation form both cleared text after a refusal. Setup overstates local processing. Financial inputs and a trust dialog failed checks.                                          | Rejections retain work, onboarding correctly names where prompts go, and all decision controls work with a keyboard.                 |
| Expand Needs you and make schedules understandable.                         | Users value time saved and verifiable results. Existing queues, history and review cards already do much of the work.                                                                                         | From any screen a user can open the right outstanding item, verify its output or repair it, then return to their draft.              |
| Show the effect of learning.                                                | Bitterbot already exposes memory sources, practices, dreams, curiosity and skill evaluation. Their relationship is hard to see in an ordinary reply.                                                          | A user can trace a useful preference, correct it, and demonstrate the change in a future answer without crossing project boundaries. |

Treat the first three rows as release work for the affected flows. Keep broader rollout of new autonomy behind their tests. Pilot the weekly report with existing users before spending a quarter on more navigation, visual effects or an autonomous agent fleet.

## What changed since the last review

The December 16 PLAN-65 review was against a substantially earlier integration point. This pass uses the December 17 merged code, including the revised P2P and Compute split. The currently open Windows checkout is from October and has unrelated edits. It was left intact. File references throughout this packet refer to the December commit.

- **Retain** the quiet composer, resizable Computer pane, overlay at smaller widths, theme preference, clear data table alternative, and per-conversation navigation. Switching away from a running chat, preserving a second draft after a refusal and recovering ambiguous delivery all have browser coverage now.
- **Build on** scoped search, pinned and archived conversations, project instructions and files, document previews, reply details, memory correction previews, attention items, job history, and human-led Circles. The earlier backlog would duplicate shipped work here.
- **Close the remaining gaps** between result and proof, between a requested action and standing authority, and between the responsive app and its separate entry pages. A layout pass alone missed all three.
- **Distinguish evidence.** Chrome tests used synthetic sessions and a simulated gateway. Source inspection covers nested and conditional controls. Public reports are leads. The [research review](research.md) separates survey results, user comments, product documentation and our own hypotheses.

## How to use this packet

1. Product and design can start with [the ranked evidence](research.md) and the end-to-end scenarios in [the plan](plan.md).
2. Engineering can take the first batch directly from [the defect register](findings.md). Each finding has a reproduction path and a test that should change the outcome.
3. QA can use the [screen guide](screens.md) with the companion offline gallery. Each destination has a code path, current capabilities, a design decision and a check. The gallery includes synthetic screenshots, machine-readable results and extra probes.
4. Validate the claims again against a release candidate. No live credentials, real funds, external messages, model calls, peer jobs, native installation or production customer data were used. No application code was changed.

**Success measure.** Count completed tasks whose requested output a user can locate and verify without asking the agent to repeat itself. Track unintended actions and scope mistakes separately, with zero tolerance in release tests. A faster task can still be a failed task if it sent the wrong thing.
