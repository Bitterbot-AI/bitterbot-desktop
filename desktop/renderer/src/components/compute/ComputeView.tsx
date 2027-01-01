import { Info, RefreshCw, Settings2, Monitor, Share2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  SoapboxJob,
  SoapboxMode,
  SoapboxStatus,
} from "../../../../../src/infra/soapbox-client";
import { computeIntent } from "../../lib/compute-intent";
import { useGatewayStore } from "../../stores/gateway-store";
import { Button } from "../ui/button";
import { ArtifactPanel } from "./ArtifactPanel";
import { ComputeSetup } from "./ComputeSetup";
import { ComputeWalletPanel } from "./ComputeWalletPanel";
import { JobDetails } from "./JobDetails";
import { JobStatus } from "./JobStatus";
import { MeshPanel } from "./MeshPanel";
import { ReadingListButton } from "./ReadingList";
import { SoapboxLogo } from "./SoapboxLogo";
import { UseDonated } from "./UseDonated";
import { WorkerPanel } from "./WorkerPanel";

const field =
  "mt-1 block w-full min-w-0 rounded-lg border border-control bg-background px-3 py-2 text-sm";
function microUsdc(value: string): number | undefined {
  if (!/^\d{1,3}(?:\.\d{1,6})?$/.test(value)) return undefined;
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 1_000_000 + Number(fraction.padEnd(6, "0"));
}

