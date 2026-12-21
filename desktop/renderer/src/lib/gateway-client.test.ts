import { afterEach, expect, it, vi } from "vitest";
import { GatewayClient } from "./gateway-client";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("retries a stalled upgrade and cancels the retry deadline on stop", async () => {
  vi.useFakeTimers();
  const close = vi.fn();
  const created = vi.fn();
  class StalledSocket extends EventTarget {
    static CONNECTING = 0;
    readyState = 0;
    constructor() {
      super();
      created();
    }
    close(code?: number) {
      close(code);
      this.dispatchEvent(new Event("close"));
    }
  }
  vi.stubGlobal("WebSocket", StalledSocket);
  const client = new GatewayClient({ url: "ws://localhost" });
  client.start();
  await vi.advanceTimersByTimeAsync(29999);
  expect(close).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(801);
  expect(close).toHaveBeenCalledWith(4008);
  expect(created).toHaveBeenCalledTimes(2);
  client.stop();
  await vi.advanceTimersByTimeAsync(60000);
  expect(close).toHaveBeenCalledTimes(2);
  expect(created).toHaveBeenCalledTimes(2);
});
it("does not leave a pending receipt or a second timeout when a request never leaves the browser", async () => {
  vi.useFakeTimers();
  const onRequestError = vi.fn();
  const send = vi.fn(() => {
    throw new Error("socket closed");
  });
  class FixtureSocket extends EventTarget {
    static OPEN = 1;
    readyState = 1;
    send = send;
    close() {}
  }
  vi.stubGlobal("WebSocket", FixtureSocket);
  const client = new GatewayClient({ url: "ws://localhost", onRequestError });
  client.start();
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  await expect(client.request("workspace.tree", circular)).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
  await expect(client.request("workspace.tree", {})).rejects.toThrow(/socket closed/);
  await vi.advanceTimersByTimeAsync(31000);
  client.stop();
  expect(onRequestError).not.toHaveBeenCalled();
});
