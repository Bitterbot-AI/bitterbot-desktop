import type { ReactNode } from "react";
import type { ComputeMeshSnapshot } from "../../../../../src/compute/mesh-types";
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
export function Stamp({ at }: { at: number }) {
  return <time dateTime={new Date(at).toISOString()}>{formatStamp(at)}</time>;
}

export function BatchRecords({
  batch: b,
  children,
}: {
  batch: ComputeMeshSnapshot["batches"][number];
  children: ReactNode;
}) {
  return (
    <>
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
          {b.workflow
            ? "Automatic workflow · Free community compute"
            : b.agentDonation
              ? "Automatic public sources"
              : b.policyVersion === 1
                ? "Approved pool inputs"
                : "Legacy or unknown"}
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
            Partial work. Completed parts may remain with their operators. Check outstanding
            receipts before resubmitting.
          </p>
        )}
        {children}
      </details>
    </>
  );
}
