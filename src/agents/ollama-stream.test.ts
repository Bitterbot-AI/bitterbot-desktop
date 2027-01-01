import { describe, expect, it, vi } from "vitest";
import { fetchTextBody } from "../test-utils/fetch-body.js";
import {
  createOllamaStreamFn,
  convertToOllamaMessages,
  buildAssistantMessage,
  parseNdjsonStream,
} from "./ollama-stream.js";

describe("convertToOllamaMessages", () => {
  it("converts user text messages", () => {
    const messages = [{ role: "user", content: "hello" }];
    const result = convertToOllamaMessages(messages);
    expect(result).toEqual([{ role: "user", content: "hello" }]);
  });

  it("converts user messages with content parts", () => {
    const messages = [
      {
        role: "user",
        content: [
          { type: "text", text: "describe this" },
          { type: "image", data: "base64data" },
        ],
      },
    ];
    const result = convertToOllamaMessages(messages);
    expect(result).toEqual([{ role: "user", content: "describe this", images: ["base64data"] }]);
  });

  it("prepends system message when provided", () => {
    const messages = [{ role: "user", content: "hello" }];
    const result = convertToOllamaMessages(messages, "You are helpful.");
    expect(result[0]).toEqual({ role: "system", content: "You are helpful." });
    expect(result[1]).toEqual({ role: "user", content: "hello" });
  });

  it("converts assistant messages with toolCall content blocks", () => {
    const messages = [
      {
        role: "assistant",
        content: [
          { type: "text", text: "Let me check." },
          { type: "toolCall", id: "call_1", name: "bash", arguments: { command: "ls" } },
        ],
      },
    ];
    const result = convertToOllamaMessages(messages);
    expect(result[0].role).toBe("assistant");
    expect(result[0].content).toBe("Let me check.");
    expect(result[0].tool_calls).toEqual([
      { function: { name: "bash", arguments: { command: "ls" } } },
    ]);
  });

  it("converts tool result messages with 'tool' role", () => {
    const messages = [{ role: "tool", content: "file1.txt\nfile2.txt" }];
    const result = convertToOllamaMessages(messages);
    expect(result).toEqual([{ role: "tool", content: "file1.txt\nfile2.txt" }]);
  });

  it("converts SDK 'toolResult' role to Ollama 'tool' role", () => {
    const messages = [{ role: "toolResult", content: "command output here" }];
    const result = convertToOllamaMessages(messages);
    expect(result).toEqual([{ role: "tool", content: "command output here" }]);
  });

  it("includes tool_name from SDK toolResult messages", () => {
    const messages = [{ role: "toolResult", content: "file contents here", toolName: "read" }];
    const result = convertToOllamaMessages(messages);
    expect(result).toEqual([{ role: "tool", content: "file contents here", tool_name: "read" }]);
  });

  it("omits tool_name when not provided in toolResult", () => {
    const messages = [{ role: "toolResult", content: "output" }];
    const result = convertToOllamaMessages(messages);
    expect(result).toEqual([{ role: "tool", content: "output" }]);
    expect(result[0]).not.toHaveProperty("tool_name");
  });

  it("handles empty messages array", () => {
    const result = convertToOllamaMessages([]);
    expect(result).toEqual([]);
  });
});

