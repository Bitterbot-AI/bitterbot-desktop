# Phase 1 · Inspect a file change

## Try the workflow

1. In Files, open a small UTF-8 report such as `summary.csv`. Leave the tab open without unsaved edits.
2. In a personal chat, attach the reference material or paste it. Check **Draft only** and **Review file changes**. Ask for a complete replacement in one code block. Opening a file does not share it with the model.
3. Expand **File proposal** after the reply. Check the task, gateway restrictions and any reported costs. Choose the target and select **Stage in Files**. This only populates the editor. Replies with more than one block cannot be staged. Project proposals have no handoff to personal files.
4. Compare the lines, edit the proposal and select **Save**. To retain one recovery copy, an administrator can opt in before saving. An outside edit causes a conflict. Use **Check latest** and compare before explicitly choosing the new base. Keep any desired changes in the editor.
5. Open **Previous version**. Compare, then restore as a new save or delete that copy. Recheck the revision and bytes. Commands, external actions and payments have no rollback here.

## Contracts and boundaries

- Proposal mode uses the server's restricted text turn. Tools, client tools, hooks, delegation and external delivery stay disabled through retries. Its only application path is an independent user edit. It cannot approve an arbitrary pending tool call. Existing permissions continue to govern standard runs. The summary distinguishes gateway defaults from later per-command host decisions.
- Stopping a run requests cancellation. A stopped event ends the stream. A separate administrative action explicitly targets the entire conversation, clears queued work and traverses the registered child sessions. Acknowledging a stop does not retract completed actions or guarantee that an external system stopped.
- The active task uses the run identifier to match tool results, existing review decisions, usage and versioned artifact receipts. No tool events or no cost data are explicit states. A typed run receipt can retain counts, policy, outcome, time and feedback for the owner. Existing session transcripts, the review service and the usage ledger remain authoritative for their respective data. A run receipt by itself does not prove success.
- Only admin requests in a session already bound to an ID create durable metadata. The current session and project binding must still match. There is no transcript, path, tool argument or result body in that index. The store retains up to 512 records, expiring after seven days on access. Deleting a receipt does not delete the transcript. Unconfirmed runs after a restart need inspection. An unavailable store leaves the live workflow usable.
- Checked file saves serialize by path within one gateway, compare content digests again before replacement, and return a receipt after a write. Old clients retain their legacy methods. The new desktop uses a distinct checked Workspace method and a validated optional base revision on agent files. A process outside the gateway can still race the final filesystem replacement. This is optimistic concurrency, without an operating-system-wide lock.
- Admin-only recovery retains up to 128 previous files on this gateway, one per path for seven days. Expired rows are purged on access. Recovery is limited to text, CSV, TSV and Markdown up to 128 KiB. Common sensitive files and obvious credentials are excluded. This filter cannot recognize every secret. Do not enable it for confidential text. A regular save without recovery clears the previous copy. Protected agent files are outside restore coverage.
- Comparisons show the first hundred differing line positions, including raw CSV lines. HTML comparison reads the two immutable version URLs. It does not execute the HTML. No historical version is inferred from a title, model statement or failed operation.

## Regression checks

The browser test in `desktop/scripts/ui-screenshots/check-protected-flows.mjs` uses an isolated, synthetic gateway. The file service tests use temporary directories and real SQLite. The renderer and gateway suites also cover a failed save, a newer draft, stale and concurrent revisions, project exclusion, missing gateway support, identity changes, stop cascades, explicit deletion and expiry. Test the production build with `node desktop/scripts/ui-screenshots/capture.mjs --no-build --check`.

### Results on Windows

Both type checks, type-aware lint on the changed sources, renderer build, 80 backend tests across nine files and 47 renderer tests across nine files passed. Chrome passed the ten width and theme workflow combinations, the CSV review and restore scenario, and the protected Phase 0 workflows. Vite still warns about large chunks and the runner config loader. The first Windows sandbox test refused hard links. The same test passed outside it. A create-exclusive fallback then passed inside the sandbox as well.
