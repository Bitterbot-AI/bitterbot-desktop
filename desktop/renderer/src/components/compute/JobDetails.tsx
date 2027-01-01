import { useRef } from "react";
import type { SoapboxJob } from "../../../../../src/infra/soapbox-client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { JobStatus } from "./JobStatus";
import { PaymentPanel } from "./PaymentPanel";

export function JobDetails({
  job,
  busy,
  error,
  connected,
  canFund,
  close,
  returnTo,
  replaceQuote,
  fund,
}: {
  job: SoapboxJob;
  busy: boolean;
  error: string | null;
  connected: boolean;
  canFund: boolean;
  close: () => void;
  returnTo?: HTMLElement | null;
  replaceQuote: () => void;
  fund: () => void;
}) {
  const title = useRef<HTMLDivElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        className="max-w-lg grid-cols-[minmax(0,1fr)] [overflow-wrap:anywhere]"
        onCloseAutoFocus={(event) => {
          if (returnTo?.isConnected) {
            event.preventDefault();
            returnTo.focus();
          }
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          title.current?.focus();
        }}
      >
        <div className="space-y-1 pr-4 outline-none" ref={title} tabIndex={-1}>
          <DialogTitle>Job details</DialogTitle>
          <DialogDescription className="break-all font-mono text-xs">{job.id}</DialogDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <JobStatus status={job.status} />
          {job.attempts != null && (
            <span className="text-xs text-ink-secondary">Attempts · {job.attempts}</span>
          )}
        </div>
        {!connected && (
          <p role="status" className="text-sm text-ink-secondary">
            Reconnect to check this job.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {job.spec?.mode && (
          <p className="text-sm text-ink-secondary">
            {job.spec.mode.kind === "private"
              ? "Private pool · " + job.spec.mode.pool_id
              : job.spec.mode.kind === "collective"
                ? "Collective project · " + job.spec.mode.project_id
                : job.spec.mode.kind === "paid_usdc"
                  ? "Test operator · " + job.spec.mode.operator
                  : "Test credits"}
            . The coordinator can retain inputs even if a job is cancelled or unfunded.
          </p>
        )}
        <PaymentPanel
          job={job}
          busy={busy || !connected}
          canFund={canFund}
          replaceQuote={replaceQuote}
          fund={fund}
        />
        {job.error && <p className="text-sm text-danger">{String(job.error)}</p>}
        {job.result != null && (
          <section>
            <h3 className="mb-2 text-sm font-medium">Result</h3>
            <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-muted p-3 text-xs">
              {JSON.stringify(job.result, null, 2)}
            </pre>
          </section>
        )}
        <p className="text-xs">
          Execution · {job.status} · {job.attempts ?? "Unknown"} attempts ·{" "}
          {job.receipt != null ? "Receipt recorded" : "Receipt unavailable"}. Payment and refund
          status are tracked separately.
        </p>
        {job.receipt != null && (
          <details className="rounded-lg border border-line p-3 text-sm">
            <summary className="cursor-pointer font-medium">Execution receipt</summary>
            <pre className="mt-2 max-h-52 overflow-auto whitespace-pre-wrap break-all text-xs">
              {JSON.stringify(job.receipt, null, 2)}
            </pre>
          </details>
        )}
      </DialogContent>
    </Dialog>
  );
}
