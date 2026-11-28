import type { ComposerAttachment } from "../stores/attachment-store";
import { nextMsgId, useChatStore } from "../stores/chat-store";
import { useGatewayStore } from "../stores/gateway-store";
import { useProjectsStore } from "../stores/projects-store";

/**
 * Send one user message on the current session: show it, open the run, and
 * hand it to the gateway. Images ride in the same request. If the gateway
 * refuses it, the message and its run are taken back and the error is thrown,
 * so the caller can return the draft to the composer.
 */
export async function sendChatMessage(
  text: string,
  attachments: ComposerAttachment[] = [],
): Promise<string | null> {
  const trimmed = text.trim();
  const gateway = useGatewayStore.getState();
  const images = attachments.flatMap((a) => (a.image ? [{ name: a.name, ...a.image }] : []));
  if ((!trimmed && images.length === 0) || gateway.status !== "connected") return null;
  const chat = useChatStore.getState();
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
  const idempotencyKey = `run-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  chat.startRun(idempotencyKey);
  const projectId = useProjectsStore.getState().activeProjectId;
  try {
    await gateway.request("chat.send", {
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
  } catch (err) {
    const state = useChatStore.getState();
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
