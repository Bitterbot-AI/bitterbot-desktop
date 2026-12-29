import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { resolveSessionAgentId } from "../../agents/agent-scope.js";
import { scriptDraftRequested } from "../../agents/draft-policy.js";
import { GENERATED_NOTE_FIELD } from "../../agents/generated-note.js";
import { resolveThinkingDefault } from "../../agents/model-selection.js";
import { getProject } from "../../agents/projects.js";
import { openTranscriptForAgent } from "../../agents/runtime/open-transcript.js";
import {
  TRANSCRIPT_VERSION,
  type TranscriptMessage,
} from "../../agents/runtime/transcript/types.js";
import { resolveAgentTimeoutMs } from "../../agents/timeout.js";
import { dispatchInboundMessage } from "../../auto-reply/dispatch.js";
import { createReplyDispatcher } from "../../auto-reply/reply/reply-dispatcher.js";
import type { MsgContext } from "../../auto-reply/templating.js";
import { createReplyPrefixOptions } from "../../channels/reply-prefix.js";
import { resolveSessionFilePath, updateSessionStore } from "../../config/sessions.js";
import { possibleWorkflow } from "../../memory/decision-workflows.js";
import { resolveSendPolicy } from "../../sessions/send-policy.js";
import { INTERNAL_MESSAGE_CHANNEL } from "../../utils/message-channel.js";
import {
  abortChatRunById,
  abortChatRunsForSessionKey,
  type ChatAbortControllerEntry,
  type ChatAbortOps,
  isChatStopCommandText,
  resolveChatRunExpiresAtMs,
} from "../chat-abort.js";
import { type ChatImageContent, parseMessageWithAttachments } from "../chat-attachments.js";
import { stripEnvelopeFromMessages } from "../chat-sanitize.js";
import { GATEWAY_CLIENT_CAPS, hasGatewayClientCap } from "../protocol/client-info.js";
import {
  ErrorCodes,
  errorShape,
  formatValidationErrors,
  validateChatAbortParams,
  validateChatHistoryParams,
  validateChatInjectParams,
  validateChatSendParams,
} from "../protocol/index.js";
import {
  beginEvidence,
  finishEvidence,
  listEvidence,
  markEvidence,
  recordedDelivery,
} from "../run-evidence.js";
import { getMaxChatHistoryMessagesBytes } from "../server-constants.js";
import {
  capArrayByJsonBytes,
  loadSessionEntry,
  readSessionMessages,
  resolveSessionModelRef,
} from "../session-utils.js";
import { formatForLog } from "../ws-log.js";
import { injectTimestamp, timestampOptsFromConfig } from "./agent-timestamp.js";
import { normalizeRpcAttachmentsToChatAttachments } from "./attachment-normalize.js";
import { canOpenProjectSessions } from "./project-access.js";
import type { GatewayClient, GatewayRequestContext, GatewayRequestHandlers } from "./types.js";

type TranscriptAppendResult = {
  ok: boolean;
  messageId?: string;
  message?: Record<string, unknown>;
  error?: string;
};

type AppendMessageArg = TranscriptMessage;
type AbortOrigin = "rpc" | "stop-command";

type AbortedPartialSnapshot = {
  runId: string;
  sessionId: string;
  text: string;
  abortOrigin: AbortOrigin;
};

function stripDisallowedChatControlChars(message: string): string {
  let output = "";
  for (const char of message) {
    const code = char.charCodeAt(0);
    if (code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127)) {
      output += char;
    }
  }
  return output;
}

export function sanitizeChatSendMessageInput(
  message: string,
): { ok: true; message: string } | { ok: false; error: string } {
  const normalized = message.normalize("NFC");
  if (normalized.includes("\u0000")) {
    return { ok: false, error: "message must not contain null bytes" };
  }
  return { ok: true, message: stripDisallowedChatControlChars(normalized) };
}

function resolveTranscriptPath(params: {
  sessionId: string;
  storePath: string | undefined;
  sessionFile?: string;
  agentId?: string;
}): string | null {
  const { sessionId, storePath, sessionFile, agentId } = params;
  if (!storePath && !sessionFile) {
    return null;
  }
  try {
    const sessionsDir = storePath ? path.dirname(storePath) : undefined;
    return resolveSessionFilePath(
      sessionId,
      sessionFile ? { sessionFile } : undefined,
      sessionsDir || agentId ? { sessionsDir, agentId } : undefined,
    );
  } catch {
    return null;
  }
}