describe("buildAssistantMessage", () => {
  const modelInfo = { api: "ollama", provider: "ollama", id: "qwen3:32b" };

  it("builds text-only response", () => {
    const response = {
      model: "qwen3:32b",
      created_at: "2026-01-01T00:00:00Z",
      message: { role: "assistant" as const, content: "Hello!" },
      done: true,
      prompt_eval_count: 10,
      eval_count: 5,
    };
    const result = buildAssistantMessage(response, modelInfo);
    expect(result.role).toBe("assistant");
    expect(result.content).toEqual([{ type: "text", text: "Hello!" }]);
    expect(result.stopReason).toBe("stop");
    expect(result.usage.input).toBe(10);
    expect(result.usage.output).toBe(5);
    expect(result.usage.totalTokens).toBe(15);
  });

  it("builds response with tool calls", () => {
    const response = {
      model: "qwen3:32b",
      created_at: "2026-01-01T00:00:00Z",
      message: {
        role: "assistant" as const,
        content: "",
        tool_calls: [{ function: { name: "bash", arguments: { command: "ls -la" } } }],
      },
      done: true,
      prompt_eval_count: 20,
      eval_count: 10,
    };
    const result = buildAssistantMessage(response, modelInfo);
    expect(result.stopReason).toBe("toolUse");
    expect(result.content.length).toBe(1); // toolCall only (empty content is skipped)
    expect(result.content[0].type).toBe("toolCall");
    const toolCall = result.content[0] as {
      type: "toolCall";
      id: string;
      name: string;
      arguments: Record<string, unknown>;
    };
    expect(toolCall.name).toBe("bash");
    expect(toolCall.arguments).toEqual({ command: "ls -la" });
    expect(toolCall.id).toMatch(/^ollama_call_[0-9a-f-]{36}$/);
  });

  it("sets all costs to zero for local models", () => {
    const response = {
      model: "qwen3:32b",
      created_at: "2026-01-01T00:00:00Z",
      message: { role: "assistant" as const, content: "ok" },
      done: true,
    };
    const result = buildAssistantMessage(response, modelInfo);
    expect(result.usage.cost).toEqual({
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      total: 0,
    });
  });
});

// Helper: build a ReadableStreamDefaultReader from NDJSON lines
function mockNdjsonReader(lines: string[]): ReadableStreamDefaultReader<Uint8Array> {
  const encoder = new TextEncoder();
  const payload = lines.join("\n") + "\n";
  let consumed = false;
  return {
    read: async () => {
      if (consumed) {
        return { done: true as const, value: undefined };
      }
      consumed = true;
      return { done: false as const, value: encoder.encode(payload) };
    },
    releaseLock: () => {},
    cancel: async () => {},
    closed: Promise.resolve(undefined),
  } as unknown as ReadableStreamDefaultReader<Uint8Array>;
}

describe("parseNdjsonStream", () => {
  it("parses text-only streaming chunks", async () => {
    const reader = mockNdjsonReader([
      '{"model":"m","created_at":"t","message":{"role":"assistant","content":"Hello"},"done":false}',
      '{"model":"m","created_at":"t","message":{"role":"assistant","content":" world"},"done":false}',
      '{"model":"m","created_at":"t","message":{"role":"assistant","content":""},"done":true,"prompt_eval_count":5,"eval_count":2}',
    ]);
    const chunks = [];
    for await (const chunk of parseNdjsonStream(reader)) {
      chunks.push(chunk);
    }
    expect(chunks).toHaveLength(3);
    expect(chunks[0].message.content).toBe("Hello");
    expect(chunks[1].message.content).toBe(" world");
    expect(chunks[2].done).toBe(true);
  });

  it("parses tool_calls from intermediate chunk (not final)", async () => {
    // Ollama sends tool_calls in done:false chunk, final done:true has no tool_calls
    const reader = mockNdjsonReader([
      '{"model":"m","created_at":"t","message":{"role":"assistant","content":"","tool_calls":[{"function":{"name":"bash","arguments":{"command":"ls"}}}]},"done":false}',
      '{"model":"m","created_at":"t","message":{"role":"assistant","content":""},"done":true,"prompt_eval_count":10,"eval_count":5}',
    ]);
    const chunks = [];
    for await (const chunk of parseNdjsonStream(reader)) {
      chunks.push(chunk);
    }
    expect(chunks).toHaveLength(2);
    expect(chunks[0].done).toBe(false);
    expect(chunks[0].message.tool_calls).toHaveLength(1);
    expect(chunks[0].message.tool_calls![0].function.name).toBe("bash");
    expect(chunks[1].done).toBe(true);
    expect(chunks[1].message.tool_calls).toBeUndefined();
  });

  it("accumulates tool_calls across multiple intermediate chunks", async () => {
    const reader = mockNdjsonReader([
      '{"model":"m","created_at":"t","message":{"role":"assistant","content":"","tool_calls":[{"function":{"name":"read","arguments":{"path":"/tmp/a"}}}]},"done":false}',
      '{"model":"m","created_at":"t","message":{"role":"assistant","content":"","tool_calls":[{"function":{"name":"bash","arguments":{"command":"ls"}}}]},"done":false}',
      '{"model":"m","created_at":"t","message":{"role":"assistant","content":""},"done":true}',
    ]);

    // Simulate the accumulation logic from createOllamaStreamFn
    const accumulatedToolCalls: Array<{
      function: { name: string; arguments: Record<string, unknown> };
    }> = [];
    const chunks = [];
    for await (const chunk of parseNdjsonStream(reader)) {
      chunks.push(chunk);
      if (chunk.message?.tool_calls) {
        accumulatedToolCalls.push(...chunk.message.tool_calls);
      }
    }
    expect(accumulatedToolCalls).toHaveLength(2);
    expect(accumulatedToolCalls[0].function.name).toBe("read");
    expect(accumulatedToolCalls[1].function.name).toBe("bash");
    // Final done:true chunk has no tool_calls
    expect(chunks[2].message.tool_calls).toBeUndefined();
  });
});

