import { spawn } from "node:child_process";
import { DEFAULT_WSL_SYSTEM32 } from "../daemon/wsl-interop.js";
import { isWSLSync } from "../infra/wsl.js";
import { LOCAL_RUNTIMES } from "./local-route.js";

export type ModelConnection = "direct" | "windows";

const ollama = LOCAL_RUNTIMES.ollama.baseUrl;
const studio = new URL(LOCAL_RUNTIMES.lmstudio.baseUrl).origin;
const inventory = new Set([ollama + "/api/tags", studio + "/api/v1/models"]);
const reads = new Set([...inventory, ollama + "/api/ps"]);
class InterruptedMetadata extends Error {}
const writes = new Set([
  ollama + "/api/show",
  ollama + "/api/chat",
  studio + "/api/v1/models/load",
  studio + "/v1/chat/completions",
]);

export function connectionRefused(error: unknown) {
  return (error as { cause?: { code?: unknown } } | null)?.cause?.code === "ECONNREFUSED";
}

export const interopHelp =
  "Windows model access unavailable. Enable WSL interoperability and check Windows System32 curl.exe, or run the model server in Linux.";

// Only the first, read-only inventory request may choose the Windows path.
// A Linux response (even a 401, a redirect or malformed data) owns its port.
export async function fetchLocalMetadata(
  url: string,
  init: RequestInit,
  connection?: ModelConnection,
): Promise<{ response: Response; connection: ModelConnection }> {
  if (connection !== "windows") {
    try {
      return { response: await fetch(url, init), connection: "direct" };
    } catch (error) {
      if (
        init.signal?.aborted ||
        connection ||
        !inventory.has(url) ||
        init.body != null ||
        (init.method ?? "GET") !== "GET" ||
        !connectionRefused(error) ||
        !isWSLSync()
      )
        throw error;
    }
  }
  try {
    return { response: await fetchWindowsModel(url, init), connection: "windows" };
  } catch (error) {
    // A new interop process can lose the loopback connection before
    // headers arrive. Retry only metadata on the same verified route.
    // Never repeat a chat, model load, partial response or HTTP error.
    if (
      !(error instanceof InterruptedMetadata) ||
      !(reads.has(url) || url === ollama + "/api/show")
    )
      throw error;
    init.signal?.throwIfAborted();
    return { response: await fetchWindowsModel(url, init), connection: "windows" };
  }
}

// Windows' own loopback, even under WSL2 NAT. No host IP, listening port,
// shell, user curl config, redirects, proxy, credentials or prompt in argv.
// curl decodes HTTP transfer framing; Bitterbot's existing parsers continue
// to own model validation, response limits, SSE and NDJSON.
export async function fetchWindowsModel(url: string, init: RequestInit): Promise<Response> {
  const signal = init.signal;
  signal?.throwIfAborted();
  const post = init.method === "POST";
  const valid = post
    ? writes.has(url) && typeof init.body === "string"
    : reads.has(url) && (init.method ?? "GET") === "GET" && init.body == null;
  if (!valid || !isWSLSync() || new Headers(init.headers).has("authorization"))
    throw new Error("Invalid Windows model route.");
  const dir = process.env.BITTERBOT_WSL_SYSTEM32?.trim() || DEFAULT_WSL_SYSTEM32;
  if (!dir.startsWith("/")) throw new Error(interopHelp);
  const args = [
    "--disable",
    "--silent",
    "--no-buffer",
    "--include",
    "--http1.1",
    "--noproxy",
    "*",
    "--proto",
    "=http",
    "--connect-timeout",
    "5",
    ...(post
      ? ["--header", "Content-Type: application/json", "--header", "Expect:", "--data-binary", "@-"]
      : []),
    "--url",
    url,
  ];
  const child = spawn(dir + "/curl.exe", args, {
    cwd: dir,
    shell: false,
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
    env: { WSL_INTEROP: process.env.WSL_INTEROP, WSL_DISTRO_NAME: process.env.WSL_DISTRO_NAME },
  });
  const exit = new Promise<number | null>((resolve) => {
    child.once("error", () => resolve(null));
    child.once("close", resolve);
  });
  // An early rejection can close stdin before the upload is complete.
  child.stdin.on("error", () => child.stdin.destroy());
  const stop = () => {
    signal?.removeEventListener("abort", stop);
    child.stdin.destroy();
    child.stdout.destroy();
    if (child.exitCode === null && !child.killed) child.kill();
  };
  signal?.addEventListener("abort", stop, { once: true });
  child.stdin.end(typeof init.body === "string" ? init.body : undefined);
  const source = child.stdout[Symbol.asyncIterator]();
  const read = async (): Promise<Buffer | undefined> => {
    const next = await source.next();
    signal?.throwIfAborted();
    if (!next.done) return next.value as Buffer;
    const code = await exit;
    signal?.throwIfAborted();
    if (code === 7)
      throw new TypeError("Windows model server unavailable.", { cause: { code: "ECONNREFUSED" } });
    if (code === null || code === 126 || code === 127) throw new Error(interopHelp);
    if ([28, 52, 55, 56].includes(code))
      throw new InterruptedMetadata("Windows model connection interrupted.");
    if (code !== 0) throw new Error("Windows model connection interrupted.");
  };
  try {
    let header = Buffer.alloc(0);
    let end = -1;
    while (end === -1) {
      const chunk = await read();
      if (!chunk) throw new Error("Missing Windows model response.");
      header = Buffer.concat([header, chunk]);
      end = header.indexOf("\r\n\r\n");
      if ((end === -1 ? header.length : end) > 32768)
        throw new Error("Oversized model response headers.");
    }
    const status = Number(/^HTTP\/1\.[01] (\d{3})\b/.exec(header.toString("latin1", 0, end))?.[1]);
    if (!(status >= 200 && status < 300) || status === 204 || status === 205) {
      stop();
      if (!(status >= 200 && status <= 599)) throw new Error("Invalid Windows model response.");
      return new Response(null, { status });
    }
    const first = header.subarray(end + 4);
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          if (first.length) controller.enqueue(first);
        },
        async pull(controller) {
          try {
            const data = await read();
            if (data) controller.enqueue(data);
            else {
              stop();
              controller.close();
            }
          } catch (error) {
            stop();
            controller.error(signal?.aborted ? signal.reason : error);
          }
        },
        cancel: stop,
      }),
      { status },
    );
  } catch (error) {
    stop();
    signal?.throwIfAborted();
    throw error;
  }
}
