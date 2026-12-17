import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { describeError } from "../../lib/describe-error";
import { formatRelativeTime } from "../../lib/format";
import { cn } from "../../lib/utils";
import { useChannelsStore } from "../../stores/channels-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useConfirm } from "../ui/confirm-dialog";
import { LoadError } from "../ui/load-error";
import { Switch } from "../ui/switch";
import { CHANNEL_SETUP_DESCRIPTORS } from "./channel-setup-fields";
import { ChannelSetupDrawer } from "./ChannelSetupDrawer";

type ChannelAccount = {
  accountId: string;
  configured: boolean;
  enabled?: boolean;
  connected?: boolean;
  loggedIn?: boolean;
  status?: string;
  lastInboundAt?: number;
  lastOutboundAt?: number;
  [key: string]: unknown;
};

type ChannelCapability = {
  supported: boolean;
  reason?: string;
  platforms?: string[];
};

type ChannelData = {
  channelId: string;
  label: string;
  accounts: ChannelAccount[];
  summary?: Record<string, unknown>;
  capability?: ChannelCapability;
};

function ChannelCard({
  channel,
  canToggle,
  canConfigure,
  togglingKey,
  onToggle,
  onLogout,
  onSetup,
}: {
  channel: ChannelData;
  canToggle: boolean;
  canConfigure: boolean;
  togglingKey: string | null;
  onToggle: (channelId: string, accountId: string, enabled: boolean) => void;
  onLogout: (channelId: string, accountId: string, channelLabel: string) => void;
  onSetup: (channelId: string, accountId?: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const primaryAccount = channel.accounts[0];
  const isConnected = primaryAccount?.connected || primaryAccount?.loggedIn;
  const unsupported = channel.capability?.supported === false;

  return (
    <div
      className={cn(
        "rounded-xl border border-line bg-card overflow-hidden",
        unsupported && "opacity-60",
      )}
    >
      <button
        type="button"
        aria-expanded={expanded}
        className="flex w-full text-left items-center gap-3 px-4 py-3 cursor-pointer hover:bg-muted/30 transition-colors"
        onClick={() => setExpanded(!expanded)}
      >
        <div
          className={cn(
            "w-2 h-2 rounded-full flex-shrink-0",
            isConnected
              ? "bg-success"
              : primaryAccount?.configured
                ? "bg-warning"
                : "bg-muted-foreground/30",
          )}
        />
        <div className="flex-1 min-w-0">
          <span className="text-sm font-medium text-foreground">{channel.label}</span>
        </div>
        {unsupported ? (
          <span
            className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground"
            title={channel.capability?.reason}
          >
            unavailable on this host
          </span>
        ) : (
          <span
            className={cn(
              "text-xs px-2 py-0.5 rounded-full",
              isConnected
                ? "bg-success/10 text-success"
                : primaryAccount?.configured
                  ? "bg-warning/10 text-warning"
                  : "bg-muted text-muted-foreground",
            )}
          >
            {isConnected
              ? "connected"
              : primaryAccount?.configured
                ? "configured"
                : "not configured"}
          </span>
        )}
        <span className="text-xs text-muted-foreground">{expanded ? "▲" : "▼"}</span>
      </button>
      {expanded && (
        <div className="px-4 pb-3 border-t border-border/10 pt-3 space-y-3">
          {unsupported && channel.capability?.reason && (
            <p className="text-xs text-muted-foreground">{channel.capability.reason}</p>
          )}
          {canConfigure && !unsupported && CHANNEL_SETUP_DESCRIPTORS[channel.channelId] && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onSetup(channel.channelId, primaryAccount?.accountId);
              }}
              className="px-2 py-1 text-xs rounded bg-brand/10 text-brand hover:bg-brand/30 border border-brand/20"
            >
              {primaryAccount?.configured ? "Edit setup" : "Set up"}
            </button>
          )}
          {channel.accounts.map((account) => {
            const toggleKey = `${channel.channelId}:${account.accountId}`;
            return (
              <div key={account.accountId} className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono text-muted-foreground">
                    {account.accountId}
                  </span>
                  {account.enabled === false && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-danger/10 text-danger">
                      disabled
                    </span>
                  )}
                  {canToggle && !unsupported && (
                    <span className="ml-auto" onClick={(e) => e.stopPropagation()}>
                      <Switch
                        checked={account.enabled !== false}
                        disabled={togglingKey === toggleKey}
                        onCheckedChange={(checked) =>
                          onToggle(channel.channelId, account.accountId, checked)
                        }
                        aria-label={`${account.enabled !== false ? "Disable" : "Enable"} ${channel.label} ${account.accountId}`}
                      />
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {account.lastInboundAt && (
                    <div>
                      <span className="text-muted-foreground">Last inbound: </span>
                      <span className="text-foreground">
                        {formatRelativeTime(account.lastInboundAt)}
                      </span>
                    </div>
                  )}
                  {account.lastOutboundAt && (
                    <div>
                      <span className="text-muted-foreground">Last outbound: </span>
                      <span className="text-foreground">
                        {formatRelativeTime(account.lastOutboundAt)}
                      </span>
                    </div>
                  )}
                </div>
                {(account.connected || account.loggedIn) && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onLogout(channel.channelId, account.accountId, channel.label);
                    }}
                    className="px-2 py-1 text-xs rounded bg-danger/10 text-danger hover:bg-danger/30 border border-danger/20"
                  >
                    Logout
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ChannelsView() {
  const [confirmDialog, confirmElement] = useConfirm();
  const gwStatus = useGatewayStore((s) => s.status);
  const request = useGatewayStore((s) => s.request);
  const hello = useGatewayStore((s) => s.hello);
  const loading = useChannelsStore((s) => s.loading);
  const setLoading = useChannelsStore((s) => s.setLoading);
  const [channels, setChannels] = useState<ChannelData[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [setupTarget, setSetupTarget] = useState<{
    channelId: string;
    label: string;
    accountId?: string;
  } | null>(null);

  // Version skew: older gateways don't implement channels.update; hide the
  // switches instead of rendering controls that error.
  const methods = hello?.features?.methods;
  const canToggle = methods ? methods.includes("channels.update") : true;
  const canConfigure = methods ? methods.includes("channels.configure") : true;

  const refresh = useCallback(
    async (probe = false) => {
      if (gwStatus !== "connected") return;
      setLoading(true);
      try {
        const res = (await request("channels.status", { probe })) as {
          channelOrder?: string[];
          channelLabels?: Record<string, string>;
          channelAccounts?: Record<string, ChannelAccount[]>;
          channelCapabilities?: Record<string, ChannelCapability>;
          channels?: Record<string, unknown>;
        };
        const order = res.channelOrder ?? Object.keys(res.channels ?? {});
        const labels = res.channelLabels ?? {};
        const accounts = res.channelAccounts ?? {};
        const capabilities = res.channelCapabilities ?? {};
        const channelSummaries = (res.channels ?? {}) as Record<string, Record<string, unknown>>;

        const parsed: ChannelData[] = order.map((id) => ({
          channelId: id,
          label: labels[id] ?? id,
          accounts: accounts[id] ?? [],
          summary: channelSummaries[id],
          capability: capabilities[id],
        }));
        setChannels(parsed);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load channels");
      } finally {
        setLoading(false);
      }
    },
    [gwStatus, request, setLoading],
  );

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleLogout = useCallback(
    async (channelId: string, accountId: string, channelLabel: string) => {
      if (
        !(await confirmDialog({
          title: `Logout ${channelLabel} account "${accountId}"?`,
          actionLabel: "Logout",
          destructive: true,
        }))
      )
        return;
      try {
        await request("channels.logout", { channel: channelId, accountId });
        refresh();
      } catch (err) {
        toast.error("Logout failed", {
          description: describeError(err),
        });
      }
    },
    [request, refresh, confirmDialog],
  );

  const handleToggle = useCallback(
    async (channelId: string, accountId: string, enabled: boolean) => {
      setTogglingKey(`${channelId}:${accountId}`);
      try {
        await request("channels.update", { channel: channelId, accountId, enabled });
        await refresh();
      } catch {
        // Central toast reports the failure; refresh so the switch snaps
        // back to the server's actual state instead of the failed intent.
        await refresh();
      } finally {
        setTogglingKey(null);
      }
    },
    [request, refresh],
  );

  return (
    <div className="mx-auto h-full w-full max-w-6xl overflow-y-auto p-4 md:p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Channels</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {channels.length} channel{channels.length !== 1 ? "s" : ""} registered
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => refresh(true)}
            disabled={loading}
            className={cn(
              "px-3 py-1.5 text-xs rounded-lg",
              "bg-brand/10 text-brand hover:bg-brand/30",
              "border border-brand/20 transition-colors",
              loading && "opacity-50",
            )}
          >
            {loading ? "Probing…" : "Probe All"}
          </button>
          <button
            onClick={() => refresh(false)}
            disabled={loading}
            className={cn(
              "px-3 py-1.5 text-xs rounded-lg",
              "bg-muted/30 text-muted-foreground hover:bg-muted/60",
              "border border-border/20 transition-colors",
              loading && "opacity-50",
            )}
          >
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <LoadError subject="channels" detail={error} retry={() => refresh(false)} busy={loading} />
      )}

      <div className="space-y-3">
        {channels.length === 0 && !loading && !error ? (
          <div className="p-8 text-center text-muted-foreground text-sm rounded-xl border border-line bg-card">
            No channels found
          </div>
        ) : (
          channels.map((channel) => (
            <ChannelCard
              key={channel.channelId}
              channel={channel}
              canToggle={canToggle}
              canConfigure={canConfigure}
              togglingKey={togglingKey}
              onToggle={handleToggle}
              onLogout={handleLogout}
              onSetup={(channelId, accountId) =>
                setSetupTarget({
                  channelId,
                  label: channels.find((c) => c.channelId === channelId)?.label ?? channelId,
                  accountId,
                })
              }
            />
          ))
        )}
      </div>

      {setupTarget && (
        <ChannelSetupDrawer
          open={Boolean(setupTarget)}
          onOpenChange={(open) => {
            if (!open) setSetupTarget(null);
          }}
          channelId={setupTarget.channelId}
          label={setupTarget.label}
          accountId={setupTarget.accountId}
          onSaved={() => refresh()}
        />
      )}
      {confirmElement}
    </div>
  );
}
