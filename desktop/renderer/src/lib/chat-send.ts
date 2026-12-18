import { scriptDraftRequested } from "../../../../src/agents/draft-policy";
import type { ComposerAttachment } from "../stores/attachment-store";
import { nextMsgId, useChatStore } from "../stores/chat-store";
import { useDraftStore } from "../stores/draft-store";
import { useGatewayStore } from "../stores/gateway-store";
import { useProjectsStore } from "../stores/projects-store";
import { beginRun, bindKey, forgetRun } from "../stores/session-runs";
import { composeDocuments } from "./documents";

/**
 * Send one user message on the current session: show it, open the run, and
 * hand it to the gateway. Images ride in the same request. If the gateway
 * refuses it, the message and its run are taken back and the error is thrown,
 * so the caller can return the draft to the composer.
 */
export async function sendChatMessage(
  text: string,
  attachments: ComposerAttachment[] = [],
  key?: string,
  draftOnly?: boolean,
  reviewOnly?: boolean,
): Promise<string | null> {
  if (attachments.some((a) => a.status !== "ready" || (!a.image && !a.document)))
    throw new Error("Remove failed attachments before sending.");
  const trimmed = composeDocuments(
    text.trim(),
    attachments.flatMap((a) => (a.document ? [a.document] : [])),
  );
  const gateway = useGatewayStore.getState();
  const images = attachments.flatMap((a) => (a.image ? [{ name: a.name, ...a.image }] : []));
  if ((!trimmed && images.length === 0) || gateway.status !== "connected") return null;
  const chat = useChatStore.getState();
  const review = reviewOnly ?? useDraftStore.getState().reviewOnly[chat.sessionKey] === true;
  if (review && !gateway.hello?.features?.methods?.includes("chat.review"))
    throw Error("This gateway cannot enforce review mode.");
  const restricted =
    review ||
    draftOnly ||
    scriptDraftRequested(text) ||
    useDraftStore.getState().draftOnly[chat.sessionKey] === true;
  if (restricted && !gateway.hello?.features?.methods?.includes("chat.draft")) {
    throw new Error("This gateway cannot enforce Draft only. Reconnect to a supported gateway.");
  }
  // A follow-up like "revise it" may no longer name the script. Keep this
  // conversation restricted until the operator explicitly leaves draft mode.
  if (scriptDraftRequested(text)) useDraftStore.getState().setDraftOnly(chat.sessionKey, true);
  const messageId = nextMsgId();
  chat.addMessage({
    id: messageId,
    role: "user",
    content: trimmed,
    timestamp: Date.now(),
    ...(images.length > 0
      ? {
          images: images.map((i) => ({
            type: "base64" as const,
            mimeType: i.mimeType,
            data: i.data,
          })),
        }
      : {}),
  });
  const idempotencyKey = key ?? `run-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  chat.startRun(idempotencyKey, {
    mode: review ? "review" : restricted ? "draft" : "standard",
    goal: text.slice(0, 160) || "Review attachments",
  });
  beginRun(chat.sessionKey, idempotencyKey);
  const projectId = useProjectsStore.getState().activeProjectId;
  try {
    const ack = await gateway.request<{
      status?: string;
      canonicalKey?: string;
      receiptKey?: string;
      policy?: import("../stores/chat-store").RunPolicy;
    }>(review ? "chat.review" : restricted ? "chat.draft" : "chat.send", {
      sessionKey: chat.sessionKey,
      message: trimmed,
      idempotencyKey,
      ...(images.length > 0
        ? {
            attachments: images.map((i) => ({
              type: "image",
              mimeType: i.mimeType,
              fileName: i.name,
              content: i.data,
            })),
          }
        : {}),
      ...(projectId ? { projectId } : {}),
    });
    if (gateway.client !== useGatewayStore.getState().client) return null;
    if (ack?.policy)
      useChatStore
        .getState()
        .updateTask(idempotencyKey, { policy: ack.policy, receiptKey: ack.receiptKey });
    bindKey(chat.sessionKey, ack?.canonicalKey);
    if (ack?.status === "ok" || ack?.status === "error") forgetRun(chat.sessionKey, idempotencyKey);
    if (ack?.status === "ok" && useChatStore.getState().activeRun?.runId === idempotencyKey) {
      useChatStore.getState().finalizeRun(idempotencyKey);
      useChatStore.getState().refreshHistory();
    }
  } catch (err) {
    forgetRun(chat.sessionKey, idempotencyKey);
    const state = useChatStore.getState();
    state.updateTask(idempotencyKey, { status: "Failed" });
    state.abortRun(idempotencyKey);
    state.removeMessage(messageId);
    throw err;
  }
  return idempotencyKey;
}

/** Text only; what voice mode sends. */
export function sendChatText(text: string): Promise<string | null> {
  return sendChatMessage(text);
}
