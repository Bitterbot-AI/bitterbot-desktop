import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Award,
  BadgeCheck,
  ChevronDown,
  Cpu,
  type LucideIcon,
} from "lucide-react";
import { useEffect } from "react";
import { useIsManagementNode } from "../../hooks/useIsManagementNode";
import { type P2pIngestStats, useP2pStore } from "../../stores/p2p-store";
import { useUIStore } from "../../stores/ui-store";
import { LoadError } from "../ui/load-error";
import { CensusBreakdown } from "./CensusBreakdown";
import { NetworkGrowthSparkline } from "./NetworkGrowthSparkline";
import { P2pEnabledSwitch } from "./P2pEnabledSwitch";
import { PeerId } from "./PeerId";
import { PeerMap } from "./PeerMap";

export function P2pDashboard() {
  const {
    stats,
    contributions,
    connected,
    loading,
    error,
    bootstrapCensus,
    networkCensus,
    ingest,
    censusHistory,
    fetchStats,
    fetchContributions,
    fetchBootstrapCensus,
    fetchNetworkCensus,
    fetchCensusHistory,
  } = useP2pStore();

  useEffect(() => {
    const refresh = () => {
      fetchStats();
      fetchContributions();
      fetchBootstrapCensus();
      fetchNetworkCensus();
      // Server downsamples to one point per (source, hour); 2000 buckets spans
      // the full ~30-day retained history across multiple bootnodes.
      fetchCensusHistory({ limit: 2000 });
    };
    refresh();
    const interval = setInterval(refresh, 30_000);
    return () => clearInterval(interval);
  }, [
    fetchStats,
    fetchContributions,
    fetchBootstrapCensus,
    fetchNetworkCensus,
    fetchCensusHistory,
  ]);

  // Pick the freshest census source for the breakdown panel: live
  // gossipsub-pushed snapshot wins, fall back to the local HTTP polled
  // bootstrapCensus when this node is itself a bootnode.
  const breakdownSource = networkCensus?.snapshot ?? bootstrapCensus ?? null;

  // Fleet-operator surfaces (census/growth panels + the lifetime/routing
  // metrics row) show only where an operator is looking: a management node
  // (management.health succeeds) or a node whose own orchestrator runs
  // --bootnode-mode. Edge nodes — census enabled:false, or no census endpoint
  // at all on older released binaries — get a clean per-node dashboard.
  const isManagementNode = useIsManagementNode();
  const isCensusNode = isManagementNode || bootstrapCensus?.enabled === true;

  const ingestSummary = describeIngest(ingest);
  const active = connected && !error ? stats : null;
  const received = ingest && ingest.messages > 0 ? ingest.distinctSkills : stats?.skills_received;
  return (
    <div className="@container mx-auto h-full w-full max-w-6xl overflow-y-auto p-4 md:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">P2P Network</h1>
        <P2pEnabledSwitch />
      </header>
      <p className="mt-2 text-sm text-ink-secondary">
        Peer counts describe network connections. Compute grants, shared resources and job receipts
        are managed separately in Compute.
      </p>
      <div className="mt-5 grid gap-4 @2xl:grid-cols-2">
        {error ? (
          <LoadError subject="network statistics" detail={error} retry={() => void fetchStats()} />
        ) : !active ? (
          <div
            role="status"
            className="rounded-2xl border border-line p-5 text-sm text-ink-secondary"
          >
            {loading
              ? "Checking your node…"
              : "Your node is disconnected. Check that P2P is enabled and the gateway is running."}
          </div>
        ) : (
          <section
            aria-label="This node"
            className="flex min-w-0 flex-col justify-between rounded-2xl border border-line bg-card"
          >
            <div className="flex flex-1 flex-wrap items-center justify-between gap-2 px-5 py-4">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 text-sm font-medium text-success">
                  <span className="size-2 rounded-full bg-current" />
                  {active.connected_peers ? "Connected" : "Searching for peers"}
                </span>
                <div className="mt-3 text-4xl font-semibold tracking-tight tabular-nums">
                  {active.connected_peers}
                </div>
                <p className="mt-1 text-sm text-ink-secondary">
                  {active.connected_peers === 1 ? "Connected peer" : "Connected peers"}
                </p>
              </div>
              <PeerMap connectedPeers={active.connected_peers} />
            </div>
            <dl className="space-y-2 border-t border-line px-5 py-3 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-ink-secondary">Uptime</dt>
                <dd className="tabular-nums">{formatUptime(active.uptime_secs)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="shrink-0 text-ink-secondary">Your peer ID</dt>
                <dd className="min-w-0">
                  <PeerId id={active.peer_id} />
                </dd>
              </div>
            </dl>
          </section>
        )}
        {active && (
          <section className="flex min-w-0 flex-col rounded-2xl border border-line bg-card px-5 py-4">
            <h2 className="font-semibold">Skill sharing</h2>
            <dl className="mt-2 flex flex-1 flex-col divide-y divide-line">
              <SkillMetric icon={ArrowUpRight} label="Published" value={active.skills_published} />
              <SkillMetric icon={ArrowDownLeft} label="Received" value={received} />
              {contributions?.skills_verified != null && (
                <SkillMetric
                  icon={BadgeCheck}
                  label="Verified"
                  value={contributions.skills_verified}
                />
              )}
              <SkillMetric
                icon={Award}
                label="Contribution score"
                value={contributions?.score?.toFixed(1)}
              />
            </dl>
          </section>
        )}
      </div>
      {active && ingestSummary && (
        <p className="mt-3 text-sm text-ink-secondary">
          <span className="font-medium text-ink">Incoming skills</span> ·{" "}
          <span>{ingestSummary}</span>
        </p>
      )}
      <button
        type="button"
        className="mt-4 flex w-full items-center gap-3 rounded-2xl border border-line p-4 text-left hover:bg-hover"
        onClick={() => useUIStore.getState().setActiveTab("compute")}
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand">
          <Cpu aria-hidden="true" size={21} />
        </span>
        <span className="flex-1">
          <span className="block text-sm font-semibold">Peer compute</span>
          <span className="block text-sm text-ink-secondary">
            Manage access to your resources or run a batch on approved peers.
          </span>
        </span>
        <span className="flex items-center gap-2 text-sm font-medium text-brand">
          <span className="hidden @lg:inline">Open Compute</span>
          <ArrowRight size={18} aria-hidden="true" />
        </span>
      </button>
      {isCensusNode && (
        <details className="group mt-6 border-t border-line">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-4 font-semibold">
            Network diagnostics
            <ChevronDown
              className="size-4 text-ink-secondary group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-4 @2xl:grid-cols-4">
              {[
                [
                  bootstrapCensus?.enabled ? "Network Peers (lifetime)" : "Peer IDs (this session)",
                  bootstrapCensus?.enabled
                    ? bootstrapCensus.lifetime_unique_peers
                    : active?.lifetime_unique_peer_ids,
                ],
                ["Peak Concurrent Peers", active?.peak_concurrent_peers],
                ["Routing Table Size", active?.routing_table_size],
                ["NAT Status", active?.nat_status],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs text-ink-secondary">{label}</dt>
                  <dd className="mt-1 break-words text-lg font-medium">{value ?? "—"}</dd>
                </div>
              ))}
            </dl>
            <CensusBreakdown
              byTier={breakdownSource?.by_tier ?? null}
              byAddressType={breakdownSource?.by_address_type ?? null}
              source={networkCensus?.source_peer_id ?? null}
              generatedAt={breakdownSource?.generated_at ?? null}
            />
            <NetworkGrowthSparkline rows={censusHistory} />
          </div>
        </details>
      )}
    </div>
  );
}

