import { CheckCircle2, CircleAlert, RefreshCw } from "lucide-react";
import { useState, useEffect, useCallback } from "react";
import type { SoapboxReadiness } from "../../../../../src/infra/soapbox-setup-types";
import { useGatewayStore } from "../../stores/gateway-store";
import { Button } from "../ui/button";

export function ReadinessSummary({ report }: { report: SoapboxReadiness }) {
  const failures = report.checks.filter((c) => !c.ok);
  return (
    <div className="space-y-2 text-sm">
      <div className="flex items-center gap-2 font-medium">
        {report.ready ? (
          <CheckCircle2 className="size-4 text-brand" aria-hidden="true" />
        ) : (
          <CircleAlert className="size-4 text-muted-foreground" aria-hidden="true" />
        )}
        {report.ready
          ? "GPU hosting prerequisites detected"
          : "This gateway can use donated compute"}
      </div>
      <p className="text-muted-foreground">
        {report.ready
          ? "Setup will verify an isolated GPU job before sharing."
          : "Receiving free help needs no GPU or wallet. " + failures[0]?.fix}
      </p>
      <details>
        <summary className="cursor-pointer font-medium">
          Hosting checks ({report.checks.length - failures.length}/{report.checks.length})
        </summary>
        <ul className="mt-2 space-y-1.5">
          {report.checks.map(({ label, ok, fix }) => (
            <li key={label} className="flex items-start gap-2">
              {ok ? (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" aria-label="Detected" />
              ) : (
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-label="Needs attention" />
              )}
              <span>
                {label}
                {!ok && <span className="block text-xs text-muted-foreground">{fix}</span>}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

export function HostReadiness({ locked }: { locked: boolean }) {
  const request = useGatewayStore((s) => s.request);
  const [report, setReport] = useState<SoapboxReadiness>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    setBusy(true);
    setMessage("");
    try {
      const status = await request<SoapboxReadiness>("soapbox.setup.readiness");
      if (!Array.isArray(status?.checks)) throw Error();
      setReport(status);
    } catch {
      setReport(undefined);
      setMessage("Could not check the gateway. Reconnect and try again.");
    } finally {
      setBusy(false);
    }
  }, [request]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const open = async () => {
    setBusy(true);
    try {
      await request("soapbox.setup.prerequisites", { confirm: true });
      setMessage("Confirm in the gateway terminal. When it finishes, check again.");
    } catch {
      setMessage("Open a terminal on the gateway and run the command below.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      className="rounded-xl border border-border p-4 space-y-3"
      aria-label="GPU hosting prerequisites"
    >
      {report && <ReadinessSummary report={report} />}
      {report?.installer && (
        <>
          <p className="text-sm">
            Review Docker, Buildx, NVIDIA driver and container toolkit changes on the gateway before
            installing. Docker may restart and interrupt containers. On WSL2, update the driver in
            Windows.
          </p>
          {report.installer === "terminal" && (
            <Button disabled={busy || locked} onClick={() => void open()}>
              Install prerequisites
            </Button>
          )}
          <details open={report.installer === "manual" || Boolean(message)}>
            <summary className="cursor-pointer text-sm">Run in a gateway terminal</summary>
            <code className="break-all text-xs">
              bash ~/.bitterbot/app/current/resources/soapbox/prepare-host.sh
            </code>
          </details>
        </>
      )}
      <Button variant="outline" disabled={busy || locked} onClick={() => void refresh()}>
        <RefreshCw aria-hidden="true" />
        {busy ? "Checking gateway…" : "Check again"}
      </Button>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </section>
  );
}
