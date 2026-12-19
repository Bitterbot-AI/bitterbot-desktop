# Phase 2 · Returning to work

## Private weekly job

Choose **Mondays at 9 AM** and a time zone in Automations. Check the next three occurrences, read the cost disclosure and try **Test without sending**. The sample uses a separate restricted model session. The prompt can reach a remote provider, usage can cost money, and the session can appear in history. Testing does not create a schedule.

- Private creation uses a request ID that stays stable across retries while the form is open. A matching replay returns the existing job. A different definition for that ID is refused. Jobs are stored in the existing cron store. A new form on another device gets a new ID. Check existing schedules before entering a duplicate manually.
- A private version fixes the time, label and message. Only pause and resume are editable. To change the instructions, pause the old job and create another one. The run log records the version. **Run current** checks it before starting. A manual rerun can incur another charge. No channel delivery or outbound completion webhook is configured for a private job.
- Missed recurring cron times during downtime are skipped. The existing failure backoff still applies. Old-style jobs retain normal permissions. Their dynamic routing and a mode that only suppresses delivery are labelled separately.
- A gateway without private scheduling cannot perform a private sample. Its standard job controls describe their distinct authority. The new default for standard jobs keeps the result in the session.

## Find and resume

The owner can open **Recent work** in the sidebar. The list filters by project, source, agent, output and status. It uses the current authorized session list for titles. A receipt opens its conversation with the time and state of the selected run. It does not guess a transcript offset from a timestamp. The current view can inspect the latest live run in Computer. Older raw tool details depend on transcript availability.

Needs you orders pending approvals by expiry and puts failures ahead of ready results. Locally unsent content stays on the originating device. Only gateway evidence and saved scheduling state follow an owner across devices. Seen receipts are acknowledged on the gateway. Receipts disappear from the list when session identity or project membership no longer matches. Limited roles cannot use the owner index. Desktop sign-out or a gateway change clears the in-memory list and filters.

## First use and phone

Three optional starters prefill a tool-free draft and leave sending to the user. A first-use hint names the current provider if known and lists included files. Dismissing it is a local browser preference. The phone page keeps its unsent text during a same-page resume and reconnect. It checks a lost acknowledgment before any retry and keeps the restricted mode on refused retries. Reloading or closing the lightweight page can still lose local input. Keep the page for now. No physical phone study was performed.

## Verification

Use the renderer and gateway type checks, the renderer build and the browser workflow command from Phase 0. The synthetic browser scenario verifies the same-page resume, job preview, repeated refused saves with an unchanged request ID, filters and the preceding phase workflows. The tests in `src/cron/private-plan.test.ts` exercise a temporary disk store, simulated runner failure, restart and daylight-saving transition. The run-history tests use distinct client states and simulated server responses. No real model, message, payment or live device pairing is used.

The Windows runs passed both type checks, changed-source type-aware lint, the production build, 58 backend tests across 11 files, 42 renderer tests across 11 files, all ten browser workflow combinations and the protected-flow scenarios. These use separate synthetic device states. Physical phone lifecycle behavior, provider billing and performance remain release checks.