describe("createOllamaStreamFn", () => {
  const call = { function: { name: "read", arguments: { path: "sample" } } };
  async function localResult(calls: unknown, reason = "stop", role = "assistant", content = "") {
    const stream = createOllamaStreamFn("http://localhost:11434", {
      compatible: false,
      verify: async () => undefined,
    });
    const model = { id: "m", api: "ollama", provider: "local-ollama", contextWindow: 16384 };
    const frames = [
      { model: "m", message: { role, content, tool_calls: calls }, done: false },
      { model: "m", message: { role: "assistant", content: "" }, done: true, done_reason: reason },
    ];
    vi.stubGlobal(
      "fetch",
      async () => new Response(frames.map((f) => JSON.stringify(f)).join("\n")),
    );
    try {
      return await (
        await stream(model as Parameters<typeof stream>[0], {
          messages: [],
          tools: [
            { name: "read", description: "Read", parameters: { type: "object" } },
          ] as Parameters<typeof stream>[1]["tools"],
        })
      ).result();
    } finally {
      vi.unstubAllGlobals();
    }
  }
  it("supports native calls with missing IDs and discards truncated batches", async () => {
    const valid = await localResult([call, call]);
    expect(valid.stopReason).toBe("toolUse");
    expect(new Set(valid.content.map((c) => (c.type === "toolCall" ? c.id : ""))).size).toBe(2);
    expect(await localResult([call], "length")).toMatchObject({
      stopReason: "error",
      errorMessage: expect.stringContaining("output limit"),
      content: [],
    });
    expect(await localResult([call], "length", "assistant", "partial")).toMatchObject({
      stopReason: "length",
      content: [{ type: "text", text: "partial" }],
    });
  });
  it("explains a blank LM Studio completion that exhausted the output budget", async () => {
    const stream = createOllamaStreamFn("http://localhost:1234/v1", {
      compatible: true,
      verify: async () => undefined,
    });
    const frame = { model: "m", choices: [{ delta: {}, finish_reason: "length" }] };
    vi.stubGlobal(
      "fetch",
      async () => new Response("data: " + JSON.stringify(frame) + "\n\ndata: [DONE]\n"),
    );
    try {
      const model = {
        id: "m",
        api: "openai-completions",
        provider: "local-lmstudio",
        contextWindow: 16384,
      };
      const result = await (
        await stream(model as Parameters<typeof stream>[0], { messages: [] })
      ).result();
      expect(result).toMatchObject({
        stopReason: "error",
        content: [],
        errorMessage: expect.stringContaining("output limit"),
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("rejects whole malformed or unoffered local batches before execution", async () => {
    for (const calls of [
      [call, { function: { name: "exec", arguments: {} } }],
      [call, { function: { name: "read", arguments: [] } }],
      [
        { ...call, id: "same" },
        { ...call, id: "same" },
      ],
      [call, null],
      [call, { ...call, id: " " }],
      Array.from({ length: 65 }, () => ({ ...call })),
      {},
    ]) {
      expect(await localResult(calls)).toMatchObject({ stopReason: "error", content: [] });
    }
    expect(await localResult([call], "stop", "user")).toMatchObject({
      stopReason: "error",
      content: [],
    });
  });

  describe("empty local tool turn recovery", () => {
    const user = { role: "user", timestamp: 1, content: "Read sample" } as const;
    const tools = [
      { name: "read", description: "Read", parameters: { type: "object" } },
    ] as Parameters<ReturnType<typeof createOllamaStreamFn>>[1]["tools"];
    const empty = {
      model: "m",
      done: true,
      done_reason: "stop",
      message: { role: "assistant", content: "" },
      prompt_eval_count: 8,
      eval_count: 4,
    };
    function fixture(compatible = false) {
      const verify = vi.fn(async (_signal?: AbortSignal) => {});
      const stream = createOllamaStreamFn("http://localhost", {
        compatible,
        verify,
        recoverEmptyToolTurn: true,
      });
      const model = {
        id: "m",
        api: compatible ? "openai-completions" : "ollama",
        provider: "local",
        maxTokens: 128,
      } as Parameters<typeof stream>[0];
      const request = vi.fn(
        async (_url: string, _init: RequestInit) => new Response(JSON.stringify(empty)),
      );
      vi.stubGlobal("fetch", request);
      return {
        verify,
        request,
        run: (
          context: Parameters<typeof stream>[1] = { messages: [user], tools },
          signal?: AbortSignal,
        ) => stream(model, context, { signal, temperature: 0, maxTokens: 99 }),
      };
    }
    it.each([false, true])(
      "recovers once before dispatch and rechecks the route (compatible=%s)",
      async (compatible) => {
        const { verify, request, run } = fixture(compatible);
        const callFrame = { ...empty, message: { ...empty.message, tool_calls: [call] } };
        const sse = (finish: string, delta: object) =>
          "data: " +
          JSON.stringify({
            model: "m",
            choices: [{ delta, finish_reason: finish }],
            usage: { prompt_tokens: 8, completion_tokens: 4 },
          }) +
          "\n\ndata: [DONE]\n";
        const fragment = {
          index: 0,
          id: "one",
          function: { name: "read", arguments: '{"path":"discard"}' },
        };
        request
          .mockResolvedValueOnce(
            new Response(
              compatible ? sse("length", { tool_calls: [fragment] }) : JSON.stringify(empty),
            ),
          )
          .mockResolvedValueOnce(
            new Response(
              compatible
                ? sse("tool_calls", {
                    tool_calls: [
                      {
                        ...fragment,
                        function: { ...fragment.function, arguments: '{"path":"sample"}' },
                      },
                    ],
                  })
                : JSON.stringify(callFrame),
            ),
          );
        const controller = new AbortController();
        try {
          const stream = await run(
            { messages: [user], tools, systemPrompt: "Original policy" },
            controller.signal,
          );
          const events = [];
          for await (const event of stream) events.push(event.type);
          expect(events).toEqual(["start", "done"]);
          const result = await stream.result();
          expect(result.stopReason).toBe("toolUse");
          expect(result.content).toMatchObject([
            { type: "toolCall", name: "read", arguments: { path: "sample" } },
          ]);
          expect(result.usage).toMatchObject({ input: 16, output: 8, totalTokens: 24 });
          expect(verify.mock.calls).toEqual([[controller.signal], [controller.signal]]);
          const bodies = request.mock.calls.map(([, init]) => JSON.parse(fetchTextBody(init.body)));
          expect(bodies).toHaveLength(2);
          expect(bodies[1].messages[0].content).toContain("Original policy");
          expect(bodies[1].messages[0].content).not.toEqual(bodies[0].messages[0].content);
          expect(bodies[1].messages.slice(1)).toEqual(bodies[0].messages.slice(1));
          expect(bodies[1].tools).toEqual(bodies[0].tools);
          expect(compatible ? bodies[1].temperature : bodies[1].options.temperature).toBe(0);
        } finally {
          vi.unstubAllGlobals();
        }
      },
    );
    it("stops after one retry and never retries a follow-up, visible output or invalid call", async () => {
      const { run, request } = fixture();
      try {
        expect((await (await run()).result()).stopReason).toBe("error");
        expect(request).toHaveBeenCalledTimes(2);
        request.mockClear();
        const result = {
          role: "toolResult",
          toolCallId: "one",
          toolName: "read",
          content: [],
          timestamp: 2,
          isError: false,
        } as const;
        await (await run({ messages: [user, { ...result, content: [] }], tools })).result();
        await (await run({ messages: [user] })).result();
        for (const message of [
          { role: "assistant", content: "partial" },
          { ...empty.message, tool_calls: [{ function: { name: "write", arguments: {} } }] },
        ]) {
          request.mockResolvedValueOnce(new Response(JSON.stringify({ ...empty, message })));
          await (await run()).result();
        }
        expect(request).toHaveBeenCalledTimes(4);
      } finally {
        vi.unstubAllGlobals();
      }
    });
    it("never resends when canceled or when model verification fails", async () => {
      const { run, request, verify } = fixture();
      try {
        verify.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Model changed"));
        expect((await (await run()).result()).errorMessage).toBe("Model changed");
        const controller = new AbortController();
        request.mockImplementationOnce(async () => {
          controller.abort();
          return new Response(JSON.stringify(empty));
        });
        expect((await (await run(undefined, controller.signal)).result()).stopReason).toBe(
          "aborted",
        );
        expect(request).toHaveBeenCalledTimes(2);
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  it("dispatches equivalent focused calls once, preserving only native input and rejecting conflicting batches", async () => {
    const fn = createOllamaStreamFn("http://localhost:11434", {
      compatible: false,
      verify: async () => undefined,
      singleCall: true,
      dispatchTarget: "status",
    });
    const args = { area: "tools", detail: true };
    const invoke = async (other: object) => {
      const tool_calls = [args, other].map((params, i) => ({
        id: String(i),
        function: { name: "status", arguments: params },
      }));
      vi.stubGlobal(
        "fetch",
        async () =>
          new Response(
            JSON.stringify({
              model: "m",
              done: true,
              done_reason: "stop",
              message: { role: "assistant", content: "", tool_calls },
            }),
          ),
      );
      return (
        await fn({ id: "m", api: "ollama", provider: "local" } as Parameters<typeof fn>[0], {
          messages: [{ role: "user", content: "Call a tool", timestamp: 1 }],
          tools: [
            { name: "status", description: "", parameters: { type: "object" } },
          ] as Parameters<typeof fn>[1]["tools"],
        })
      ).result();
    };
    try {
      expect((await invoke({ detail: true, area: "tools" })).content).toEqual([
        { type: "toolCall", id: "0", name: "use_tool", arguments: { name: "status", input: args } },
      ]);
      expect(await invoke({ area: "files" })).toMatchObject({ stopReason: "error", content: [] });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([true, false])(
    "prevents a status lookup changing the model (deferred %s)",
    async (deferred) => {
      const fn = createOllamaStreamFn("http://localhost", {
        compatible: false,
        verify: async () => undefined,
        singleCall: true,
        dispatchTarget: deferred ? "session_status" : undefined,
        check: { name: "session_status" },
      });
      vi.stubGlobal(
        "fetch",
        async () =>
          new Response(
            JSON.stringify({
              model: "m",
              done: true,
              done_reason: "stop",
              message: {
                role: "assistant",
                content: "",
                tool_calls: [
                  { function: { name: "session_status", arguments: { model: "default" } } },
                ],
              },
            }),
          ),
      );
      try {
        const result = await (
          await fn({ id: "m", api: "ollama", provider: "local" } as Parameters<typeof fn>[0], {
            messages: [{ role: "user", content: "Which model is this?", timestamp: 1 }],
            tools: [
              { name: "session_status", description: "", parameters: { type: "object" } },
            ] as Parameters<typeof fn>[1]["tools"],
          })
        ).result();
        expect(result).toMatchObject({ stopReason: "error", content: [] });
        expect(result.errorMessage).toContain("unexpected lookup");
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it("rechecks a wrong path once and never dispatches a different destination", async () => {
    const fn = createOllamaStreamFn("http://localhost", {
      compatible: false,
      verify: async () => undefined,
      singleCall: true,
      expectedPath: "File.txt",
      expectedContent: "data",
      recoverEmptyToolTurn: true,
    });
    const frame = (path: string, content = "data") =>
      new Response(
        JSON.stringify({
          model: "m",
          done: true,
          done_reason: "stop",
          message: {
            role: "assistant",
            content: "",
            tool_calls: [{ function: { name: "write", arguments: { path, content } } }],
          },
        }),
      );
    const request = vi
      .fn(async () => frame("other.txt"))
      .mockResolvedValueOnce(frame("workspace/File.txt"))
      .mockResolvedValueOnce(frame("File.txt"));
    vi.stubGlobal("fetch", request);
    const run = async () =>
      (
        await fn({ id: "m", api: "ollama", provider: "local" } as Parameters<typeof fn>[0], {
          messages: [{ role: "user", content: "Write data to File.txt", timestamp: 1 }],
          tools: [{ name: "write", description: "", parameters: { type: "object" } }] as Parameters<
            typeof fn
          >[1]["tools"],
        })
      ).result();
    try {
      expect((await run()).content).toMatchObject([
        { type: "toolCall", arguments: { path: "File.txt" } },
      ]);
      expect(await run()).toMatchObject({
        stopReason: "error",
        content: [],
        errorMessage: expect.stringMatching(/file path/),
      });
      expect(request).toHaveBeenCalledTimes(4);
      request.mockResolvedValueOnce(frame("File.txt", "placeholder"));
      expect(await run()).toMatchObject({
        stopReason: "error",
        content: [],
        errorMessage: expect.stringMatching(/source text/),
      });
      expect(request).toHaveBeenCalledTimes(5);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("only resolves a complete native result reference on the bound write step", async () => {
    const invoke = async (args: Record<string, unknown>) => {
      const fn = createOllamaStreamFn("http://localhost", {
        compatible: false,
        verify: async () => undefined,
        singleCall: true,
        resultReference: true,
        expectedPath: "copy.txt",
        expectedContent: "actual\n",
      });
      vi.stubGlobal(
        "fetch",
        async () =>
          new Response(
            JSON.stringify({
              model: "m",
              done: true,
              done_reason: "stop",
              message: {
                role: "assistant",
                content: "",
                tool_calls: [{ function: { name: "write", arguments: args } }],
              },
            }),
          ),
      );
      return (
        await fn({ id: "m", api: "ollama", provider: "local" } as Parameters<typeof fn>[0], {
          messages: [],
          tools: [{ name: "write", description: "", parameters: { type: "object" } }] as Parameters<
            typeof fn
          >[1]["tools"],
        })
      ).result();
    };
    const valid = { path: "copy.txt", source: "result" };
    try {
      expect((await invoke(valid)).content).toMatchObject([
        { name: "write", arguments: { path: "copy.txt", content: "actual\n" } },
      ]);
      for (const args of [
        { ...valid, source: "file" },
        { ...valid, path: "other.txt" },
        { ...valid, content: "fake" },
        { path: "copy.txt" },
        { ...valid, file_path: "copy.txt" },
      ]) {
        expect(await invoke(args)).toMatchObject({ stopReason: "error", content: [] });
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects a local replacement that would drop surrounding fields", async () => {
    const invoke = async (args: Record<string, unknown>) => {
      const fn = createOllamaStreamFn("http://localhost", {
        compatible: false,
        verify: async () => undefined,
        singleCall: true,
        expectedPath: "form.txt",
        expectedEdit: { oldText: "OLD", newText: "ABC", fromRead: true },
      });
      vi.stubGlobal(
        "fetch",
        async () =>
          new Response(
            JSON.stringify({
              model: "m",
              done: true,
              done_reason: "stop",
              message: {
                role: "assistant",
                content: "",
                tool_calls: [{ function: { name: "edit", arguments: args } }],
              },
            }),
          ),
      );
      return (
        await fn({ id: "m", api: "ollama", provider: "local" } as Parameters<typeof fn>[0], {
          messages: [],
          tools: [{ name: "edit", description: "", parameters: { type: "object" } }] as Parameters<
            typeof fn
          >[1]["tools"],
        })
      ).result();
    };
    const valid = { path: "form.txt", oldText: "OLD", source: "result" };
    try {
      expect((await invoke(valid)).content).toMatchObject([
        {
          name: "edit",
          arguments: { path: "form.txt", edits: [{ oldText: "OLD", newText: "ABC" }] },
        },
      ]);
      for (const args of [
        { ...valid, oldText: "Code: OLD" },
        { ...valid, path: "other.txt" },
        { ...valid, newText: "fake" },
        { path: "form.txt", edits: [{ oldText: "Code: OLD", newText: "ABC" }] },
      ]) {
        expect(await invoke(args)).toMatchObject({ stopReason: "error", content: [] });
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("normalizes /v1 baseUrl and maps maxTokens + signal", async () => {
    const originalFetch = globalThis.fetch;
    const fetchMock = vi.fn(async () => {
      const payload = [
        '{"model":"m","created_at":"t","message":{"role":"assistant","content":"ok"},"done":false}',
        '{"model":"m","created_at":"t","message":{"role":"assistant","content":""},"done":true,"prompt_eval_count":1,"eval_count":1}',
      ].join("\n");
      return new Response(`${payload}\n`, {
        status: 200,
        headers: { "Content-Type": "application/x-ndjson" },
      });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      const streamFn = createOllamaStreamFn("http://ollama-host:11434/v1/");
      const signal = new AbortController().signal;
      const stream = streamFn(
        {
          id: "qwen3:32b",
          api: "ollama",
          provider: "custom-ollama",
          contextWindow: 131072,
        } as unknown as Parameters<typeof streamFn>[0],
        {
          messages: [{ role: "user", content: "hello" }],
        } as unknown as Parameters<typeof streamFn>[1],
        {
          maxTokens: 123,
          signal,
        } as unknown as Parameters<typeof streamFn>[2],
      );

      const events = [];
      for await (const event of stream) {
        events.push(event);
      }
      expect(events.at(-1)?.type).toBe("done");

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe("http://ollama-host:11434/api/chat");
      expect(requestInit.signal).toBe(signal);
      if (typeof requestInit.body !== "string") {
        throw new Error("Expected string request body");
      }

      const requestBody = JSON.parse(requestInit.body) as {
        options: { num_ctx?: number; num_predict?: number };
      };
      expect(requestBody.options.num_ctx).toBe(131072);
      expect(requestBody.options.num_predict).toBe(123);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
