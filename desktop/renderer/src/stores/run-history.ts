import { create } from "zustand";
import { useChatStore } from "./chat-store";
import { useGatewayStore } from "./gateway-store";
import { localKey } from "./session-runs";
import { useUIStore } from "./ui-store";

export interface Receipt {
  source?: "schedule";
  version?: string;
  runId: string;
  sessionKey: string;
  mode: "standard" | "draft" | "review";
  state: "started" | "reply" | "failed" | "stopped" | "check";
  project: boolean;
  seen: boolean;
  started: number;
  tools: number;
  errors: number;
  images: number;
}
type Filters = { project: string; source: string; owner: string; output: string; state: string };
export const defaults: Filters = { project: "", source: "", owner: "", output: "", state: "" };
export const useRunHistory = create<{
  runs: Receipt[];
  stale: boolean;
  filters: Filters;
  expanded: boolean;
  focusId: string;
}>(() => ({ runs: [], stale: false, filters: defaults, expanded: false, focusId: "" }));
let generation = 0;
export async function refreshReceipts() {
  const gw = useGatewayStore.getState();
  const token = ++generation;
  if (
    gw.status !== "connected" ||
    !gw.hello?.features?.methods?.includes("chat.receipts") ||
    (gw.hello?.auth?.scopes && !gw.hello.auth.scopes.includes("operator.admin"))
  ) {
    useRunHistory.setState({ runs: [], stale: false });
    return;
  }
  try {
    const result = await gw.request<{ runs: Receipt[] }>("chat.receipts", {});
    if (gw.client !== useGatewayStore.getState().client || token !== generation) return;
    if (!Array.isArray(result?.runs)) throw Error("Invalid run list");
    useRunHistory.setState({ runs: result.runs, stale: false });
    const chat = useChatStore.getState();
    const visible = result.runs.find(
      (r) =>
        !r.seen &&
        r.state === "reply" &&
        localKey(r.sessionKey) === chat.sessionKey &&
        !!chat.runMessages[r.runId],
    );
    if (
      visible &&
      useUIStore.getState().activeTab === "chat" &&
      !chat.passage &&
      document.visibilityState === "visible"
    )
      void markSeen(visible);
  } catch {
    if (gw.client === useGatewayStore.getState().client && token === generation)
      useRunHistory.setState({ stale: true, runs: [] });
  }
}
export async function markSeen(run: Receipt) {
  const gateway = useGatewayStore.getState();
  try {
    const reply = await gateway.request<{ ok: boolean }>("chat.receipt.mark", {
      sessionKey: run.sessionKey,
      runId: run.runId,
      mark: "seen",
    });
    if (gateway.client !== useGatewayStore.getState().client || !reply.ok) return;
    ++generation;
    useRunHistory.setState((s) => ({
      runs: s.runs.map((r) =>
        r.runId === run.runId && r.sessionKey === run.sessionKey ? { ...r, seen: true } : r,
      ),
    }));
  } catch {
    /* Keep the item available until the gateway acknowledges it. */
  }
}
