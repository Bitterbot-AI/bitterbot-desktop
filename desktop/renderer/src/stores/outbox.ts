import { create } from "zustand";
import { scriptDraftRequested } from "../../../../src/agents/draft-policy";
import { sendChatMessage } from "../lib/chat-send";
import { useAttachmentStore, type ComposerAttachment } from "./attachment-store";
import { useChatStore } from "./chat-store";
import { useDraftStore } from "./draft-store";
import { useGatewayStore } from "./gateway-store";
import { useModelsStore } from "./models-store";
import { useProjectsStore } from "./projects-store";
import { beginRun, useSessionRuns } from "./session-runs";

export interface Attempt {
  id: string;
  session: string;
  text: string;
  attachments: ComposerAttachment[];
  model: string;
  draftOnly?: boolean;
  reviewOnly?: boolean;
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
    reviewOnly: drafts.reviewOnly[session] === true,
    draftOnly: drafts.draftOnly[session] === true || scriptDraftRequested(text),
    project: useProjectsStore.getState().activeProjectId,
    status: "sending",
  };
  drafts.setDraft(session, "");
  useOutbox.setState((s) => ({ attempts: [...s.attempts, attempt] }));
  void deliver(attempt);
}
export async function deliver(attempt: Attempt) {
  if (attempt.status !== "sending" && attempt.status !== "failed") return;
  if (!sameContext(attempt) || !useOutbox.getState().attempts.includes(attempt)) return;
  update(attempt, { status: "sending" });
  try {
    const id = await sendChatMessage(
      attempt.text,
      attempt.attachments,
      attempt.id,
      attempt.draftOnly,
      attempt.reviewOnly,
    );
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
export async function reconcileOutbox() {
  const gateway = useGatewayStore.getState();
  if (!gateway.hello?.features?.methods?.includes("chat.delivery")) return;
  for (const attempt of useOutbox.getState().attempts) {
    const current = useGatewayStore.getState();
    if (current.client !== gateway.client || current.status !== "connected") return;
    if (attempt.status === "unknown") await checkDelivery(attempt);
  }
}

export async function checkDelivery(attempt: Attempt) {
  if (attempt.status !== "unknown" || !useOutbox.getState().attempts.includes(attempt)) return;
  const gateway = useGatewayStore.getState();
  update(attempt, { status: "checking" });
  try {
    const result = gateway.hello?.features?.methods?.includes("chat.delivery")
      ? await gateway.request<{ status: string }>("chat.delivery", {
          sessionKey: attempt.session,
          runId: attempt.id,
        })
      : await gateway.request<{ status: string }>("chat.send", {
          sessionKey: attempt.session,
          message: "",
          idempotencyKey: attempt.id,
          resumeOnly: true,
        });
    if (
      gateway.client !== useGatewayStore.getState().client ||
      !useOutbox.getState().attempts.some((a) => a.id === attempt.id && a.status === "checking")
    )
      return;
    if (result.status === "ok" || result.status === "in_flight") {
      discardAttempt(attempt.id);
      const chat = useChatStore.getState();
      const tracked = useSessionRuns.getState().byChat[attempt.session];
      const resume = result.status === "in_flight" && (!tracked || tracked.id === attempt.id);
      if (resume) beginRun(attempt.session, attempt.id);
      if (chat.sessionKey === attempt.session) {
        if (resume && !chat.activeRun) chat.startRun(attempt.id);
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
    if (gateway.client !== useGatewayStore.getState().client) return;
    update(attempt, { status: "unknown", error: "Cannot check delivery on this gateway." });
  }
}
export function editAttempt(attempt: Attempt) {
  const key = attempt.session;
  if (useDraftStore.getState().drafts[key] || useAttachmentStore.getState().items[key]?.length)
    return;
  if (attempt.reviewOnly) useDraftStore.getState().setReviewOnly(key, true);
  if (attempt.draftOnly) useDraftStore.getState().setDraftOnly(key, true);
  useDraftStore.getState().setDraft(key, attempt.text);
  useAttachmentStore.getState().restore(key, attempt.attachments);
  discardAttempt(attempt.id);
}
export function forgetLocalChat(key: string) {
  useOutbox.setState((s) => ({ attempts: s.attempts.filter((a) => a.session !== key) }));
  useAttachmentStore.getState().take(key);
  useDraftStore.getState().forget(key);
}
