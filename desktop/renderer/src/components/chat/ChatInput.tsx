import { ArrowUp, Square } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useLayoutEffect,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { scriptDraftRequested } from "../../../../../src/agents/draft-policy";
import { cn } from "../../lib/utils";
import { selectAttachments, useAttachmentStore } from "../../stores/attachment-store";
import { useChatStore } from "../../stores/chat-store";
import { useDraftStore } from "../../stores/draft-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useModelsStore } from "../../stores/models-store";
import { submitDraft, useOutbox } from "../../stores/outbox";
import { AttachMenu } from "./AttachMenu";
import { ComposerAttachments } from "./ComposerAttachments";
import { FailedSends } from "./FailedSends";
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
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const sessionKey = useChatStore((s) => s.sessionKey);
  const switching = useModelsStore((s) => Boolean(s.switching[sessionKey]));
  const sending = useOutbox((s) =>
    s.attempts.some((a) => a.session === sessionKey && a.status === "sending"),
  );
  const activeRun = useChatStore((s) => s.activeRun);
  const text = useDraftStore((s) => s.drafts[sessionKey] ?? "");
  const setDraft = useDraftStore((s) => s.setDraft);
  const request = useGatewayStore((s) => s.request);
  const status = useGatewayStore((s) => s.status);

  const attachments = useAttachmentStore(selectAttachments(sessionKey));
  const addAttachments = useAttachmentStore((s) => s.add);
  const supported = useGatewayStore(
    (s) => s.hello?.features?.methods?.includes("chat.draft") === true,
  );
  const scriptDraft = scriptDraftRequested(text);
  const preferDraft = useDraftStore((s) => s.draftOnly[sessionKey] === true);
  const draftOnly = preferDraft || scriptDraft;
  const review = useDraftStore((s) => s.reviewOnly[sessionKey] === true);
  const canReview = useGatewayStore(
    (s) => s.hello?.features?.methods?.includes("chat.review") === true,
  );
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
  const canSend =
    hasContent &&
    (!draftOnly || supported) &&
    (!review || canReview) &&
    isConnected &&
    !switching &&
    !sending &&
    !preparing &&
    !attachments.some((a) => a.status === "error");

  const handleFiles = useCallback(
    (files: File[]) => {
      void addAttachments(sessionKey, files);
      textareaRef.current?.focus();
    },
    [addAttachments, sessionKey],
  );

  // Fit the draft, including the one restored when the conversation changes.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXT_HEIGHT)}px`;
  }, [text, sessionKey]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const saved = useDraftStore.getState().selection[sessionKey];
    el.focus();
    if (saved) el.setSelectionRange(saved[0], saved[1]);
  }, [sessionKey]);

  const handleSend = useCallback(() => {
    if (canSend) submitDraft(sessionKey);
  }, [sessionKey, canSend]);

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
    const runId = activeRun.runId;
    const update = useChatStore.getState().updateTask;
    update(runId, { status: "Stop requested" });
    try {
      const result = await request<{ aborted?: boolean }>("chat.abort", { sessionKey, runId });
      if (!result?.aborted && useChatStore.getState().activeRun?.runId === runId)
        update(runId, { status: "Stop unconfirmed" });
    } catch {
      if (useChatStore.getState().activeRun?.runId === runId)
        update(runId, { status: "Stop unconfirmed" });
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
      <FailedSends draftBusy={Boolean(text || attachments.length)} />
      <div
        className="mx-auto w-full max-w-[800px] rounded-composer border border-line bg-raised shadow-composer transition-colors focus-within:border-control"
        data-slot="chat-input-wrapper"
      >
        <ComposerAttachments sessionKey={sessionKey} />
        {text.length > 3000 && text.length <= 64000 && attachments.length < 20 && (
          <button
            type="button"
            className="mx-3 mt-2 rounded-md border border-line px-3 py-1 text-xs hover:bg-hover"
            onClick={async () => {
              const file = new File([text], "Pasted text.txt", { type: "text/plain" });
              const before = useAttachmentStore.getState().items[sessionKey] ?? [];
              await addAttachments(sessionKey, [file]);
              const item = useAttachmentStore
                .getState()
                .items[sessionKey]?.find(
                  (a) => !before.some((b) => a.id === b.id) && a.document?.text === text,
                );
              if (!item) return;
              if (useDraftStore.getState().drafts[sessionKey] === text) setDraft(sessionKey, "");
              else useAttachmentStore.getState().remove(sessionKey, item.id);
            }}
          >
            Attach draft as text file
          </button>
        )}
        <textarea
          id="chat-compose"
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            setDraft(sessionKey, e.target.value);
          }}
          onBlur={(e) =>
            useDraftStore
              .getState()
              .rememberSelection(
                sessionKey,
                e.currentTarget.selectionStart,
                e.currentTarget.selectionEnd,
              )
          }
          onSelect={(e) =>
            useDraftStore
              .getState()
              .rememberSelection(
                sessionKey,
                e.currentTarget.selectionStart,
                e.currentTarget.selectionEnd,
              )
          }
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder="Message Bitterbot"
          aria-label="Message Bitterbot"
          rows={1}
          className="block max-h-36 w-full resize-none bg-transparent px-4 pt-4 text-base text-ink placeholder:text-ink-muted focus:outline-none"
        />

        <label className="flex items-start gap-2 px-4 pt-2 text-xs text-ink-secondary">
          <input
            type="checkbox"
            checked={draftOnly}
            disabled={scriptDraft || (!supported && !draftOnly) || sending || isStreaming}
            onChange={(e) => useDraftStore.getState().setDraftOnly(sessionKey, e.target.checked)}
          />
          <span>
            Draft only
            {!supported
              ? " · Requires a gateway with draft support"
              : scriptDraft
                ? " · Script request. Tools stay off for follow-ups until you clear this setting."
                : draftOnly
                  ? " · Reply in chat. No tools, commands or delegation. Model usage still applies."
                  : " · Off. Standing permissions may allow changes without asking."}
          </span>
        </label>
        {draftOnly && (
          <label className="flex items-start gap-2 px-4 pt-1 text-xs text-ink-secondary">
            <input
              type="checkbox"
              disabled={(!canReview && !review) || sending || isStreaming}
              checked={review}
              onChange={(e) => useDraftStore.getState().setReviewOnly(sessionKey, e.target.checked)}
            />
            {canReview
              ? "Review file changes · Propose replacement text. You choose the file and save."
              : "File proposals require gateway support."}
          </label>
        )}
        <div className="flex items-center gap-1 px-2 pb-2 pt-2">
          <AttachMenu onFiles={handleFiles} />
          <p className="min-w-0 flex-1 truncate px-1 text-sm text-ink-secondary" aria-live="polite">
            {attachments.some((a) => a.image) && !readsImages
              ? "This model may not read images."
              : null}
          </p>
          <ModelPicker busy={sending || isStreaming} />
          <VoiceButton disabled={!isConnected || switching || (draftOnly && !supported)} />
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
