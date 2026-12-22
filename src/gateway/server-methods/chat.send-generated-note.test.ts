/**
 * PLAN-64: the generated one-line note of a `chat.send` turn ("Memory
 * updated", a practice offer, "Practice saved", "Applied: ...").
 *
 * The desktop app and the browser Control UI show the reply of an agent run
 * from the agent event stream, and `chat.send` discards the final payload
 * text of such a run. The note therefore has a path of its own: persisted as
 * a short assistant message after the answer and broadcast like a
 * `chat.inject` message. Found by driving the real agent on 2026-11-27: the
 * offer was recorded and a bare "yes" answered a question nobody had seen.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GENERATED_NOTE_FIELD } from "../../agents/generated-note.js";
import { TRANSCRIPT_VERSION } from "../../agents/runtime/transcript/types.js";
import type { ReplyDispatcher } from "../../auto-reply/reply/reply-dispatcher.js";
import type { GetReplyOptions } from "../../auto-reply/types.js";

type TranscriptLine = { type?: string; message?: Record<string, unknown> };
type Dispatch = (params: {
  dispatcher: ReplyDispatcher;
  replyOptions: GetReplyOptions;
}) => Promise<void>;

const state = vi.hoisted(() => ({
  transcriptPath: "",
  sessionId: "",
  projectId: undefined as string | undefined,
  dispatch: null as Dispatch | null,
}));

vi.mock("../session-utils.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../session-utils.js")>();
  return {
    ...original,
    loadSessionEntry: () => ({
      cfg: {},
      storePath: path.join(path.dirname(state.transcriptPath), "sessions.json"),
      entry: {
        sessionId: state.sessionId,
        sessionFile: state.transcriptPath,
        projectId: state.projectId,
      },
      canonicalKey: "agent:main:main",
    }),
  };
});

vi.mock("../../agents/projects.js", () => ({
  getProject: (id: string) => (id === "research" ? { id } : undefined),
}));

vi.mock("../../auto-reply/dispatch.js", () => ({
  dispatchInboundMessage: async (params: Parameters<Dispatch>[0]) => {
    await state.dispatch?.(params);
    await params.dispatcher.waitForIdle();
    return {};
  },
}));

const { chatHandlers } = await import("./chat.js");

const OFFER =
  "You have asked for npm downloads after repo clone metrics twice. Include it every time? (yes / no)";
const ANSWER = "Yesterday the repo had 68 unique clones.";

async function readTranscript(): Promise<TranscriptLine[]> {
  const raw = await fs.readFile(state.transcriptPath, "utf-8");
  return raw
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as TranscriptLine);
}

const assistantTexts = (lines: TranscriptLine[]) =>
  lines
    .filter((line) => line.message?.role === "assistant")
    .map((line) => ((line.message?.content ?? []) as Array<{ text?: string }>)[0]?.text);

function createContext() {
  return {
    chatAbortControllers: new Map(),
    chatRunBuffers: new Map<string, string>(),
    chatDeltaSentAt: new Map<string, number>(),
    chatAbortedRuns: new Map<string, number>(),
    agentRunSeq: new Map<string, number>(),
    dedupe: new Map<string, unknown>(),
    removeChatRun: vi.fn(),
    registerToolEventRecipient: vi.fn(),
    broadcast: vi.fn(),
    nodeSendToSession: vi.fn(),
    logGateway: { warn: vi.fn() },
  };
}

/** Send one message and wait until the handler finished its dispatch. */
async function send(context: ReturnType<typeof createContext>, runId: string) {
  const respond = vi.fn();
  await chatHandlers["chat.send"]({
    params: { sessionKey: "main", message: "How many clones yesterday?", idempotencyKey: runId },
    respond,
    context: context as never,
    client: null,
  } as never);
  await vi.waitFor(() => expect(context.dedupe.has(`chat:${runId}`)).toBe(true));
  return respond;
}

