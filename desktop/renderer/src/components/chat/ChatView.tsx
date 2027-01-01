import { useCallback, useEffect } from "react";
import { useChatScope } from "../../hooks/useChatEventScope";
import { useFileDrop } from "../../hooks/useFileDrop";
import { useGatewayEvent } from "../../hooks/useGatewayEvent";
import { openSession } from "../../lib/chat-nav";
import {
  extractMessageText,
  extractThinking,
  extractToolCalls,
  normalizeMessages,
  parseChatEvent,
  parseAgentEvent,
  formatToolOutput,
} from "../../lib/message-utils";
import { cn } from "../../lib/utils";
import { readArtifact, useArtifactStore, type ArtifactType } from "../../stores/artifact-store";
import { useAttachmentStore } from "../../stores/attachment-store";
import { recordChatActivity } from "../../stores/chat-activity";
import { isInjectedRunId, useChatStore, nextMsgId } from "../../stores/chat-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useSessionRuns, forgetRun } from "../../stores/session-runs";
import { useUIStore } from "../../stores/ui-store";
import { ReadingListButton } from "../compute/ReadingList";
import { ReturnToWork } from "../layout/WorkList";
import { artifactTypeOf } from "./ArtifactChip";
import { ChatHeader } from "./ChatHeader";
import { ChatInput } from "./ChatInput";
import { ConnectionBanner } from "./ConnectionBanner";
import { FindInChat } from "./FindInChat";
import { MessageList } from "./MessageList";
import { ReviewRequests } from "./ReviewRequests";
import { Starters } from "./Starters";
import { TaskSummary } from "./TaskSummary";

const ARTIFACT_TOOL_NAMES = new Set(["create_artifact", "create-artifact"]);

/**
 * A preview the agent just made is the point of the turn, so it opens the
 * Computer pane on that preview. Other tool calls stay quiet.
 */
