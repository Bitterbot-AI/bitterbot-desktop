import { ArrowUp, Square } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { sendChatMessage } from "../../lib/chat-send";
import { cn } from "../../lib/utils";
import { selectAttachments, useAttachmentStore } from "../../stores/attachment-store";
import { useChatStore } from "../../stores/chat-store";
import { useDraftStore } from "../../stores/draft-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useModelsStore } from "../../stores/models-store";
import { AttachMenu } from "./AttachMenu";
import { ComposerAttachments } from "./ComposerAttachments";
import { ModelPicker } from "./ModelPicker";
import { VoiceButton } from "./VoiceButton";

/** Six lines of 16/24 text; past that the draft scrolls inside the composer. */
const MAX_TEXT_HEIGHT = 144;

/**
 * The composer: attached images, then the draft, and under them the "+" menu,
 * the model, voice and the round Send control, which becomes Stop while a
 * reply is streaming. Each conversation keeps its own draft and images.
 */
export function ChatInput() {
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const sessionKey = useChatStore((s) => s.sessionKey);
  const activeRun = useChatStore((s) => s.activeRun);
  const text = useDraftStore((s) => s.drafts[sessionKey] ?? "");
  const setDraft = useDraftStore((s) => s.setDraft);
  const request = useGatewayStore((s) => s.request);
  const status = useGatewayStore((s) => s.status);

  const attachments = useAttachmentStore(selectAttachments(sessionKey));
  const addAttachments = useAttachmentStore((s) => s.add);
  const readyCount = attachments.filter((a) => a.status === "ready").length;
  const preparing = attachments.some((a) => a.status === "preparing");
  // Known only once the catalog has loaded; until then, say nothing.
  const readsImages = useModelsStore((s) => {
    const current = s.sessionModels[sessionKey];
    const entry = current
      ? s.catalog.find((m) => m.id === current.model && m.provider === current.provider)
      : undefined;
    return entry?.input ? entry.input.includes("image") : true;
  });

  const isConnected = status === "connected";
  const isStreaming = activeRun !== null;
  const hasContent = text.trim().length > 0 || readyCount > 0;
  const canSend = hasContent && isConnected && !sending && !preparing;

  const handleFiles = useCallback(
    (files: File[]) => {
      void addAttachments(sessionKey, files);
      textareaRef.current?.focus();
    },
    [addAttachments, sessionKey],
  );

  useEffect(() => setSendError(null), [sessionKey]);

  // Fit the draft, including the one restored when the conversation changes.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXT_HEIGHT)}px`;
  }, [text, sessionKey]);

  // Opening a conversation puts the cursor in its draft.
  useEffect(() => {
    textareaRef.current?.focus();
  }, [sessionKey]);

  const handleSend = useCallback(async () => {
    const trimmed = text.trim();
    if (!canSend) return;
    const sent = useAttachmentStore.getState().take(sessionKey);
    setDraft(sessionKey, "");
    setSendError(null);
    setSending(true);
    try {
      await sendChatMessage(trimmed, sent);
    } catch (err) {
      console.error("[chat] send failed:", err);
      // Nothing was sent, so nothing is lost: put it all back, unless the
      // person has already started typing something else here.
      if (!useDraftStore.getState().drafts[sessionKey]) setDraft(sessionKey, trimmed);
      useAttachmentStore.getState().restore(sessionKey, sent);
      setSendError("That message was not sent. It is still here; try again.");
    } finally {
      setSending(false);
    }
  }, [text, canSend, sessionKey, setDraft]);

  const handlePaste = useCallback(
    (e: ClipboardEvent<HTMLTextAreaElement>) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length === 0) return;
      // A copied image or file, not text: attach it and paste nothing.
      e.preventDefault();
      handleFiles(files);
    },
    [handleFiles],
  );

  const handleAbort = useCallback(async () => {
    if (!activeRun) return;
    try {
      await request("chat.abort", {
        sessionKey,
        runId: activeRun.runId,
      });
    } catch (err) {
      console.error("[chat] abort failed:", err);
    }
  }, [activeRun, sessionKey, request]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key !== "Enter" || e.shiftKey) return;
      // Enter that confirms an input-method candidate is not a send.
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      if (isStreaming) return;
      void handleSend();
    },
    [handleSend, isStreaming],
  );

  return (
    <div className="shrink-0 px-3 pb-3 md:px-5 md:pb-5">
      <div
        className="mx-auto w-full max-w-[800px] rounded-composer border border-line bg-raised shadow-composer transition-colors focus-within:border-control"
        data-slot="chat-input-wrapper"
      >
        <ComposerAttachments sessionKey={sessionKey} />
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            setDraft(sessionKey, e.target.value);
            if (sendError) setSendError(null);
          }}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder="Message Bitterbot"
          aria-label="Message Bitterbot"
          rows={1}
          className="block max-h-36 w-full resize-none bg-transparent px-4 pt-4 text-base text-ink placeholder:text-ink-muted focus:outline-none"
        />

        <div className="flex items-center gap-1 px-2 pb-2 pt-2">
          <AttachMenu onFiles={handleFiles} />
          <p className="min-w-0 flex-1 truncate px-1 text-sm text-ink-secondary" aria-live="polite">
            {sendError ? (
              <span role="alert" className="text-danger">
                {sendError}
              </span>
            ) : readyCount > 0 && !readsImages ? (
              "This model may not read images."
            ) : null}
          </p>
          <ModelPicker />
          <VoiceButton disabled={!isConnected} />
          {isStreaming ? (
            <button
              type="button"
              onClick={() => void handleAbort()}
              aria-label="Stop"
              title="Stop"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-button text-on-button transition-opacity hover:opacity-85"
            >
              <Square className="size-3.5" fill="currentColor" strokeWidth={0} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={!canSend}
              aria-label="Send"
              title={isConnected ? "Send" : "Not connected to the gateway"}
              className={cn(
                "grid size-9 shrink-0 place-items-center rounded-full transition-colors",
                canSend ? "bg-button text-on-button hover:opacity-85" : "bg-subtle text-ink-muted",
              )}
            >
              <ArrowUp className="size-[18px]" strokeWidth={2} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
