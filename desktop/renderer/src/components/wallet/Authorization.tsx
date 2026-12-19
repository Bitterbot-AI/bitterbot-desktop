import { useState } from "react";
import { useGatewayStore } from "../../stores/gateway-store";

type Decision = {
  id: string;
  ts: number;
  origin: string;
  rail: string;
  amountUsd: number;
  reason: string;
  verdict: string;
  outcome: string;
  txHash?: string;
  sessionKey?: string;
  purpose?: string;
};
export function matchCharge(reference: string, amount: number, rows: Decision[]) {
  const matches = rows.filter((d) => d.txHash === reference);
  const d = matches.length === 1 ? matches[0] : null;
  if (
    !reference ||
    !d ||
    d.verdict !== "allow" ||
    d.outcome !== "sent" ||
    !["usdc", "x402"].includes(d.rail) ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    d.amountUsd !== amount
  )
    return null;
  return d;
}
export function Authorization({ reference, amount }: { reference?: string; amount: number }) {
  const client = useGatewayStore((s) => s.client);
  const epoch = useGatewayStore((s) => s.connectionEpoch);
  const hello = useGatewayStore((s) => s.hello);
  const connected = useGatewayStore((s) => s.status === "connected");
  const [state, setState] = useState<{
    epoch: number;
    client: typeof client;
    reference?: string;
    amount: number;
    result: Decision | string;
  } | null>(null);
  const allowed =
    hello?.features?.methods?.includes("review.spends") &&
    (!hello.auth ||
      hello.auth.scopes?.some((s) => s === "operator.admin" || s === "operator.approvals"));
  const value =
    connected &&
    allowed &&
    state?.epoch === epoch &&
    state?.client === client &&
    state?.reference === reference &&
    state?.amount === amount
      ? state?.result
      : null;
  const inspect = async () => {
    if (!reference || !client || !allowed) return;
    const set = (result: Decision | string) =>
      setState({ client, epoch, reference, amount, result });
    set("Looking up payment…");
    try {
      const { decisions } = await client.request<{ decisions: Decision[] }>("review.spends", {
        limit: 100,
      });
      set(
        matchCharge(reference, amount, decisions) ??
          "No unique matching decision in the recent history.",
      );
    } catch {
      set("Payment history unavailable. Check approval access and retry.");
    }
  };
  return (
    <details className="text-xs [overflow-wrap:anywhere]">
      <summary className="cursor-pointer py-1">Payment authority</summary>
      <p>{reference ? "Reference · " + reference : "Transaction reference unavailable"}</p>
      <p>Recorded by the wallet. Final settlement requires a separate receipt.</p>
      {reference &&
        (allowed ? (
          <button
            className="text-link py-2"
            disabled={!connected || value === "Looking up payment…"}
            onClick={() => void inspect()}
          >
            Find authorizing decision
          </button>
        ) : (
          <p>Requires access to payment approvals.</p>
        ))}
      {value &&
        (typeof value === "string" ? (
          <p role="status">{value}</p>
        ) : (
          <div role="status">
            <p>
              {value.rail} · {value.reason} · {new Date(value.ts).toLocaleString()}
            </p>
            <p>
              Decision {value.id} · {value.origin}
            </p>
            <p>
              {value.purpose || "Task purpose unavailable"} ·{" "}
              {value.sessionKey || "No recorded conversation"}
            </p>
          </div>
        ))}
    </details>
  );
}
