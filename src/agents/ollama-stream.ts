import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { StreamFn } from "@mariozechner/pi-agent-core";
import type {
  AssistantMessage,
  StopReason,
  TextContent,
  ToolCall,
  Tool,
  Usage,
} from "@mariozechner/pi-ai";
import { createAssistantMessageEventStream } from "@mariozechner/pi-ai";
import { acceptsCheck, type LocalCheck } from "./local-checks.js";
import { compatibleBody, compatibleChunks } from "./local-compatible.js";
import type { LiteralEdit } from "./local-file-sequence.js";
import type { ModelConnection } from "./local-wsl.js";

export const OLLAMA_NATIVE_BASE_URL = "http://127.0.0.1:11434";

// ── Ollama /api/chat request types ──────────────────────────────────────────

interface OllamaChatRequest {
  model: string;
  think?: boolean;
  messages: OllamaChatMessage[];
  stream: boolean;
  tools?: OllamaTool[];
  options?: Record<string, unknown>;
}

interface OllamaChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  images?: string[];
  tool_calls?: OllamaToolCall[];
  tool_name?: string;
}

interface OllamaTool {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

interface OllamaToolCall {
  id?: string;
  function: {
    name: string;
    arguments: Record<string, unknown>;
  };
}

// ── Ollama /api/chat response types ─────────────────────────────────────────

interface OllamaChatResponse {
  model: string;
  created_at?: string;
  error?: string;
  message: {
    role: "assistant";
    content: string;
    tool_calls?: OllamaToolCall[];
  };
  done: boolean;
  done_reason?: string;
  total_duration?: number;
  load_duration?: number;
  prompt_eval_count?: number;
  prompt_eval_duration?: number;
  eval_count?: number;
  eval_duration?: number;
}

// ── Message conversion ──────────────────────────────────────────────────────

type InputContentPart =
  | { type: "text"; text: string }
  | { type: "image"; data: string }
  | { type: "toolCall"; id: string; name: string; arguments: Record<string, unknown> }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };

function extractTextContent(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  return (content as InputContentPart[])
    .filter((part): part is { type: "text"; text: string } => part.type === "text")
    .map((part) => part.text)
    .join("");
}

function extractOllamaImages(content: unknown): string[] {
  if (!Array.isArray(content)) {
    return [];
  }
  return (content as InputContentPart[])
    .filter((part): part is { type: "image"; data: string } => part.type === "image")
    .map((part) => part.data);
}

function extractToolCalls(content: unknown): OllamaToolCall[] {
  if (!Array.isArray(content)) {
    return [];
  }
  const parts = content as InputContentPart[];
  const result: OllamaToolCall[] = [];
  for (const part of parts) {
    if (part.type === "toolCall") {
      result.push({ function: { name: part.name, arguments: part.arguments } });
    } else if (part.type === "tool_use") {
      result.push({ function: { name: part.name, arguments: part.input } });
    }
  }
  return result;
}

export function convertToOllamaMessages(
  messages: Array<{ role: string; content: unknown }>,
  system?: string,
): OllamaChatMessage[] {
  const result: OllamaChatMessage[] = [];

  if (system) {
    result.push({ role: "system", content: system });
  }

  for (const msg of messages) {
    const { role } = msg;

    if (role === "user") {
      const text = extractTextContent(msg.content);
      const images = extractOllamaImages(msg.content);
      result.push({
        role: "user",
        content: text,
        ...(images.length > 0 ? { images } : {}),
      });
    } else if (role === "assistant") {
      const text = extractTextContent(msg.content);
      const toolCalls = extractToolCalls(msg.content);
      result.push({
        role: "assistant",
        content: text,
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      });
    } else if (role === "tool" || role === "toolResult") {
      // SDK uses "toolResult" (camelCase) for tool result messages.
      // Ollama API expects "tool" role with tool_name per the native spec.
      const text = extractTextContent(msg.content);
      const toolName =
        typeof (msg as { toolName?: unknown }).toolName === "string"
          ? (msg as { toolName?: string }).toolName
          : undefined;
      result.push({
        role: "tool",
        content: text,
        ...(toolName ? { tool_name: toolName } : {}),
      });
    }
  }

  return result;
}

// ── Tool extraction ─────────────────────────────────────────────────────────

