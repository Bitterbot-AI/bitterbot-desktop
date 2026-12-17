import { create } from "zustand";
import { sendChatMessage } from "../lib/chat-send";
import { useAttachmentStore, type ComposerAttachment } from "./attachment-store";
import { useChatStore } from "./chat-store";
import { useDraftStore } from "./draft-store";
import { useGatewayStore } from "./gateway-store";
import { useModelsStore } from "./models-store";
import { useProjectsStore } from "./projects-store";
import { beginRun } from "./session-runs";

export interface Attempt {
  id: string;
  session: string;
  text: string;
  attachments: ComposerAttachment[];
  model: string;
  project: string | null;
  status: "sending" | "failed" | "unknown" | "checking";
  error?: string;
}
export const useOutbox = create<{ attempts: Attempt[] }>(() => ({ attempts: [] }));
export function discardAttempt(id: string) {
  useOutbox.setState((s) => ({ attempts: s.attempts.filter((a) => a.id !== id) }));
}
function update(attempt: Attempt, change: Partial<Attempt>) {
  useOutbox.setState((s) => ({
    attempts: s.attempts.map((a) => (a.id === attempt.id ? { ...a, ...change } : a)),
  }));
}
function currentModel(key: string) {
  const m = useModelsStore.getState().sessionModels[key];
  return m ? `${m.provider}/${m.model}` : "";
}
export function sameContext(a: Attempt) {
  return (
    a.session === useChatStore.getState().sessionKey &&
    a.model === currentModel(a.session) &&
    a.project === useProjectsStore.getState().activeProjectId
  );
}
export function submitDraft(session: string) {
  const state = useChatStore.getState();
  if (
    state.sessionKey !== session ||
    state.activeRun ||
    useGatewayStore.getState().status !== "connected"
  )
    return;
  const drafts = useDraftStore.getState();
  const text = drafts.drafts[session] ?? "";
  const attachments = useAttachmentStore.getState().take(session);
  const attempt: Attempt = {
    id: crypto.randomUUID?.() ?? "run-" + Date.now() + "-" + Math.random().toString(36).slice(2),
    session,
    text,
    attachments,
    model: currentModel(session),
    project: useProjectsStore.getState().activeProjectId,
    status: "sending",
  };
  drafts.setDraft(session, "");
  useOutbox.setState((s) => ({ attempts: [...s.attempts, attempt] }));
  void deliver(attempt);
}
export async function deliver(attempt: Attempt) {
  if (!sameContext(attempt) || !useOutbox.getState().attempts.includes(attempt)) return;
  update(attempt, { status: "sending" });
  try {
    const id = await sendChatMessage(attempt.text, attempt.attachments, attempt.id);
    if (!id) throw new Error("Connect to the gateway before sending.");
    discardAttempt(attempt.id);
  } catch (error) {
    const uncertain =
      error instanceof Error &&
      "kind" in error &&
      (error.kind === "timeout" || error.kind === "disconnect");
    update(attempt, {
      status: uncertain ? "unknown" : "failed",
      error: error instanceof Error ? error.message : "Request failed",
    });
  }
}
export async function checkDelivery(attempt: Attempt) {
  if (attempt.status !== "unknown") return;
  update(attempt, { status: "checking" });
  try {
    const result = await useGatewayStore.getState().request<{ status: string }>("chat.send", {
      sessionKey: attempt.session,
      message: "",
      idempotencyKey: attempt.id,
      resumeOnly: true,
    });
    if (!useOutbox.getState().attempts.some((a) => a.id === attempt.id)) return;
    if (result.status === "ok" || result.status === "in_flight") {
      discardAttempt(attempt.id);
      const chat = useChatStore.getState();
      if (result.status === "in_flight") beginRun(attempt.session, attempt.id);
      if (chat.sessionKey === attempt.session) {
        if (result.status === "in_flight" && !chat.activeRun) chat.startRun(attempt.id);
        chat.refreshHistory();
      }
      return;
    }
    update(attempt, {
      status: "unknown",
      error:
        result.status === "error"
          ? "The run failed. Check its activity before sending again."
          : "Delivery could not be verified. Check chat history before sending again.",
    });
  } catch {
    update(attempt, { status: "unknown", error: "Cannot check delivery on this gateway." });
  }
}
export function editAttempt(attempt: Attempt) {
  const key = attempt.session;
  if (useDraftStore.getState().drafts[key] || useAttachmentStore.getState().items[key]?.length)
    return;
  useDraftStore.getState().setDraft(key, attempt.text);
  useAttachmentStore.getState().restore(key, attempt.attachments);
  discardAttempt(attempt.id);
}
export function forgetLocalChat(key: string) {
  useOutbox.setState((s) => ({ attempts: s.attempts.filter((a) => a.session !== key) }));
  useAttachmentStore.getState().take(key);
  useDraftStore.getState().forget(key);
}
