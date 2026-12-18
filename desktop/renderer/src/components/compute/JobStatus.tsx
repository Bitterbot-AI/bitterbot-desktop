export function JobStatus({ status }: { status: string }) {
  const tone =
    status === "succeeded"
      ? "bg-success-soft text-success"
      : status === "failed"
        ? "bg-danger/10 text-danger"
        : [
              "running",
              "queued",
              "cancelling",
              "awaiting_payment",
              "payment_review",
              "settlement_pending",
              "refund_pending",
            ].includes(status)
          ? "bg-brand/10 text-brand"
          : "bg-muted text-ink-secondary";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium ${tone}`}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {status === "succeeded"
        ? "Completed"
        : status.charAt(0).toUpperCase() + status.slice(1).replaceAll("_", " ")}
    </span>
  );
}
