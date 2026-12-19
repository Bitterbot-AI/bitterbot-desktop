import { useState, useEffect } from "react";
import { navItem } from "../../nav-manifest";
import { useGatewayStore } from "../../stores/gateway-store";
import { checks, useChecks, supportSummary } from "../../stores/operator-checks";
import { useUIStore, type TabId } from "../../stores/ui-store";
import { Button } from "../ui/button";
import { Dialog, DialogTitle, DialogContent, DialogDescription, DialogTrigger } from "../ui/dialog";

function host(url?: string) {
  try {
    return new URL(url ?? "").host || "Gateway host unavailable";
  } catch {
    return "Gateway host unavailable";
  }
}
const time = (at?: number) => (at ? new Date(at).toLocaleString() : "No receipt");
export function OperatorChecks({ tab }: { tab: TabId }) {
  const spec = checks[tab];
  const records = useChecks((s) => s.records);
  const client = useGatewayStore((s) => s.client);
  const hello = useGatewayStore((s) => s.hello);
  const connected = useGatewayStore((s) => s.status === "connected");
  const [now, tick] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [message, say] = useState("");
  const [open, show] = useState(false);
  useEffect(() => {
    const t = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    show(false);
    say("");
  }, [client]);
  if (!spec) return null;
  const latest = records[spec.read];
  const supported = hello?.features?.methods?.includes(spec.read) === true;
  const needsRecheck = spec.action?.some((method) => {
    const result = records[method];
    return (
      result?.state === "accepted" &&
      (!latest || result.order > latest.order || result.at > latest.at)
    );
  });
  const stale = !connected || !supported || Boolean(latest && now - latest.at > 300000);
  const state = !connected
    ? "Disconnected"
    : !supported
      ? "Check unavailable"
      : needsRecheck
        ? "Recheck after change"
        : !latest
          ? "No receipt yet"
          : stale
            ? "Stale"
            : latest.state === "accepted"
              ? "Read confirmed"
              : latest.state;
  const check = async () => {
    if (!connected || !supported || !client || busy) return;
    setBusy(true);
    say("");
    try {
      const result = await client.request(spec.read, spec.params ?? {}, { timeoutMs: 10000 });
      if (useGatewayStore.getState().client === client)
        say(
          result &&
            typeof result === "object" &&
            !("ok" in result && result.ok === false) &&
            !("valid" in result && result.valid === false)
            ? "Received a new read. Refresh the panel separately to replace its data."
            : "The gateway reported an incomplete or invalid result.",
        );
    } catch {
      if (useGatewayStore.getState().client === client)
        say("Read failed. Check access and connectivity before retrying.");
    } finally {
      setBusy(false);
    }
  };
  const related = navItem(spec.related);
  return (
    <div className="shrink-0 border-b border-line flex items-center justify-between px-4 gap-2 text-xs">
      <span className="truncate text-muted-foreground">
        {spec.owner} · {state}
      </span>
      <Dialog open={open} onOpenChange={show}>
        <DialogTrigger asChild>
          <button type="button" className="text-link min-h-9 shrink-0">
            Connection and checks
          </button>
        </DialogTrigger>
        <DialogContent className="max-h-[85dvh] overflow-y-auto [overflow-wrap:anywhere]">
          <DialogTitle>{navItem(tab)?.label} checks</DialogTitle>
          <DialogDescription>
            {spec.owner} · {host(client?.url)} · {connected ? "Connected" : "Disconnected"}
          </DialogDescription>
          <div className="text-sm space-y-1">
            <p>Gateway role · {hello?.auth?.role ?? "Not reported"}</p>
            <p>Granted scope · {hello?.auth?.scopes?.join(", ") || "Not reported"}</p>
            <p className="text-xs text-muted-foreground">
              This session only. A successful status read confirms the gateway replied. Service use
              and account activity require separate receipts.
            </p>
          </div>
          <div className="rounded-lg border p-3 text-sm space-y-1">
            <p className="font-medium">
              {state} · {spec.read}
            </p>
            <p>Last successful read · {time(latest?.lastSuccess)}</p>
            {latest && (
              <p>
                Last attempt · {time(latest.at)} · {latest.duration} ms
              </p>
            )}
            {spec.action?.map(
              (method) =>
                records[method] && (
                  <p key={method}>
                    {method} · {records[method].state} · {time(records[method].at)}
                  </p>
                ),
            )}
            {needsRecheck && (
              <p>
                A change was accepted after the last check. Read the current status before relying
                on it.
              </p>
            )}
            {stale && (
              <p>
                Refresh after reconnecting and confirm the required permission. Older records may be
                out of date.
              </p>
            )}
          </div>
          <p className="text-sm">{spec.repair}</p>
          <p className="text-sm text-muted-foreground">{spec.impact}</p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || !connected || !supported} onClick={() => void check()}>
              {busy ? "Checking…" : "Run read-only check"}
            </Button>
            {related && (
              <Button
                variant="outline"
                onClick={() => {
                  show(false);
                  useUIStore.getState().setActiveTab(spec.related);
                }}
              >
                Open {related.label}
              </Button>
            )}
          </div>
          <details className="text-xs">
            <summary className="cursor-pointer">Review support summary</summary>
            <pre className="whitespace-pre-wrap my-2">
              {supportSummary(tab, records, connected, supported)}
            </pre>
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    supportSummary(tab, records, connected, supported),
                  );
                  say("Summary copied.");
                } catch {
                  say("Clipboard unavailable. Select the summary to copy it.");
                }
              }}
            >
              Copy summary
            </Button>
          </details>
          <p role="status" className="text-sm">
            {message}
          </p>
        </DialogContent>
      </Dialog>
    </div>
  );
}
