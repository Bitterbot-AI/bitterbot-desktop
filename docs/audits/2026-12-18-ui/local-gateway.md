# Local gateway UI audit

December 20, 2026 · Bitterbot 1.18.0 · merged release `becd0428` · Chrome on Windows with the gateway in WSL

## What ran

The installed dashboard and a locally rebuilt dashboard each reached the 23 destinations below at 1280 × 850 and 390 × 844. Both used the normal loopback credential handoff and the running gateway for data. The second pass loaded the local renderer and mobile template only inside the test browser. The installed backend stayed on the release. During navigation, the harness allowed a fixed list of reads and blocked writes, including the automatic `circles.markRead` request. The live report contains method names, timings and results. It omits user content, tokens, full URLs, screenshots and raw errors.

A separate browser suite used synthetic conversations, disposable keys, rejected writes and simulated provider and delivery responses. The desktop suite also exercised stores and individual components. Actions in the last column were checked in those isolated environments. A successful fixture delivery or payment decision makes no claim about a real recipient or payment processor.

| Screen        | Live checks                                                                                      | Isolated checks                                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Chat          | History, find and return focus, Draft only and file review controls                              | Attachments, long paste, retry and reconciliation, permissions, stop, tool results, feedback, versioned previews, draft recovery and project switching |
| Memory        | Switch between remembered items and conversation/file sources, confirm the empty practices state | Correct, cancel deletion, inspect practice history and scope, review evidence and repeated corrections                                                 |
| Automations   | Load jobs, change a private schedule preset and reveal its timezone without saving               | Inspect history and next runs, preview a private sample, handle a refused schedule and retry                                                           |
| Files         | Load workspace tree and filter files                                                             | Preview, stage a proposed replacement, compare, save and restore, refuse conflicts and stale reads                                                     |
| Circles       | Load membership and messages with read receipts blocked                                          | Preserve drafts across tabs, review recipients, cancel and reconfirm, publish once to the fixture and verify receipt                                   |
| Agents        | Agent list and available file reads                                                              | Switch agents, edit and cancel, verify original content                                                                                                |
| Skills        | Load and filter skills                                                                           | Inspect trust controls, version evidence, recorded outcomes and focus containment                                                                      |
| Connectors    | Connector inventory                                                                              | Expand tools, review consent and handle refusal                                                                                                        |
| Curiosity     | Load questions and status                                                                        | Enter a question without submitting                                                                                                                    |
| Dreams        | Connect the embedded dashboard and open all nine tabs                                            | Empty, populated and failed reads                                                                                                                      |
| Models & Keys | Read provider status                                                                             | Search the picker and dismiss without changing the default                                                                                             |
| Usage         | Switch across all five tabs                                                                      | Verify selected tabs and alternative data states                                                                                                       |
| Channels      | Load configured channels                                                                         | Keyboard expand and collapse, unsupported integrations                                                                                                 |
| Nodes         | Read device inventory                                                                            | Refresh the fixture and verify a paired node                                                                                                           |
| P2P Network   | Read network status                                                                              | Peer identity controls and navigation to compute                                                                                                       |
| Compute       | Open Overview, Peer access and Batches                                                           | Preserve batch input, inspect receipts, operator and peer-access views                                                                                 |
| Wallet        | Load wallet configuration                                                                        | Inspect crypto details, test funding controls and check that real funding stays disabled                                                               |
| Spend Grants  | Read allowances                                                                                  | Require explicit payee authority and show a rejected grant                                                                                             |
| Active Guards | Read guard status                                                                                | Refresh and verify persisted entries                                                                                                                   |
| Overview      | Run a fresh read-only check and open the support summary                                         | Verify summary fields, focus return and update behavior                                                                                                |
| Settings      | Load configuration, switch to raw JSON and return to the form without saving                     | Sensitive field masking, conflict and restart indicators, narrow-layout controls                                                                       |
| Logs          | Load logs and apply a temporary filter                                                           | Failure feedback, empty state and retry                                                                                                                |
| Management    | Connect the embedded dashboard and open all five tabs                                            | Verify conditional navigation and unavailable states                                                                                                   |

The dedicated mobile chat at `/m` authenticated, enabled restricted drafting and accepted a newline without sending. Bootstrap and setup were exercised separately with temporary credentials, expired links, changed steps, provider refusal and a lost wizard session. The signed invite and wallet funding pages ran with test data.

## Results

