import { describe, expect, it } from "vitest";
import { compatibleBody, compatibleChunks } from "./local-compatible.js";

function frame(delta: object, finish_reason: string | null = null) {
  return { model: "sample", choices: [{ index: 0, delta, finish_reason }] };
}
const tool = { index: 0, type: "function", id: "a", function: { name: "status", arguments: "{}" } };
const usage = { model: "sample", choices: [], usage: { prompt_tokens: 10, completion_tokens: 2 } };
const stop = frame({}, "stop");

async function read(...frames: unknown[]) {
  const data =
    frames.map((f) => "data: " + JSON.stringify(f) + "\r\n\r\n").join("") + "data: [DONE]\r\n\r\n";
  const reader = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of new TextEncoder().encode(data)) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  }).getReader();
  const chunks = [];
  for await (const chunk of compatibleChunks(reader)) chunks.push(chunk);
  return chunks;
}

describe("keyless local Chat Completions", () => {
  it("leaves stream options off on generic endpoints and sends only the function schema", () => {
    const fn = {
      name: "status",
      description: "Read status",
      parameters: { type: "object", properties: {} },
      label: "Private",
      extra: "secret",
    };
    const request = compatibleBody({ messages: [], tools: [fn] }, "example", 20);
    expect(request.stream_options).toBeUndefined();
    expect(request.tools?.[0].function).not.toHaveProperty("extra");
    expect(request.tools?.[0].function).not.toHaveProperty("label");
  });

  it("decodes split UTF-8 with a separate usage frame and CRLF", async () => {
    const chunks = await read(frame({ role: "assistant" }), frame({ content: "🦉" }), stop, usage);
    expect(chunks).toMatchObject([
      { done: false, message: { content: "🦉" } },
      { done: true, done_reason: "stop", prompt_eval_count: 10, eval_count: 2 },
    ]);
  });
  it("reassembles split arguments and sorts interleaved calls by index", async () => {
    const chunks = await read(
      frame({ tool_calls: [{ ...tool, id: "b", index: 1 }] }),
      frame({
        tool_calls: [{ index: 0, id: "t", function: { name: "read", arguments: '{"a":' } }],
      }),
      frame({ tool_calls: [{ index: 0, id: "1", function: { name: "_it", arguments: '"x"}' } }] }),
      frame({}, "tool_calls"),
      usage,
    );
    expect(chunks.at(-1)?.message.tool_calls).toEqual([
      { id: "t1", function: { name: "read_it", arguments: { a: "x" } } },
      { id: "b", function: { name: "status", arguments: {} } },
    ]);
  });
  it("discards every tool on token exhaustion", async () => {
    const chunks = await read(frame({ tool_calls: [tool] }, "length"));
    expect(chunks.at(-1)?.message.tool_calls).toEqual([]);
  });
  it.each([
    [frame({ content: "incomplete" })],
    [frame({ role: "user" }), stop],
    [frame({ content: [] }), stop],
    [frame({}, "tool_calls")],
    [frame({}, "content_filter")],
    [frame({ tool_calls: [tool] }), stop],
    [frame({ tool_calls: [tool, { ...tool, index: 1 }] }, "tool_calls")],
    [stop, frame({ content: "late" })],
    [stop, { ...usage, model: "replacement" }],
    [stop, { ...usage, usage: { prompt_tokens: -1 } }],
    [stop, { error: "server error" }],
    [{ ...stop, choices: [...stop.choices, ...stop.choices] }],
  ])("rejects an incomplete or inconsistent stream %#", async (...frames) => {
    await expect(read(...frames)).rejects.toThrow();
  });
  it.each([
    { ...tool, index: -1 },
    { ...tool, index: 1.5 },
    { ...tool, index: 64 },
    { ...tool, index: 1 },
    { ...tool, id: 3 },
    { ...tool, type: "unknown" },
    { ...tool, function: { name: "call", arguments: [] } },
    { ...tool, function: { name: "call", arguments: "[1]" } },
    { ...tool, function: { name: "call", arguments: "{" } },
    { ...tool, function: { name: "call" } },
  ])("rejects malformed tool fragment %#", async (part) => {
    await expect(read(frame({ tool_calls: [part] }, "tool_calls"))).rejects.toThrow();
  });
});
