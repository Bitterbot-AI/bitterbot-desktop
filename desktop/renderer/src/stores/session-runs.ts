import { create } from "zustand";
import { parseChatEvent } from "../lib/message-utils";
import { useChatStore } from "./chat-store";
import { useGatewayStore } from "./gateway-store";
import { useUIStore } from "./ui-store";

type Run = { id: string; status: "Working" | "Finished" | "Failed" | "Stopped" | "Check history" };
type RunState = { byChat: Record<string, Run>; aliases: Record<string, string> };
export const useSessionRuns = create<RunState>(() => ({ byChat: {}, aliases: {} }));

// Alias only keys confirmed by the gateway. Similar suffixes may refer to different agents.
export function localKey(key: string) {
  return useSessionRuns.getState().aliases[key] ?? key;
}
export function bindKey(key: string, canonical?: string) {
  if (!canonical || canonical === key || key.startsWith("agent:")) return;
  useSessionRuns.setState((s) => ({ aliases: { ...s.aliases, [canonical]: key } }));
}
export function beginRun(key: string, id: string) {
  useSessionRuns.setState((s) => ({ byChat: { ...s.byChat, [key]: { id, status: "Working" } } }));
}
export function forgetRun(key: string, id?: string) {
  useSessionRuns.setState((s) => {
    if (id && s.byChat[key]?.id !== id) return s;
    const { [key]: _run, ...byChat } = s.byChat;
    return { byChat };
  });
}
function complete(key: string, id: string, status: Run["status"]) {
  if (useSessionRuns.getState().byChat[key]?.id !== id) return;
  const chat = useChatStore.getState();
  const open =
    chat.sessionKey === key && useUIStore.getState().activeTab === "chat" && !chat.passage;
  if (open && status === "Finished") forgetRun(key, id);
  else useSessionRuns.setState((s) => ({ byChat: { ...s.byChat, [key]: { id, status } } }));
  // The visible chat owns its own final message. Hidden chats reload from history.
  if (!open && chat.activeRun?.runId === id) {
    chat.finalizeRun(id);
    chat.updateTask(id, { status: status === "Finished" ? "Check history" : status });
  }
}
export function observeRun(payload: unknown) {
  const event = parseChatEvent(payload);
  if (!event || event.state === "delta") return;
  const entry = Object.entries(useSessionRuns.getState().byChat).find(
    ([, r]) => r.id === event.runId,
  );
  if (!entry || entry[1].status !== "Working") return;
  const [key] = entry;
  if (event.sessionKey && localKey(event.sessionKey) !== key) return;
  if (event.state === "final" || event.state === "aborted" || event.state === "error")
    complete(
      key,
      event.runId,
      event.state === "final" ? "Finished" : event.state === "aborted" ? "Stopped" : "Failed",
    );
}

export async function reconcileRuns() {
  const gateway = useGatewayStore.getState();
  const methods = gateway.hello?.features?.methods;
  const supportsDelivery = methods?.includes("chat.delivery");
  if (!supportsDelivery && !methods?.includes("sessions.search")) return;
  for (const [key, run] of Object.entries(useSessionRuns.getState().byChat)) {
    if (run.status !== "Working") continue;
    try {
      const { status } = supportsDelivery
        ? await gateway.request<{ status: string }>("chat.delivery", {
            sessionKey: key,
            runId: run.id,
          })
        : await gateway.request<{ status: string }>("chat.send", {
            sessionKey: key,
            message: "",
            idempotencyKey: run.id,
            resumeOnly: true,
          });
      if (useGatewayStore.getState().client !== gateway.client) return;
      if (status === "in_flight" || useSessionRuns.getState().byChat[key] !== run) continue;
      complete(
        key,
        run.id,
        status === "ok" ? "Finished" : status === "error" ? "Failed" : "Check history",
      );
      const chat = useChatStore.getState();
      if (chat.activeRun?.runId === run.id) {
        chat.finalizeRun(run.id);
        chat.updateTask(run.id, { status: status === "error" ? "Failed" : "Check history" });
        chat.refreshHistory();
      }
    } catch {
      /* A failed probe cannot establish whether the original operation finished. */
    }
  }
}