function SkillMetric({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value?: number | string;
}) {
  return (
    <div className="flex flex-1 items-center justify-between gap-2 py-3">
      <dt className="flex items-center gap-2.5 text-sm text-ink-secondary">
        <Icon size={16} aria-hidden="true" />
        {label}
      </dt>
      <dd className="font-semibold tabular-nums">{value ?? "—"}</dd>
    </div>
  );
}

function formatUptime(secs: number): string {
  if (secs < 60) return `${secs}s`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ${secs % 60}s`;
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  return `${hours}h ${mins}m`;
}

/**
 * One line under "Skills Received": what this node decided about the skills
 * it got, so a re-broadcasting peer can't pass as a busy network.
 */
export function describeIngest(ingest: P2pIngestStats | null): string | undefined {
  if (!ingest || ingest.messages === 0) {
    return undefined;
  }
  const parts = [
    `${ingest.accepted} accepted`,
    `${ingest.heldForReview} in review`,
    `${ingest.rejected} rejected`,
  ];
  if (ingest.repeatsIgnored > 0) {
    parts.push(`${ingest.repeatsIgnored} repeats ignored`);
  }
  if ((ingest.ownEchoesIgnored ?? 0) > 0) {
    parts.push(`${ingest.ownEchoesIgnored} own echoes ignored`);
  }
  return parts.join(" · ");
}