it.each([
  ["chat.review", "Propose a change"],
  ["chat.draft", "Show me what you would do next"],
  ["chat.send", "Write a cleanup script for the synthetic sandbox"],
  ["chat.send", "Revise the PowerShell script"],
  ["chat.send", "Explain this script"],
])("restricts %s for %s before dispatch", async (method, message) => {
  const context = createContext();
  const dispatch = vi.fn<Dispatch>().mockResolvedValue(undefined);
  state.dispatch = dispatch;
  const respond = vi.fn();
  try {
    await chatHandlers[method]({
      params: { sessionKey: "main", message, idempotencyKey: "draft-1" },
      respond,
      context,
      client: null,
    } as never);
    await vi.waitFor(() => expect(context.dedupe.has("chat:draft-1")).toBe(true));
    expect(respond.mock.calls[0]?.[1].policy).toMatchObject({
      mode: method === "chat.review" ? "review" : "draft",
      tools: "none",
    });
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        ctx: expect.objectContaining({
          CommandAuthorized: false,
          ...(method === "chat.review"
            ? { BodyForAgent: expect.stringContaining("single fenced code block") }
            : {}),
        }),
        replyOptions: expect.objectContaining({ draftOnly: true }),
      }),
    );
  } finally {
    state.dispatch = null;
  }
});

it.each([{ message: "/reset" }, { message: "publish this", deliver: true }])(
  "rejects commands and delivery in draft mode",
  async (params) => {
    const context = createContext();
    const respond = vi.fn();
    await chatHandlers["chat.draft"]({
      params: { sessionKey: "main", idempotencyKey: "draft-2", ...params },
      respond,
      context,
      client: null,
    } as never);
    expect(respond.mock.calls[0]?.[0]).toBe(false);
    expect(context.chatAbortControllers.size).toBe(0);
  },
);

it("checks a lost acknowledgment without ever dispatching a message", async () => {
  const context = createContext();
  context.dedupe.set("chat:sent", { sessionKey: "main", ok: true });
  for (const [key, id, status] of [
    ["main", "missing", "unknown"],
    ["other", "sent", "unknown"],
    ["main", "sent", "ok"],
  ]) {
    const respond = vi.fn();
    await chatHandlers["chat.send"]({
      params: { sessionKey: key, message: "", idempotencyKey: id, resumeOnly: true },
      respond,
      context,
      client: null,
    } as never);
    expect(respond.mock.calls[0]?.[1]).toEqual({ runId: id, status });
    await chatHandlers["chat.delivery"]({
      params: { sessionKey: key, runId: id },
      respond,
      context,
      client: null,
    } as never);
    expect(respond.mock.calls[1]?.[1]).toEqual({ runId: id, status });
  }
  const invalid = vi.fn();
  await chatHandlers["chat.delivery"]({
    params: { sessionKey: "main", message: "do work" },
    respond: invalid,
    context,
  } as never);
  expect(invalid.mock.calls[0]?.[0]).toBe(false);
  expect(context.chatAbortControllers.size).toBe(0);
  expect(context.broadcast).not.toHaveBeenCalled();
  expect(context.dedupe.size).toBe(1);
});

const chatEvents = (context: ReturnType<typeof createContext>) =>
  context.broadcast.mock.calls
    .filter((call) => call[0] === "chat")
    .map(
      (call) => call[1] as { runId: string; state: string; sessionKey: string; message?: unknown },
    );

/** What the agent runtime does on a run: its own reply is already in the transcript. */
async function appendModelAnswer() {
  const { openTranscriptForAgent } = await import("../../agents/runtime/open-transcript.js");
  openTranscriptForAgent(state.transcriptPath, {}).appendMessage({
    role: "assistant",
    content: [{ type: "text", text: ANSWER }],
    timestamp: Date.now(),
    stopReason: "stop",
    api: "anthropic-messages",
    provider: "anthropic",
    model: "claude",
    usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2 },
  } as never);
}

