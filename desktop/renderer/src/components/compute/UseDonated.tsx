import { useEffect, useState } from "react";
import { useGatewayStore } from "../../stores/gateway-store";
import { Button } from "../ui/button";

type Snapshot = {
  hash?: string;
  baseHash?: string;
  config?: { compute?: { autoUseWorkflows?: boolean; autoUseDonated?: boolean } };
};
export function UseDonated({ onClose }: { onClose: () => void }) {
  const request = useGatewayStore((s) => s.request);
  const [hash, setHash] = useState("");
  const [workflow, setWorkflow] = useState(false);
  const [research, setResearch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void request<Snapshot>("config.get", {})
      .then((snapshot) => {
        if (!active) return;
        const version = snapshot.hash ?? snapshot.baseHash;
        if (!version || !snapshot.config) throw Error();
        setHash(version);
        setResearch(snapshot.config.compute?.autoUseDonated === true);
        setWorkflow(snapshot.config.compute?.autoUseWorkflows === true);
      })
      .catch(() => {
        if (active) setError("Could not read Compute settings. Reconnect and try again.");
      });
    return () => {
      active = false;
    };
  }, [request]);
  async function save() {
    if (!hash || busy || saved) return;
    setBusy(true);
    try {
      const result = await request<{ ok?: boolean }>("config.patch", {
        baseHash: hash,
        raw: JSON.stringify({
          p2p: { enabled: true },
          compute: { enabled: true, autoUseWorkflows: workflow, autoUseDonated: research },
        }),
      });
      if (result?.ok !== true) throw Error();
      setSaved(true);
    } catch {
      setError("Could not confirm the change. Reopen Compute to check your settings.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      aria-label="Donated compute permissions"
      className="max-w-2xl space-y-4 rounded-xl border border-line bg-card p-5 text-sm"
    >
      <h2 className="text-lg font-semibold">Use donated compute</h2>
      <p>
        Enable P2P discovery and Compute to request free help from the community. This may restart
        the gateway. It does not sign you up to host or authorize spending.
      </p>
      <p>Operators can read what you send. Leave both options off to review each batch yourself.</p>
      <fieldset className="space-y-3" disabled={!hash || busy || saved}>
        <legend className="font-medium">Allow automatic requests in owner chats</legend>
        <label className="flex items-start gap-3">
          <input
            className="mt-1"
            type="checkbox"
            checked={workflow}
            onChange={(e) => setWorkflow(e.target.checked)}
          />
          <span>
            Complex workflows
            <span className="block text-muted-foreground">
              Share eligible numbers and short labels for planning, simulations and matching.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input
            className="mt-1"
            type="checkbox"
            checked={research}
            onChange={(e) => setResearch(e.target.checked)}
          />
          <span>
            Research
            <span className="block text-muted-foreground">
              Share public search excerpts for grouping on donated GPUs.
            </span>
          </span>
        </label>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {saved && (
        <p role="status">
          Saved. Once connected, open Use another computer to find donated compute.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!saved && (
          <Button disabled={!hash || busy} onClick={() => void save()}>
            {busy ? "Saving…" : "Enable P2P and save"}
          </Button>
        )}
        <Button disabled={busy} variant="outline" onClick={onClose}>
          {saved ? "Open Compute" : "Cancel"}
        </Button>
      </div>
    </section>
  );
}
