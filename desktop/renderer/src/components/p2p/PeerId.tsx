import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

export function PeerId({ id }: { id: string }) {
  const [copied, setCopied] = useState("");
  if (!id) return <>—</>;
  return (
    <div className="flex min-w-0 items-center gap-1">
      <code className="min-w-0 select-all break-all text-xs" title={id}>
        {id}
      </code>
      <button
        type="button"
        className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-secondary hover:bg-hover hover:text-ink"
        title="Copy peer ID"
        aria-label={copied === id ? "Copied peer ID" : "Copy peer ID"}
        onBlur={() => setCopied("")}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(id);
            setCopied(id);
            toast.success("Peer ID copied");
          } catch {
            toast.error("Couldn’t copy. Select the peer ID to copy it manually.");
          }
        }}
      >
        {copied === id ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
      </button>
    </div>
  );
}
