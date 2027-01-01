import { Globe } from "lucide-react";
import { Button } from "../ui/button";

export function NetworkSharing({
  enabled,
  disabled,
  onChange,
  onSell,
}: {
  enabled: boolean;
  disabled: boolean;
  onChange: (enabled: boolean) => void;
  onSell?: () => void;
}) {
  return (
    <section
      aria-label="Network sharing"
      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-card p-4"
    >
      <div className="max-w-xl space-y-1">
        <h3 className="flex items-center gap-2 font-medium">
          <Globe className="size-4" aria-hidden="true" />
          Community pool · {enabled ? "Donations on" : "Donations off"}
        </h3>
        <p className="text-sm text-ink-secondary">
          {enabled
            ? "Any mesh peer can submit free hash or embedding jobs within your worker limits. Stop donating to withdraw network access. Individual grants stay in place."
            : "Let anyone on the mesh run free, isolated hash and embedding jobs here. Your private pool stays restricted. Set idle-only sharing and limits in the worker controls."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={disabled}
          variant={enabled ? "outline" : "default"}
          onClick={() => onChange(!enabled)}
        >
          {enabled ? "Stop donating" : "Donate to the network"}
        </Button>
        {onSell && (
          <Button disabled={disabled} variant="outline" onClick={onSell}>
            Sell compute · Test USDC
          </Button>
        )}
      </div>
    </section>
  );
}
