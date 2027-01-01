---
summary: "Use donated CPUs and GPUs, choose a private device, or share a worker with the network."
read_when:
  - Choosing whether to use, donate or sell compute
  - Installing Compute or setting up a buyer or GPU operator
title: "Soapbox Compute"
---

# Soapbox Compute

Open **Control Center → Compute** to review jobs and manage workers. This beta
supports CPU hashing, budget optimization, simulations and GPU embeddings
for grouping and matching. Private and collective work uses the Bitterbot
P2P mesh. Paid single jobs use a coordinator and
**Base Sepolia test USDC only (chain 84532)**, with a separate Compute wallet.
Mainnet settlement and paid P2P batches are not available in this beta.

Opening Compute does not start a worker or fund a job. Operator activation,
peer access and each payment require deliberate actions in the UI.

**Just want help with a task?** You can [use donated compute](#use-donated-compute)
while keeping your own computer private. To contribute, choose who can use
your computer and [set idle limits](#device-name-and-idle-contribution).

## Choose how to share

At the end of browser setup, Bitterbot checks the gateway computer and offers
four choices. Opening a form leaves existing settings unchanged.

- **Keep private** skips Compute setup. It preserves existing settings on a rerun.
- **Use donated compute** opens a review of the free community options. Confirm
  **Enable P2P and save** to join. Leave both automatic permissions off to
  review batches yourself. You can receive help without hosting.

- **Donate to the network** adds the gateway computer to the free `community`
  pool. Any discovered mesh peer can request supported isolated jobs without
  an invitation. No wallet is required. Existing local operators can use
  **Compute → Overview → Donate to the network** or **Stop donating**.
  Individual permissions and exclusions still apply.
- **Sell compute** requires an enrollment from a paid coordinator.
  Payouts use Base Sepolia test USDC with no real earnings. Only one profile
  can be active at a time.
- For invitation-only sharing, choose **Share this computer → Selected peers**,
  then use **Peer access** to grant individual permissions.

## Use donated compute

For a batch you review yourself, open **Use another computer → Find donated compute**.
Check the recipients and inputs before approving the batch. Discovery sends
no workload text. Operators can read the data they process, so use public inputs.
Availability depends on the donors' worker limits and idle settings.

For automatic use, enable P2P and Compute. Both permissions below start off.
They allow separate kinds of work in owner chats without asking again for
each step. Neither spends money. Check **Compute → Batches** for remote jobs.

For planning, simulations, task grouping and matching, enable
**Settings → Compute → Use donated compute for complex workflows**.
This separate permission lets the agent send shareable numbers and short
labels to free community donors. Leave it off for private work.
[Workflow examples and limits](../tools/compute.md#automatic-workflow-compute).

To let your agent use donated GPUs during multi-source research, enable
**Settings → Compute → Automatically use donated compute**. It is off by default.
Donors can see the public search excerpts they receive. The agent can group
eligible results without a separate approval and fall back to local keyword
grouping. This does not enable hosting or payments.
[How automatic use works](../tools/compute.md#automatic-use-of-donated-gpus).

## Find the right screen

- **P2P Network** shows this node's connections, peer ID, uptime and skill sharing.
  A connected peer may have no spare capacity or may require separate approval.
  Changing the P2P switch restarts the gateway.
- **Compute → Overview** shows workers and recent jobs. Operators can pause new
  work and check GPU usage. Buyers can enter their own inputs or choose
  **Use sample inputs**. Select a job to review its result, receipt or payment.
- **Compute → Peer access** shows compute peers and their advertised resources.
  Choose a pool or project on the intended peer's row. **Replace access** removes
  previous grants for that peer and grants only the selected scope.
- **Compute → Batches** lets you send work to approved peers and track each
  batch. Jobs and batches have separate histories.

## Make a reading list on this device

Open **Compute → Create a reading list**, or choose **Reading list** in an empty
chat or in file search. Try the sample, paste one abstract per line, or choose
UTF-8 `.txt` and `.md` files. A list can contain up to 24 abstracts and 32 KiB
of text. The browser groups them by shared words and links exact copies. This
works without a peer, a wallet, a model download or a gateway request for the
source text.

Select a suggested title to inspect its source. Edit a topic or unstar a pick
to make room for another. **Save list** downloads a JSON file containing the
source names, full text, topics and choices. Keep that file private and use
**Open saved list** to return to it. Save changes before leaving the view.

## Install Compute

Compute ships in [Bitterbot v1.10.0](https://github.com/Bitterbot-AI/bitterbot-desktop/releases/tag/v1.10.0)
and every later stable release. Each release includes the gateway, Control UI
and signed orchestrator 0.2.4. Linux x64 also includes the checksum-pinned
Soapbox runtime required by the operator wizard. Node is bundled; a separate
source checkout is unnecessary. The older Soapbox rc4/rc5/rc6 overlays are for
their recorded Bitterbot versions and must not be installed over an integrated
release.

The current Linux x64 build pins Soapbox **0.3.0-rc.13**. Its managed
operators advertise `workflow_v1` for community CPU workflows. Older
compatible GPU operators can still serve embedding requests. The earlier
rc.10 release added [revocation recovery](#permission-changes-and-revocation)
and rc.11 introduced named devices and idle limits.

Existing installs upgrade with `bitterbot update` or the in-app update.
At startup managed local and enrolled operators select the checksum-verified
binary bundled with that release. Returning to a previous release selects its
matching binary. Enrollments, custom executables and installed model data are
preserved. No separate Soapbox checkout or updater is needed. The native Tauri
installer is not part of this release.

### Windows with WSL2

In PowerShell, run:

```powershell
irm https://raw.githubusercontent.com/Bitterbot-AI/bitterbot-desktop/main/scripts/install.ps1 | iex
```

The installer uses your default WSL2 distribution; use `-Distro Ubuntu` to select
one. It checks for WSL2 and explains missing prerequisites. It does not install
WSL, GPU drivers or Docker for you. An existing native Windows gateway is
reported separately; the installer does not stop its scheduled task. To pin a
release, download **install.ps1** from that release and pass `-Version 1.10.0`.

### Linux or macOS

```bash
curl -fsSL https://github.com/Bitterbot-AI/bitterbot-desktop/releases/latest/download/install.sh | bash
```

The installer verifies the release signature and archive checksum, installs the
bundled runtime and offers onboarding. Existing users are offered a gateway
switch; the previous app version is retained. `--no-switch` (Windows:
`-NoSwitch`) leaves an existing gateway running. To pin a release, download
**install.sh** from that release and run
`bash install.sh --version 1.10.0 --require-signature`. Normal updates select
stable releases only; a beta build, when one is published, is installed by its
explicit `X.Y.Z-beta.N` version and never replaces latest.

## Choose how to use Compute

| Use                                              | Setup                                                                      | Wallet                                                   |
| ------------------------------------------------ | -------------------------------------------------------------------------- | -------------------------------------------------------- |
| Use free community capacity                      | Enable P2P and Compute, then review a batch or opt into automatic use      | None                                                     |
| Use a private pool or an invitation-only project | Enable P2P and request access from an operator                             | None                                                     |
| Donate to the whole network                      | Activate a managed operator and confirm **Donate to the network**          | None                                                     |
| Host a private or collective GPU pool            | Enable the local GPU operator; grant selected peers access                 | None                                                     |
| Buy a paid test job                              | Create a Compute test wallet and import a buyer enrollment                 | Separate Base Sepolia account                            |
| Earn test USDC as an operator                    | Connect to an existing paid coordinator and import its operator enrollment | Public Base Sepolia payout address; no buyer signing key |

A release download does not provide a public paid coordinator or enrollment.
The coordinator owner supplies the scoped enrollment for paid tests. Never
share wallet secrets or use a mainnet deposit to fund this beta.

### Save and switch buyer/operator profiles

Open **Compute → Advanced**. A configured buyer or operator
shows **Buyer and operator profiles**. Choose **Add buyer or operator profile**
to run the wizard again. The current profile stays active while you prepare;
activation saves both profiles and reconnects the gateway. You can then choose
**Switch to …** to return to a saved profile without importing it again.

Only one profile is active at a time. Pause new work before leaving an operator.
Finish or cancel jobs and wait for payment settlement/refunds before switching.
An offline coordinator or one older than Soapbox rc10 cannot confirm that the
account is idle, so switching is blocked until it is available/upgraded. Buyer
enrollment and the separate Compute wallet are revalidated on every switch.
The legacy developer pilot configuration is not a managed profile.

### Expired payment quotes

After submitting a paid job, its payment card shows **Fund within m:ss** using
the earlier job deadline and escrow expiry. Funding remains a separate action.
When an unexecuted quote expires, choose **Request fresh quote**. The gateway
refreshes the old payment state and requires cancellation/refund resolution
before creating a replacement with the same workload, resource limits, operator
and maximum price. Review the new exact quote before funding. Retrying this
action returns the same replacement; it does not submit duplicate jobs.

### Readiness and operator pause

**Checking readiness** means the worker is checking isolation and warming the
model. A cold GPU probe can take several minutes. **Paused by operator** means
you selected Pause new work; use Resume new work when ready. Failed GPU checks
keep GPU capacity unavailable and display the reason. Actual paid job execution
limits are unchanged by the longer cold-readiness budget.

## Check hosting prerequisites

The wizard checks the gateway's platform, runtime, free disk, NVIDIA GPU,
Docker access, Buildx, GPU runtime and memory isolation. Open **Compute →
Share this computer** to check again. This initial check runs without
downloading a model or advertising capacity. The activation test verifies
real GPU execution.

On Ubuntu 24.04 x64, **Install prerequisites** opens a local terminal when
available. Review the proposed packages and Docker restart before agreeing.
The helper uses Ubuntu packages and, when necessary, NVIDIA's signed
Container Toolkit repository. It may restart Docker and interrupt existing
containers. It never grants Docker group membership. Ask your administrator
for Docker access if needed. Use Windows to install WSL2 and the NVIDIA
driver, and enable integration yourself if using Docker Desktop.

On a headless gateway or from a remote browser, run
`bash ~/.bitterbot/app/current/resources/soapbox/prepare-host.sh` in the
gateway terminal. To review during installation pass `--with-compute` to
`install.sh` or `-WithCompute` to `install.ps1`. Unattended installs skip
package changes. After any required restart, select **Check again**.

## Host a P2P GPU operator

The current operator supports an **Ubuntu 24.04 x64 gateway**, including WSL2,
with an NVIDIA GPU, working Docker/NVIDIA Container Toolkit, cgroup v2 and
enforced swap limits. Allow at least 4 GiB free disk. macOS and Linux ARM can
act as buyers; they cannot run this beta's NVIDIA operator runtime.

1. Open **Compute → Share this computer**.
2. Under **Host a P2P compute pool**, click **Enable this GPU operator**.
   Setup verifies the bundled runtime, checks Docker/NVIDIA, prepares the
   pinned model and verifies isolated GPU execution. The first preparation
   downloads the container/model and can take several minutes.
3. Wait for successful activation. The gateway supervises a local coordinator
   and worker. The initial allowance is one CPU thread and 2 GiB of host memory;
   GPU VRAM is a separate resource. No wallet or enrollment file is needed.
4. Enable Bitterbot P2P and grant the intended buyer's peer ID access in
   **Compute → Peer access**. The default private pool is `private`. The collective
   project is `community`. Circle membership alone does not grant execution.
5. Use **Pause** on a managed worker to stop jobs and block new allocations.

If setup fails, read its prerequisite/progress message, correct the underlying
Docker, GPU or disk issue and retry. Setup does not change Docker permissions
or install drivers. A damaged runtime requires reinstalling the release.

The mesh should report **Discovery active**, and the worker should report
**GPU probe passed** before GPU capacity is advertised. The GPU total in the
mesh panel counts other discovered operators, not this machine's own worker.
See [sidecar troubleshooting](./soapbox-compute-mesh.md#p2p-is-connected-but-compute-discovery-is-unavailable)
if P2P connects but Compute discovery does not.

### Device name and idle contribution

On a managed Linux x64 operator, open **Compute → Overview → This device**.
Pick a name you are comfortable sharing with approved private peers. Check
**Contribute only while idle and plugged in**, choose an inactivity period
and daily minute budget, then save. Idle-only starts off. Saving changes
invalidates previously reviewed device choices and can stop jobs.

The local monitor reads elapsed inactivity and AC power only while enabled.
It uses the active Windows console under WSL2 or a local X11 session with
xprintidle and an AC mains sensor. Missing, stale or unavailable readings
block work. Activity or battery power stops work after sampling, permit checks
and container cleanup. A signal expires after eight seconds. Jobs reserve
five-second blocks against the UTC daily budget. Model checks and warmup
are subject to the idle gate but do not count toward job minutes.

The current coordinator and worker use the existing operator directory,
credentials, model, GPU lock and isolated image. Back up the operator database
before upgrading. Managed databases migrate to schema 3 and require a backup
restore for older coordinators. Docker service installation remains separate.

### Choose where a private batch runs

Select trusted execution peers in **Compute → Batches** and use **Check access**.
This exchanges permissions and available device metadata without batch inputs.
Choose a private pool and an execution destination.

- **Pool** distributes parts across the checked peers as before.
- **Named device** targets one operator installation. Verify the peer ID and
  device ID even if the displayed name looks familiar.
- **Automatic** filters the checked devices by access, availability, queue,
  memory and exact GPU model digest when needed. With three or more successful
  comparable batches per device in the last 30 days, the lowest median time
  per input wins. Otherwise it uses reported memory and CPU capacity.

Review the selected device before sending. The gateway verifies the selection
and the coordinator checks the worker on every lease. The batch stays on that
device, including retries, for up to 20 minutes. A changed policy or missing
device requires another review. No other operator receives those inputs.
Identity and execution are operator-reported. Device names are private to
authorized peers and never appear in public capacity announcements.

## Submit private or collective work

1. Open **P2P Network** on the buyer and copy your peer ID.
2. Have the operator grant your Bitterbot peer ID the matching pool/project.
3. Open **Compute → Batches → Run a distributed batch**.
   Select a peer, click **Check access**, choose Private or Collective, and enter
   `private` or `community` to match the grant.
4. Review who can read each input. Approve the transfer before sending.
   Start with CPU SHA-256 and one input. Then try GPU embeddings using a model
   advertised by every selected operator. Follow batch progress and results
   under **Batch activity**. For a completed GPU batch of up to 24 short inputs,
   use **View result → Group as reading list**. This uses the existing vectors
   without sending a new job. The worker's numerical accuracy is unverified.

Buyers need no local GPU or coordinator for P2P work. Capacity announcements
expire when an operator goes offline. Cancel finishes immediately if no submission
was sent. Otherwise it stays pending until the operator confirms, including after
access is revoked. Pending cancellation retries automatically after reconnection
or a gateway restart; it never submits new work or requests access again.
Only send data that the selected operators are allowed to see.

## Base payment rehearsal

**Mainnet is disabled pending an independent audit.** Automatic routing stays free.
The test wallet and its existing limits remain on Sepolia. The Base candidate
uses a separate account, credential directory and spending ledger. The release
contains no approved mainnet deployment. A coordinator, enrollment file,
environment variable or manual quote approval cannot unlock it.

For offline review, generate a plan with the
[Soapbox rehearsal tools](https://github.com/Bitterbot-AI/soapbox/blob/main/docs/PHASE-5B.md).
Run `node --import tsx scripts/soapbox-check-base-plan.ts plan.json` from the
Bitterbot checkout. The checker validates the predicted address, roles, network,
compiler and limits without loading a wallet. Independently reproduce the
initialization and runtime hashes before considering a release.

The local rehearsal caps jobs at 1 test unit, gross funding per buyer at 10
per UTC day and outstanding funds at 25 across the escrow. Set
`BITTERBOT_SOAPBOX_PAUSE_FUNDING=1` and reload to stop new wallet funding.
Keep the settlement relay running so existing jobs can settle or be refunded.

## Buy a paid Base Sepolia test job

1. Open **Compute → Advanced**, choose **Buyer**, and create
   the Compute test wallet. Use configured CDP authentication or supply your
   own in the wizard. Sharing CDP authentication does not merge wallet accounts.
2. Confirm the displayed wallet is the Compute Base Sepolia address. Share
   only that public address with the coordinator owner to obtain a buyer
   enrollment. Import, review and activate the enrollment.
3. Fund that address with **Base Sepolia test USDC and test ETH for gas**.
4. Review and approve the inputs. Submitting sends readable text to the
   coordinator immediately, even if you never fund the quote. Review the exact
   quote separately before clicking **Fund**.
   Limits are 0.10 test USDC per job and 1 test USDC over a rolling day.
5. Follow execution and payment status, then verify settlement to the
   operator's displayed payout address. After a timeout, refresh payment
   state before retrying; the spending reservation is deliberately retained.

Funding requires an owner/admin UI connection, a reviewed quote and the shared
wallet spending gate. Changed quotes require another review. Chat/backend
requests cannot approve funding. The release pins the allowed escrow contract
and bytecode hash; an enrollment cannot substitute another contract or chain.

The account name is `bitterbot-compute-base-sepolia`. Compute uses its own
identity, ledger and review records under
`~/.bitterbot-soapbox/wallet/base-sepolia/`. Main/Compute address collisions
and unexpected CDP identity changes are rejected. Legacy test identities keep
their existing funds; do not delete identity files to resolve a conflict.
This release never migrates or transfers mainnet funds.

## Earn test USDC through an existing coordinator

In **Share this computer**, select **Sell compute**. If a local profile is
active, choose **Set up selling for test USDC** to add a profile. Import the scoped operator enrollment,
review the payout address, click **Prepare GPU runtime**, then activate after
verification. This enrollment cannot access the buyer wallet or submit jobs.
No buyer signing key is required on the operator.

The one-click local P2P pool does not automatically become a paid operator.
Paid coordinator jobs and private/collective mesh batches are distinct paths.

## Data, recovery and rollback

### Permission changes and revocation

With the authorization-recovery update installed in both the gateway and Soapbox
runtime, narrowing a peer grant cancels its queued or running jobs in the removed
pools/projects. Work in scopes that remain granted is preserved. The runtime
rechecks the current admission at submission, claim, lease renewal and result
commit; an HTTP request authenticated before a change cannot enqueue using a
revoked credential. Grant updates rotate the local runtime credential.

Revocation immediately persists local denial in the gateway. If the coordinator
is unavailable, Compute reports revocation as pending and retries automatically
on its service cycle and after restart. No manual revoke retry is required once
the coordinator is reachable. Re-admission waits for pending cleanup to finish.
The runtime commits credential removal and cancellation together. Until that
commit succeeds, gateway denial alone does not establish that a remote worker
has stopped. Cancellation rejects further results; already executed effects
cannot be undone, and physical GPU shutdown can lag.

These changes do not enable paid mesh work, alter the default-on Compute setting,
or change the dedicated Base Sepolia wallet. Upgrade both components together;
1.10.1-beta.1 introduced both fixes. Beta.2 bundles rc8 and adds cancellation
recovery without re-admission or submission replay.

### Cancellation after lost replies, offline periods or revocation

The operator authenticates the cancelling peer's P2P identity and accepts only
its own batch/shard identifier. The runtime records a durable cancellation fence
before acknowledging it. A delayed submission using that identifier is refused,
even after restart or a later access grant. This narrow cancellation route grants
no submission/read access and returns no inputs or results. If work already
completed, the UI reports that fact; cancellation cannot undo its effects.

Both gateways and the operator runtime must have this update. An older operator
cannot acknowledge the new cancellation request, so it remains pending until
the operator upgrades. Do not restore access simply to clear a cancelled job.

Setup data, local coordinator state and verified runtime/model files live under
the gateway state directory's `compute/setup/`. The buyer's durable mesh journal
stores job inputs/results locally; selected operators also process and store
their assigned inputs. Operator credentials and supplied CDP authentication
are local private files. OS-backed secret storage is not implemented yet.

For an app upgrade, retain the installer's previous version and use
`bitterbot update --rollback` to return to it. Stop or settle outstanding work
before deliberately switching versions. Soapbox rc8 upgrades its coordinator
database to schema 2. Older runtimes refuse that database to protect cancellation
records; a desktop rollback to a release bundling rc7 cannot resume that operator.
Reinstall the matching rc8-or-newer release to resume. Do not delete the database
or restore an older snapshot to clear this check: that loses cancellation fences.
Rollback keeps wallet data; it is not
a reversal of a transaction or completed job. Do not use the old overlay's
**Soapbox-Setup** rollback against an integrated installation. Keep a backup of
the gateway state and separate Compute wallet identity before moving machines.

## Beta scope and validation

The beta exposes signed capacity discovery, explicit admission, encrypted peer
submission and durable private/collective batches. Announced capacity is
self-reported. The requester recomputes hashes, checks simulation counts
and verifies that proposed selections fit their budgets. Those checks cannot
prove accuracy or optimality. GPU results have shape and pinned runtime
checks and require trusted operators. Current workloads pool batch
throughput; they do not combine GPU memory into a single device.

The release notes record the checks actually run on the packaged build.
Multiple local P2P identities are not evidence of a physical two-machine/NAT
test. Paid P2P settlement, durable distributed storage, independent GPU result
verification and fleet-scale discovery remain follow-ups. A paid coordinator
on another machine needs HTTPS or an agreed private tunnel; setup does not
open firewall ports.

See [Compute mesh architecture](./soapbox-compute-mesh.md) for protocol,
resource limits and the rollout roadmap.
