import { Cpu, Pause, Play, Server } from "lucide-react";
import type { SoapboxStatus } from "../../../../../src/infra/soapbox-client";
import { Button } from "../ui/button";
import { HostPolicyForm } from "./HostPolicyForm";

type Worker = NonNullable<SoapboxStatus["nodes"]>[number];

function readiness({ online, operator_paused, offer }: Worker) {
  if (!online) return "Offline";
  if (operator_paused) return "Paused by operator";
  if (offer.paused)
    return offer.gpu_unavailable_reason === "Checking sandbox and runtime readiness"
      ? "Checking readiness"
      : "Waiting for resources";
  return "Reporting capacity";
}

function memory(mib: number) {
  return mib >= 1024
    ? (mib / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 }) + " GiB"
    : mib + " MiB";
}

export function WorkerPanel({
  snapshot,
  busy,
  pause,
}: {
  snapshot: SoapboxStatus;
  busy: boolean;
  pause: (id: string, paused: boolean) => void;
}) {
  const nodes = snapshot.nodes ?? [];
  const owner = snapshot.principal;
  const operator = snapshot.local_operator || owner?.roles.includes("worker");
  return (
    <section
      aria-label="Workers"
      className="min-w-0 divide-y divide-line rounded-xl border border-line bg-card"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <Server className="size-4 text-ink-secondary" aria-hidden="true" />
          {operator ? "Your workers" : "Participating workers"}
        </h2>
        {nodes.length > 0 && (
          <span className="text-sm tabular-nums text-ink-secondary">
            {nodes.filter((n) => n.online).length} of {nodes.length} online
          </span>
        )}
      </header>
      {snapshot.local_operator && snapshot.host?.version === 1 && (
        <HostPolicyForm
          key={snapshot.host.device + JSON.stringify(snapshot.host.policy)}
          host={snapshot.host}
          disabled={busy || !!snapshot.work_disabled}
        />
      )}
      {operator && (
        <p className="px-4 py-3 text-xs text-ink-secondary">
          {snapshot.host
            ? "Pausing stops current work and blocks new jobs."
            : "Pausing blocks new work. Running jobs may finish. Check recent jobs for activity."}
        </p>
      )}
      {!nodes.length && (
        <p className="p-4 text-sm text-ink-secondary">
          {operator
            ? "No workers registered. Open Advanced to check this device."
            : "No workers registered. Jobs need a worker with matching resources and access."}
        </p>
      )}
      {nodes.map((node) => {
        const { offer } = node;
        const status =
          snapshot.host?.reason && !node.operator_paused ? "Contribution on hold" : readiness(node);
        const ready = status === "Reporting capacity";
        const checking = offer.gpu_unavailable_reason === "Checking sandbox and runtime readiness";
        const canPause =
          owner?.roles.includes("admin") ||
          (owner?.id === node.id && owner.roles.includes("worker"));
        return (
          <article key={node.id} className="space-y-4 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-semibold">{node.id}</h3>
                <p
                  className={`mt-1 flex items-center gap-1.5 text-xs font-medium ${ready ? "text-success" : "text-ink-secondary"}`}
                >
                  <span className="size-2 rounded-full bg-current" />
                  {node.online && !ready ? `Online · ${status}` : status}
                </p>
              </div>
              {canPause && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || (snapshot.work_disabled && node.operator_paused)}
                  onClick={() => pause(node.id, !node.operator_paused)}
                >
                  {node.operator_paused ? (
                    <Play aria-hidden="true" />
                  ) : (
                    <Pause aria-hidden="true" />
                  )}
                  {snapshot.host
                    ? node.operator_paused
                      ? "Resume"
                      : "Pause"
                    : node.operator_paused
                      ? "Resume new work"
                      : "Pause new work"}
                </Button>
              )}
            </div>
            {node.online && !node.operator_paused && checking && (
              <p className="text-ink-secondary">
                Checking isolation and warming the model. Work starts when checks pass.
              </p>
            )}
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <span className="inline-flex items-center gap-1.5">
                <Cpu size={16} className="text-ink-secondary" aria-hidden="true" />
                {offer.cpu_threads} CPU {offer.cpu_threads === 1 ? "slot" : "slots"}
              </span>
              <span>{memory(offer.memory_mib)} RAM limit</span>
              <span>
                {offer.isolation === "docker_v1"
                  ? "Isolated jobs · network disabled"
                  : offer.paused
                    ? "Isolation not ready · new work blocked"
                    : "Shared host · development only"}
              </span>
            </div>
            {offer.hardware?.map((gpu) => (
              <div key={gpu.uuid} className="space-y-2 rounded-xl bg-muted/50 p-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-medium">{gpu.name}</span>
                  <span className="tabular-nums text-ink-secondary">
                    {gpu.utilization_pct}% busy · {gpu.temperature_c}°C
                  </span>
                </div>
                <div
                  className="h-1.5 overflow-hidden rounded-full bg-brand/15"
                  role="meter"
                  aria-label={gpu.name + " GPU utilization"}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={gpu.utilization_pct}
                >
                  <div
                    className="h-full rounded-full bg-brand"
                    style={{ width: Math.min(100, Math.max(0, gpu.utilization_pct)) + "%" }}
                  />
                </div>
                <p className="text-xs text-ink-secondary">
                  {memory(gpu.memory_free_mib)} free of {memory(gpu.memory_total_mib)} GPU memory
                </p>
              </div>
            ))}
            {offer.runtime && (
              <p>
                {offer.runtime.model} · Ollama {offer.runtime.version} ·{" "}
                {offer.gpu_observed
                  ? offer.isolation === "docker_v1"
                    ? "GPU probe passed"
                    : "Fully GPU resident"
                  : "GPU unavailable"}
              </p>
            )}
            {offer.gpu_unavailable_reason && !checking && (
              <p className="text-sm text-warning">GPU waiting · {offer.gpu_unavailable_reason}</p>
            )}
            <p className="text-xs text-ink-secondary">
              {offer.modes.map((mode) => mode[0]?.toUpperCase() + mode.slice(1)).join(" · ")} ·
              Worker-reported measurements
            </p>
          </article>
        );
      })}
    </section>
  );
}
