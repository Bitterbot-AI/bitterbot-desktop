import { ChevronDown, Plus } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { MeshAccess, ComputeMeshSnapshot } from "../../../../../src/compute/mesh-types";
import { chooseDevice, type Candidate } from "../../../../../src/compute/placement";
import { useGatewayStore } from "../../stores/gateway-store";
import { PeerId } from "../p2p/PeerId";
import { Button } from "../ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../ui/tabs";
import { JobStatus } from "./JobStatus";
import { PeerAccess } from "./PeerAccess";
import { ReadingListButton } from "./ReadingList";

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
  batchKey = 0,
}: {
  children: ReactNode;
  refreshKey?: number;
  batchKey?: number;
}) {
  const [tab, setTab] = useState("overview");
  const opened = useRef(0);
  useEffect(() => {
    if (batchKey) setTab("batches");
  }, [batchKey]);
  const batchForm = useCallback(
    (form: HTMLDetailsElement | null) => {
      if (!form || !batchKey || opened.current === batchKey) return;
      opened.current = batchKey;
      form.open = true;
      form.querySelector("summary")?.focus();
    },
    [batchKey],
  );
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
  const [clearId, setClearId] = useState<string>();
  const [result, setResult] = useState<{
    id: string;
    text: string;
    batch?: { inputs: string[]; vectors: unknown };
  }>();
  const [destination, setDestination] = useState("pool");
  const targeted = mode === "private" && destination !== "pool";
  const [approved, setApproved] = useState(false);
  const [access, setAccess] = useState<{
    peers: string[];
    devices: Candidate[];
    allowed: MeshAccess;
    expires: number;
  }>();
  useEffect(() => {
    setApproved(false);
  }, [selected, mode, scope, kind, model, inputs, connected, access, destination]);
  useEffect(() => {
    setAccess(undefined);
  }, [selected, connected]);
  const intent = useRef<{ body: string; id: string; expires: number }>();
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
  const devices =
    access && access.expires > Date.now() && access.peers === selected ? access.devices : [];
  const candidates = devices.filter(
    (c) => destination === "auto" || destination === c.peerId + ":" + c.device.device,
  );
  const models = targeted
    ? candidates
        .flatMap((c) => (c.device.model ? [c.device.model] : []))
        .filter((m, i, a) => a.findIndex((n) => n.model === m.model && n.digest === m.digest) === i)
    : (selectedPeers[0]?.models ?? []).filter((m) =>
        selectedPeers.every((p) =>
          p.models.some((other) => other.digest === m.digest && other.model === m.model),
        ),
      );
  const chosen = models.find((m) => `${m.model}@${m.digest}` === model);
  const route = targeted
    ? chooseDevice(
        candidates,
        peers,
        data?.batches ?? [],
        { kind, scope, ...(kind === "embeddings" ? chosen : {}) },
        Date.now(),
      )
    : undefined;
  useEffect(() => setApproved(false), [route?.peerId, route?.device.device, route?.device.epoch]);
  const completed = (data?.batches ?? []).filter((b) => b.status === "succeeded");
  const available = peers.filter((p) => p.accepting);
  const lines = inputs.split("\n").filter((line) => line.trim().length > 0);
  const limit = kind === "embeddings" ? 32 : 512;
  const oversized = new TextEncoder().encode(JSON.stringify(lines)).byteLength > 32 * 1024;
  const unavailable = selected.filter((id) => !available.some((peer) => peer.peerId === id));
  const discovery = connected && data?.ready && !pollError;
  const disabled = busy || !connected;
  const allowed =
    access && access.expires > Date.now() && access.peers === selected
      ? mode === "private"
        ? targeted
          ? [...new Set(candidates.flatMap((c) => c.pools))]
          : access.allowed.pools
        : access.allowed.projects
      : undefined;
  const canCheck = discovery && !busy && selected.length > 0 && !unavailable.length;
  async function checkAccess() {
    setBusy(true);
    setError("");
    setAccess(undefined);
    try {
      const replies = await Promise.all(
        selected.map((peerId) => request<MeshAccess>("soapbox.mesh.access", { peerId })),
      );
      const shared = (key: "pools" | "projects") =>
        replies[0]![key].filter((id) => replies.every((r) => r[key].includes(id)));
      setAccess({
        peers: selected,
        devices: replies.flatMap((reply, i) =>
          reply.device ? [{ device: reply.device, peerId: selected[i]!, pools: reply.pools }] : [],
        ),
        allowed: { pools: shared("pools"), projects: shared("projects") },
        expires: Date.now() + 60000,
      });
    } catch {
      setError(
        "Access unconfirmed. Ask each operator to approve your peer ID, then check again. No batch inputs were sent.",
      );
    } finally {
      setBusy(false);
    }
  }
  const canSubmit =
    approved &&
    allowed?.includes(scope) &&
    discovery &&
    !busy &&
    selected.length > 0 &&
    selected.length <= 16 &&
    (targeted ? !!route : !unavailable.length) &&
    /^[a-zA-Z0-9_-]{1,64}$/.test(scope) &&
    lines.length > 0 &&
    lines.length <= limit &&
    !oversized &&
    (kind !== "embeddings" ||
      (chosen && (targeted || selectedPeers.every((p) => p.gpuSlots > 0 && p.memoryMib >= 2048))));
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
            {["Reporting capacity", "Reported GPU slots", "Items completed"].map((label, i) => (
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
            Reports can be two minutes old. Availability and permission are checked separately.
            Completed items come from local batch history.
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
        <details ref={batchForm} className="group rounded-xl border border-line bg-card">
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
              if (!access || access.expires <= Date.now()) {
                setAccess(undefined);
                setError("Check access again before sending.");
                return;
              }
              if (
                selectedPeers.some(
                  (p) =>
                    (!route || p.peerId === route.peerId) &&
                    p.expiresAt != null &&
                    p.expiresAt <= Date.now(),
                )
              ) {
                setError("A peer offer expired. Refresh before sending.");
                return;
              }
              const body = {
                mode,
                scope,
                kind,
                inputs: lines,
                peers: route ? [route.peerId] : selected,
                ...(route
                  ? {
                      placement: {
                        kind: destination === "auto" ? "automatic" : "named",
                        candidates: candidates.map((c) => c.peerId),
                        name: route.device.name,
                        target: {
                          device: route.device.device,
                          worker: route.device.worker,
                          epoch: route.device.epoch,
                        },
                      },
                    }
                  : {}),
                ...(chosen && kind === "embeddings"
                  ? { model: chosen.model, digest: chosen.digest }
                  : {}),
              };
              const serialized = JSON.stringify(body);
              if (intent.current?.body !== serialized)
                intent.current = {
                  body: serialized,
                  id: crypto.randomUUID(),
                  expires: Math.floor(Date.now() / 1000) + 1200,
                };
              void run(async () => {
                await request("soapbox.mesh.submit", {
                  ...body,
                  ...(body.placement
                    ? {
                        placement: {
                          ...body.placement,
                          target: { ...body.placement.target, expires: intent.current!.expires },
                        },
                      }
                    : {}),
                  intent: intent.current!.id,
                  inputConsent: true,
                });
                setApproved(false);
                intent.current = undefined;
              }, true);
            }}
          >
            <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-secondary">
              <li>
                Enable P2P on both gateways. Ask the operator to approve your ID in Peer access.
              </li>
              <li>Choose a trusted peer and check your access. This check sends no input text.</li>
              <li>Choose a shared pool or project. Review the inputs before sending.</li>
            </ol>
            {data?.peerId && (
              <div className="flex flex-wrap gap-2 text-sm">
                Your peer ID <PeerId id={data.peerId} />
              </div>
            )}
            <fieldset disabled={disabled} className="min-w-0 space-y-2">
              <legend className="text-sm">Execution peers</legend>
              {!available.length && (
                <p className="text-sm text-ink-secondary">No peers are reporting capacity yet.</p>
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
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                disabled={!canCheck}
                onClick={() => void checkAccess()}
              >
                Check access
              </Button>
              <p className="text-sm text-ink-secondary" role="status">
                {allowed
                  ? allowed.length
                    ? (targeted ? "Device approvals · " : "Shared approvals · ") +
                      allowed.join(", ")
                    : "No shared approval for this mode."
                  : access
                    ? "Access check expired. Check again."
                    : "Access unconfirmed"}
              </p>
            </div>
            {mode === "private" && (
              <div className="space-y-2 text-sm">
                <label className="block">
                  Execution destination
                  <select
                    className={field}
                    disabled={disabled}
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                  >
                    <option value="pool">Pool · distribute across selected peers</option>
                    <option value="auto">Automatic · choose one eligible device</option>
                    {devices.map((c) => (
                      <option key={c.peerId} value={c.peerId + ":" + c.device.device}>
                        Named device · {c.device.name} · {c.peerId.slice(-8)}
                        {c.device.busy ? " (busy)" : ""}
                      </option>
                    ))}
                    {targeted && destination !== "auto" && !candidates.length && (
                      <option disabled value={destination}>
                        Device unavailable
                      </option>
                    )}
                  </select>
                </label>
                {targeted && !route && (
                  <p className="text-ink-secondary">
                    Check access and choose an approved pool and compatible workload. Devices must
                    be available, have no queued work and support device selection.
                  </p>
                )}
                {!targeted && !devices.length && (
                  <p className="text-ink-secondary">
                    Check access to see named devices on supported operators.
                  </p>
                )}
              </div>
            )}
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
                    setDestination("pool");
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
                  list="compute-approved-scopes"
                  placeholder={mode === "private" ? "Approved pool ID" : "Approved project ID"}
                  value={scope}
                  disabled={disabled}
                  onChange={(e) => setScope(e.target.value)}
                />
                <datalist id="compute-approved-scopes">
                  {allowed?.map((id) => (
                    <option key={id} value={id} />
                  ))}
                </datalist>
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
                    <option key={m.model + m.digest} value={`${m.model}@${m.digest}`}>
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
            {allowed && scope && !allowed.includes(scope) && (
              <p className="text-sm text-danger" role="status">
                Choose a scope approved by all selected peers.
              </p>
            )}
            {selected.length > 0 && (
              <div className="space-y-2 rounded-lg border border-line p-3 text-sm">
                <p>
                  {mode === "private" ? "Private pool" : "Collective project"} ·{" "}
                  {scope || "Choose a scope"} ·{" "}
                  {route ? "One device" : selected.length + " selected peers"} · free
                </p>
                {route ? (
                  <div className="space-y-1 break-all">
                    <p className="font-medium">
                      {route.device.name} · {destination === "auto" ? "Automatic" : "Named device"}
                    </p>
                    <p>Peer {route.peerId}</p>
                    <p>Device {route.device.device}</p>
                    {destination === "auto" && <p>{route.reason}</p>}
                    <p>
                      Your gateway saves inputs and results. This peer and its worker can read the
                      inputs. They report the device identity. Only use a trusted operator. Work
                      expires in 20 minutes with no fallback.
                    </p>
                  </div>
                ) : (
                  <p>
                    Your gateway saves inputs and results. Peer gateways, coordinators and assigned
                    workers can read their lines. A peer can use multiple workers. Remote deletion
                    is unverified.
                  </p>
                )}
                <p>
                  Each part requests one CPU thread and{" "}
                  {kind === "embeddings" ? "2,048 MiB with GPU" : "256 MiB"}.
                </p>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={approved}
                    disabled={
                      disabled || (targeted && !route) || !allowed?.includes(scope) || !lines.length
                    }
                    onChange={(e) => setApproved(e.target.checked)}
                  />
                  {targeted
                    ? "I approve sending these inputs to this device through its operator."
                    : "I approve sending these inputs to the selected peers and their workers."}
                </label>
              </div>
            )}
            <Button type="submit" disabled={!canSubmit}>
              Run distributed batch
            </Button>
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
                {b.placement && (
                  <p className="break-all text-xs">
                    {b.placement.name} ·{" "}
                    {b.placement.kind === "automatic" ? "Automatic" : "Named device"} ·{" "}
                    {b.placement.target.device}
                  </p>
                )}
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
                  <p>
                    Review policy ·{" "}
                    {b.policyVersion === 1 ? "Approved pool inputs" : "Legacy or unknown"}
                  </p>
                  {b.digest && <p>Model digest · {b.digest}</p>}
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
                          {validTime(part.lastTriedAt) && (
                            <p>
                              Last checked <Stamp at={part.lastTriedAt} />
                            </p>
                          )}
                          {part.error && <p>{part.error}</p>}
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
                  {b.cleared ? (
                    <p>Inputs and results cleared from gateway history.</p>
                  ) : (
                    ["succeeded", "cancelled", "failed"].includes(b.status) &&
                    (clearId === b.id ? (
                      <div className="my-2 space-y-2">
                        <p>
                          Remove inputs and results from this gateway’s history? The receipt stays.
                          This cannot be undone and leaves remote copies, backups and saved files
                          intact.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button variant="outline" size="sm" onClick={() => setClearId(undefined)}>
                            Keep data
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            disabled={disabled}
                            onClick={() =>
                              void run(async () => {
                                await request("soapbox.mesh.clear", { id: b.id, confirm: true });
                                setResult((old) => (old?.id === b.id ? undefined : old));
                                setClearId(undefined);
                              })
                            }
                          >
                            Confirm removal
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={disabled}
                        onClick={() => setClearId(b.id)}
                      >
                        Clear inputs and results
                      </Button>
                    ))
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
                    Waiting for a peer or its approval. Retries use the same identifier.
                  </p>
                )}
                <p className="text-xs text-ink-secondary">
                  {b.scope
                    ? (b.mode === "private" ? "Pool · " : "Project · ") + b.scope
                    : "Scope unknown"}{" "}
                  · Free ·{" "}
                  {b.kind === "embeddings" ? "GPU model " + (b.model ?? "unknown") : "CPU hashes"}
                </p>
                {b.status === "failed" && (
                  <p role="status" className="text-sm text-danger">
                    {b.shards.find((part) => part.error)?.error ??
                      "Batch incomplete. Check the part records before starting another job."}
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
                  {b.status === "succeeded" && !b.cleared && (
                    <button
                      className="text-sm font-medium text-brand hover:underline disabled:opacity-50"
                      disabled={disabled}
                      onClick={() =>
                        void run(async () => {
                          const value = await request<{
                            inputs?: string[];
                            result: { embeddings?: unknown } | null;
                          }>("soapbox.mesh.batch", {
                            id: b.id,
                          });
                          setResult({
                            id: b.id,
                            text: JSON.stringify(value.result, null, 2),
                            batch:
                              b.kind === "embeddings" &&
                              value.inputs?.length &&
                              value.inputs.length <= 24 &&
                              Array.isArray(value.result?.embeddings)
                                ? { inputs: value.inputs, vectors: value.result.embeddings }
                                : undefined,
                          });
                        })
                      }
                    >
                      View result
                    </button>
                  )}
                </div>
                {result?.id === b.id && !b.cleared && (
                  <div>
                    {result.batch && <ReadingListButton compact batch={result.batch} />}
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
