import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listLocalModels } from "./local-inventory.js";

vi.mock("../infra/wsl.js", () => ({ isWSLSync: () => false }));

const refused = new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });

describe("sign-in model server readiness", () => {
  beforeEach(() => {
    vi.stubEnv("BITTERBOT_SERVICE_KIND", "gateway");
    vi.spyOn(process, "uptime").mockReturnValue(15);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each(["ollama", "lmstudio"] as const)(
    "waits for a late %s server only on dispatch",
    async (runtime) => {
      const fetch = vi
        .spyOn(globalThis, "fetch")
        .mockRejectedValueOnce(refused)
        .mockResolvedValueOnce(Response.json({ models: [] }));
      expect(await listLocalModels(runtime, { starting: true })).toMatchObject({
        problem: "No eligible local models found.",
      });
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(fetch.mock.calls[0][0]).toBe(fetch.mock.calls[1][0]);
      expect(fetch.mock.calls[1][1]?.body).toBeUndefined();
    },
  );

  it("allows slower dispatch checks without retrying or delaying ordinary discovery", async () => {
    vi.spyOn(process, "uptime").mockReturnValue(220);
    const timeouts = vi.spyOn(AbortSignal, "timeout");
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new DOMException("late", "TimeoutError"));
    expect((await listLocalModels("lmstudio", { starting: true })).problem).toContain("too long");
    expect(timeouts).toHaveBeenLastCalledWith(12000);
    await listLocalModels("lmstudio");
    expect(timeouts).toHaveBeenLastCalledWith(4000);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not hold up discovery, normal operation, or key errors", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(refused)
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockRejectedValueOnce(refused);
    expect((await listLocalModels("ollama")).problem).toContain("Open Ollama");
    expect((await listLocalModels("ollama", { starting: true })).problem).toContain("needs a key");
    vi.spyOn(process, "uptime").mockReturnValue(181);
    expect((await listLocalModels("lmstudio", { starting: true })).problem).toContain("Developer");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("cancels a pending retry without sending a second request", async () => {
    const abort = new AbortController();
    const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(refused);
    const pending = listLocalModels("lmstudio", { signal: abort.signal, starting: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    abort.abort();
    await pending;
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