function extractOllamaTools(tools: Tool[] | undefined): OllamaTool[] {
  if (!tools || !Array.isArray(tools)) {
    return [];
  }
  const result: OllamaTool[] = [];
  for (const tool of tools) {
    if (typeof tool.name !== "string" || !tool.name) {
      continue;
    }
    result.push({
      type: "function",
      function: {
        name: tool.name,
        description: typeof tool.description === "string" ? tool.description : "",
        parameters: (tool.parameters ?? {}) as Record<string, unknown>,
      },
    });
  }
  return result;
}

// ── Response conversion ─────────────────────────────────────────────────────

export function buildAssistantMessage(
  response: OllamaChatResponse,
  modelInfo: { api: string; provider: string; id: string },
): AssistantMessage {
  const content: (TextContent | ToolCall)[] = [];

  if (response.message.content) {
    content.push({ type: "text", text: response.message.content });
  }

  const toolCalls = response.message.tool_calls;
  if (toolCalls && toolCalls.length > 0) {
    for (const tc of toolCalls) {
      content.push({
        type: "toolCall",
        id: tc.id ?? `ollama_call_${randomUUID()}`,
        name: tc.function.name,
        arguments: tc.function.arguments,
      });
    }
  }

  const hasToolCalls = toolCalls && toolCalls.length > 0;
  const stopReason: StopReason =
    response.done_reason === "length" ? "length" : hasToolCalls ? "toolUse" : "stop";

  const usage: Usage = {
    input: response.prompt_eval_count ?? 0,
    output: response.eval_count ?? 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: (response.prompt_eval_count ?? 0) + (response.eval_count ?? 0),
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };

  return {
    role: "assistant",
    content,
    stopReason,
    api: modelInfo.api,
    provider: modelInfo.provider,
    model: modelInfo.id,
    usage,
    timestamp: Date.now(),
  };
}

// ── NDJSON streaming parser ─────────────────────────────────────────────────

export async function* parseNdjsonStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
): AsyncGenerator<OllamaChatResponse> {
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    if (buffer.length > 2_000_000) throw new Error("Oversized Ollama response");

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      yield JSON.parse(trimmed) as OllamaChatResponse;
    }
  }

  if (buffer.trim()) {
    yield JSON.parse(buffer.trim()) as OllamaChatResponse;
  }
}

// ── Main StreamFn factory ───────────────────────────────────────────────────

function resolveOllamaChatUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  const normalizedBase = trimmed.replace(/\/v1$/i, "");
  const apiBase = normalizedBase || OLLAMA_NATIVE_BASE_URL;
  return `${apiBase}/api/chat`;
}

