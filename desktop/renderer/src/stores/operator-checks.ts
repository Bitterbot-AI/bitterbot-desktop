import { create } from "zustand";
import type { TabId } from "./ui-store";

type CheckSpec = {
  read: string;
  action?: string[];
  owner: string;
  repair: string;
  impact: string;
  related: TabId;
  params?: Record<string, unknown>;
};
export const checks: Partial<Record<TabId, CheckSpec>> = {
  agents: {
    read: "agents.list",
    action: ["agents.files.set"],
    owner: "Agent workspace",
    repair:
      "Check the selected agent and its workspace. Confirm the model account before retrying a turn.",
    impact: "Saved files affect future requests.",
    related: "models",
  },
  skills: {
    read: "skills.status",
    action: ["skills.update", "skills.incoming.accept"],
    owner: "Skill administrator",
    repair: "Review missing requirements and the local validation gate.",
    impact: "Adoption depends on validation and rollout state.",
    related: "guards",
  },
  connectors: {
    read: "mcp.list",
    action: ["mcp.add", "mcp.update", "mcp.refresh", "mcp.signOut", "mcp.remove"],
    owner: "Connector administrator",
    repair: "Check the endpoint and transport. Reconnect with the narrowest access needed.",
    impact: "Changing a grant affects future tool calls.",
    related: "guards",
  },
  curiosity: {
    read: "curiosity.list",
    owner: "Learning service",
    repair: "Check the agent's learning settings.",
    impact: "Observations may predate a settings change.",
    related: "dreams",
  },
  dreams: {
    read: "dream.status",
    owner: "Learning service",
    repair: "Check the last cycle and model access.",
    impact: "A status read does not start a cycle.",
    related: "models",
  },
  models: {
    read: "models.auth.list",
    action: ["models.auth.test", "models.auth.set", "models.auth.delete"],
    owner: "Model account",
    repair:
      "Test the replacement key before saving. Confirm the selected account, then revoke the old credential at its provider.",
    impact: "Changing a key affects future requests using this profile.",
    related: "agents",
  },
  usage: {
    read: "usage.ledger.summary",
    params: { days: 1 },
    owner: "Usage ledger",
    repair: "Check model pricing coverage and the reporting period.",
    impact: "Model estimates and provider reports are independent of wallet payments.",
    related: "wallet",
  },
  channels: {
    read: "channels.status",
    params: { probe: false },
    action: ["channels.update", "channels.logout"],
    owner: "Channel account",
    repair: "Check the affected account. Use its connection test or pair it again if signed out.",
    impact: "Logging out can interrupt incoming messages. The status check sends no test message.",
    related: "logs",
  },
  nodes: {
    read: "node.list",
    action: ["node.pair.approve", "node.pair.reject"],
    owner: "Device owner",
    repair:
      "Match the pairing request to the physical device. Remove obsolete access before pairing again.",
    impact: "Pairing allows the listed device capabilities.",
    related: "guards",
  },
  p2p: {
    read: "skills.network",
    owner: "Peer network",
    repair: "Check the sidecar and the time of the last census.",
    impact:
      "Changing mesh participation may require a restart. Compute sharing has separate controls.",
    related: "compute",
  },
  compute: {
    read: "soapbox.status",
    owner: "Compute operator",
    repair: "Check enrollment, executable and provider limits separately from mesh peers.",
    impact: "Check receipts for accepted work before revoking access.",
    related: "p2p",
  },
  wallet: {
    read: "wallet.getConfig",
    owner: "Wallet owner",
    repair: "Confirm the network and compare the transaction reference with Activity.",
    impact: "A balance change alone cannot establish settlement or permission.",
    related: "spendGrants",
  },
  spendGrants: {
    read: "spendGrant.list",
    action: ["spendGrant.set", "spendGrant.revoke"],
    owner: "Spending approver",
    repair: "Check payee, expiry, remaining allowance and pending requests.",
    impact: "Revoking a grant affects future decisions. Check pending payments separately.",
    related: "wallet",
  },
  guards: {
    read: "guards.status",
    action: ["guards.clear_strikes", "guards.promote_candidate"],
    owner: "Policy owner",
    repair: "Inspect the affected rule and its recent failures before clearing strikes.",
    impact: "Promoting a rule changes later decisions.",
    related: "logs",
  },
  overview: {
    read: "health",
    owner: "Gateway operator",
    repair: "Check the failed service in Logs. Verify health after recovery.",
    impact: "A restart interrupts active connections.",
    related: "logs",
  },
  config: {
    read: "config.get",
    action: ["config.patch", "config.apply"],
    owner: "Configuration administrator",
    repair: "Compare the saved revision before applying changes. Check health after reconnecting.",
    impact:
      "Raw apply can restart the gateway. Unsaved text remains in this app until discarded or the gateway changes.",
    related: "overview",
  },
  logs: {
    read: "logs.tail",
    params: { limit: 1 },
    owner: "Gateway operator",
    repair: "Filter around the failure time. Share only the diagnostic summary.",
    impact: "This summary excludes log messages and connection details.",
    related: "overview",
  },
  management: {
    read: "management.census",
    owner: "Network administrator",
    repair:
      "Check management access and census freshness. The embedded page connects independently.",
    impact: "This check reads the census only.",
    related: "overview",
  },
};
export type CheckOutcome =
  | "accepted"
  | "refused"
  | "timeout"
  | "disconnected"
  | "invalid"
  | "unavailable";
export type Observation = {
  at: number;
  state: CheckOutcome;
  lastSuccess?: number;
  duration: number;
  order: number;
};
const allowed = new Set(Object.values(checks).flatMap((c) => [c.read, ...(c.action ?? [])]));
export const useChecks = create<{ records: Record<string, Observation>; since: number }>(() => ({
  records: {},
  since: Date.now(),
}));
export function clearChecks() {
  useChecks.setState({ records: {}, since: Date.now() });
}
export function observe(
  method: string,
  state: CheckOutcome,
  order: number,
  duration: number,
  at = Date.now(),
) {
  if (!allowed.has(method)) return;
  useChecks.setState(({ records }) => {
    const previous = records[method];
    if (previous && previous.order > order) return { records };
    return {
      records: {
        ...records,
        [method]: {
          at,
          state,
          lastSuccess: state === "accepted" ? at : previous?.lastSuccess,
          duration: Math.max(0, Math.round(duration)),
          order,
        },
      },
    };
  });
}
export function checkOutcome(
  payload: unknown,
  error?: { kind?: string; code?: string | null },
): CheckOutcome {
  if (error) {
    if (error.kind === "timeout") return "timeout";
    if (error.kind === "disconnect") return "disconnected";
    return error.code === "UNAVAILABLE" ? "unavailable" : "refused";
  }
  if (!payload || typeof payload !== "object") return "unavailable";
  if (("ok" in payload && payload.ok === false) || ("valid" in payload && payload.valid === false))
    return "invalid";
  return "accepted";
}
export function supportSummary(
  tab: TabId,
  records: Record<string, Observation>,
  connected: boolean,
  supported: boolean,
) {
  const spec = checks[tab];
  const lines = spec
    ? [spec.read, ...(spec.action ?? [])].flatMap((method) => {
        const r = records[method];
        return r
          ? [
              {
                method,
                at: r.at,
                lastSuccess: r.lastSuccess,
                state: r.state,
                durationMs: r.duration,
              },
            ]
          : [];
      })
    : [];
  return JSON.stringify({ panel: tab, connected, supported, checks: lines }, null, 2);
}