function showArtifact(artifactId: string) {
  useArtifactStore.getState().openArtifact(artifactId);
  useUIStore.getState().setToolPanelOpen(true);
}
export function ChatView() {
  const { acceptsEvent, canonical } = useChatScope();
  const client = useGatewayStore((s) => s.client);
  const historyError = useChatStore((s) => s.error);
  const passage = useChatStore((s) => s.passage);
  const reload = useChatStore((s) => s.historyRevision);
  const sessionKey = useChatStore((s) => s.sessionKey);
  const tracked = useSessionRuns((s) => s.byChat[sessionKey]);
  const setMessages = useChatStore((s) => s.setMessages);
  const setLoading = useChatStore((s) => s.setLoading);
  const setError = useChatStore((s) => s.setError);
  const appendDelta = useChatStore((s) => s.appendDelta);
  const finalizeRun = useChatStore((s) => s.finalizeRun);
  const abortRun = useChatStore((s) => s.abortRun);
  const addInjectedMessage = useChatStore((s) => s.addInjectedMessage);
  const addToolCall = useChatStore((s) => s.addToolCall);
  const updateToolCallPartial = useChatStore((s) => s.updateToolCallPartial);
  const updateToolCallResult = useChatStore((s) => s.updateToolCallResult);
  const upsertArtifact = useArtifactStore((s) => s.upsertArtifact);
  const status = useGatewayStore((s) => s.status);
  const request = useGatewayStore((s) => s.request);

  // Load chat history when connected and session key changes
  useEffect(() => {
    if (status !== "connected") return;

    let cancelled = false;
    setLoading(true);
    const previous = useChatStore.getState().messages;
    setError(null);

    request("chat.history", {
      sessionKey,
      limit: 200,
      ...(passage ? { through: passage.through } : {}),
    })
      .then((res: unknown) => {
        if (cancelled) return;
        const data = res as { messages?: unknown[] };
        if (!Array.isArray(data?.messages)) throw new Error("Invalid history response");
        if (useChatStore.getState().messages === previous)
          setMessages(normalizeMessages(data.messages));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.error("[chat] failed to load history:", err);
        setError(err instanceof Error ? err.message : "Failed to load history");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [client, passage, reload, status, sessionKey, request, setMessages, setLoading, setError]);

  // Handle chat events from gateway
  const handleChatEvent = useCallback(
    (payload: unknown) => {
      const evt = parseChatEvent(payload);
      if (!evt || !acceptsEvent(evt)) return;

      switch (evt.state) {
        case "delta": {
          const text = extractMessageText(evt.message);
          appendDelta(evt.runId, text, evt.seq);
          break;
        }
        case "final": {
          const text = extractMessageText(evt.message);
          if (isInjectedRunId(evt.runId)) {
            // Not a run of ours: a message the gateway added after the reply
            // (the generated "Memory updated" / practice line, chat.inject).
            if (text) {
              addInjectedMessage(evt.runId, evt.sessionKey, {
                id: nextMsgId(),
                role: "assistant",
                content: text,
                timestamp: Date.now(),
              });
            }
            break;
          }
          const thinking = extractThinking(evt.message);
          const toolCalls = extractToolCalls(evt.message);
          const state = useChatStore.getState();
          if (state.activeRun?.runId === evt.runId) {
            for (const call of state.toolCalls) {
              if (
                (call.name !== "memory_search" && !ARTIFACT_TOOL_NAMES.has(call.name)) ||
                call.status !== "completed" ||
                !call.result
              )
                continue;
              const match = toolCalls.find((t) => t.id === call.id && t.name === call.name);
              if (match) Object.assign(match, { result: call.result, isSuccess: true });
              else
                toolCalls.push({
                  name: call.name,
                  id: call.id,
                  result: call.result,
                  isSuccess: true,
                });
            }
          }

          if (text || toolCalls.length > 0) {
            finalizeRun(evt.runId, {
              id: nextMsgId(),
              role: "assistant",
              content: text,
              timestamp: Date.now(),
              thinking: thinking || undefined,
              toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
            });
          } else {
            finalizeRun(evt.runId);
          }
          break;
        }
        case "error": {
          finalizeRun(evt.runId, {
            id: nextMsgId(),
            role: "assistant",
            stopReason: "error",
            content: evt.errorMessage ?? "An error occurred.",
            timestamp: Date.now(),
          });
          break;
        }
        case "aborted": {
          useChatStore.getState().updateTask(evt.runId, { status: "Stopped" });
          abortRun(evt.runId);
          break;
        }
      }
    },
    [acceptsEvent, appendDelta, finalizeRun, abortRun, addInjectedMessage],
  );

  const handleAgentEvent = useCallback(
    (payload: unknown) => {
      const evt = parseAgentEvent(payload);
      if (!evt || !acceptsEvent(evt)) return;
      recordChatActivity(evt);
      // Only process tool stream events below
      if (evt.stream !== "tool") return;

      const data = evt.data;
      const toolCallId = typeof data.toolCallId === "string" ? data.toolCallId : "";
      const phase = typeof data.phase === "string" ? data.phase : "";
      const name = typeof data.name === "string" ? data.name : "tool";

      if (!toolCallId) return;

      switch (phase) {
        case "start": {
          addToolCall({
            runId: evt.runId,
            id: toolCallId,
            name,
            args: data.args ?? {},
            status: "running",
            timestamp: evt.ts,
          });
          break;
        }
        case "update": {
          const partial = formatToolOutput(data.partialResult);
          if (partial) {
            updateToolCallPartial(toolCallId, partial);
          }
          break;
        }
        case "result": {
          const result = formatToolOutput(data.result) ?? "";
          const isError = data.isError === true;
          updateToolCallResult(toolCallId, result, isError ? "error" : "completed");
          // Detect create_artifact tool results and update artifact store
          if (!isError && ARTIFACT_TOOL_NAMES.has(name)) {
            const saved = readArtifact(result);
            if (saved) {
              upsertArtifact(saved);
              showArtifact(saved.id);
            } else {
              // Older gateways returned a live preview without revision evidence.
              // Never infer a successful write from tool arguments.
              try {
                const legacy = JSON.parse(result);
                if (
                  legacy?.ok === true &&
                  typeof legacy.artifactId === "string" &&
                  /^[\w-]+$/.test(legacy.artifactId) &&
                  legacy.version === undefined &&
                  legacy.revision === undefined &&
                  typeof legacy.title === "string" &&
                  typeof legacy.type === "string"
                ) {
                  const now = Date.now();
                  upsertArtifact({
                    id: legacy.artifactId,
                    title: legacy.title,
                    type: artifactTypeOf(legacy.type),
                    version: 1,
                    createdAt: now,
                    updatedAt: now,
                  });
                  showArtifact(legacy.artifactId);
                }
              } catch {
                // Invalid responses stay in the tool log without opening a preview.
              }
            }
          }
          break;
        }
      }
    },
    [addToolCall, updateToolCallPartial, updateToolCallResult, acceptsEvent, upsertArtifact],
  );

  // Handle dedicated artifact events (broadcast by gateway when artifact stream events arrive)
  const handleArtifactEvent = useCallback(
    (payload: unknown) => {
      if (!payload || typeof payload !== "object") return;
      const evt = parseAgentEvent(payload);
      if (!evt || !acceptsEvent(evt)) return;
      const data = payload as Record<string, unknown>;
      const artifactId = typeof data.artifactId === "string" ? data.artifactId : "";
      const type = typeof data.type === "string" ? (data.type as ArtifactType) : "html";
      const title = typeof data.title === "string" ? data.title : "Artifact";
      const version = typeof data.version === "number" ? data.version : 1;

      if (!/^[\w-]+$/.test(artifactId) || !Number.isSafeInteger(version) || version < 1) return;

      upsertArtifact({
        id: artifactId,
        revision:
          typeof data.revision === "string" && /^[a-f0-9]{64}$/.test(data.revision)
            ? data.revision
            : undefined,
        type,
        title,
        version,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      showArtifact(artifactId);
    },
    [acceptsEvent, upsertArtifact],
  );

  useGatewayEvent("chat", handleChatEvent);
  useGatewayEvent("agent", handleAgentEvent);
  useGatewayEvent("artifact", handleArtifactEvent);
  // PLAN-50 Phase 6: per-message cost from the ledger stream.
  const applyUsageEvent = useChatStore((s) => s.applyUsageEvent);
  const handleUsageEvent = useCallback(
    (payload: unknown) => applyUsageEvent(payload as Parameters<typeof applyUsageEvent>[0]),
    [applyUsageEvent],
  );
  useGatewayEvent("usage", handleUsageEvent);

  // Images dropped anywhere on the chat land in the composer.
  const addAttachments = useAttachmentStore((s) => s.add);
  const handleDrop = useCallback(
    (files: File[]) => void addAttachments(sessionKey, files),
    [addAttachments, sessionKey],
  );
  const { dragging, dropProps } = useFileDrop(handleDrop);

  const empty = useChatStore(
    (s) => s.messages.length === 0 && !s.activeRun && !s.loading && !s.error && !s.passage,
  );
  const hasMessages = useChatStore((s) => s.messages.length > 0);
  const operations = useChatStore((s) => s.toolCalls);
  const last = operations.at(-1);
  const task = useChatStore((s) => s.task);

  // The composer keeps its place in this list whether the chat is empty or
  // not, so the first send moves it to the bottom without losing focus.
  return (
    <div className="relative flex h-full flex-col bg-canvas" {...dropProps}>
      {dragging && (
        <div
          className="pointer-events-none absolute inset-3 z-20 grid place-items-center rounded-2xl border-2 border-dashed border-control bg-canvas/90"
          data-testid="drop-overlay"
        >
          <p className="text-base font-medium text-ink">Drop files to add them to your message</p>
        </div>
      )}
      <ChatHeader key={"header:" + sessionKey} />
      <ReturnToWork />
      <FindInChat key={"find:" + sessionKey + (passage?.through ?? "")} />
      {historyError && (
        <div
          role="alert"
          className="mx-auto my-4 flex w-full max-w-[800px] items-center justify-between gap-3 rounded-xl bg-warning-soft p-4 text-sm"
        >
          <span>
            {hasMessages
              ? "History couldn't refresh. Showing the last saved messages."
              : "Couldn’t load this conversation."}
          </span>
          <button
            type="button"
            className="rounded-lg border border-control px-3 py-2"
            disabled={status !== "connected"}
            onClick={() => useChatStore.getState().refreshHistory()}
          >
            Retry
          </button>
        </div>
      )}
      <div className={cn("flex min-h-0 flex-1 flex-col", empty && "justify-center pb-[12vh]")}>
        {empty ? (
          <>
            <h2 className="px-5 pb-5 text-center text-2xl font-semibold text-ink md:text-greeting">
              What are we working on?
            </h2>
            <Starters sessionKey={sessionKey} />
            <div className="flex justify-center pb-2 text-ink-secondary">
              <ReadingListButton compact />
            </div>
          </>
        ) : (
          <MessageList key={"list:" + sessionKey + ":" + (passage?.through ?? "latest")} />
        )}
        <ConnectionBanner />
        {task && !passage && <TaskSummary key={task.runId} task={task} />}
        {!task && last && (
          <div className="mx-auto w-full max-w-[840px] px-5 pb-2">
            <button
              type="button"
              className="max-w-full truncate rounded-lg px-2 py-1 text-sm text-ink-secondary hover:bg-hover"
              onClick={() => {
                useArtifactStore.getState().setPanelMode("tools");
                useUIStore.getState().setToolPanelOpen(true);
              }}
            >
              {operations.some((t) => t.status === "running")
                ? "Working"
                : operations.some((t) => t.status === "error")
                  ? "Tool error"
                  : "Activity"}{" "}
              · {operations.length} {operations.length === 1 ? "step" : "steps"} · {last.name} ›
            </button>
          </div>
        )}
        <ReviewRequests sessionKey={sessionKey} canonical={canonical} />
        {tracked && tracked.status !== "Working" && !passage && (
          <div
            role="status"
            className="mx-auto flex w-full max-w-[800px] justify-between gap-2 px-4 py-2 text-sm text-ink-secondary"
          >
            {tracked.status}
            <button onClick={() => forgetRun(sessionKey, tracked.id)}>Dismiss</button>
          </div>
        )}
        {passage ? (
          <button
            type="button"
            className="mx-auto mb-4 shrink-0 rounded-full bg-button px-5 py-2 text-on-button"
            onClick={() => openSession(sessionKey)}
          >
            Return to latest messages
          </button>
        ) : (
          <ChatInput key={"composer:" + sessionKey} />
        )}
      </div>
    </div>
  );
}