export function createOllamaStreamFn(
  baseUrl: string,
  local?: {
    compatible: boolean;
    includeUsage?: boolean;
    recoverEmptyToolTurn?: boolean;
    studioToolTurn?: boolean;
    singleCall?: boolean;
    dispatchTarget?: string;
    check?: LocalCheck;
    expectedPath?: string;
    expectedContent?: string;
    resultReference?: boolean;
    expectedEdit?: LiteralEdit;
    terminalNotice?: string;
    verify: (signal?: AbortSignal) => Promise<ModelConnection | void>;
  },
): StreamFn {
  const chatUrl = local?.compatible
    ? baseUrl.replace(/\/$/, "") + "/chat/completions"
    : resolveOllamaChatUrl(baseUrl);

  return (model, context, options) => {
    const stream = createAssistantMessageEventStream();

    const attempt = async (retry?: string) => {
      options?.signal?.throwIfAborted();
      const systemPrompt = retry
        ? [context.systemPrompt, retry].filter(Boolean).join("\n")
        : context.systemPrompt;
      const ollamaMessages = convertToOllamaMessages(context.messages ?? [], systemPrompt);

      const ollamaTools = extractOllamaTools(context.tools);
      const offered = new Set(ollamaTools.map((tool) => tool.function.name));
      const callIds = new Set<string>();
      let argumentSize = 0;

      // Ollama defaults to num_ctx=4096 which is too small for large
      // system prompts + many tool definitions. Use model's contextWindow.
      const ollamaOptions: Record<string, unknown> = { num_ctx: model.contextWindow ?? 65536 };
      if (typeof options?.temperature === "number") {
        ollamaOptions.temperature = options.temperature;
      }
      if (typeof options?.maxTokens === "number") {
        ollamaOptions.num_predict = options.maxTokens;
      }

      const body: OllamaChatRequest = {
        model: model.id,
        messages: ollamaMessages,
        stream: true,
        // Some Ollama models spend the entire output budget on hidden
        // reasoning by default, even on the 16-token Doctor check.
        ...(local && model.reasoning === false ? { think: false } : {}),
        ...(ollamaTools.length > 0 ? { tools: ollamaTools } : {}),
        options: ollamaOptions,
      };

      const connection = await local?.verify(options?.signal);
      if (local) {
        ollamaOptions.num_predict = Math.min(
          options?.maxTokens ?? model.maxTokens,
          model.maxTokens,
        );
      }
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(local ? {} : options?.headers),
      };
      if (!local && options?.apiKey) {
        headers.Authorization = `Bearer ${options.apiKey}`;
      }

      const send =
        connection === "windows" ? (await import("./local-wsl.js")).fetchWindowsModel : fetch;
      options?.signal?.throwIfAborted();
      const response = await send(chatUrl, {
        method: "POST",
        headers,
        redirect: "error",
        body: JSON.stringify(
          local?.compatible
            ? {
                ...compatibleBody(
                  { ...context, systemPrompt },
                  model.id,
                  Number(ollamaOptions.num_predict),
                  options?.temperature,
                  local.includeUsage,
                ),
                ...(local.studioToolTurn ? { repeat_penalty: 1.2 } : {}),
              }
            : body,
        ),
        signal: options?.signal,
      });

      if (!response.ok) {
        if (local) {
          await response.body?.cancel().catch(() => undefined);
          throw new Error("Local model request failed (HTTP " + response.status + ").");
        }
        const errorText = await response.text().catch(() => "unknown error");
        throw new Error(`Ollama API error ${response.status}: ${errorText}`);
      }

      if (!response.body) {
        throw new Error("Ollama API returned empty response body");
      }

      const reader = response.body.getReader();
      let accumulatedContent = "";
      const accumulatedToolCalls: OllamaToolCall[] = [];
      let finalResponse: OllamaChatResponse | undefined;

      const partial = buildAssistantMessage(
        { model: model.id, done: false, message: { role: "assistant", content: "" } },
        model,
      );
      if (!retry) stream.push({ type: "start", partial });
      const chunks: AsyncIterable<OllamaChatResponse> = local?.compatible
        ? compatibleChunks(reader)
        : parseNdjsonStream(reader);
      try {
        for await (const chunk of chunks) {
          if (chunk.error) throw new Error("The model server reported an inference error.");
          if (
            local &&
            chunk.model !== model.id &&
            !(model.api === "ollama" && chunk.model + ":latest" === model.id)
          ) {
            throw new Error(
              "The server did not confirm the selected model. Refresh the connection.",
            );
          }
          if (chunk.message?.content) {
            if (!accumulatedContent) {
              partial.content.push({ type: "text", text: "" });
              stream.push({ type: "text_start", contentIndex: 0, partial });
            }
            if (
              local &&
              (typeof chunk.message.content !== "string" ||
                accumulatedContent.length + chunk.message.content.length > 2_000_000)
            )
              throw new Error("Invalid or oversized local model response.");
            accumulatedContent += chunk.message.content;
            partial.content[0] = { type: "text", text: accumulatedContent };
            stream.push({
              type: "text_delta",
              contentIndex: 0,
              delta: chunk.message.content,
              partial,
            });
          }

          // Ollama sends tool_calls in intermediate (done:false) chunks,
          // NOT in the final done:true chunk. Collect from all chunks.
          const calls = chunk.message?.tool_calls;
          if (local && calls != null) {
            // Check the entire batch before exposing any call to the agent loop.
            // Native Ollama can omit IDs. buildAssistantMessage supplies those.
            if (
              chunk.message.role !== "assistant" ||
              !Array.isArray(calls) ||
              accumulatedToolCalls.length + calls.length > 64
            )
              throw new Error("Invalid local tool batch.");
            for (const call of calls) {
              const args = call?.function?.arguments;
              if (
                !args ||
                typeof args !== "object" ||
                Array.isArray(args) ||
                !offered.has(call.function.name)
              )
                throw new Error("Unexpected local tool call.");
              if (call.id !== undefined) {
                if (
                  typeof call.id !== "string" ||
                  !call.id.trim() ||
                  call.id.length > 512 ||
                  callIds.has(call.id)
                )
                  throw new Error("Invalid local tool call ID.");
                callIds.add(call.id);
              }
              argumentSize += JSON.stringify(args).length;
              if (argumentSize > 1_000_000) throw new Error("Oversized local tool call.");
            }
          }
          if (calls?.length) accumulatedToolCalls.push(...calls);

          if (chunk.done) {
            finalResponse = chunk;
            break;
          }
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
      if (accumulatedContent)
        stream.push({ type: "text_end", contentIndex: 0, content: accumulatedContent, partial });
      if (!finalResponse?.message) {
        throw new Error("Ollama API stream ended without a final response");
      }

      finalResponse.message.content = accumulatedContent;
      if (accumulatedToolCalls.length) finalResponse.message.tool_calls = accumulatedToolCalls;
      return finalResponse;
    };

    const run = async () => {
      try {
        if (local?.terminalNotice) {
          options?.signal?.throwIfAborted();
          // An application status after a tool result, with no inference,
          // tokens or side effects. Use the same stream lifecycle as chat.
          const text = local.terminalNotice;
          const message = buildAssistantMessage(
            {
              model: model.id,
              done: true,
              done_reason: "stop",
              message: { role: "assistant", content: text },
            },
            model,
          );
          stream.push({ type: "start", partial: { ...message, content: [] } });
          stream.push({
            type: "text_start",
            contentIndex: 0,
            partial: { ...message, content: [{ type: "text", text: "" }] },
          });
          stream.push({ type: "text_delta", contentIndex: 0, delta: text, partial: message });
          stream.push({ type: "text_end", contentIndex: 0, content: text, partial: message });
          stream.push({ type: "done", reason: "stop", message });
          return;
        }
        const first = await attempt();
        // Only recover before exposing text or calls. A follow-up after a
        // tool result may already have caused side effects.
        const canRetry =
          local?.recoverEmptyToolTurn &&
          context.tools?.length &&
          context.messages.at(-1)?.role === "user" &&
          first.message.role === "assistant" &&
          !first.message.content;
        let retry: string | undefined;
        if (
          canRetry &&
          (first.done_reason === "stop" || first.done_reason === "length") &&
          !first.message.tool_calls?.length
        ) {
          retry =
            "The previous generation was empty. Give a short answer or one complete tool call with only the necessary arguments. Do not repeat any action already performed.";
        } else if (
          canRetry &&
          local.singleCall &&
          local.expectedPath &&
          (first.done_reason === "stop" || first.done_reason === "tool_calls") &&
          first.message.tool_calls?.length === 1 &&
          first.message.tool_calls[0].function.arguments.path !== local.expectedPath
        ) {
          retry =
            "The file path did not match. No tool ran. Copy the exact path from the schema without any prefix.";
        }
        if (
          canRetry &&
          local.singleCall &&
          local.expectedPath &&
          (first.done_reason === "stop" || first.done_reason === "tool_calls") &&
          first.message.tool_calls &&
          first.message.tool_calls.length > 1 &&
          first.message.tool_calls.every((c) => c.function.name === "read") &&
          first.message.tool_calls.some((c) => c.function.arguments.path !== local.expectedPath)
        ) {
          retry =
            "No read ran. Return one read call only. Read the single path allowed by the current schema and wait for its result.";
        }
        const finalResponse = retry ? await attempt(retry) : first;
        const { content, tool_calls: calls } = finalResponse.message;

        // A local parser can spend the whole budget inside a tool call.
        // Never show a blank success or run arguments from a truncated turn.
        if (local && finalResponse.done_reason === "length" && !content.trim()) {
          throw new Error(
            "The local model reached its output limit without a reply. No tool from this response ran. Try a shorter request or another model.",
          );
        }
        if (
          local &&
          (finalResponse.message.role !== "assistant" ||
            (finalResponse.done_reason === "tool_calls" && !calls?.length) ||
            (finalResponse.done_reason &&
              !["stop", "length", "tool_calls"].includes(finalResponse.done_reason)) ||
            (!content.trim() && !calls?.length))
        ) {
          throw new Error(
            "The local server did not return a complete assistant response. Check the model server or try another model.",
          );
        }
        if (finalResponse.done_reason === "length") {
          finalResponse.message.tool_calls = [];
        } else if (local?.singleCall && calls?.length) {
          // Some local parsers emit the same function repeatedly with fresh
          // IDs. Never run more than one action on a focused single-call turn.
          const firstCall = calls[0];
          if (!calls.every((call) => isDeepStrictEqual(call.function, firstCall.function))) {
            throw new Error(
              "The local model returned conflicting tool calls. No tool from this response ran.",
            );
          }
          const target = local.dispatchTarget;
          if (
            local.check &&
            (firstCall.function.name !== local.check.name ||
              !acceptsCheck(local.check, firstCall.function.arguments))
          ) {
            throw new Error(
              "The model requested an unexpected lookup. No tool from this response ran.",
            );
          }
          if (local.expectedEdit) {
            const { oldText, newText, fromRead } = local.expectedEdit;
            const args = firstCall.function.arguments;
            const native = { path: local.expectedPath, edits: [{ oldText, newText }] };
            const requested = {
              path: local.expectedPath,
              oldText,
              ...(fromRead ? { source: "result" } : { newText }),
            };
            if (
              firstCall.function.name !== "edit" ||
              !local.expectedPath ||
              (!isDeepStrictEqual(args, requested) &&
                !isDeepStrictEqual(args, native) &&
                !isDeepStrictEqual(args, { path: local.expectedPath, oldText, newText }))
            ) {
              throw new Error(
                "The proposed edit did not match the requested replacement. No edit ran.",
              );
            }
            firstCall.function.arguments = native;
          }
          if (
            local.resultReference &&
            local.expectedContent !== undefined &&
            local.expectedPath &&
            firstCall.function.name === "write" &&
            "source" in firstCall.function.arguments
          ) {
            const args = firstCall.function.arguments;
            if (
              args.source !== "result" ||
              args.path !== local.expectedPath ||
              Object.keys(args).length !== 2
            ) {
              throw new Error("Invalid local result reference. No tool from this response ran.");
            }
            // The model explicitly selected this result. Keep native arguments
            // in the transcript and pass them through the ordinary policy path.
            firstCall.function.arguments = { path: args.path, content: local.expectedContent };
          }
          if (
            local.expectedContent !== undefined &&
            firstCall.function.arguments.content !== local.expectedContent
          ) {
            throw new Error(
              "The model changed the source text during an exact copy. No file was written.",
            );
          }
          if (local.expectedPath && firstCall.function.arguments.path !== local.expectedPath) {
            throw new Error(
              "The local model changed the requested file path. No tool from this response ran.",
            );
          }
          if (target && firstCall.function.name !== target)
            throw new Error("Unexpected local dispatcher target.");
          finalResponse.message.tool_calls = [
            target
              ? {
                  ...firstCall,
                  function: {
                    name: "use_tool",
                    arguments: { name: target, input: firstCall.function.arguments },
                  },
                }
              : firstCall,
          ];
        }

        const assistantMessage = buildAssistantMessage(finalResponse, {
          api: model.api,
          provider: model.provider,
          id: model.id,
        });
        if (retry) {
          const usage = assistantMessage.usage;
          usage.input += first.prompt_eval_count ?? 0;
          usage.output += first.eval_count ?? 0;
          usage.totalTokens = usage.input + usage.output;
        }

        const reason: Extract<StopReason, "stop" | "length" | "toolUse"> =
          assistantMessage.stopReason === "toolUse"
            ? "toolUse"
            : assistantMessage.stopReason === "length"
              ? "length"
              : "stop";

        stream.push({
          type: "done",
          reason,
          message: assistantMessage,
        });
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        const reason = options?.signal?.aborted ? "aborted" : "error";
        stream.push({
          type: "error",
          reason,
          error: {
            role: "assistant" as const,
            content: [],
            stopReason: reason,
            errorMessage,
            api: model.api,
            provider: model.provider,
            model: model.id,
            usage: {
              input: 0,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: 0,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
            },
            timestamp: Date.now(),
          },
        });
      } finally {
        stream.end();
      }
    };

    queueMicrotask(() => void run());
    return stream;
  };
}
