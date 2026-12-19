import { ChevronDown, Plus } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { ComputeMeshSnapshot } from "../../../../../src/compute/mesh-types";
import { useGatewayStore } from "../../stores/gateway-store";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../ui/tabs";
import { JobStatus } from "./JobStatus";
import { PeerAccess } from "./PeerAccess";

type Snapshot = ComputeMeshSnapshot;
function peerCount(shards: Snapshot["batches"][number]["shards"]) {
  const count = new Set(shards.map((s) => s.peerId)).size;
  return count === 1 ? "1 peer" : count + " peers";
}
const field =
  "mt-1 block w-full min-w-0 rounded-lg border border-control bg-background px-3 py-2 text-sm";
const button =
  "rounded-lg border border-control px-3 py-2 text-sm font-medium hover:bg-hover disabled:opacity-40";
const stampFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
const validTime = (at: unknown): at is number =>
  typeof at === "number" && Number.isFinite(at) && at > 0;
export function formatStamp(at: number): string {
  return stampFormat.format(new Date(at));
}
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes}m ${total % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
function Stamp({ at }: { at: number }) {
  return <time dateTime={new Date(at).toISOString()}>{formatStamp(at)}</time>;
}
export function MeshPanel({
  children,
  refreshKey = 0,
}: {
  children: ReactNode;
  refreshKey?: number;
}) {
  const [tab, setTab] = useState("overview");
  const request = useGatewayStore((s) => s.request);
  const connected = useGatewayStore((s) => s.status) === "connected";
  const [data, setData] = useState<Snapshot>();
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [mode, setMode] = useState<"private" | "collective">("private");
  const [scope, setScope] = useState("");
  const [kind, setKind] = useState<"sha256" | "embeddings">("sha256");
  const [model, setModel] = useState("");
  const [inputs, setInputs] = useState("");
  const [result, setResult] = useState<{ id: string; text: string }>();
  const intent = useRef<{ body: string; id: string }>();
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++revision.current;
    const next = await request<Snapshot>("soapbox.mesh.status");
    if (current !== revision.current) return;
    setData({
      ...next,
      peers: next.peers ?? [],
      batches: next.batches ?? [],
      activity: next.activity ?? [],
      pools: next.pools ?? [],
      projects: next.projects ?? [],
      permissions: next.permissions ?? [],
    });
  }, [request]);
  useEffect(() => {
    if (!connected) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        await refresh();
        if (live) setPollError("");
      } catch {
        if (live) setPollError("Compute mesh needs an updated, connected gateway.");
      } finally {
        if (live) timer = setTimeout(() => void poll(), 5000);
      }
    };
    void poll();
    return () => {
      live = false;
      revision.current++;
      clearTimeout(timer);
    };
  }, [connected, refresh, refreshKey]);
  const run = async (action: () => Promise<unknown>, submission = false) => {
    if (!connected || busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
      try {
        await refresh();
        setPollError("");
      } catch {
        setPollError("Action completed. Waiting for an updated status.");
      }
    } catch {
      setError(
        submission
          ? "Batch submission failed. Check peer access and connectivity. Retrying unchanged inputs uses the same identifier."
          : "Action failed. Check peer access and the gateway connection.",
      );
    } finally {
      setBusy(false);
    }
  };
  const peers = (data?.peers ?? []).filter(
    (peer) => peer.expiresAt == null || peer.expiresAt > Date.now(),
  );
  const expired = (data?.peers.length ?? 0) - peers.length;
  const selectedPeers = peers.filter((p) => selected.includes(p.peerId));
  const models = (selectedPeers[0]?.models ?? []).filter((m) =>
    selectedPeers.every((p) =>
      p.models.some((other) => other.digest === m.digest && other.model === m.model),
    ),
  );
  const chosen = models.find((m) => `${m.model}@${m.digest}` === model);
  const completed = (data?.batches ?? []).filter((b) => b.status === "succeeded");
  const available = peers.filter((p) => p.accepting);
  const lines = inputs.split("\n").filter((line) => line.trim().length > 0);
  const limit = kind === "embeddings" ? 32 : 512;
  const oversized = new TextEncoder().encode(JSON.stringify(lines)).byteLength > 32 * 1024;
  const unavailable = selected.filter((id) => !available.some((peer) => peer.peerId === id));
  const discovery = connected && data?.ready && !pollError;
  const disabled = busy || !connected;
  const canSubmit =
    discovery &&
    !busy &&
    selected.length > 0 &&
    selected.length <= 16 &&
    !unavailable.length &&
    /^[a-zA-Z0-9_-]{1,64}$/.test(scope) &&
    lines.length > 0 &&
    lines.length <= limit &&
    !oversized &&
    (kind !== "embeddings" || chosen);
  const counts =
    data && discovery
      ? [
          available.length,
          peers.reduce((sum, p) => sum + p.gpuSlots, 0),
          completed.reduce((sum, b) => sum + b.items, 0),
        ]
      : undefined;
  const tabs = [
    { id: "overview", label: "Overview" },
    { id: "peers", label: "Peer access", count: discovery ? peers.length : undefined },
    { id: "batches", label: "Batches", count: data?.batches.length },
  ];
  return (
    <Tabs value={tab} onValueChange={setTab} className="min-w-0 gap-4">
      <TabsList
        aria-label="Compute sections"
        className="h-11 w-full justify-start gap-2 rounded-none border-b border-line bg-transparent p-0 @lg:gap-5"
      >
        {tabs.map(({ id, label, count }) => (
          <TabsTrigger
            value={id}
            key={id}
            aria-label={label}
            className="h-full min-w-0 flex-none gap-1 rounded-none border-0 border-b-2 border-transparent px-1 text-ink-secondary hover:text-ink data-[state=active]:border-brand data-[state=active]:bg-transparent data-[state=active]:text-brand data-[state=active]:shadow-none dark:data-[state=active]:border-brand dark:data-[state=active]:bg-transparent dark:data-[state=active]:text-brand"
          >
            {label}
            {count !== undefined && (
              <span className="hidden rounded-full bg-muted px-1.5 text-xs tabular-nums @[340px]:block">
                {count}
              </span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent
        value="overview"
        forceMount
        hidden={tab !== "overview"}
        className="min-w-0 space-y-4"
      >
        {children}
      </TabsContent>
      {tab !== "overview" && (
        <section aria-label="P2P compute mesh" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">
              {tab === "peers" ? "Peers and operator access" : "Distributed batches"}
            </h2>
            <span
              className={
                discovery
                  ? "inline-flex items-center gap-1.5 text-sm text-success"
                  : "text-sm text-ink-secondary"
              }
            >
              {discovery && <span className="size-2 rounded-full bg-current" />}
              {!connected
                ? "Gateway disconnected"
                : pollError
                  ? "Status unavailable"
                  : discovery
                    ? "Discovery active"
                    : data?.enabled === false
                      ? "Discovery off"
                      : "Connecting to mesh"}
            </span>
          </div>
          <dl className="grid grid-cols-3 divide-x divide-line rounded-xl border border-line bg-card py-4">
            {["Accepting work", "GPU slots", "Items completed"].map((label, i) => (
              <div
                key={label}
                className="flex min-w-0 flex-col-reverse justify-end gap-1 px-3 @lg:px-5"
              >
                <dt className="text-xs text-ink-secondary @lg:text-sm">{label}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{counts?.[i] ?? "—"}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-ink-secondary">
            Peers report capacity for two minutes at a time. Completed items come from your local
            batch history.
          </p>
          {data?.error && (
            <p role="status" className="text-sm">
              {data.error}
            </p>
          )}
          {pollError && (
            <p role="alert" className="text-sm text-danger">
              {pollError}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
        </section>
      )}
      {expired > 0 && (
        <p role="status" className="text-sm">
          {expired} expired peer offers hidden. Existing grants remain until revoked.
        </p>
      )}
      <TabsContent value="peers" className="min-w-0 space-y-4">
        {data && (
          <PeerAccess
            data={{ ...data, peers }}
            disabled={disabled}
            discovery={Boolean(discovery)}
            grant={(payload) => {
              if (
                !discovery ||
                !peers.some(
                  (p) =>
                    p.peerId === payload.peerId &&
                    (p.expiresAt == null || p.expiresAt > Date.now()),
                )
              ) {
                setError("Peer information expired. Refresh before granting access.");
                return;
              }
              void run(() => request("soapbox.mesh.grant", payload));
            }}
            revoke={(peerId) => void run(() => request("soapbox.mesh.revoke", { peerId }))}
          />
        )}
        {!!data?.activity.length && (
          <details className="rounded-xl border border-line p-4">
            <summary className="cursor-pointer font-medium">Recent mesh activity</summary>
            <ul className="text-xs space-y-2 mt-2">
              {data.activity.slice(0, 12).map((a, i) => (
                <li
                  key={`${a.at}-${i}`}
                  className="break-words border-t border-line pt-2 [overflow-wrap:anywhere]"
                >
                  <Stamp at={a.at} /> · {a.kind.replaceAll("_", " ")}
                  {a.items ? ` · ${a.items} items` : ""}
                  {a.peer ? ` · ${a.peer}` : ""}
                </li>
              ))}
            </ul>
          </details>
        )}
      </TabsContent>
      <TabsContent value="batches" className="min-w-0 space-y-4">
        <details className="group rounded-xl border border-line bg-card">
          <summary className="flex cursor-pointer list-none items-center gap-2 p-4 text-sm font-semibold text-brand">
            <Plus size={17} aria-hidden="true" />
            Run a distributed batch
            <ChevronDown className="ml-auto size-4 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <form
            className="space-y-4 border-t border-line p-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!canSubmit) return;
              if (selectedPeers.some((p) => p.expiresAt != null && p.expiresAt <= Date.now())) {
                setError("A peer offer expired. Refresh before sending.");
                return;
              }
              const body = {
                mode,
                scope,
                kind,
                inputs: lines,
                peers: selected,
                ...(chosen && kind === "embeddings"
                  ? { model: chosen.model, digest: chosen.digest }
                  : {}),
              };
              const serialized = JSON.stringify(body);
              if (intent.current?.body !== serialized)
                intent.current = { body: serialized, id: crypto.randomUUID() };
              void run(
                () => request("soapbox.mesh.submit", { ...body, intent: intent.current!.id }),
                true,
              );
            }}
          >
            <p className="text-sm">
              Select operators you trust with these inputs. Each must have granted your peer ID the
              scope below. Inputs are sent over encrypted peer connections.
            </p>
            <details className="text-sm [overflow-wrap:anywhere]">
              <summary className="cursor-pointer">
                Review destination and limits · {selected.length} peers
              </summary>
              <p>
                {mode === "private" ? "Private pool" : "Collective project"} ·{" "}
                {scope || "Choose a scope"}. Free distribution. Each operator receives its assigned
                lines in readable form.
              </p>
              <p>
                Up to {limit} lines and 32 KiB total. Each part requests one CPU thread and{" "}
                {kind === "embeddings" ? "2,048 MiB with GPU" : "256 MiB"}. The gateway saves the
                inputs and results for recovery. Remote deletion is unverified.
              </p>
              <ul>
                {selected.map((id) => (
                  <li key={id}>
                    {id} · {unavailable.includes(id) ? "Unavailable" : "Selected"}
                  </li>
                ))}
              </ul>
            </details>
            <fieldset disabled={disabled} className="min-w-0 space-y-2">
              <legend className="text-sm">Execution peers</legend>
              {!available.length && (
                <p className="text-sm text-ink-secondary">No peers are accepting work yet.</p>
              )}
              {unavailable.length > 0 && (
                <button
                  type="button"
                  className={button}
                  onClick={() => setSelected(selected.filter((id) => !unavailable.includes(id)))}
                >
                  Remove unavailable peers ({unavailable.length})
                </button>
              )}
              {available.map((p) => (
                <label
                  key={p.peerId}
                  className="flex min-h-9 items-center gap-2 break-all rounded-lg bg-muted/50 px-3 py-2 font-mono text-xs"
                >
                  <input
                    type="checkbox"
                    disabled={!selected.includes(p.peerId) && selected.length >= 16}
                    checked={selected.includes(p.peerId)}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked
                          ? [...selected, p.peerId]
                          : selected.filter((id) => id !== p.peerId),
                      )
                    }
                  />
                  {p.peerId}
                </label>
              ))}
            </fieldset>
            <div className="grid gap-3 @2xl:grid-cols-3">
              <label className="text-sm">
                Sharing mode{" "}
                <select
                  className={field}
                  value={mode}
                  disabled={disabled}
                  onChange={(e) => {
                    setMode(e.target.value as typeof mode);
                    setScope("");
                  }}
                >
                  <option value="private">Private pool</option>
                  <option value="collective">Collective project</option>
                </select>
              </label>
              <label className="text-sm">
                Pool or project{" "}
                <input
                  className={field}
                  required
                  pattern="[a-zA-Z0-9_-]{1,64}"
                  placeholder={mode === "private" ? "Approved pool ID" : "Approved project ID"}
                  value={scope}
                  disabled={disabled}
                  onChange={(e) => setScope(e.target.value)}
                />
              </label>
              <label className="text-sm">
                Batch workload{" "}
                <select
                  className={field}
                  value={kind}
                  disabled={disabled}
                  onChange={(e) => setKind(e.target.value as typeof kind)}
                >
                  <option value="sha256">CPU SHA-256</option>
                  <option value="embeddings">GPU embeddings</option>
                </select>
              </label>
            </div>
            {kind === "embeddings" && (
              <label className="block text-sm">
                Pinned model{" "}
                <select
                  className={field}
                  required
                  value={model}
                  disabled={disabled}
                  onChange={(e) => setModel(e.target.value)}
                >
                  <option value="">Select a common model</option>
                  {models.map((m) => (
                    <option key={m.digest} value={`${m.model}@${m.digest}`}>
                      {m.model} · {m.digest}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="block text-sm">
              Batch inputs, one per line
              <textarea
                className={`${field} block w-full mt-1`}
                rows={4}
                required
                value={inputs}
                disabled={disabled}
                onChange={(e) => setInputs(e.target.value)}
                placeholder="One independent input per line"
              />
            </label>
            <p className="text-xs text-muted-foreground">
              {lines.length} / {limit} inputs · 32 KiB maximum · No payment.{" "}
              {kind === "sha256"
                ? "CPU hashes are verified independently."
                : "GPU embeddings are checked for shape and runtime. Numerical accuracy is unverified."}
            </p>
            {(oversized || lines.length > limit) && (
              <p role="alert" className="text-sm text-danger">
                Reduce this batch to {limit} inputs and 32 KiB or less.
              </p>
            )}
            <button
              className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-brand-foreground disabled:opacity-40"
              disabled={!canSubmit}
            >
              Run distributed batch
            </button>
          </form>
        </details>
        {data && !data.batches.length && (
          <p className="py-5 text-center text-sm text-ink-secondary">
            Your submitted batches and their results will appear here.
          </p>
        )}
        {!!data?.batches.length && (
          <div className="divide-y divide-line rounded-xl border border-line bg-card">
            <h3 className="px-4 py-3 font-semibold">Batch activity</h3>
            {data.batches.slice(0, 10).map((b) => (
              <div key={b.id} className="min-w-0 space-y-1.5 p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {b.kind === "sha256" ? "SHA-256" : "Embeddings"} · {b.items}{" "}
                    {b.items === 1 ? "input" : "inputs"}
                  </span>
                  <JobStatus status={b.status} />
                </div>
                {validTime(b.createdAt) && (
                  <p className="text-xs text-muted-foreground">
                    Submitted <Stamp at={b.createdAt} />
                    {validTime(b.finishedAt) ? (
                      <>
                        {" · "}
                        {b.status === "succeeded"
                          ? "Completed"
                          : b.status === "cancelled"
                            ? "Cancelled"
                            : "Failed"}{" "}
                        <Stamp at={b.finishedAt} />
                        {" · took "}
                        {formatDuration(b.finishedAt - b.createdAt)}
                      </>
                    ) : b.status === "running" || b.status === "cancelling" ? (
                      <>
                        {" · running for "}
                        {formatDuration(Date.now() - b.createdAt)}
                      </>
                    ) : null}
                  </p>
                )}
                <details className="text-xs [overflow-wrap:anywhere]">
                  <summary className="cursor-pointer py-1">
                    Operator records · {b.shards.length} parts
                  </summary>
                  <p>
                    Local batch {b.id}. A remote job ID identifies the request. Independent operator
                    attestation is unavailable here.
                  </p>
                  {b.shards.length === 0 ? (
                    <p>No part records available.</p>
                  ) : (
                    <ol>
                      {b.shards.map((part, i) => (
                        <li key={i} className="my-2">
                          <p>
                            Part {i + 1} · {part.status} · {part.count ?? "Unknown"} inputs ·{" "}
                            {part.attempts ?? "Unknown"} attempts
                          </p>
                          <p>
                            Operator {part.peerId} · Job {part.jobId ?? "unconfirmed"}
                          </p>
                          {part.cancelledRemoteStatus && (
                            <p>Cancellation response · {part.cancelledRemoteStatus}</p>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                  {b.status !== "succeeded" && b.shards.some((s) => s.status === "succeeded") && (
                    <p>
                      Partial work. Completed parts may remain with their operators. Check
                      outstanding receipts before resubmitting.
                    </p>
                  )}
                </details>
                <progress
                  aria-label={`Progress ${b.id}`}
                  max={b.shards.length || 1}
                  value={b.shards.filter((s) => s.status === "succeeded").length}
                  className={
                    b.status === "running" || b.status === "cancelling"
                      ? "block h-1.5 w-full appearance-none overflow-hidden rounded-full bg-muted accent-brand [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-brand [&::-moz-progress-bar]:bg-brand"
                      : "sr-only"
                  }
                />
                <p className="text-xs">
                  {b.shards.filter((s) => s.status === "succeeded").length} / {b.shards.length}{" "}
                  {b.shards.length === 1 ? "part" : "parts"} completed · {peerCount(b.shards)}
                </p>
                {b.status === "cancelling" && (
                  <p className="text-xs">
                    Cancellation requested. Waiting for the operator to confirm. New work has
                    stopped. Offline operators are contacted again automatically.
                  </p>
                )}
                {b.status === "cancelled" &&
                  b.shards.some(
                    (s) => s.status === "succeeded" || s.cancelledRemoteStatus === "succeeded",
                  ) && (
                    <p className="text-xs">
                      Some work completed before cancellation was confirmed.
                    </p>
                  )}
                {b.status === "running" && b.shards.some((s) => s.error) && (
                  <p className="text-xs">
                    Waiting for a peer or its approval. Retrying the same shard safely.
                  </p>
                )}
                <div className="flex gap-2 empty:hidden">
                  {b.status === "running" && (
                    <button
                      className={button}
                      disabled={disabled}
                      onClick={() => void run(() => request("soapbox.mesh.cancel", { id: b.id }))}
                    >
                      Cancel batch
                    </button>
                  )}
                  {b.status === "succeeded" && (
                    <button
                      className="text-sm font-medium text-brand hover:underline disabled:opacity-50"
                      disabled={disabled}
                      onClick={() =>
                        void run(async () => {
                          const value = await request<{ result: unknown }>("soapbox.mesh.batch", {
                            id: b.id,
                          });
                          setResult({ id: b.id, text: JSON.stringify(value.result, null, 2) });
                        })
                      }
                    >
                      View result
                    </button>
                  )}
                </div>
                {result?.id === b.id && (
                  <div>
                    <button className={button} onClick={() => setResult(undefined)}>
                      Close result
                    </button>
                    <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-muted p-3 text-xs">
                      {result.text}
                    </pre>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </TabsContent>
    </Tabs>
  );
}