| Check                                    | Result                                                                                                                                                                                                     |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Installed UI on the restored gateway     | 46 route visits passed, plus mobile chat and the guest invalid-invitation screen                                                                                                                           |
| Rebuilt UI in temporary browser contexts | The same 46 route visits and both standalone checks passed against the running release                                                                                                                     |
| Layout and error handling                | 276 fixture screens on the baseline and 276 on the rebuilt renderer, with no reported layout issues                                                                                                        |
| Automated accessibility                  | axe-core reported zero violations across the rebuilt 276-screen fixture matrix using the WCAG A and AA rule tags through 2.2. This does not establish full accessibility or replace screen-reader testing. |
| Browser workflows                        | Five recovery scenarios, ten theme and width combinations and the protected workflow suite passed                                                                                                          |
| Desktop tests                            | 648 tests passed in the full run. After the Files changes, nine focused tests passed, including three new file-listing cases. The counts overlap.                                                          |
| Gateway and configuration                | 69 schema, redaction and workspace tests and six mobile-page tests passed                                                                                                                                  |
| Build checks                             | Vite build, desktop TypeScript, targeted type-aware lint, formatting and UI guard checks passed. The build still reports large chunks.                                                                     |

No user screenshots or account records were saved to the repository. The browser replays used Chrome with emulated viewports. They did not cover all browser engines or physical touch hardware.

## Defects and verification

- **Manual connection**. A successful login invalidated its own delayed handoff and closed the authenticated socket. A failed login could remain in the testing state because the store was reconnecting. Hand off the open socket, stop retries after rejection and support correction or cancellation. Verify the first authenticated history read, invalid addresses, one handshake on success, and blocked credential storage.
- **Unresponsive connections**. Bound the wait for WebSocket opening. On mobile, also bound credential fetching and the initial handshake. Recheck capabilities after reconnect. A controlled stall at both steps preserved a typed message and produced no send or draft request.
- **File listings**. One cold live listing took 39.5 seconds. The previous 30-second deadline could report failure first. A compact sidebar could also refetch indefinitely on an empty or failed result. Use a 60-second deadline for this read, share concurrent scans, group file changes into a follow-up scan, and reject old results after a reset or reconnection. The sidebar now shows an empty state or an explicit retry.
- **Settings latency**. The gateway profile attributed 28.7 seconds of sampled work to copying sensitivity hints during a cold start. The schema walker now copies the map once. Running the original and revised walker against the same built-in schema and base hints took 11,440 ms and 174 ms respectively. Deep comparison found identical output across 507 hints, including 42 flagged sensitive. This is a single local comparison of one step. It is not an end-to-end loading time.

## Operational observations

The initial restart lost a process-only setting for the Circle guest server. Restarting the supervisor with `BITTERBOT_CIRCLES_GUEST_PORT=19009` restored the separate listener. Chrome loaded the page and the guest rejected an invalid link before any claim or answer. The value was restored for the running session. A future manual restart must carry that setting too. The audit did not change persistent gateway configuration.

The live browser blocked automatic read acknowledgments and the optional outbound registry fetch on a cold install. It allowed the local update check. The initial harness flagged the blocked registry lookup against the last tab in the sweep. The revised test reports those two expected blocks separately and fails on other unexpected requests.

The original gateway accepted TCP connections but failed HTTP requests from both Windows and WSL. It remained blocked on storage after the supervisor's graceful deadline. The stalled child was stopped forcibly and the installed release restarted. Background storage and database work later coincided with event-loop stalls up to 66 seconds. Earlier passes had missed reads and a narrow-menu timeout. Both widths completed on repeat. A longer file-read deadline cannot resolve an unresponsive process. Track loopback latency and event-loop stalls during background maintenance separately.

## Reproduction

From the repository root, point `BITTERBOT_UI_CHROME_PATH` at a local Chrome executable if Playwright has no bundled browser. Build the renderer first. Only use trusted local assets in candidate mode, which can see the signed-in dashboard.

```powershell
$env:BITTERBOT_AUDIT_PORT = "19001"
$env:BITTERBOT_AUDIT_GUEST_PORT = "19009"
$env:BITTERBOT_SCREEN_WIDTHS = "1280,390"
$env:BITTERBOT_UI_DIST = (Resolve-Path desktop/dist-renderer).Path
node desktop/scripts/ui-screenshots/check-loopback.mjs
node desktop/scripts/ui-screenshots/check-loopback.mjs --candidate
node desktop/scripts/ui-screenshots/capture.mjs --no-build --check --out reports/workflows
node desktop/scripts/ui-screenshots/capture.mjs --no-build --screens --out reports/screens
```

The guest port is optional and separate from the operator gateway. The `--connection` switch runs only the sign-in and recovery cases. The fixture matrix covers populated, empty and failed reads in both themes. The workflow suite also covers 1440, 1024 and 820 pixels. No real messages, payments, grants, account changes, agent jobs or external invitations were submitted by these tests. Physical phones, native installation, assistive technology, external integrations and independent peer settlement still require separate verification.
