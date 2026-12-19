import { Activity, Check, Clock, Film, ShieldAlert, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { cn } from "../../lib/utils";
import { useGatewayStore } from "../../stores/gateway-store";
import { type ReviewAction, type ReviewStatus, useReviewStore } from "../../stores/review-store";
import { AttentionInbox } from "./AttentionInbox";
import { BrowserReplays, ReplayPlayer, type ReplaySession } from "./BrowserReplays";

const CLASS_LABEL: Record<string, string> = {
  spend: "spend",
  publish: "post",
  contact: "message",
  connector: "connector",
  handoff: "handoff",
  command: "command",
};

/**
 * What the agent asked to do on the owner's behalf and what came of it
 * (PLAN-53 B5). One list, newest first, from the review store.
 */
export function ActivityPanel() {
  const epoch = useGatewayStore((s) => s.connectionEpoch);
  const connected = useGatewayStore((s) => s.status === "connected");
  // The socket can reconnect with reduced scopes while the same client stays mounted.
  // Unmount every previous request, decision and open replay as a unit.
  return connected ? (
    <ConnectedActivity key={epoch} />
  ) : (
    <Empty text="Reconnect to check recent activity." />
  );
}

function ConnectedActivity() {
  const history = useReviewStore((s) => s.history);
  const loaded = useReviewStore((s) => s.loaded);
  const unsupported = useReviewStore((s) => s.unsupported);

  const status = useGatewayStore((s) => s.status);
  const request = useGatewayStore((s) => s.request);
  const [replays, setReplays] = useState<ReplaySession[]>([]);
  const [playing, setPlaying] = useState<{ session: ReplaySession; at?: number } | null>(null);

  useEffect(() => {
    if (status !== "connected") return;
    void (request("browser.replay.list", {}) as Promise<{ sessions?: ReplaySession[] }>)
      .then((res) => setReplays(res?.sessions ?? []))
      .catch(() => {
        // An older gateway, or no access: no recordings to show.
      });
  }, [status, request]);

  return (
    <div className="flex-1 overflow-auto">
      <AttentionInbox />
      <h3 className="p-4 text-sm font-semibold">Activity across all chats</h3>
      <Payments />
      <BrowserReplays
        sessions={replays}
        onOpen={(session) => setPlaying({ session })}
        onDeleted={(id) => setReplays((l) => l.filter((r) => r.id !== id))}
      />
      <ReplayPlayer
        session={playing?.session ?? null}
        at={playing?.at}
        onClose={() => setPlaying(null)}
      />
      {unsupported ? (
        <Empty text="Review history is unavailable on this gateway." />
      ) : loaded && !history.some((action) => action.status !== "pending") ? (
        <Empty text="No completed reviews yet." />
      ) : (
        <ul className="divide-y divide-border/30">
          {history
            .filter((action) => action.status !== "pending")
            .map((action) => (
              <ActivityRow
                key={action.id}
                action={action}
                replay={replayFor(replays, action)}
                onReplay={(session) => setPlaying({ session, at: action.createdAt })}
              />
            ))}
        </ul>
      )}
    </div>
  );
}

export type SpendDecision = {
  id: string;
  ts: number;
  sessionKey?: string;
  purpose?: string;
  rail?: string;
  origin: "wallet-tool" | "a2a" | "rpc" | "payout";
  payee: string;
  amountUsd: number;
  verdict: "allow" | "deny";
  reason: string;
  outcome: "sent" | "failed" | "refused";
  txHash?: string;
  error?: string;
};

const ORIGIN: Record<SpendDecision["origin"], string> = {
  "wallet-tool": "the agent",
  a2a: "a task for another agent",
  rpc: "you, directly",
  payout: "an automatic payout",
};

/** One line for a payment: what happened, how much, to whom, and on what authority. */
export function describeSpend(d: SpendDecision): { tone: string; text: string } {
  const amount = `$${d.amountUsd.toFixed(2)}`;
  if (d.outcome === "sent") {
    return { tone: "text-success", text: `Sent ${amount} to ${d.payee} (${d.reason})` };
  }
  if (d.outcome === "refused") {
    return { tone: "text-warning", text: `Refused ${amount} to ${d.payee}: ${d.reason}` };
  }
  return {
    tone: "text-danger",
    text: `Failed to send ${amount} to ${d.payee}${d.error ? `: ${d.error}` : ""}`,
  };
}

/** Money out, from the spend gate's record. Shown only when there is any. */
function Payments() {
  const status = useGatewayStore((s) => s.status);
  const request = useGatewayStore((s) => s.request);
  const [decisions, setDecisions] = useState<SpendDecision[]>([]);

  const load = useCallback(async () => {
    if (status !== "connected") return;
    try {
      const res = (await request("review.spends", { limit: 20 })) as {
        decisions?: SpendDecision[];
      };
      setDecisions(res?.decisions ?? []);
    } catch {
      // An older gateway: no payment record to show.
    }
  }, [status, request]);

  useEffect(() => {
    void load();
  }, [load]);

  if (decisions.length === 0) return null;
  return (
    <details className="border-b border-border/30" open data-testid="activity-payments">
      <summary className="px-3 py-2 text-2xs font-semibold uppercase tracking-wide text-muted-foreground cursor-pointer">
        Payments ({decisions.length})
      </summary>
      <ul className="divide-y divide-border/20">
        {decisions.map((d) => {
          const line = describeSpend(d);
          return (
            <li key={d.id} className="px-3 py-1.5">
              <p className={cn("text-xs break-words", line.tone)}>{line.text}</p>
              <p className="text-2xs text-muted-foreground">
                {new Date(d.ts).toLocaleString()} · from {ORIGIN[d.origin] ?? d.origin}
                {d.txHash ? ` · ${d.txHash.slice(0, 14)}…` : ""}
              </p>
              <details className="text-xs [overflow-wrap:anywhere]">
                <summary className="cursor-pointer py-1">Decision and task</summary>
                <p>
                  {d.id} · {d.rail ?? "Rail unavailable"} · {d.verdict} · {d.reason}
                </p>
                <p>
                  {d.purpose || "Task purpose unavailable"} ·{" "}
                  {d.sessionKey || "No recorded conversation"}
                </p>
                {d.txHash && <p>Transaction · {d.txHash}</p>}
                <p>
                  {d.outcome === "sent"
                    ? "Sent by the wallet. Verify final settlement separately."
                    : d.outcome === "refused"
                      ? "Payment blocked by policy."
                      : "Check the wallet before retrying."}
                </p>
              </details>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

const STATUS: Record<ReviewStatus, { label: string; tone: string; icon: typeof Check }> = {
  pending: { label: "Waiting", tone: "text-warning", icon: ShieldAlert },
  approved: { label: "Approved", tone: "text-success", icon: Check },
  executed: { label: "Done", tone: "text-success", icon: Check },
  failed: { label: "Failed", tone: "text-danger", icon: X },
  denied: { label: "Denied", tone: "text-danger", icon: X },
  expired: { label: "Expired", tone: "text-muted-foreground", icon: Clock },
};

/** The recording of the session an action came from, if it covers that moment. */
export function replayFor(
  replays: ReplaySession[],
  action: Pick<ReviewAction, "sessionKey" | "createdAt">,
): ReplaySession | undefined {
  const margin = 10 * 60 * 1000;
  return replays.find(
    (r) =>
      r.sessionKey === action.sessionKey &&
      action.createdAt >= r.firstTs - margin &&
      action.createdAt <= r.lastTs + margin,
  );
}

function ActivityRow({
  action,
  replay,
  onReplay,
}: {
  action: ReviewAction;
  replay?: ReplaySession;
  onReplay: (session: ReplaySession) => void;
}) {
  const meta = STATUS[action.status];
  const Icon = meta.icon;
  const when = new Date(action.decidedAt ?? action.createdAt).toLocaleString();
  return (
    <li className="px-3 py-2" data-testid="activity-row">
      <div className="flex items-start gap-2">
        <Icon className={cn("w-3.5 h-3.5 mt-0.5 flex-shrink-0", meta.tone)} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className={cn("text-badge font-medium uppercase tracking-wide", meta.tone)}>
              {meta.label}
            </span>
            <span className="text-2xs text-muted-foreground">
              {CLASS_LABEL[action.cls] ?? action.cls} · {action.id}
            </span>
          </div>
          <p className="text-xs text-foreground break-words">{action.preview}</p>
          <p className="text-2xs text-muted-foreground">
            {when}
            {action.decidedBy ? ` · by ${action.decidedBy}` : ""}
            {replay && (
              <button
                onClick={() => onReplay(replay)}
                className="ml-2 inline-flex items-center gap-1 hover:text-foreground"
              >
                <Film className="w-3 h-3" /> Replay
              </button>
            )}
          </p>
          {action.resultSummary && (
            <p className="text-2xs text-muted-foreground font-mono break-words mt-0.5 line-clamp-3">
              {action.resultSummary}
            </p>
          )}
        </div>
      </div>
    </li>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="flex-1 flex items-center justify-center">
      <div className="text-center space-y-2 text-muted-foreground px-6">
        <Activity className="w-8 h-8 mx-auto opacity-50" />
        <p className="text-sm">{text}</p>
      </div>
    </div>
  );
}
