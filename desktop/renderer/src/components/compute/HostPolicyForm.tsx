import { useState } from "react";
import type { HostPolicy, SoapboxHost } from "../../../../../src/infra/soapbox-client";
import { useGatewayStore } from "../../stores/gateway-store";
import { Button } from "../ui/button";

const reasons: Record<string, string> = {
  paused: "Paused by operator",
  signal_missing: "Waiting for current activity and power readings",
  waiting_for_idle_ac: "Waiting for inactivity and AC power",
  daily_limit: "Daily contribution limit reached",
};
const field = "mt-1 block w-full rounded-md border border-line bg-background px-3 py-2";
export function HostPolicyForm({ host, disabled }: { host: SoapboxHost; disabled: boolean }) {
  const request = useGatewayStore((s) => s.request);
  const [policy, set] = useState<HostPolicy>(host.policy);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  function patch(value: Partial<HostPolicy>) {
    set({ ...policy, ...value });
    setMessage("");
  }
  return (
    <form
      className="space-y-3 p-4 text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        if (saving || disabled || !policy.name.trim()) return;
        setSaving(true);
        try {
          const saved = await request<SoapboxHost>("soapbox.host.policy", policy);
          set(saved.policy);
          setMessage("Device settings saved.");
        } catch {
          setMessage("Settings unconfirmed. Refresh to check the operator.");
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">This device</h3>
        <p className="text-xs text-ink-secondary">
          {host.reason
            ? (reasons[host.reason] ?? "Waiting for permission")
            : host.busy
              ? "Work in progress"
              : "Contribution allowed"}
        </p>
      </div>
      <fieldset disabled={disabled || saving} className="space-y-3">
        <label className="block">
          Device name
          <input
            className={field}
            required
            maxLength={48}
            value={policy.name}
            onChange={(e) => patch({ name: e.target.value })}
          />
        </label>
        <p className="break-all text-xs text-ink-secondary">
          Approved private peers can see this name and ID · {host.device}
        </p>
        <label className="flex items-start gap-2 font-medium">
          <input
            className="mt-1"
            type="checkbox"
            checked={policy.idle_only}
            onChange={(e) => patch({ idle_only: e.target.checked })}
          />
          Contribute only while idle and plugged in
        </label>
        {policy.idle_only && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label>
                Idle minutes
                <input
                  type="number"
                  min={1}
                  max={120}
                  required
                  className={field}
                  value={policy.idle_minutes || ""}
                  onChange={(e) => patch({ idle_minutes: Number(e.target.value) })}
                />
              </label>
              <label>
                Minutes per day
                <input
                  type="number"
                  min={1}
                  max={1440}
                  required
                  className={field}
                  value={policy.daily_minutes || ""}
                  onChange={(e) => patch({ daily_minutes: Number(e.target.value) })}
                />
              </label>
            </div>
            <p className="text-xs text-ink-secondary">
              Activity, battery power or missing readings stop work. Only inactivity duration and
              power status are checked locally. Budget resets at midnight UTC.
            </p>
            <p className="text-xs">
              {Math.floor(host.used_seconds / 60)}m {host.used_seconds % 60}s reserved today in
              five-second blocks
            </p>
          </>
        )}
        <p className="text-xs text-ink-secondary">
          Saving settings can stop current work and invalidates previous device selections.
        </p>
        <Button
          type="submit"
          size="sm"
          disabled={
            saving ||
            disabled ||
            !policy.name.trim() ||
            JSON.stringify(policy) === JSON.stringify(host.policy)
          }
        >
          Save device settings
        </Button>
      </fieldset>
      {message && <p role="status">{message}</p>}
    </form>
  );
}
