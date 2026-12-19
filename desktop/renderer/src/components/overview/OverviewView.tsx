import { useCallback, useEffect } from "react";
import { formatUptime, formatRelativeTime } from "../../lib/format";
import { cn } from "../../lib/utils";
import { useGatewayStore } from "../../stores/gateway-store";
import {
  useOverviewStore,
  type HealthSnapshot,
  type StatusSummary,
} from "../../stores/overview-store";
import { useUIStore } from "../../stores/ui-store";
import { LoadError } from "../ui/load-error";
import { DesktopUpdate } from "./DesktopUpdate";
import { GatewayControls } from "./GatewayControls";
import { GetStartedCard } from "./GetStartedCard";
import { resolveOverviewStats } from "./overview-stats";
import { RepairsCard } from "./RepairsCard";
import { SpendCard } from "./SpendCard";
import { TemperamentCard } from "./TemperamentCard";
import { UpdateCard } from "./UpdateCard";

function StatCard({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border p-4",
        "bg-card/60",
        accent ? "border-brand/30" : "border-border/20",
      )}
    >
      <p className="text-xs text-muted-foreground mb-1">{label}</p>
      <p className="text-xl font-semibold text-foreground">{value}</p>
      {sub && <p className="text-xs text-ink-secondary mt-1">{sub}</p>}
    </div>
  );
}

function ChannelCard({ name, linked }: { name: string; linked: boolean }) {
  return (
    <div className="flex items-center justify-between py-2 px-3 rounded-lg bg-muted/30">
      <span className="text-sm text-foreground capitalize">{name}</span>
      <span
        className={cn(
          "text-xs px-2 py-0.5 rounded-full",
          linked ? "bg-success/10 text-success" : "bg-muted text-muted-foreground",
        )}
      >
        {linked ? "linked" : "configured"}
      </span>
    </div>
  );
}

/**
 * PLAN-41 p0-17 (overview-channels): status derives from the keys the health
 * snapshot actually has (configured/linked, per channel or per account) —
 * the old code read a `status` key that never existed.
 */
function summarizeChannels(
  channels: Record<string, unknown>,
): Array<{ name: string; configured: boolean; linked: boolean }> {
  return Object.entries(channels).map(([name, data]) => {
    const d = (data ?? {}) as {
      configured?: boolean;
      linked?: boolean;
      accounts?: Record<string, { configured?: boolean; linked?: boolean } | undefined>;
    };
    const accounts = d.accounts ? Object.values(d.accounts) : [];
    return {
      name,
      configured: d.configured === true || accounts.some((a) => a?.configured === true),
      linked: d.linked === true || accounts.some((a) => a?.linked === true),
    };
  });
}

export function OverviewView() {
  const setActiveTab = useUIStore((s) => s.setActiveTab);
  const status = useGatewayStore((s) => s.status);
  const request = useGatewayStore((s) => s.request);
  const hello = useGatewayStore((s) => s.hello);
  const health = useOverviewStore((s) => s.health);
  const statusData = useOverviewStore((s) => s.status);
  const loadError = useOverviewStore((s) => s.error);
  const loading = useOverviewStore((s) => s.loading);
  const setHealth = useOverviewStore((s) => s.setHealth);
  const setStatus = useOverviewStore((s) => s.setStatus);
  const setLoading = useOverviewStore((s) => s.setLoading);
  const setError = useOverviewStore((s) => s.setError);

  const refresh = useCallback(async () => {
    if (status !== "connected") return;
    setLoading(true);
    try {
      const [h, s] = await Promise.all([
        request<HealthSnapshot>("health", {}),
        request<StatusSummary>("status", {}),
      ]);
      setHealth(h);
      setStatus(s);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, [status, request, setHealth, setStatus, setLoading, setError]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const stats = resolveOverviewStats(statusData, hello);
  const channels = health?.channels ?? {};
  const configuredChannels = summarizeChannels(channels).filter((c) => c.configured);

  return (
    <div className="mx-auto h-full w-full max-w-6xl overflow-y-auto p-4 md:p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Overview</h1>
          <p className="text-sm text-muted-foreground mt-1">Gateway dashboard</p>
        </div>
        <button
          onClick={refresh}
          disabled={loading}
          className={cn(
            "px-3 py-1.5 text-xs rounded-lg",
            "bg-brand/10 text-brand hover:bg-brand/30",
            "border border-brand/20 transition-colors",
            loading && "opacity-50",
          )}
        >
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {loadError && (
        <LoadError subject="gateway status" detail={loadError} retry={refresh} busy={loading} />
      )}
      {/* Doctor-fed repairs (renders only when something needs attention) */}
      <RepairsCard />

      {/* First-run checklist (self-dismisses when complete) */}
      {!loadError && <GetStartedCard channelsConfigured={configuredChannels.length > 0} />}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Version" value={stats.version} />
        <StatCard
          label="Uptime"
          value={stats.uptimeSeconds === null ? "—" : formatUptime(stats.uptimeSeconds)}
        />
        <StatCard label="Platform" value={stats.platform} sub={stats.platformSub} />
        <StatCard
          label="Channels"
          value={loadError ? "—" : String(configuredChannels.length)}
          sub="configured"
        />
      </div>

      {/* PLAN-50: today's spend, the current 5-hour block, cache state; links to Usage */}
      <SpendCard />

      {/* One-time offer: GENOME.md Temperament for agents created before it */}
      <TemperamentCard />

      {/* Version & updates */}
      <DesktopUpdate />
      <UpdateCard />

      {/* Connection Info */}
      <div className="rounded-xl border border-line bg-card p-4">
        <h2 className="text-sm font-medium text-foreground mb-3">Gateway Connection</h2>
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <span className="text-muted-foreground">Status: </span>
            <span className={cn(status === "connected" ? "text-success" : "text-warning")}>
              {status}
            </span>
          </div>
          {hello?.ts && (
            <div>
              <span className="text-muted-foreground">Connected: </span>
              <span className="text-foreground">{formatRelativeTime(hello.ts)}</span>
            </div>
          )}
          {stats.configPath && (
            <div className="col-span-2">
              <span className="text-muted-foreground">Config: </span>
              <span className="text-foreground font-mono text-xs">{stats.configPath}</span>
            </div>
          )}
          {stats.stateDir && (
            <div className="col-span-2">
              <span className="text-muted-foreground">State Dir: </span>
              <span className="text-foreground font-mono text-xs">{stats.stateDir}</span>
            </div>
          )}
        </div>
        <GatewayControls />
      </div>

      {/* Channel Summary — configured channels only; fresh installs get a CTA */}
      <div className="rounded-xl border border-line bg-card p-4">
        <h2 className="text-sm font-medium text-foreground mb-3">Channel Status</h2>
        {loadError ? (
          <p className="text-sm text-ink-secondary">Channel status is unavailable.</p>
        ) : configuredChannels.length > 0 ? (
          <div className="space-y-1">
            {configuredChannels.map((c) => (
              <ChannelCard key={c.name} name={c.name} linked={c.linked} />
            ))}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 py-2">
            <p className="text-sm text-muted-foreground">
              No channels configured yet. Connect Telegram, WhatsApp, Discord, Slack or Signal so
              people can talk to your agent.
            </p>
            <button
              onClick={() => setActiveTab("channels")}
              className="flex-shrink-0 px-3 py-1.5 text-xs rounded-lg bg-brand text-brand-foreground hover:bg-brand/90 transition-colors"
            >
              Set up channels
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