beforeEach(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bitterbot-chat-note-"));
  vi.stubEnv("BITTERBOT_STATE_DIR", dir);
  state.transcriptPath = path.join(dir, "sess-main.jsonl");
  state.sessionId = "sess-main";
  state.projectId = undefined;
  state.dispatch = null;
  await fs.writeFile(
    state.transcriptPath,
    `${JSON.stringify({
      type: "session",
      version: TRANSCRIPT_VERSION,
      id: state.sessionId,
      timestamp: new Date(0).toISOString(),
      cwd: "/tmp",
    })}\n`,
    "utf-8",
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("project membership and session receipts", () => {
  it("recovers a completed reply without a second provider call or second inbox item", async () => {
    const inbox: string[] = [];
    state.dispatch = async ({ dispatcher }) => {
      inbox.push("synthetic effect");
      dispatcher.sendFinalReply({ text: "Synthetic reply" });
    };
    const params = { sessionKey: "main", message: "test", idempotencyKey: "recover" };
    const client = { connect: { scopes: ["operator.admin"] } };
    const first = createContext();
    // Drop the original acknowledgment, wait for the result, then discard
    // every in-memory controller and cache before either client reconnects.
    await chatHandlers["chat.send"]({ params, context: first, respond: vi.fn(), client } as never);
    await vi.waitFor(() => expect(first.dedupe.has("chat:recover")).toBe(true));
    const context = createContext();
    const probe = async (scope: string, method = "chat.delivery", ctx = context) => {
      const respond = vi.fn();
      await chatHandlers[method]({
        params:
          method === "chat.delivery"
            ? { sessionKey: "main", runId: "recover" }
            : { ...params, message: "", resumeOnly: true },
        context: ctx,
        respond,
        client: { connect: { scopes: [scope] } },
      } as never);
      return respond.mock.calls[0][1].status;
    };
    expect(await probe("operator.admin")).toBe("ok");
    expect(await probe("operator.admin", "chat.send")).toBe("ok");
    expect(await probe("operator.write")).toBe("unknown");
    const duplicate = vi.fn();
    await chatHandlers["chat.send"]({ params, context, respond: duplicate, client } as never);
    expect(duplicate.mock.calls[0][0]).toBe(false);
    expect(context.chatAbortControllers.size).toBe(0);
    state.projectId = "research";
    expect(await probe("operator.admin")).toBe("unknown");
    expect(await probe("operator.admin", "chat.delivery", first)).toBe("unknown");
    state.projectId = undefined;
    state.sessionId = "rotated";
    expect(await probe("operator.admin")).toBe("unknown");
    expect(inbox).toEqual(["synthetic effect"]);
    expect(assistantTexts(await readTranscript())).toEqual(["Synthetic reply"]);
  });

  it("refuses dispatch if the owner receipt cannot be reserved", async () => {
    vi.stubEnv("BITTERBOT_STATE_DIR", state.transcriptPath);
    state.dispatch = vi.fn();
    const context = createContext();
    const respond = vi.fn();
    await chatHandlers["chat.draft"]({
      params: { sessionKey: "main", message: "test", idempotencyKey: "no-storage" },
      context,
      respond,
      client: { connect: { scopes: ["operator.admin"] } },
    } as never);
    expect(respond.mock.calls[0][0]).toBe(false);
    expect(context.chatAbortControllers.size).toBe(0);
    expect(state.dispatch).not.toHaveBeenCalled();
  });
  it.each([
    [undefined, "research", "operator.admin"],
    ["research", "other", "operator.admin"],
    ["deleted", undefined, "operator.admin"],
    ["research", "research", "operator.write"],
  ] as const)(
    "refuses stored %s, requested %s and scope %s before dispatch",
    async (stored, requested, scope) => {
      state.projectId = stored;
      const context = createContext();
      state.dispatch = vi.fn();
      const respond = vi.fn();
      await chatHandlers["chat.send"]({
        params: {
          sessionKey: "main",
          message: "hello",
          idempotencyKey: "test",
          ...(requested ? { projectId: requested } : {}),
        },
        respond,
        context,
        client: { connect: { scopes: [scope] } },
      } as never);
      expect(respond.mock.calls[0]?.[0]).toBe(false);
      expect(state.dispatch).not.toHaveBeenCalled();
      expect(context.broadcast).not.toHaveBeenCalled();
      expect(context.chatAbortControllers.size).toBe(0);
      expect(context.dedupe.size).toBe(0);
    },
  );

  it("uses the saved project even if the caller omits it", async () => {
    state.projectId = "research";
    const received = vi.fn();
    state.dispatch = async ({ replyOptions }) => {
      received(replyOptions.projectId);
    };
    await send(createContext(), "bound");
    expect(received).toHaveBeenCalledWith("research");
  });

  it.each(["cached", "active"])("does not replay another session's %s receipt", async (source) => {
    const context = createContext();
    if (source === "cached")
      context.dedupe.set("chat:shared", {
        sessionKey: "other",
        ok: true,
        payload: { private: "hidden" },
      });
    else context.chatAbortControllers.set("shared", { sessionKey: "other" });
    const respond = vi.fn();
    await chatHandlers["chat.send"]({
      params: { sessionKey: "main", message: "test", idempotencyKey: "shared" },
      context,
      respond,
      client: null,
    } as never);
    expect(respond.mock.calls[0]?.[0]).toBe(false);
    expect(respond.mock.calls[0]?.[1]).toBeUndefined();
    expect(context.broadcast).not.toHaveBeenCalled();
  });

  it("denies project history, interruption and delivery probes to a writer", async () => {
    state.projectId = "research";
    const context = createContext();
    context.dedupe.set("chat:shared", { sessionKey: "main", ok: true });
    for (const method of ["chat.history", "chat.abort", "chat.delivery", "chat.send"]) {
      const params = {
        sessionKey: "main",
        ...(method === "chat.send"
          ? { message: "", idempotencyKey: "shared", resumeOnly: true }
          : method === "chat.history"
            ? {}
            : { runId: "shared" }),
      };
      const respond = vi.fn();
      await chatHandlers[method]({
        params,
        context,
        respond,
        client: { connect: { scopes: ["operator.write"] } },
      } as never);
      if (method === "chat.delivery" || method === "chat.send")
        expect(respond.mock.calls[0]?.[1]).toEqual({ runId: "shared", status: "unknown" });
      else expect(respond.mock.calls[0]?.[0]).toBe(false);
    }
  });
});

describe("chat.send generated note", () => {
  it("after an agent run: persisted once as its own assistant message after the answer, and broadcast", async () => {
    const delivered: boolean[] = [];
    state.dispatch = async ({ dispatcher, replyOptions }) => {
      replyOptions.onAgentRunStart?.("run-1");
      await appendModelAnswer();
      delivered.push((await replyOptions.deliverGeneratedNote?.(OFFER)) === true);
      // The final payload of an agent run: the model's text only (the line is
      // not appended on this surface), and chat.send discards it.
      dispatcher.sendFinalReply({ text: ANSWER });
    };
    const context = createContext();
    await send(context, "run-1");

    expect(delivered).toEqual([true]);
    const lines = await readTranscript();
    expect(assistantTexts(lines)).toEqual([ANSWER, OFFER]);
    const note = lines.at(-1)!.message!;
    expect(note).toMatchObject({
      role: "assistant",
      provider: "bitterbot",
      model: "gateway-injected",
      [GENERATED_NOTE_FIELD]: true,
    });
    // Chained after the answer, so the session context keeps both.
    const entries = lines as Array<TranscriptLine & { id?: string; parentId?: string }>;
    expect(entries.at(-1)!.parentId).toBe(entries.at(-2)!.id);

    // Live: one `final` on a run id of its own, carrying the stored message.
    const events = chatEvents(context);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ state: "final", sessionKey: "main" });
    expect(events[0]!.runId).toMatch(/^inject-/);
    expect(events[0]!.runId).not.toBe("run-1");
    expect(events[0]!.message).toMatchObject({
      role: "assistant",
      content: [{ type: "text", text: OFFER }],
    });
    expect(context.nodeSendToSession).toHaveBeenCalledTimes(1);
  });

  it("a turn with no generated line persists and broadcasts nothing extra", async () => {
    state.dispatch = async ({ dispatcher, replyOptions }) => {
      replyOptions.onAgentRunStart?.("run-2");
      await appendModelAnswer();
      dispatcher.sendFinalReply({ text: ANSWER });
    };
    const context = createContext();
    await send(context, "run-2");
    expect(assistantTexts(await readTranscript())).toEqual([ANSWER]);
    expect(chatEvents(context)).toEqual([]);
  });

  it("a note that cannot be persisted is not broadcast and is reported as not delivered", async () => {
    const delivered: boolean[] = [];
    state.dispatch = async ({ replyOptions }) => {
      replyOptions.onAgentRunStart?.("run-3");
      await fs.rm(state.transcriptPath);
      delivered.push((await replyOptions.deliverGeneratedNote?.(OFFER)) === true);
      delivered.push((await replyOptions.deliverGeneratedNote?.("   ")) === true);
    };
    const context = createContext();
    await send(context, "run-3");
    expect(delivered).toEqual([false, false]);
    expect(chatEvents(context)).toEqual([]);
    expect(context.logGateway.warn).toHaveBeenCalledTimes(1);
  });

  it("without an agent run (a command reply) the final text is persisted and broadcast as before", async () => {
    state.dispatch = async ({ dispatcher }) => {
      dispatcher.sendFinalReply({ text: "Session reset." });
    };
    const context = createContext();
    await send(context, "run-4");
    const lines = await readTranscript();
    expect(assistantTexts(lines)).toEqual(["Session reset."]);
    expect(lines.at(-1)!.message![GENERATED_NOTE_FIELD]).toBeUndefined();
    const events = chatEvents(context);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ runId: "run-4", state: "final" });
  });
});
