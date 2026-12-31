import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listLocalModels, inspectLocalModel } from "./local-inventory.js";
import { checkSavedLocalChat, configureLocalModel } from "./local-setup.js";
import { fetchLocalMetadata, fetchWindowsModel, interopHelp } from "./local-wsl.js";

const { spawn, wsl } = vi.hoisted(() => ({ spawn: vi.fn(), wsl: vi.fn() }));
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  spawn,
}));
vi.mock("../infra/wsl.js", async (original) => ({
  ...(await original<typeof import("../infra/wsl.js")>()),
  isWSLSync: wsl,
}));

const tags = "http://127.0.0.1:11434/api/tags";
const chat = "http://127.0.0.1:11434/api/chat";
const refused = new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
const ok = "HTTP/1.1 200 OK\r\n\r\n";
const direct = vi.fn();
function child() {
  const proc = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    exitCode: null as number | null,
    kill: vi.fn(),
  });
  function end(code = 0) {
    proc.exitCode = code;
    proc.stdout.end();
    // Fixtures may be queued before spawn. Deliver close only after the request begins.
    if (proc.stdin.writableEnded) proc.emit("close", code);
    else proc.stdin.once("finish", () => proc.emit("close", code));
  }
  proc.kill.mockImplementation(() => end(1));
  spawn.mockReturnValueOnce(proc);
  return { proc, end };
}
function reply(data: unknown) {
  const { proc, end } = child();
  proc.stdout.write(ok + (typeof data === "string" ? data : JSON.stringify(data)));
  end();
  return proc;
}
beforeEach(() => {
  wsl.mockReturnValue(true);
  vi.stubEnv("BITTERBOT_SERVICE_KIND", "");
  vi.stubEnv("BITTERBOT_WSL_SYSTEM32", "/mnt/c/Windows/System32");
  vi.stubGlobal("fetch", direct.mockRejectedValue(refused));
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe("WSL model transport", () => {
  it("uses only the Windows loopback, streams before exit and passes text through stdin", async () => {
    const { proc, end } = child();
    const body = JSON.stringify({ input: "private 🐝 $HOME" });
    const pending = fetchWindowsModel(chat, { method: "POST", body });
    proc.stdout.write("HTTP/1.1 20");
    await new Promise<void>((resolve) => setImmediate(resolve));
    proc.stdout.write("0 OK\r\nTest: a\r\n\r\nfirst");
    const reader = (await pending).body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("first");
    const [bin, args, options] = spawn.mock.calls[0];
    expect(bin).toBe("/mnt/c/Windows/System32/curl.exe");
    expect(args[0]).toBe("--disable");
    expect(args).toEqual(
      expect.arrayContaining([
        "--noproxy",
        "*",
        "--no-buffer",
        "--proto",
        "=http",
        "--data-binary",
        "@-",
        chat,
      ]),
    );
    expect(args.join(" ")).not.toMatch(/private|--location/);
    expect(options.shell).toBe(false);
    expect(proc.stdin.read().toString()).toBe(body);
    proc.stdout.write("last");
    end();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("last");
    expect((await reader.read()).done).toBe(true);
  });
  it("only switches on refused inventory reads inside WSL", async () => {
    wsl.mockReturnValueOnce(false);
    await expect(fetchLocalMetadata(tags, {})).rejects.toBe(refused);
    await expect(fetchLocalMetadata(tags, {}, "direct")).rejects.toBe(refused);
    await expect(fetchLocalMetadata(chat, { method: "POST", body: "{}" })).rejects.toBe(refused);
    direct.mockRejectedValueOnce(new Error("timeout"));
    await expect(fetchLocalMetadata(tags, {})).rejects.toThrow("timeout");
    for (const response of [
      new Response(null, { status: 401 }),
      new Response("bad JSON"),
      Response.json({ models: [] }),
    ]) {
      direct.mockResolvedValueOnce(response);
      expect((await listLocalModels("ollama")).candidates).toHaveLength(0);
    }
    expect(spawn).not.toHaveBeenCalled();
  });
  it.each([
    tags + "?token=bad",
    tags + "/other",
    tags.replace("127.0.0.1", "localhost"),
    tags.replace("11434", "1234"),
    chat,
  ])("rejects unsupported Windows reads at %s", async (url) => {
    await expect(fetchWindowsModel(url, {})).rejects.toThrow("Invalid");
    expect(spawn).not.toHaveBeenCalled();
  });
  it("does not pass credentials or allow writes to inventory", async () => {
    await expect(fetchWindowsModel(tags, { headers: { authorization: "secret" } })).rejects.toThrow(
      "Invalid",
    );
    await expect(fetchWindowsModel(tags, { method: "POST", body: "{}" })).rejects.toThrow(
      "Invalid",
    );
    expect(spawn).not.toHaveBeenCalled();
  });
  it("distinguishes a missing interop binary, a closed port, and HTTP errors", async () => {
    const { proc } = child();
    const pending = listLocalModels("ollama");
    await new Promise<void>((resolve) => setImmediate(resolve));
    proc.stdout.end();
    proc.emit("error", new Error("ENOENT"));
    expect((await pending).problem).toBe(interopHelp);
    child().end(7);
    await expect(fetchWindowsModel(tags, {})).rejects.toMatchObject({
      cause: { code: "ECONNREFUSED" },
    });
    for (const status of [302, 401, 503]) {
      child().proc.stdout.write(
        "HTTP/1.1 " + status + " Error\r\nLocation: http://example.org\r\n\r\n",
      );
      expect((await fetchWindowsModel(tags, {})).status).toBe(status);
    }
  });
  it("waits for the Windows app to open its port at sign-in", async () => {
    vi.stubEnv("BITTERBOT_SERVICE_KIND", "gateway");
    const uptime = vi.spyOn(process, "uptime").mockReturnValue(15);
    try {
      child().end(7);
      reply({ models: [{ name: "q:4b", digest: "installed" }] });
      const result = await listLocalModels("ollama", { starting: true });
      expect(result.candidates[0]).toMatchObject({ id: "q:4b", connection: "windows" });
      expect(spawn.mock.calls.map(([, args]) => args.at(-1))).toEqual([tags, tags]);
    } finally {
      uptime.mockRestore();
    }
  });
  it("retries interrupted Windows metadata once before headers, never chat", async () => {
    child().end(56);
    reply({ models: [] });
    const inventory = await listLocalModels("ollama", { connection: "windows" });
    expect(inventory.problem).toContain("No eligible");
    child().end(52);
    await expect(
      fetchLocalMetadata(chat, { method: "POST", body: "{}" }, "windows"),
    ).rejects.toThrow("interrupted");
    expect(spawn.mock.calls.map(([, args]) => args.at(-1))).toEqual([tags, tags, chat]);
  });
  it("survives repeated pre-header WSL launch failures without switching routes or retrying a partial reply", async () => {
    for (const code of [1, 255, 1]) child().end(code);
    reply({ models: [{ name: "q:4b", digest: "ok" }] });
    const result = await listLocalModels("ollama", { starting: true });
    expect(result.candidates[0]?.connection).toBe("windows");
    expect(direct).toHaveBeenCalledTimes(1);
    expect(spawn).toHaveBeenCalledTimes(4);
    const partial = child();
    partial.proc.stdout.write("HTTP/1.1 200");
    partial.end(1);
    expect(
      (await listLocalModels("ollama", { connection: "windows", starting: true })).candidates,
    ).toEqual([]);
    expect(spawn).toHaveBeenCalledTimes(5);
  });
  it("allows extra time for Windows Ollama inspection during a cold start", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      reply({ models: [{ name: "q:4b", digest: "installed" }] });
      const { candidates } = await listLocalModels("ollama");
      expect(timeout).toHaveBeenLastCalledWith(4000);
      reply({
        capabilities: ["completion"],
        model_info: { "general.architecture": "q", "q.context_length": 16384 },
      });
      expect((await inspectLocalModel(candidates[0])).window).toBe(16384);
      expect(timeout).toHaveBeenLastCalledWith(15000);
    } finally {
      timeout.mockRestore();
    }
  });
  it("stops on oversized headers and incomplete bodies", async () => {
    const { proc } = child();
    proc.stdout.write("x".repeat(32769));
    await expect(fetchWindowsModel(tags, {})).rejects.toThrow("Oversized");
    expect(proc.kill).toHaveBeenCalled();
    const broken = child();
    broken.proc.stdout.write(ok + "{}");
    broken.end(18);
    await expect((await fetchWindowsModel(tags, {})).text()).rejects.toThrow("interrupted");
  });
  it("stops the child if cancelled before headers or while streaming", async () => {
    const { proc } = child();
    const abort = new AbortController();
    const pending = fetchWindowsModel(tags, { signal: abort.signal });
    abort.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(proc.kill).toHaveBeenCalledOnce();
    const open = child();
    open.proc.stdout.write(ok + "partial");
    await (await fetchWindowsModel(tags, {})).body!.cancel();
    expect(open.proc.kill).toHaveBeenCalledOnce();
  });

  it("rechecks a saved Ollama digest before sending any chat on Windows", async () => {
    const model = "test:4b";
    const { config } = configureLocalModel(
      {},
      { runtime: "ollama", id: model, digest: "saved", window: 32768 },
      { restrict: true, tools: "off", download: false },
    );
    const inventory = { models: [{ name: model, digest: "saved" }] };
    const show = {
      capabilities: ["completion"],
      model_info: { "general.architecture": "q", "q.context_length": 32768 },
    };
    reply(inventory);
    reply(show);
    reply({ models: [{ name: model, digest: "other" }] });
    await expect(checkSavedLocalChat(config)).rejects.toThrow();
    expect(spawn.mock.calls.map(([, args]) => args.at(-1))).not.toContain(chat);
    spawn.mockClear();
    reply(inventory);
    reply(show);
    reply(inventory);
    reply(show);
    reply({ model, done: true, message: { role: "assistant", content: "Hello" } });
    reply({ models: [{ name: model, digest: "saved", context_length: 16384 }] });
    expect((await checkSavedLocalChat(config)).model).toBe(model);
    expect(
      spawn.mock.calls.map(([, args]) => args.at(-1)).filter((url) => url === chat),
    ).toHaveLength(1);
    expect(direct.mock.calls.map(([url]) => url)).toEqual([tags, tags]);
  });
  it("loads a saved LM Studio variant and confirms allocation before SSE chat on the same route", async () => {
    const key = "demo";
    const { config } = configureLocalModel(
      {},
      { runtime: "lmstudio", id: key, studio: { key, variant: "Q4" }, window: 32768 },
      { restrict: true, tools: "off", download: false },
    );
    const entry = {
      type: "llm",
      key,
      selected_variant: "Q4",
      max_context_length: 32768,
      loaded_instances: [],
    };
    const loaded = {
      models: [{ ...entry, loaded_instances: [{ id: key, config: { context_length: 16384 } }] }],
    };
    reply({ models: [entry] });
    reply({ models: [entry] });
    const load = reply({ type: "llm", instance_id: key, status: "loaded" });
    reply(loaded);
    reply(
      'data: {"model":"demo","choices":[{"delta":{"content":"Hi"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
    );
    reply(loaded);
    expect((await checkSavedLocalChat(config)).model).toBe(key);
    expect(JSON.parse(load.stdin.read().toString())).toEqual({ model: key, context_length: 16384 });
    expect(spawn.mock.calls.map(([, args]) => new URL(args.at(-1)).pathname)).toEqual([
      "/api/v1/models",
      "/api/v1/models",
      "/api/v1/models/load",
      "/api/v1/models",
      "/v1/chat/completions",
      "/api/v1/models",
    ]);
    expect(direct).toHaveBeenCalledOnce();
  });
});
