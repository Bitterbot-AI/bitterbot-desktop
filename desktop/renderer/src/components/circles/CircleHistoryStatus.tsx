import { useEffect, useRef, useState } from "react";
import { useCirclesStore, type CanvasHistoryStatus } from "../../stores/circles-store";
import { useGatewayStore } from "../../stores/gateway-store";

function description(status: CanvasHistoryStatus): string {
  if (status.state === "checked") return "Available canvas history checked.";
  if (status.state === "pending") return "Loading earlier canvas changes…";
  if (status.reason === "rate_limited") return "History loading will resume shortly.";
  if (status.state === "waiting") return "Waiting for a connection to a member. We’ll keep trying.";
  if (status.reason === "expired")
    return "Changes more than 30 days old can’t be loaded yet. This canvas may be incomplete.";
  if (status.reason === "outdated_peer")
    return "A member needs to update Bitterbot before more history can load.";
  if (status.reason === "membership")
    return "Some earlier changes are unavailable with the current membership.";
  return "Some earlier changes could not be verified. This canvas may be incomplete.";
}

export function CircleHistoryStatus({ circleId, active }: { circleId: string; active: boolean }) {
  const status = useCirclesStore((s) => s.canvasHistoryByCircle[circleId]);
  const retry = useCirclesStore((s) => s.retryCanvasHistory);
  const client = useGatewayStore((s) => s.client);
  const epoch = useRef(0);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    epoch.current += 1;
    setBusy(false);
    setFailed(false);
    return () => {
      epoch.current += 1;
    };
  }, [circleId, client]);
  if (!status) return null;
  const check = async () => {
    const started = epoch.current;
    setBusy(true);
    setFailed(false);
    const ok = await retry(circleId).catch(() => false);
    if (started !== epoch.current) return;
    setBusy(false);
    setFailed(!ok);
  };
  return (
    <div className="border-b px-3 py-2 text-xs text-muted-foreground space-y-1">
      <div className="flex items-start justify-between gap-3">
        <p role="status">{description(status)}</p>
        {active && (
          <button
            type="button"
            disabled={busy || status.state === "pending"}
            onClick={() => void check()}
            className="shrink-0 underline underline-offset-2 disabled:opacity-50"
          >
            {busy ? "Checking…" : "Check again"}
          </button>
        )}
      </div>
      {status.applied > 0 && status.state !== "checked" && (
        <p>{status.applied} earlier changes loaded.</p>
      )}
      {failed && (
        <p role="alert" className="text-destructive">
          Couldn’t check history. Your existing canvas is kept. Try again.
        </p>
      )}
    </div>
  );
}
