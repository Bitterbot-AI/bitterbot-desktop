import { useState } from "react";
import type { ComputeMeshSnapshot } from "../../../../../src/compute/mesh-types";
import { PeerId } from "../p2p/PeerId";
import { Button } from "../ui/button";

type Grant = Pick<ComputeMeshSnapshot["permissions"][number], "peerId" | "pools" | "projects">;
type AccessProps = {
  data: ComputeMeshSnapshot;
  disabled: boolean;
  discovery: boolean;
  grant: (payload: Grant) => void;
  revoke: (peerId: string) => void;
};

function scopes({ pools, projects }: Pick<Grant, "pools" | "projects">) {
  return [
    ...pools.map((id) => ({ value: "private:" + id, label: "Pool · " + id })),
    ...projects.map((id) => ({ value: "collective:" + id, label: "Project · " + id })),
  ];
}

export function PeerAccess(props: AccessProps) {
  const { data, discovery, disabled, revoke } = props;
  const visible = new Set(data.peers.map((peer) => peer.peerId));
  return (
    <>
      {data.peerId && (
        <div className="flex flex-wrap items-center gap-x-4 text-sm">
          <span className="text-ink-secondary">Your peer ID</span>
          <PeerId id={data.peerId} />
        </div>
      )}
      <p className="text-sm text-ink-secondary">
        {data.hosting
          ? "Incoming access lets a peer submit free jobs to your pool. Revoking it cannot recall copies already sent. To use their resources, they must approve your peer ID separately."
          : "To run a batch, ask an operator to approve your peer ID for a pool or project. Hosting requires a local coordinator."}
      </p>
      {discovery && !data.peers.length && (
        <p className="rounded-xl border border-line p-4 text-sm">
          No compute peers found. Check that both nodes have P2P enabled and support Compute.
        </p>
      )}
      {data.peers.map((peer) => (
        <AccessRow key={peer.peerId} peer={peer} {...props} />
      ))}
      {data.permissions
        .filter((g) => !visible.has(g.peerId))
        .map((g) => (
          <article key={g.peerId} className="space-y-2 rounded-xl border border-line bg-card p-4">
            <PeerId id={g.peerId} />
            <p className="text-sm text-ink-secondary">
              Offline · {g.enabled ? "Access granted" : "Access disabled"} ·{" "}
              {scopes(g)
                .map((s) => s.label)
                .join(", ")}
            </p>
            <Button variant="outline" disabled={disabled} onClick={() => revoke(g.peerId)}>
              Revoke offline peer
            </Button>
          </article>
        ))}
    </>
  );
}

// Scope choices are intentionally local to a single identified peer.
function AccessRow({
  peer,
  data,
  disabled,
  discovery,
  grant,
  revoke,
}: AccessProps & { peer: ComputeMeshSnapshot["peers"][number] }) {
  const [choice, setChoice] = useState("");
  const permitted = data.permissions.find((p) => p.peerId === peer.peerId);
  const options = scopes(data);
  const selected = options.find((option) => option.value === choice);
  const current = permitted?.enabled
    ? scopes(permitted)
        .map((s) => s.label)
        .join(", ")
    : "";
  const replacing = peer.admitted || Boolean(current);
  const [mode, id] = selected?.value.split(":") ?? [];
  return (
    <article
      aria-label={peer.peerId}
      className="space-y-3 rounded-xl border border-line bg-card p-4"
    >
      <PeerId id={peer.peerId} />
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className={discovery && peer.accepting ? "text-success" : "text-ink-secondary"}>
          {!discovery
            ? "Last known capacity"
            : peer.accepting
              ? "Reporting capacity"
              : "Discovery only"}
        </span>
        <span>
          {peer.cpuSlots} CPU · {peer.gpuSlots} GPU · {peer.memoryMib} MiB
        </span>
      </p>
      {data.hosting && (
        <div className="space-y-3 border-t border-line pt-3">
          <p className="text-sm text-ink-secondary">
            {replacing
              ? "Access granted" + (current ? " · " + current : "")
              : "No local access granted"}
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="block min-w-0 max-w-sm flex-auto basis-48 text-sm">
              Scope to share
              <select
                aria-label="Scope to share"
                className="mt-1 block h-9 w-full min-w-0 rounded-lg border border-control bg-background px-2 text-sm"
                value={selected?.value ?? ""}
                disabled={disabled || !discovery || !options.length}
                onChange={(e) => setChoice(e.target.value)}
              >
                <option value="">
                  {options.length ? "Choose a pool or project" : "No scopes available"}
                </option>
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <Button
              variant="outline"
              disabled={disabled || !discovery || !selected || !id}
              onClick={() => {
                if (id) {
                  grant({
                    peerId: peer.peerId,
                    pools: mode === "private" ? [id] : [],
                    projects: mode === "collective" ? [id] : [],
                  });
                  setChoice("");
                }
              }}
            >
              {replacing ? "Replace access" : "Grant selected scope"}
            </Button>
            {(replacing || permitted) && (
              <Button
                variant="ghost"
                className="text-danger"
                disabled={disabled}
                onClick={() => revoke(peer.peerId)}
              >
                Revoke access
              </Button>
            )}
          </div>
          {replacing && selected && (
            <p className="text-sm text-warning">
              Replacing access removes the previous permissions and grants only {selected.label}.
            </p>
          )}
        </div>
      )}
    </article>
  );
}
