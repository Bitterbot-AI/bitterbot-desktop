import { afterEach, expect, it, vi } from "vitest";
import { GatewayClient } from "./gateway-client";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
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