function ensureTranscriptFile(params: { transcriptPath: string; sessionId: string }): {
  ok: boolean;
  error?: string;
} {
  if (fs.existsSync(params.transcriptPath)) {
    return { ok: true };
  }
  try {
    fs.mkdirSync(path.dirname(params.transcriptPath), { recursive: true });
    const header = {
      type: "session",
      version: TRANSCRIPT_VERSION,
      id: params.sessionId,
      timestamp: new Date().toISOString(),
      cwd: process.cwd(),
    };
    fs.writeFileSync(params.transcriptPath, `${JSON.stringify(header)}\n`, "utf-8");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function transcriptHasIdempotencyKey(transcriptPath: string, idempotencyKey: string): boolean {
  try {
    const lines = fs.readFileSync(transcriptPath, "utf-8").split(/\r?\n/);
    for (const line of lines) {
      if (!line.trim()) {
        continue;
      }
      const parsed = JSON.parse(line) as { message?: { idempotencyKey?: unknown } };
      if (parsed?.message?.idempotencyKey === idempotencyKey) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

function appendAssistantTranscriptMessage(params: {
  message: string;
  /** A host-handled turn has no model run to append the owner's message. */
  ownerMessage?: string;
  label?: string;
  sessionId: string;
  storePath: string | undefined;
  sessionFile?: string;
  agentId?: string;
  createIfMissing?: boolean;
  idempotencyKey?: string;
  /** A system-generated one-line note (see `GENERATED_NOTE_FIELD`). */
  generatedNote?: boolean;
  abortMeta?: {
    aborted: true;
    origin: AbortOrigin;
    runId: string;
  };
}): TranscriptAppendResult {
  const transcriptPath = resolveTranscriptPath({
    sessionId: params.sessionId,
    storePath: params.storePath,
    sessionFile: params.sessionFile,
    agentId: params.agentId,
  });
  if (!transcriptPath) {
    return { ok: false, error: "transcript path not resolved" };
  }

  if (!fs.existsSync(transcriptPath)) {
    if (!params.createIfMissing) {
      return { ok: false, error: "transcript file not found" };
    }
    const ensured = ensureTranscriptFile({
      transcriptPath,
      sessionId: params.sessionId,
    });
    if (!ensured.ok) {
      return { ok: false, error: ensured.error ?? "failed to create transcript file" };
    }
  }

  if (params.idempotencyKey && transcriptHasIdempotencyKey(transcriptPath, params.idempotencyKey)) {
    return { ok: true };
  }

  const now = Date.now();
  const labelPrefix = params.label ? `[${params.label}]\n\n` : "";
  const usage = {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      total: 0,
    },
  };
  const messageBody: AppendMessageArg & Record<string, unknown> = {
    role: "assistant",
    content: [{ type: "text", text: `${labelPrefix}${params.message}` }],
    timestamp: now,
    // Pi stopReason is a strict enum; this is not model output, but we still store it as a
    // normal assistant message so it participates in the session parentId chain.
    stopReason: "stop",
    usage,
    // Make these explicit so downstream tooling never treats this as model output.
    api: "openai-responses",
    provider: "bitterbot",
    model: "gateway-injected",
    ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
    ...(params.generatedNote ? { [GENERATED_NOTE_FIELD]: true } : {}),
    ...(params.abortMeta
      ? {
          bitterbotAbort: {
            aborted: true,
            origin: params.abortMeta.origin,
            runId: params.abortMeta.runId,
          },
        }
      : {}),
  };

  try {
    // IMPORTANT: Use SessionManager so the entry is attached to the current leaf via parentId.
    // Raw jsonl appends break the parent chain and can hide compaction summaries from context.
    const sessionManager = openTranscriptForAgent(transcriptPath, { agentId: params.agentId });
    if (params.ownerMessage)
      sessionManager.appendMessage({
        role: "user",
        content: [{ type: "text", text: params.ownerMessage }],
        timestamp: now,
      });
    const messageId = sessionManager.appendMessage(messageBody);
    return { ok: true, messageId, message: messageBody };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function collectSessionAbortPartials(params: {
  chatAbortControllers: Map<string, ChatAbortControllerEntry>;
  chatRunBuffers: Map<string, string>;
  sessionKey: string;
  abortOrigin: AbortOrigin;
}): AbortedPartialSnapshot[] {
  const out: AbortedPartialSnapshot[] = [];
  for (const [runId, active] of params.chatAbortControllers) {
    if (active.sessionKey !== params.sessionKey) {
      continue;
    }
    const text = params.chatRunBuffers.get(runId);
    if (!text || !text.trim()) {
      continue;
    }
    out.push({
      runId,
      sessionId: active.sessionId,
      text,
      abortOrigin: params.abortOrigin,
    });
  }
  return out;
}

function persistAbortedPartials(params: {
  context: Pick<GatewayRequestContext, "logGateway">;
  sessionKey: string;
  snapshots: AbortedPartialSnapshot[];
}) {
  if (params.snapshots.length === 0) {
    return;
  }
  const { cfg, storePath, entry } = loadSessionEntry(params.sessionKey);
  const agentId = resolveSessionAgentId({ sessionKey: params.sessionKey, config: cfg });
  for (const snapshot of params.snapshots) {
    const sessionId = entry?.sessionId ?? snapshot.sessionId ?? snapshot.runId;
    const appended = appendAssistantTranscriptMessage({
      message: snapshot.text,
      sessionId,
      storePath,
      sessionFile: entry?.sessionFile,
      // The agent's configured engine decides which transcript store appends.
      agentId,
      createIfMissing: true,
      idempotencyKey: `${snapshot.runId}:assistant`,
      abortMeta: {
        aborted: true,
        origin: snapshot.abortOrigin,
        runId: snapshot.runId,
      },
    });
    if (!appended.ok) {
      params.context.logGateway.warn(
        `chat.abort transcript append failed: ${appended.error ?? "unknown error"}`,
      );
    }
  }
}

function createChatAbortOps(context: GatewayRequestContext): ChatAbortOps {
  return {
    chatAbortControllers: context.chatAbortControllers,
    chatRunBuffers: context.chatRunBuffers,
    chatDeltaSentAt: context.chatDeltaSentAt,
    chatAbortedRuns: context.chatAbortedRuns,
    removeChatRun: context.removeChatRun,
    agentRunSeq: context.agentRunSeq,
    broadcast: context.broadcast,
    nodeSendToSession: context.nodeSendToSession,
  };
}

function abortChatRunsForSessionKeyWithPartials(params: {
  context: GatewayRequestContext;
  ops: ChatAbortOps;
  sessionKey: string;
  abortOrigin: AbortOrigin;
  stopReason?: string;
}) {
  const snapshots = collectSessionAbortPartials({
    chatAbortControllers: params.context.chatAbortControllers,
    chatRunBuffers: params.context.chatRunBuffers,
    sessionKey: params.sessionKey,
    abortOrigin: params.abortOrigin,
  });
  const res = abortChatRunsForSessionKey(params.ops, {
    sessionKey: params.sessionKey,
    stopReason: params.stopReason,
  });
  if (res.aborted) {
    persistAbortedPartials({
      context: params.context,
      sessionKey: params.sessionKey,
      snapshots,
    });
  }
  return res;
}

function nextChatSeq(context: { agentRunSeq: Map<string, number> }, runId: string) {
  const next = (context.agentRunSeq.get(runId) ?? 0) + 1;
  context.agentRunSeq.set(runId, next);
  return next;
}

function broadcastChatFinal(params: {
  context: Pick<GatewayRequestContext, "broadcast" | "nodeSendToSession" | "agentRunSeq">;
  runId: string;
  sessionKey: string;
  message?: Record<string, unknown>;
}) {
  const seq = nextChatSeq({ agentRunSeq: params.context.agentRunSeq }, params.runId);
  const payload = {
    runId: params.runId,
    sessionKey: params.sessionKey,
    seq,
    state: "final" as const,
    message: params.message,
  };
  params.context.broadcast("chat", payload);
  params.context.nodeSendToSession(params.sessionKey, "chat", payload);
  params.context.agentRunSeq.delete(params.runId);
}

/**
 * Show a gateway-injected transcript message in connected chat UIs right
 * away: a `final` chat event on a run id of its own (`inject-<messageId>`),
 * which a client appends as a separate message. Used by `chat.inject` and
 * for the generated one-line note of a `chat.send` turn.
 */
function broadcastInjectedMessage(params: {
  context: Pick<GatewayRequestContext, "broadcast" | "nodeSendToSession">;
  sessionKey: string;
  messageId: string;
  message: Record<string, unknown>;
}) {
  const chatPayload = {
    runId: `inject-${params.messageId}`,
    sessionKey: params.sessionKey,
    seq: 0,
    state: "final" as const,
    message: params.message,
  };
  params.context.broadcast("chat", chatPayload);
  params.context.nodeSendToSession(params.sessionKey, "chat", chatPayload);
}

function broadcastChatError(params: {
  context: Pick<GatewayRequestContext, "broadcast" | "nodeSendToSession" | "agentRunSeq">;
  runId: string;
  sessionKey: string;
  errorMessage?: string;
}) {
  const seq = nextChatSeq({ agentRunSeq: params.context.agentRunSeq }, params.runId);
  const payload = {
    runId: params.runId,
    sessionKey: params.sessionKey,
    seq,
    state: "error" as const,
    errorMessage: params.errorMessage,
  };
  params.context.broadcast("chat", payload);
  params.context.nodeSendToSession(params.sessionKey, "chat", payload);
  params.context.agentRunSeq.delete(params.runId);
}

function matchesBinding(
  binding: { sessionId: string; projectId?: string } | undefined,
  current: { sessionId: string; projectId?: string } | undefined,
) {
  return (
    !binding ||
    (binding.sessionId === current?.sessionId && binding.projectId === current.projectId)
  );
}

// A missing receipt (including after restart) is never permission to resend.
function deliveryStatus(
  context: GatewayRequestContext,
  sessionKey: string,
  runId: string,
  client: GatewayClient | null,
) {
  const active = context.chatAbortControllers.get(runId);
  const cached = context.dedupe.get(`chat:${runId}`);
  const { entry, canonicalKey } = loadSessionEntry(sessionKey);
  if (entry?.projectId && (!canOpenProjectSessions(client) || !getProject(entry.projectId)))
    return "unknown";
  if (active)
    return active.sessionKey === sessionKey && matchesBinding(active.chatBinding, entry)
      ? "in_flight"
      : "unknown";
  if (cached) {
    if (cached.sessionKey !== sessionKey || !matchesBinding(cached.chatBinding, entry))
      return "unknown";
    return cached.ok ? "ok" : "error";
  }
  return canOpenProjectSessions(client) && client?.connect?.scopes?.includes("operator.admin")
    ? recordedDelivery(canonicalKey, runId, entry)
    : "unknown";
}

export const chatHandlers: GatewayRequestHandlers = {
  "chat.receipts": ({ respond }) =>
    respond(true, { runs: listEvidence((key) => loadSessionEntry(key).entry) }),
  "chat.receipt.mark": ({ respond, params }) => {
    const { sessionKey, runId, mark } = params;
    if (
      typeof sessionKey !== "string" ||
      typeof runId !== "string" ||
      (mark !== "yes" && mark !== "no" && mark !== "seen" && mark !== "delete") ||
      !markEvidence((key) => loadSessionEntry(key).entry, sessionKey, runId, mark)
    ) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "Receipt unavailable."));
      return;
    }
    respond(true, { ok: true });
  },
  "chat.delivery": ({ params, context, respond, client }) => {
    // Same session + run identifier shape as abort, with a required run ID.
    if (!validateChatAbortParams(params) || !params.runId) {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.INVALID_REQUEST, "Expected sessionKey and runId"),
      );
      return;
    }
    const { sessionKey, runId } = params;
    respond(true, {
      runId,
      status: deliveryStatus(context, sessionKey, runId, client),
    });
  },
  "chat.history": async ({ params, respond, context, client }) => {
    if (!validateChatHistoryParams(params)) {
      respond(
        false,
        undefined,
        errorShape(
          ErrorCodes.INVALID_REQUEST,
          `invalid chat.history params: ${formatValidationErrors(validateChatHistoryParams.errors)}`,
        ),
      );
      return;
    }
    const { sessionKey, limit } = params as {
      sessionKey: string;
      limit?: number;
    };
    const { cfg, storePath, entry } = loadSessionEntry(sessionKey);
    if (entry?.projectId && !canOpenProjectSessions(client)) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "Session unavailable"));
      return;
    }
    const sessionId = entry?.sessionId;
    const rawMessages =
      sessionId && storePath ? readSessionMessages(sessionId, storePath, entry?.sessionFile) : [];
    const hardMax = 1000;
    const defaultLimit = 200;
    const requested = typeof limit === "number" ? limit : defaultLimit;
    const max = Math.min(hardMax, requested);
    const end =
      typeof params.through === "number"
        ? Math.min(params.through, rawMessages.length)
        : rawMessages.length;
    const sliced = rawMessages.slice(Math.max(0, end - max), end);
    const sanitized = stripEnvelopeFromMessages(sliced);
    const capped = capArrayByJsonBytes(sanitized, getMaxChatHistoryMessagesBytes()).items;
    let thinkingLevel = entry?.thinkingLevel;
    if (!thinkingLevel) {
      const configured = cfg.agents?.defaults?.thinkingDefault;
      if (configured) {
        thinkingLevel = configured;
      } else {
        const sessionAgentId = resolveSessionAgentId({ sessionKey, config: cfg });
        const { provider, model } = resolveSessionModelRef(cfg, entry, sessionAgentId);
        const catalog = await context.loadGatewayModelCatalog();
        thinkingLevel = resolveThinkingDefault({
          cfg,
          provider,
          model,
          catalog,
        });
      }
    }
    const verboseLevel = entry?.verboseLevel ?? cfg.agents?.defaults?.verboseDefault;
    respond(true, {
      sessionKey,
      sessionId,
      messages: capped,
      thinkingLevel,
      verboseLevel,
    });
  },
  "chat.abort": ({ params, respond, context, client }) => {
    if (!validateChatAbortParams(params)) {
      respond(
        false,
        undefined,
        errorShape(
          ErrorCodes.INVALID_REQUEST,
          `invalid chat.abort params: ${formatValidationErrors(validateChatAbortParams.errors)}`,
        ),
      );
      return;
    }
    const { sessionKey: rawSessionKey, runId } = params as {
      sessionKey: string;
      runId?: string;
    };

    if (!canOpenProjectSessions(client) && loadSessionEntry(rawSessionKey).entry?.projectId) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "Session unavailable"));
      return;
    }
    const ops = createChatAbortOps(context);

    if (!runId) {
      const res = abortChatRunsForSessionKeyWithPartials({
        context,
        ops,
        sessionKey: rawSessionKey,
        abortOrigin: "rpc",
        stopReason: "rpc",
      });
      respond(true, { ok: true, aborted: res.aborted, runIds: res.runIds });
      return;
    }

    const active = context.chatAbortControllers.get(runId);
    if (!active) {
      respond(true, { ok: true, aborted: false, runIds: [] });
      return;
    }
    if (active.sessionKey !== rawSessionKey) {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.INVALID_REQUEST, "runId does not match sessionKey"),
      );
      return;
    }

    const partialText = context.chatRunBuffers.get(runId);
    const res = abortChatRunById(ops, {
      runId,
      sessionKey: rawSessionKey,
      stopReason: "rpc",
    });
    if (res.aborted && partialText && partialText.trim()) {
      persistAbortedPartials({
        context,
        sessionKey: rawSessionKey,
        snapshots: [
          {
            runId,
            sessionId: active.sessionId,
            text: partialText,
            abortOrigin: "rpc",
          },
        ],
      });
    }
    respond(true, {
      ok: true,
      aborted: res.aborted,
      runIds: res.aborted ? [runId] : [],
    });
  },
  // Explicit conversation-wide stop. A single-run abort must never take
  // unrelated children of the same requester down with it. Admin only.
  "chat.stopTree": async ({ params, client, context, respond }) => {
    if (!validateChatAbortParams(params) || params.runId) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "Choose one conversation."));
      return;
    }
    const { cfg, entry, canonicalKey } = loadSessionEntry(params.sessionKey);
    if (entry?.projectId && !canOpenProjectSessions(client)) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "Session unavailable"));
      return;
    }
    const { stopSubagentsForRequester } = await import("../../auto-reply/reply/abort.js");
    const { clearSessionQueues } = await import("../../auto-reply/reply/queue.js");
    const keys = new Set([params.sessionKey, canonicalKey].filter(Boolean));
    const runIds: string[] = [];
    for (const sessionKey of keys) {
      const result = abortChatRunsForSessionKeyWithPartials({
        context,
        ops: createChatAbortOps(context),
        sessionKey,
        abortOrigin: "rpc",
        stopReason: "rpc",
      });
      runIds.push(...result.runIds);
    }
    const queues = clearSessionQueues([...keys, ...(entry?.sessionId ? [entry.sessionId] : [])]);
    const children = stopSubagentsForRequester({
      cfg,
      requesterSessionKey: canonicalKey || params.sessionKey,
    });
    respond(true, {
      runIds,
      children: children.stopped,
      queued: queues.followupCleared + queues.laneCleared,
    });
  },
  // A proposal has no write authority. Applying it is a separately
  // authorized, version-checked user action in the file editor.
  "chat.review": (args) =>
    chatHandlers["chat.send"]!({
      ...args,
      params: { ...args.params, proposalOnly: true, draftOnly: true },
    }),
  "chat.draft": (args) =>
    chatHandlers["chat.send"]!({
      ...args,
      params: { ...args.params, draftOnly: true },
    }),
  "chat.send": async ({ params, respond, context, client }) => {
    if (!validateChatSendParams(params)) {
      respond(
        false,
        undefined,
        errorShape(
          ErrorCodes.INVALID_REQUEST,
          `invalid chat.send params: ${formatValidationErrors(validateChatSendParams.errors)}`,
        ),
      );
      return;
    }
    const p = params as {
      sessionKey: string;
      message: string;
      thinking?: string;
      deliver?: boolean;
      attachments?: Array<{
        type?: string;
        mimeType?: string;
        fileName?: string;
        content?: unknown;
      }>;
      timeoutMs?: number;
      idempotencyKey: string;
      resumeOnly?: boolean;
      draftOnly?: true;
      proposalOnly?: true;
      projectId?: string;
    };
    // A status probe must never record another user turn or dispatch work.
    // A cache miss after restart or eviction is ambiguous, not a refusal.
    if (p.resumeOnly) {
      const status = deliveryStatus(context, p.sessionKey, p.idempotencyKey, client);
      respond(true, { runId: p.idempotencyKey, status });
      return;
    }
    const sanitizedMessageResult = sanitizeChatSendMessageInput(p.message);
    if (!sanitizedMessageResult.ok) {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.INVALID_REQUEST, sanitizedMessageResult.error),
      );
      return;
    }
    const inboundMessage = sanitizedMessageResult.message;

    const draftOnly =
      p.proposalOnly === true || p.draftOnly === true || scriptDraftRequested(inboundMessage);
    if (draftOnly && (p.deliver || /^\s*[!/]/.test(inboundMessage))) {
      respond(
        false,
        undefined,
        errorShape(
          ErrorCodes.INVALID_REQUEST,
          "Draft only accepts conversation text. Commands and external delivery are disabled.",
        ),
      );
      return;
    }
    const stopCommand = !draftOnly && isChatStopCommandText(inboundMessage);
    const normalizedAttachments = normalizeRpcAttachmentsToChatAttachments(p.attachments);
    if (p.attachments && p.attachments.length !== normalizedAttachments.length) {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.INVALID_REQUEST, "Invalid attachment. Remove it before sending."),
      );
      return;
    }
    const rawMessage = inboundMessage.trim();
    if (!rawMessage && normalizedAttachments.length === 0) {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.INVALID_REQUEST, "message or attachment required"),
      );
      return;
    }
    let parsedMessage = inboundMessage;
    let parsedImages: ChatImageContent[] = [];
    if (normalizedAttachments.length > 0) {
      try {
        const parsed = await parseMessageWithAttachments(inboundMessage, normalizedAttachments, {
          maxBytes: 5_000_000,
          log: context.logGateway,
        });
        if (parsed.images.length !== p.attachments?.length)
          throw new Error(
            "An attachment was not a supported image. Remove it or choose a different file.",
          );
        parsedMessage = parsed.message;
        parsedImages = parsed.images;
      } catch (err) {
        respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, String(err)));
        return;
      }
    }
    const rawSessionKey = p.sessionKey;
    const { cfg, entry, canonicalKey: sessionKey } = loadSessionEntry(rawSessionKey);

    // A client may assert an expected membership, never grant one. Only
    // sessions.patch can bind a project, including for the first turn.
    const projectId = entry?.projectId;
    if (
      (projectId && !canOpenProjectSessions(client)) ||
      (!stopCommand &&
        ((p.projectId !== undefined && p.projectId !== projectId) ||
          (projectId && !getProject(projectId))))
    ) {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.INVALID_REQUEST, "Project unavailable for this conversation"),
      );
      return;
    }
    const timeoutMs = resolveAgentTimeoutMs({
      cfg,
      overrideMs: p.timeoutMs,
    });
    const now = Date.now();
    const clientRunId = p.idempotencyKey;

    const sendPolicy = resolveSendPolicy({
      cfg,
      entry,
      sessionKey,
      channel: entry?.channel,
      chatType: entry?.chatType,
    });
    if (sendPolicy === "deny") {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.INVALID_REQUEST, "send blocked by session policy"),
      );
      return;
    }

    if (stopCommand) {
      const res = abortChatRunsForSessionKeyWithPartials({
        context,
        ops: createChatAbortOps(context),
        sessionKey: rawSessionKey,
        abortOrigin: "stop-command",
        stopReason: "stop",
      });
      respond(true, { ok: true, aborted: res.aborted, runIds: res.runIds });
      return;
    }

    const cached = context.dedupe.get(`chat:${clientRunId}`);
    const activeExisting = context.chatAbortControllers.get(clientRunId);
    if (
      (cached &&
        (cached.sessionKey !== rawSessionKey || !matchesBinding(cached.chatBinding, entry))) ||
      (activeExisting &&
        (activeExisting.sessionKey !== rawSessionKey ||
          !matchesBinding(activeExisting.chatBinding, entry)))
    ) {
      respond(
        false,
        undefined,
        errorShape(ErrorCodes.INVALID_REQUEST, "Use a new request ID for this conversation"),
      );
      return;
    }
    if (cached) {
      respond(cached.ok, cached.payload, cached.error, {
        cached: true,
      });
      return;
    }

    if (activeExisting) {
      respond(true, { runId: clientRunId, status: "in_flight" as const }, undefined, {
        cached: true,
        runId: clientRunId,
      });
      return;
    }

    // Reserve before any side effect. A retained ID, including an interrupted
    // run, cannot fall through to a second dispatch after a process restart.
    const chatBinding = entry?.sessionId ? { sessionId: entry.sessionId, projectId } : undefined;
    const recorded = !!chatBinding && client?.connect?.scopes?.includes("operator.admin") === true;
    if (
      recorded &&
      !beginEvidence({
        runId: clientRunId,
        sessionKey,
        ...chatBinding,
        started: now,
        state: "started",
        mode: p.proposalOnly ? "review" : draftOnly ? "draft" : "standard",
        images: parsedImages.length,
        tools: 0,
        errors: 0,
      })
    ) {
      respond(
        false,
        undefined,
        errorShape(
          ErrorCodes.UNAVAILABLE,
          "Cannot reserve this request. It may have already run. Check recent work and gateway storage before starting another request.",
        ),
      );
      return;
    }

    // PLAN-20: record the user turn in the session-context tracker so
    // interceptors (recall-before-claim, protocol-quiet-in-groups,
    // calibrate-claim-confidence) see real recent-turn previews, and
    // attempt outcome backfill for any pending intervention records
    // matched to the next-turn user reaction (thanks/wrong/cancel/etc).
    //
    // Both must key by the SAME string the interceptor runner sees. That is
    // the canonical key, lowercased (resolveSessionKey lowercases an explicit
    // ctx.SessionKey) — NOT the raw RPC param. Keying by the raw param meant a
    // client sending "main" wrote turns under "main" while records landed
    // under "agent:main:main", so no record was ever matched and outcome_tag
    // stayed NULL for every intervention.
    if (!projectId && !draftOnly) {
      const interceptorSessionKey = sessionKey.toLowerCase();
      void import("../../agents/skills/session-context-tracker.js")
        .then((m) => m.recordTurn(interceptorSessionKey, "user", inboundMessage))
        .catch(() => {
          /* tracker is best-effort */
        });
      void import("../../agents/skills/outcome-backfill.js")
        .then(({ backfillFromUserMessage }) => {
          backfillFromUserMessage(interceptorSessionKey, inboundMessage);
        })
        .catch(() => {
          /* best-effort */
        });
    }

    try {
      const abortController = new AbortController();
      context.chatAbortControllers.set(clientRunId, {
        chatBinding,
        controller: abortController,
        sessionId: entry?.sessionId ?? clientRunId,
        sessionKey: rawSessionKey,
        startedAtMs: now,
        expiresAtMs: resolveChatRunExpiresAtMs({ now, timeoutMs }),
      });
      const ackPayload = {
        canonicalKey: sessionKey,
        policy: {
          mode: p.proposalOnly ? "review" : draftOnly ? "draft" : "standard",
          projectOnly: !!projectId,
          tools: draftOnly ? "none" : "configured",
          ...(draftOnly
            ? {}
            : {
                configuredExec: {
                  host: cfg.tools?.exec?.host,
                  ask: cfg.tools?.exec?.ask,
                  security: cfg.tools?.exec?.security,
                },
              }),
        },
        runId: clientRunId,
        status: "started" as const,
      };
      respond(true, recorded ? { ...ackPayload, receiptKey: sessionKey } : ackPayload, undefined, {
        runId: clientRunId,
      });

      const trimmedMessage = parsedMessage.trim();
      const injectThinking = Boolean(
        p.thinking && trimmedMessage && !trimmedMessage.startsWith("/"),
      );
      const commandBody =
        !draftOnly && injectThinking ? `/think ${p.thinking} ${parsedMessage}` : parsedMessage;
      const clientInfo = client?.connect?.client;
      // Inject timestamp so agents know the current date/time.
      // Only BodyForAgent gets the timestamp — Body stays raw for UI display.
      // See: https://github.com/bitterbot/bitterbot/issues/3658
      const stampedMessage = injectTimestamp(parsedMessage, timestampOptsFromConfig(cfg));

      const ctx: MsgContext = {
        Body: parsedMessage,
        BodyForAgent: p.proposalOnly
          ? "Propose a complete replacement in a single fenced code block for review. Explain the impact separately. Wait for the user to apply changes in the editor. Do not perform any actions.\n\n" +
            stampedMessage
          : stampedMessage,
        BodyForCommands: commandBody,
        RawBody: parsedMessage,
        CommandBody: commandBody,
        SessionKey: sessionKey,
        Provider: INTERNAL_MESSAGE_CHANNEL,
        Surface: INTERNAL_MESSAGE_CHANNEL,
        OriginatingChannel: INTERNAL_MESSAGE_CHANNEL,
        ChatType: "direct",
        CommandAuthorized: !projectId && !draftOnly,
        MessageSid: clientRunId,
        SenderId: clientInfo?.id,
        SenderName: clientInfo?.displayName,
        SenderUsername: clientInfo?.displayName,
        GatewayClientScopes: client?.connect?.scopes,
      };

      const agentId = resolveSessionAgentId({
        sessionKey,
        config: cfg,
      });
      const { onModelSelected, ...prefixOptions } = createReplyPrefixOptions({
        cfg,
        agentId,
        channel: INTERNAL_MESSAGE_CHANNEL,
      });
      const finalReplyParts: string[] = [];
      const dispatcher = createReplyDispatcher({
        ...prefixOptions,
        onError: (err) => {
          context.logGateway.warn(`webchat dispatch failed: ${formatForLog(err)}`);
        },
        deliver: async (payload, info) => {
          if (info.kind !== "final") {
            return;
          }
          const text = payload.text?.trim() ?? "";
          if (!text) {
            return;
          }
          finalReplyParts.push(text);
        },
      });

      let agentRunStarted = false;
      const dispatchParams: Parameters<typeof dispatchInboundMessage>[0] = {
        ctx,
        cfg,
        dispatcher,
        replyOptions: {
          runId: clientRunId,
          abortSignal: abortController.signal,
          images: parsedImages.length > 0 ? parsedImages : undefined,
          disableBlockStreaming: true,
          projectId,
          ...(draftOnly ? { draftOnly: true } : {}),
          // The reply of an agent run reaches this surface through the agent
          // event stream, and the final payload text is discarded below. The
          // turn's generated one-line note ("Memory updated", a practice
          // offer, "Practice saved", "Applied: ...") is therefore taken here:
          // persisted as a short assistant message of its own after the
          // answer (so `chat.history` returns it) and broadcast like a
          // `chat.inject` message (so it shows without a reload). True only
          // when both happened: an offer the owner cannot see is not armed.
          deliverGeneratedNote: (text) => {
            const note = text.trim();
            if (!note || !agentRunStarted) {
              return false;
            }
            const { storePath: latestStorePath, entry: latestEntry } = loadSessionEntry(sessionKey);
            const sessionId = latestEntry?.sessionId ?? entry?.sessionId;
            if (!sessionId) {
              return false;
            }
            const appended = appendAssistantTranscriptMessage({
              message: note,
              sessionId,
              storePath: latestStorePath,
              sessionFile: latestEntry?.sessionFile,
              agentId,
              createIfMissing: false,
              generatedNote: true,
            });
            if (!appended.ok || !appended.messageId || !appended.message) {
              context.logGateway.warn(
                `webchat generated note not persisted: ${appended.error ?? "unknown error"}`,
              );
              return false;
            }
            broadcastInjectedMessage({
              context,
              sessionKey: rawSessionKey,
              messageId: appended.messageId,
              message: appended.message,
            });
            return true;
          },
          onAgentRunStart: (runId) => {
            agentRunStarted = true;
            const connId = typeof client?.connId === "string" ? client.connId : undefined;
            const wantsToolEvents = hasGatewayClientCap(
              client?.connect?.caps,
              GATEWAY_CLIENT_CAPS.TOOL_EVENTS,
            );
            if (connId && wantsToolEvents) {
              context.registerToolEventRecipient(runId, connId);
              // Register for any other active runs *in the same session* so
              // late-joining clients (e.g. page refresh mid-response) receive
              // in-progress tool events without leaking cross-session data.
              for (const [activeRunId, active] of context.chatAbortControllers) {
                if (activeRunId !== runId && active.sessionKey === p.sessionKey) {
                  context.registerToolEventRecipient(activeRunId, connId);
                }
              }
            }
          },
          onModelSelected,
        },
      };
      let ownerReply = false;
      const dispatch = async () => {
        const admin =
          canOpenProjectSessions(client) && client?.connect?.scopes?.includes("operator.admin");
        if (
          !admin ||
          draftOnly ||
          projectId ||
          entry?.spawnedBy ||
          entry?.excludeFromPersonalMemory ||
          p.deliver ||
          parsedImages.length ||
          !possibleWorkflow(rawMessage, !!cfg.memory?.decisionEvidence?.length)
        )
          return dispatchInboundMessage(dispatchParams);
        const { decisionTurn } = await import("./decision-turn.js");
        const action = await decisionTurn({
          cfg,
          agentId,
          sessionKey,
          runId: clientRunId,
          text: rawMessage,
          signal: abortController.signal,
        });
        abortController.signal.throwIfAborted();
        if (action.reply) {
          ownerReply = true;
          finalReplyParts.push(action.reply);
          if (!entry?.sessionId) {
            const target = loadSessionEntry(sessionKey);
            await updateSessionStore(target.storePath, (store) => {
              store[sessionKey] ??= { sessionId: randomUUID(), updatedAt: Date.now() };
            });
          }
          return;
        }
        const note = action.observe
          ? await action.observe(() => dispatchInboundMessage(dispatchParams))
          : action.note;
        if (!action.observe) await dispatchInboundMessage(dispatchParams);
        if (note && !abortController.signal.aborted) {
          if (agentRunStarted) await dispatchParams.replyOptions?.deliverGeneratedNote?.(note);
          else finalReplyParts.push(note);
        }
      };
      void dispatch()
        .then(() => {
          if (abortController.signal.aborted && ownerReply) return;
          if (!agentRunStarted) {
            const combinedReply = finalReplyParts
              .map((part) => part.trim())
              .filter(Boolean)
              .join("\n\n")
              .trim();
            let message: Record<string, unknown> | undefined;
            let saved = false;
            if (combinedReply) {
              const { storePath: latestStorePath, entry: latestEntry } =
                loadSessionEntry(sessionKey);
              const sessionId = latestEntry?.sessionId ?? entry?.sessionId ?? clientRunId;
              const appended = appendAssistantTranscriptMessage({
                message: combinedReply,
                ...(ownerReply ? { ownerMessage: rawMessage, idempotencyKey: clientRunId } : {}),
                sessionId,
                storePath: latestStorePath,
                sessionFile: latestEntry?.sessionFile,
                agentId,
                createIfMissing: true,
              });
              if (appended.ok) {
                saved = true;
                message = appended.message;
              } else {
                context.logGateway.warn(
                  `webchat transcript append failed: ${appended.error ?? "unknown error"}`,
                );
                const now = Date.now();
                message = {
                  role: "assistant",
                  content: [{ type: "text", text: combinedReply }],
                  timestamp: now,
                  // Keep this compatible with Pi stopReason enums even though this message isn't
                  // persisted to the transcript due to the append failure.
                  stopReason: "stop",
                  usage: { input: 0, output: 0, totalTokens: 0 },
                };
              }
            }
            if (recorded) finishEvidence(clientRunId, saved ? "reply" : "check");
            broadcastChatFinal({
              context,
              runId: clientRunId,
              sessionKey: rawSessionKey,
              message,
            });
          }
          context.dedupe.set(`chat:${clientRunId}`, {
            chatBinding,
            sessionKey: rawSessionKey,
            ts: Date.now(),
            ok: true,
            payload: { runId: clientRunId, status: "ok" as const },
          });
        })
        .catch((err) => {
          const error = errorShape(ErrorCodes.UNAVAILABLE, String(err));
          context.dedupe.set(`chat:${clientRunId}`, {
            chatBinding,
            sessionKey: rawSessionKey,
            ts: Date.now(),
            ok: false,
            payload: {
              runId: clientRunId,
              status: "error" as const,
              summary: String(err),
            },
            error,
          });
          broadcastChatError({
            context,
            runId: clientRunId,
            sessionKey: rawSessionKey,
            errorMessage: String(err),
          });
        })
        .finally(() => {
          if (recorded)
            finishEvidence(
              clientRunId,
              abortController.signal.aborted
                ? "stopped"
                : context.dedupe.get("chat:" + clientRunId)?.ok === false
                  ? "failed"
                  : "check",
            );
          context.chatAbortControllers.delete(clientRunId);
        });
    } catch (err) {
      const error = errorShape(ErrorCodes.UNAVAILABLE, String(err));
      context.chatAbortControllers.delete(clientRunId);
      if (recorded) finishEvidence(clientRunId, "failed");
      const payload = {
        runId: clientRunId,
        status: "error" as const,
        summary: String(err),
      };
      context.dedupe.set(`chat:${clientRunId}`, {
        chatBinding,
        sessionKey: rawSessionKey,
        ts: Date.now(),
        ok: false,
        payload,
        error,
      });
      respond(false, payload, error, {
        runId: clientRunId,
        error: formatForLog(err),
      });
    }
  },
  "chat.inject": async ({ params, respond, context }) => {
    if (!validateChatInjectParams(params)) {
      respond(
        false,
        undefined,
        errorShape(
          ErrorCodes.INVALID_REQUEST,
          `invalid chat.inject params: ${formatValidationErrors(validateChatInjectParams.errors)}`,
        ),
      );
      return;
    }
    const p = params as {
      sessionKey: string;
      message: string;
      label?: string;
    };

    // Load session to find transcript file
    const rawSessionKey = p.sessionKey;
    const { cfg, storePath, entry } = loadSessionEntry(rawSessionKey);
    const sessionId = entry?.sessionId;
    if (!sessionId || !storePath) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "session not found"));
      return;
    }

    const appended = appendAssistantTranscriptMessage({
      message: p.message,
      label: p.label,
      sessionId,
      storePath,
      sessionFile: entry?.sessionFile,
      agentId: resolveSessionAgentId({ sessionKey: rawSessionKey, config: cfg }),
      createIfMissing: false,
    });
    if (!appended.ok || !appended.messageId || !appended.message) {
      respond(
        false,
        undefined,
        errorShape(
          ErrorCodes.UNAVAILABLE,
          `failed to write transcript: ${appended.error ?? "unknown error"}`,
        ),
      );
      return;
    }

    // Broadcast to webchat for immediate UI update
    broadcastInjectedMessage({
      context,
      sessionKey: rawSessionKey,
      messageId: appended.messageId,
      message: appended.message,
    });

    respond(true, { ok: true, messageId: appended.messageId });
  },
};