export function ComputeView() {
  const request = useGatewayStore((s) => s.request);
  const connected = useGatewayStore((s) => s.status === "connected");
  const [snapshot, setSnapshot] = useState<SoapboxStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [jobError, setJobError] = useState("");
  const [pollError, setPollError] = useState("");
  const [setup, setSetup] = useState<"share" | "advanced" | "donate" | "sell" | "use" | undefined>(
    computeIntent,
  );
  useEffect(() => {
    if (computeIntent())
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
  }, []);
  const setupOpen = !!setup;
  const [batchKey, setBatchKey] = useState(0);
  const trigger = useRef<HTMLElement | null>(null);
  const [approved, setApproved] = useState("");
  const [mode, setMode] = useState<SoapboxMode["kind"]>("private");
  const [scope, setScope] = useState("");
  const [workload, setWorkload] = useState<"sha256" | "embeddings">("sha256");
  const [model, setModel] = useState("");
  const [texts, setTexts] = useState("");
  const [budget, setBudget] = useState<string>();

  const [operator, setOperator] = useState("");
  const usdc = snapshot?.settlement === "usdc_escrow";
  const costLimit = budget ?? (usdc ? "0.01" : "");
  const budgetMicros = microUsdc(costLimit);
  const operatorOnly =
    snapshot?.local_operator ||
    (snapshot?.principal?.roles.includes("worker") &&
      !snapshot.principal.roles.includes("submitter"));
  const operators =
    snapshot?.nodes?.filter(
      (node) =>
        node.online &&
        !node.operator_paused &&
        !node.offer.paused &&
        node.offer.isolation === "docker_v1" &&
        node.offer.modes.includes("paid"),
    ) ?? [];
  const selectedOperator = operator
    ? operators.some((n) => n.id === operator)
      ? operator
      : ""
    : operators[0]?.id || "";
  const [selected, setSelected] = useState<SoapboxJob | null>(null);
  // Keep the key after uncertain network errors; editing the request creates a new intent.
  const [intent, setIntent] = useState(() => crypto.randomUUID());

  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++revision.current;
    try {
      const next = await request<SoapboxStatus>("soapbox.status");
      if (current !== revision.current) return;
      setSnapshot(next);
      setPollError("");
    } catch (e) {
      if (current === revision.current) setPollError(e instanceof Error ? e.message : String(e));
    }
  }, [request]);

  useEffect(() => {
    if (!connected) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      await refresh();
      if (!disposed) timer = setTimeout(() => void poll(), 5000);
    };
    void poll();
    return () => {
      disposed = true;
      revision.current++;
      clearTimeout(timer);
    };
  }, [connected, refresh]);

  useEffect(() => {
    if (
      !connected ||
      !selected ||
      busy ||
      ![
        "queued",
        "running",
        "awaiting_payment",
        "settlement_pending",
        "refund_pending",
        "payment_review",
      ].includes(selected.status)
    )
      return;
    let disposed = false;
    const timer = setTimeout(() => {
      void request<SoapboxJob>("soapbox.job", { id: selected.id }).then(
        (job) => {
          if (!disposed) {
            setSelected(job);
            setJobError("");
          }
        },
        (e) => {
          if (!disposed) {
            setJobError(e instanceof Error ? e.message : String(e));
            setSelected((current) => current && { ...current });
          }
        },
      );
    }, 2000);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [connected, request, selected, busy]);

  const run = async (action: () => Promise<void>) => {
    if (busy || !connected) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const scopes = mode === "private" ? snapshot?.principal?.pools : snapshot?.principal?.projects;
  const selectedScope = scope ? (scopes?.includes(scope) ? scope : "") : scopes?.[0] || "";
  const runtimes =
    snapshot?.nodes
      ?.filter(
        (node) =>
          node.online &&
          !node.operator_paused &&
          !node.offer.paused &&
          node.offer.gpu_observed &&
          node.offer.memory_mib >= 1024 &&
          (mode !== "paid" || !usdc || node.id === selectedOperator) &&
          node.offer.modes.includes(mode) &&
          (mode === "paid" ||
            (mode === "private" ? node.offer.pools : node.offer.projects)?.includes(selectedScope)),
      )
      .flatMap((node) => (node.offer.runtime ? [node.offer.runtime] : [])) ?? [];
  const models = [
    ...new Map(
      runtimes.map((runtime) => [`${runtime.model}@${runtime.model_digest}`, runtime]),
    ).values(),
  ];
  const chosenModel = model
    ? models.find((runtime) => `${runtime.model}@${runtime.model_digest}` === model)
    : models[0];
  const inputs = texts.split("\n").filter((text) => text.trim().length > 0);
  const destinationModel = workload === "embeddings" ? chosenModel?.model_digest : undefined;
  const destinationName = workload === "embeddings" ? chosenModel?.model : undefined;
  const recipient = mode === "paid" ? (usdc ? selectedOperator : "credits") : selectedScope;
  useEffect(() => {
    setIntent(crypto.randomUUID());
    setApproved("");
  }, [
    mode,
    recipient,
    workload,
    destinationName,
    destinationModel,
    texts,
    costLimit,
    usdc,
    connected,
    snapshot?.principal?.id,
  ]);
  const pauseWorker = (id: string, paused: boolean) =>
    void run(async () => {
      await request("soapbox.worker.pause", { id, paused });
      await refresh();
    });
  const submit = async () => {
    const policy: SoapboxMode =
      mode === "paid"
        ? usdc
          ? {
              kind: "paid_usdc",
              max_cost_microusdc: budgetMicros ?? 0,
              operator: selectedOperator,
            }
          : { kind: "paid", max_cost_credits: Number(costLimit) }
        : mode === "private"
          ? { kind: "private", pool_id: selectedScope }
          : { kind: "collective", project_id: selectedScope };
    const job = await request<SoapboxJob>("soapbox.submit", {
      inputConsent: true,
      idempotency_key: intent,
      mode: policy,
      workload:
        workload === "sha256"
          ? { kind: "sha256", texts: inputs }
          : {
              kind: "embeddings",
              model: chosenModel?.model,
              model_digest: chosenModel?.model_digest,
              texts: inputs,
            },
      resources: {
        cpu_threads: 1,
        memory_mib: workload === "embeddings" ? 1024 : 256,
        require_gpu: workload === "embeddings",
      },
    });
    setSelected(job);
    setIntent(crypto.randomUUID());
    await refresh();
  };

  function validateInputs() {
    if (!inputs.length) return "Add at least one input.";
    if (inputs.length > 128) return "Use no more than 128 inputs.";
    if (mode !== "paid" && !selectedScope) return "Choose a pool or project you belong to.";
    if (mode === "paid" && usdc) {
      if (!selectedOperator) return "Choose an available isolated operator.";
      if (!budgetMicros || budgetMicros > 100_000)
        return "Set a maximum between 0.000001 and 0.10 test USDC.";
    }
    if (
      mode === "paid" &&
      !usdc &&
      (!Number.isInteger(Number(costLimit)) ||
        Number(costLimit) < inputs.length ||
        Number(costLimit) > 1000000)
    )
      return "Set a whole-credit limit that covers all inputs.";
    if (workload === "embeddings" && !chosenModel) return "Choose a ready model to run embeddings.";
    return "";
  }
  const submissionBlocked = snapshot?.work_disabled ? "New work is disabled." : validateInputs();
  const locked = busy || !connected || !!pollError;
  const subtitle = snapshot?.enabled
    ? snapshot.local_operator
      ? "Local operator"
      : operatorOnly
        ? "GPU operator"
        : "Buyer"
    : "Use this device or work with an approved peer.";
  return (
    <div className="@container mx-auto h-full w-full max-w-6xl space-y-4 overflow-y-auto p-4 md:p-6 [overflow-wrap:anywhere]">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">
            Compute{" "}
            <span className="hidden @sm:inline-flex">
              <SoapboxLogo compact />
            </span>
          </h1>
          <p className="mt-1.5 text-sm text-ink-secondary">
            {subtitle}
            {snapshot?.enabled && snapshot.principal?.id ? " · " + snapshot.principal.id : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            aria-label="Refresh"
            title="Refresh status"
            size="icon"
            disabled={busy || !connected || setupOpen}
            onClick={() => {
              setRefreshKey((k) => k + 1);
              void run(refresh);
            }}
          >
            <RefreshCw aria-hidden="true" />
          </Button>
          <Button
            variant="outline"
            disabled={busy || !connected || setupOpen}
            aria-expanded={setupOpen}
            onClick={(e) => {
              trigger.current = e.currentTarget;
              setSetup("advanced");
            }}
          >
            <Settings2 aria-hidden="true" />
            Advanced
          </Button>
        </div>
      </header>
      {snapshot?.work_disabled && (
        <p role="status" className="text-sm text-ink-secondary">
          The gateway has disabled new compute jobs. Local reading lists and previous receipts
          remain available.
        </p>
      )}
      {!connected && (
        <p role="status" className="text-sm text-ink-secondary">
          Reconnect for shared work. Reading lists still work on this device.
        </p>
      )}
      {pollError && (
        <p role="alert" className="rounded-lg bg-danger/10 p-3 text-sm text-danger">
          {snapshot ? "Showing last known status. " : ""}
          {pollError}
        </p>
      )}
      {error && !selected && (
        <p role="alert" className="rounded-lg bg-danger/10 p-3 text-sm text-danger">
          {error}
        </p>
      )}
      {setup === "use" && <UseDonated onClose={() => setSetup(undefined)} />}
      {setupOpen && setup !== "use" && (
        <ComputeSetup
          sharing={setup !== "advanced"}
          intent={setup === "sell" || setup === "donate" ? setup : undefined}
          onClose={() => {
            setSetup(undefined);
            requestAnimationFrame(() => trigger.current?.focus());
            setRefreshKey((k) => k + 1);
            if (connected) void refresh();
          }}
        />
      )}
      <div hidden={setupOpen}>
        <MeshPanel onSell={() => setSetup("sell")} refreshKey={refreshKey} batchKey={batchKey}>
          <section
            className="grid min-w-0 gap-3 @2xl:grid-cols-2"
            aria-label="Get started with Compute"
          >
            <div className="space-y-3 rounded-xl border border-line bg-card p-5 @2xl:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="max-w-md space-y-1">
                  <h2 className="text-lg font-semibold">Find what to read first</h2>
                  <p className="text-sm text-ink-secondary">
                    Group up to 24 abstracts and pick two to read. Free and offline on this device.
                  </p>
                </div>
                <ReadingListButton />
              </div>
            </div>
            <div className="space-y-2 rounded-xl border border-line p-4">
              <Button variant="outline" onClick={() => setBatchKey((key) => key + 1)}>
                <Monitor aria-hidden="true" />
                Use another computer
              </Button>
              <p className="text-sm text-ink-secondary">
                Use the free community pool or ask a trusted peer for private access.
              </p>
              <button
                className="text-sm underline"
                disabled={!connected || busy}
                onClick={() => setSetup("use")}
              >
                Use donated compute
              </button>
            </div>
            <div className="space-y-2 rounded-xl border border-line p-4">
              <Button
                variant="outline"
                disabled={!connected || busy || snapshot?.work_disabled}
                onClick={(e) => {
                  trigger.current = e.currentTarget;
                  setSetup("share");
                }}
              >
                <Share2 aria-hidden="true" />
                Share this computer
              </Button>
              <p className="text-sm text-ink-secondary">
                Donate to the network, share with selected peers or sell compute for test USDC.
              </p>
            </div>
          </section>
          {connected && !snapshot && !pollError && !error && (
            <p role="status" className="py-4 text-sm text-ink-secondary">
              Checking compute availability…
            </p>
          )}
          {snapshot?.enabled === false && (
            <p className="text-sm text-ink-secondary">
              For coordinator profiles and test payments, open Advanced.
            </p>
          )}
          {snapshot?.enabled && (
            <>
              <section
                aria-label={operatorOnly ? "Operator account" : "Buyer account"}
                className="space-y-3"
              >
                {operatorOnly && (
                  <WorkerPanel snapshot={snapshot} busy={locked} pause={pauseWorker} />
                )}
                {operatorOnly && !snapshot.local_operator && (
                  <div className="space-y-1 rounded-xl border border-line p-4 text-sm">
                    <h2 className="font-semibold">Operator payouts</h2>
                    <p>
                      Quoted amounts on successful jobs ·{" "}
                      {(
                        (snapshot.jobs ?? [])
                          .filter((j) => j.status === "succeeded" && j.payment)
                          .reduce((sum, j) => sum + (j.payment?.amount_microusdc ?? 0), 0) / 1e6
                      ).toFixed(6)}{" "}
                      test USDC
                    </p>
                    <p className="text-ink-secondary">
                      Base Sepolia ·{" "}
                      <code className="break-all text-xs">{snapshot.payment_account?.address}</code>
                    </p>
                    <p className="text-xs text-ink-secondary">
                      Execution does not confirm a payout. Check the settlement receipt separately.
                    </p>
                  </div>
                )}
                <div className="flex items-start gap-2 rounded-xl bg-muted/50 px-4 py-3 text-sm text-ink-secondary">
                  <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <p>
                    {snapshot.local_operator
                      ? "Choose who can run jobs in Peer access. Your resource limits apply. No wallet is needed."
                      : usdc
                        ? "Paid jobs use Base Sepolia test USDC escrow. Each quote needs separate funding."
                        : "Paid jobs use non-redeemable test credits."}{" "}
                    Job history can retain inputs and results. Artifact expiry applies only to
                    uploaded artifacts.
                  </p>
                </div>
              </section>
              <div
                className={
                  operatorOnly
                    ? "space-y-4"
                    : "grid min-w-0 items-start gap-4 @3xl:grid-cols-[1.1fr_1fr]"
                }
              >
                {!operatorOnly && (
                  <form
                    className="min-w-0 space-y-4 rounded-xl border border-line bg-card p-4 @lg:p-5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!submissionBlocked && !locked && approved === intent) {
                        trigger.current = e.currentTarget.querySelector("input[type=checkbox]");
                        void run(submit);
                      }
                    }}
                  >
                    <h2 className="font-semibold">Submit a workload</h2>
                    <label className="block text-sm">
                      Participation mode
                      <select
                        className={field}
                        value={mode}
                        onChange={(e) => {
                          setMode(e.target.value as SoapboxMode["kind"]);
                          setScope("");
                          setModel("");
                        }}
                      >
                        <option value="private">Private pool</option>
                        <option value="collective">Collective project</option>
                        <option value="paid">Paid · {usdc ? "test USDC" : "test credits"}</option>
                      </select>
                    </label>
                    {mode === "paid" ? (
                      <label className="block text-sm">
                        {usdc ? "Maximum test USDC" : "Maximum test credits"}
                        <input
                          className={field}
                          type="number"
                          min={usdc ? 0 : 1}
                          step={usdc ? "any" : 1}
                          max={usdc ? 0.1 : 1000000}
                          value={costLimit}
                          onChange={(e) => setBudget(e.target.value)}
                        />
                        <span className="text-xs text-muted-foreground">
                          {usdc
                            ? "Use up to 6 decimal places. Review the exact quote before funding."
                            : `Current quote: ${inputs.length} credits, charged only on acceptance.`}
                        </span>
                      </label>
                    ) : (
                      <label className="block text-sm">
                        {mode === "private" ? "Pool" : "Project"}
                        <select
                          className={field}
                          value={selectedScope}
                          onChange={(e) => {
                            setScope(e.target.value);
                            setModel("");
                          }}
                        >
                          {scope && !selectedScope && !!scopes?.length && (
                            <option value="">Choose a current membership</option>
                          )}
                          {!scopes?.length && <option value="">No memberships configured</option>}
                          {scopes?.map((id) => (
                            <option key={id} value={id}>
                              {id}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {mode === "paid" && usdc && (
                      <label className="block text-sm">
                        Operator
                        <select
                          className={field}
                          value={selectedOperator}
                          onChange={(event) => {
                            setOperator(event.target.value);
                            setModel("");
                          }}
                        >
                          {!!operators.length && !selectedOperator && (
                            <option value="">Choose an available operator</option>
                          )}
                          {!operators.length && (
                            <option value="">No isolated operators ready</option>
                          )}
                          {operators.map((node) => (
                            <option key={node.id} value={node.id}>
                              {node.id}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="block text-sm">
                      Workload
                      <select
                        className={field}
                        value={workload}
                        onChange={(e) => setWorkload(e.target.value as "sha256" | "embeddings")}
                      >
                        <option value="sha256">CPU · SHA-256 batch</option>
                        <option value="embeddings">GPU · batch embeddings</option>
                      </select>
                    </label>
                    {workload === "embeddings" && (
                      <>
                        <label className="block text-sm">
                          Ready model
                          <select
                            className={field}
                            value={
                              chosenModel ? `${chosenModel.model}@${chosenModel.model_digest}` : ""
                            }
                            onChange={(e) => setModel(e.target.value)}
                            required
                          >
                            {!!models.length && !chosenModel && (
                              <option value="">Choose an available model</option>
                            )}
                            {!models.length && (
                              <option value="">No GPU models ready for this mode</option>
                            )}
                            {models.map((runtime) => (
                              <option
                                key={`${runtime.model}@${runtime.model_digest}`}
                                value={`${runtime.model}@${runtime.model_digest}`}
                              >
                                {runtime.model} · {runtime.model_digest.slice(0, 12)}
                              </option>
                            ))}
                          </select>
                        </label>

                        <p className="text-xs text-muted-foreground">
                          Embedding results are checked for shape. Model quality and GPU residency
                          are not independently attested.
                        </p>
                      </>
                    )}
                    <div className="space-y-2 text-sm rounded-lg border border-line p-3 [overflow-wrap:anywhere]">
                      <h3 className="font-medium">Where these inputs go</h3>
                      <p>
                        {mode === "paid"
                          ? usdc
                            ? "Escrow on Base Sepolia · " +
                              (selectedOperator || "Choose an operator") +
                              " · maximum " +
                              costLimit +
                              " test USDC. Confirm the quote separately."
                            : "Eligible paid operator · limit " +
                              (costLimit || "unset") +
                              " non-redeemable credits."
                          : (mode === "private" ? "Pool members · " : "Project operators · ") +
                            (selectedScope || "Select a scope") +
                            " · free job."}
                      </p>
                      <p>
                        The coordinator receives readable text on submission
                        {mode === "paid" && usdc ? ", before funding" : ""}. An assigned worker can
                        read it.{" "}
                        {workload === "sha256"
                          ? "The original lines leave this device for hashing."
                          : "Embedding requests include the model identifier and digest."}{" "}
                        No remote deletion time is verified.
                      </p>
                      <p>
                        One CPU thread · {workload === "embeddings" ? "1,024 MiB" : "256 MiB"} ·{" "}
                        {workload === "embeddings" ? "GPU required" : "No GPU requirement"}.
                        Revoking peer access does not recall copies.
                      </p>
                    </div>
                    <label className="block text-sm">
                      Inputs · one per line
                      <textarea
                        className={`${field} min-h-24`}
                        placeholder="Enter one input per line"
                        value={texts}
                        onChange={(e) => setTexts(e.target.value)}
                        required
                      />
                    </label>
                    <div className="flex items-center justify-between gap-2 text-xs text-ink-secondary">
                      <span>{inputs.length} / 128 inputs</span>
                      {!texts && (
                        <button
                          type="button"
                          className="rounded-md px-2 py-1.5 font-medium text-brand hover:bg-hover"
                          onClick={() =>
                            setTexts(
                              "Hello from Bitterbot\nShared infrastructure, chosen by its owners",
                            )
                          }
                        >
                          Use sample inputs
                        </button>
                      )}
                    </div>
                    {submissionBlocked && inputs.length > 0 && (
                      <p className="text-sm text-ink-secondary" role="status">
                        {submissionBlocked}
                      </p>
                    )}
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={approved === intent}
                        disabled={locked || !!submissionBlocked}
                        onChange={(e) => setApproved(e.target.checked ? intent : "")}
                        className="mt-1"
                      />
                      I approve sending these inputs to the coordinator and eligible worker.
                    </label>
                    <Button
                      type="submit"
                      disabled={locked || !!submissionBlocked || approved !== intent}
                    >
                      Submit job
                    </Button>
                  </form>
                )}
                <div className="min-w-0 space-y-4">
                  {!operatorOnly && !usdc && (
                    <dl
                      aria-label="Test credits"
                      className="grid grid-cols-2 divide-x divide-line rounded-xl border border-line py-4"
                    >
                      {[
                        ["Available credits", snapshot.account?.available_credits],
                        ["Reserved credits", snapshot.account?.reserved_credits],
                      ].map(([label, value]) => (
                        <div key={label} className="px-4">
                          <dt className="text-sm text-ink-secondary">{label}</dt>
                          <dd className="mt-1 text-2xl font-semibold tabular-nums">
                            {value ?? "—"}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {mode === "paid" && usdc && !operatorOnly && <ComputeWalletPanel />}
                  {!operatorOnly && (
                    <WorkerPanel snapshot={snapshot} busy={locked} pause={pauseWorker} />
                  )}
                  <section className="min-w-0 rounded-xl border border-line bg-card">
                    <h2 className="px-4 pt-4 font-semibold">Recent jobs</h2>
                    {!snapshot.jobs?.length && (
                      <p className="px-4 pb-4 pt-2 text-sm text-ink-secondary">
                        {operatorOnly
                          ? "Waiting for assigned work."
                          : "Submit a job to track its progress and receipt here."}
                      </p>
                    )}
                    <ul className="mt-2 divide-y divide-line">
                      {snapshot.jobs?.map((job) => (
                        <li
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                          key={job.id}
                        >
                          <button
                            type="button"
                            disabled={locked}
                            className="min-w-0 flex-1 basis-36 rounded-lg text-left text-sm hover:text-brand"
                            aria-haspopup="dialog"
                            onClick={(e) => {
                              trigger.current = e.currentTarget;
                              void run(async () =>
                                setSelected(
                                  await request<SoapboxJob>("soapbox.job", { id: job.id }),
                                ),
                              );
                            }}
                          >
                            <span className="block font-medium">
                              {job.spec.workload.kind === "sha256"
                                ? "SHA-256"
                                : job.spec.workload.kind === "workflow"
                                  ? "CPU workflow"
                                  : "Embeddings"}{" "}
                              ·{" "}
                              {job.spec.mode.kind === "private"
                                ? "Private pool"
                                : job.spec.mode.kind === "collective"
                                  ? "Collective project"
                                  : "Paid"}
                            </span>
                            <span
                              title={job.id}
                              className="block truncate font-mono text-xs text-ink-secondary"
                            >
                              {job.id}
                            </span>
                          </button>
                          <div className="flex flex-wrap items-center gap-2">
                            <JobStatus status={job.status} />
                            {!operatorOnly &&
                              ["queued", "running", "awaiting_payment"].includes(job.status) && (
                                <button
                                  className="rounded-md px-1.5 py-2 text-xs text-danger hover:bg-danger/10"
                                  disabled={locked}
                                  onClick={() =>
                                    void run(async () => {
                                      await request("soapbox.cancel", { id: job.id });
                                      if (selected?.id === job.id) setSelected(null);
                                      await refresh();
                                    })
                                  }
                                >
                                  Cancel
                                </button>
                              )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                  {selected && (
                    <JobDetails
                      job={selected}
                      returnTo={trigger.current}
                      connected={connected}
                      busy={busy}
                      error={error || jobError}
                      canFund={!operatorOnly && !snapshot.work_disabled}
                      close={() => {
                        setSelected(null);
                        setError(null);
                        setJobError("");
                      }}
                      replaceQuote={() =>
                        void run(async () => {
                          setSelected(
                            await request<SoapboxJob>("soapbox.requote", {
                              id: selected.id,
                              inputConsent: true,
                            }),
                          );
                          await refresh();
                        })
                      }
                      fund={() =>
                        void run(async () => {
                          const response = await request<{ job: SoapboxJob }>(
                            "soapbox.payment.fund",
                            { id: selected.id, approval: selected.payment },
                            { timeoutMs: 180000 },
                          );
                          setSelected(response.job);
                          await refresh();
                        })
                      }
                    />
                  )}
                </div>
              </div>
              {!operatorOnly && !snapshot.work_disabled && <ArtifactPanel />}
            </>
          )}
        </MeshPanel>
      </div>
    </div>
  );
}
