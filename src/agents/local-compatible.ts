import type { Context } from "@mariozechner/pi-ai";

// The SDK's simple OpenAI transport requires a credential and can consult
// environment keys. Use a credential-free HTTP request for explicit auth:none.
export function compatibleBody(context: Context, id: string, limit: number, temperature?: number) {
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
    max_tokens: limit,
    temperature,
    ...(context.tools?.length
      ? { tools: context.tools.map((t) => ({ type: "function", function: t })) }
      : {}),
  };
}

type Delta = {
  content?: string;
  tool_calls?: Array<{
    index: number;
    id?: string;
    function?: { name?: string; arguments?: string };
  }>;
};
type Frame = {
  model?: string;
  error?: unknown;
  choices?: Array<{ delta?: Delta; finish_reason?: string | null }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

export async function* compatibleChunks(reader: ReadableStreamDefaultReader<Uint8Array>) {
  const decoder = new TextDecoder();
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
      const data = line.slice(5).trim();
      if (data === "[DONE]") break outer;
      const frame = JSON.parse(data) as Frame;
      if (frame.error) throw new Error("Local server reported an inference error.");
      model = frame.model || model;
      usage = frame.usage ?? usage;
      const choice = frame.choices?.[0];
      if (!choice) continue;
      const delta = choice.delta;
      for (const part of delta?.tool_calls ?? []) {
        const prev = calls.get(part.index) ?? { id: "", name: "", args: "" };
        prev.id += part.id ?? "";
        prev.name += part.function?.name ?? "";
        prev.args += part.function?.arguments ?? "";
        if (prev.args.length > 1_000_000 || calls.size > 64) throw new Error("Oversized tool call");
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
  const tool_calls = Array.from(calls.values(), (c) => {
    const args: unknown = JSON.parse(c.args || "{}");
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
