import type { Context } from "@mariozechner/pi-ai";

// The SDK's simple OpenAI transport requires a credential and can consult
// environment keys. Use a credential-free HTTP request for explicit auth:none.
export function compatibleBody(
  context: Context,
  id: string,
  limit: number,
  temperature?: number,
  includeUsage = false,
) {
  const messages: object[] = context.systemPrompt
    ? [{ role: "system", content: context.systemPrompt }]
    : [];
  for (const message of context.messages) {
    const content =
      typeof message.content === "string"
        ? message.content
        : message.content.map((p) => (p.type === "text" ? p.text : "")).join("");
    if (message.role === "toolResult") {
      messages.push({ role: "tool", tool_call_id: message.toolCallId, content });
    } else if (message.role === "assistant") {
      const calls = message.content.flatMap((p) =>
        p.type === "toolCall"
          ? [
              {
                type: "function",
                id: p.id,
                function: { name: p.name, arguments: JSON.stringify(p.arguments) },
              },
            ]
          : [],
      );
      messages.push({ role: "assistant", content, ...(calls.length ? { tool_calls: calls } : {}) });
    } else {
      if (Array.isArray(message.content) && message.content.some((p) => p.type === "image")) {
        throw new Error("Image inputs have not been enabled for this local model.");
      }
      messages.push({ role: "user", content });
    }
  }
  return {
    model: id,
    messages,
    stream: true,
    ...(includeUsage ? { stream_options: { include_usage: true } } : {}),
    max_tokens: limit,
    temperature,
    ...(context.tools?.length
      ? {
          tools: context.tools.map(({ name, description, parameters }) => ({
            type: "function",
            function: { name, description, parameters },
          })),
        }
      : {}),
  };
}

type Delta = {
  role?: string;
  content?: string;
  tool_calls?: Array<{
    index: number;
    type?: string;
    id?: string;
    function?: { name?: string; arguments?: string };
  }>;
};
type Frame = {
  model?: string;
  error?: unknown;
  choices?: Array<{ index?: number; delta?: Delta; finish_reason?: string | null }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

export async function* compatibleChunks(reader: ReadableStreamDefaultReader<Uint8Array>) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let toolBytes = 0;
  let rest = "",
    model = "",
    finish = "";
  let usage: Frame["usage"];
  const calls = new Map<number, { id: string; name: string; args: string }>();
  outer: while (true) {
    const { done, value } = await reader.read();
    rest += decoder.decode(value, { stream: !done });
    const lines = rest.split("\n");
    rest = done ? "" : (lines.pop() ?? "");
    if (rest.length > 2_000_000) throw new Error("Oversized local model response");
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      if (line.length > 2_000_000) throw new Error("Oversized local model response");
      const data = line.slice(5).trim();
      if (data === "[DONE]") break outer;
      let frame: Frame;
      try {
        frame = JSON.parse(data) as Frame;
      } catch {
        throw new Error("Invalid local stream frame.");
      }
      if (frame.error) throw new Error("Local server reported an inference error.");
      if (frame.model != null) {
        if (typeof frame.model !== "string" || !frame.model || (model && frame.model !== model))
          throw new Error("Local stream changed model.");
        model = frame.model;
      }
      if (frame.usage) {
        for (const count of [frame.usage.prompt_tokens, frame.usage.completion_tokens]) {
          if (count != null && (!Number.isSafeInteger(count) || count < 0))
            throw new Error("Invalid local token count.");
        }
        usage = frame.usage;
      }
      // A usage-only frame can arrive after the final choice.
      if (!Array.isArray(frame.choices) || frame.choices.length > 1)
        throw new Error("Invalid local stream choices.");
      if (!frame.choices.length) continue;
      const choice = frame.choices[0];
      if (finish || (choice.index != null && choice.index !== 0))
        throw new Error("Unexpected additional local completion.");
      const delta = choice.delta;
      if (
        (delta?.role != null && delta.role !== "assistant") ||
        (delta?.content != null && typeof delta.content !== "string") ||
        (delta?.tool_calls != null && !Array.isArray(delta.tool_calls))
      )
        throw new Error("Invalid local assistant response.");
      for (const part of delta?.tool_calls ?? []) {
        if (
          !Number.isInteger(part.index) ||
          part.index < 0 ||
          part.index >= 64 ||
          (part.type != null && part.type !== "function") ||
          [part.id, part.function?.name, part.function?.arguments].some(
            (v) => v != null && typeof v !== "string",
          )
        )
          throw new Error("Invalid tool call fragment.");
        toolBytes += part.function?.arguments?.length ?? 0;
        const prev = calls.get(part.index) ?? { id: "", name: "", args: "" };
        prev.id += part.id ?? "";
        prev.name += part.function?.name ?? "";
        prev.args += part.function?.arguments ?? "";
        if (toolBytes > 1_000_000 || prev.id.length > 512 || prev.name.length > 256)
          throw new Error("Oversized tool call");
        calls.set(part.index, prev);
      }
      if (delta?.content)
        yield {
          model,
          done: false,
          message: { role: "assistant" as const, content: delta.content },
        };
      finish = choice.finish_reason ?? finish;
    }
    if (done) break;
  }
  if (!["stop", "length", "tool_calls"].includes(finish))
    throw new Error("Local stream ended without a valid completion.");
  // Never execute partial arguments, even when a truncated fragment parses.
  if (finish === "length") calls.clear();
  const ids = new Set<string>();
  const tool_calls = Array.from({ length: calls.size }, (_, index) => {
    const c = calls.get(index);
    if (!c || ids.has(c.id)) throw new Error("Ambiguous local tool call.");
    ids.add(c.id);
    let args: unknown;
    try {
      args = JSON.parse(c.args);
    } catch {
      throw new Error("Invalid local tool arguments.");
    }
    if (!c.id || !c.name || !args || typeof args !== "object" || Array.isArray(args))
      throw new Error("Invalid tool response");
    return { id: c.id, function: { name: c.name, arguments: args as Record<string, unknown> } };
  });
  if (finish !== "length" && (finish === "tool_calls") !== Boolean(tool_calls.length))
    throw new Error("Incomplete tool response");
  yield {
    model,
    done: true,
    done_reason: finish,
    prompt_eval_count: usage?.prompt_tokens,
    eval_count: usage?.completion_tokens,
    message: { role: "assistant" as const, content: "", tool_calls },
  };
}
