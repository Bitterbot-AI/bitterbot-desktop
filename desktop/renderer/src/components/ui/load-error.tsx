import { AlertCircle } from "lucide-react";

export function LoadError({
  subject,
  detail,
  retry,
  busy,
}: {
  subject: string;
  detail: string;
  retry: () => void;
  busy?: boolean;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-start gap-3 rounded-xl border border-line bg-raised p-4 text-sm"
    >
      <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-danger" />
      <div className="min-w-0 flex-1 basis-36">
        <p className="font-medium text-ink">Couldn’t load {subject}</p>
        <p className="mt-1 text-ink-secondary [overflow-wrap:anywhere]">
          {detail.replace(/^GatewayRequestError:\s*/, "")}
        </p>
      </div>
      <button
        type="button"
        className="min-h-8 rounded-lg border border-control px-3 font-medium text-ink hover:bg-hover disabled:opacity-60"
        disabled={busy}
        onClick={() => retry()}
      >
        {busy ? "Retrying…" : "Retry"}
      </button>
    </div>
  );
}
