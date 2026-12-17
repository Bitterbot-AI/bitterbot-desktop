import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GatewayClient } from "../lib/gateway-client";
import { useChatStore } from "../stores/chat-store";
import { useGatewayStore } from "../stores/gateway-store";
import { useChatEventScope } from "./useChatEventScope";

const request = vi.fn();
beforeEach(() => {
  request.mockReset().mockResolvedValue({ key: "agent:main:main" });
  useChatStore.setState({ sessionKey: "main", activeRun: null });
  useGatewayStore.setState({
    status: "connected",
    client: new GatewayClient({ url: "ws://test.invalid" }),
    request,
  });
});
afterEach(cleanup);

it("accepts the resolved chat but rejects another agent with the same chat suffix", async () => {
  const { result } = renderHook(useChatEventScope);
  await waitFor(() =>
    expect(result.current({ sessionKey: "agent:main:main", runId: "own" })).toBe(true),
  );
  expect(result.current({ sessionKey: "agent:other:main", runId: "foreign" })).toBe(false);
  expect(result.current({ runId: "unbound" })).toBe(false);
});

it("tracks a new local run before alias resolution and retains its end after chat final", async () => {
  request.mockRejectedValue(new Error("No session found"));
  const { result } = renderHook(useChatEventScope);
  act(() => useChatStore.getState().startRun("new"));
  expect(result.current({ sessionKey: "agent:main:main", runId: "new" })).toBe(true);
  act(() => useChatStore.getState().finalizeRun("new"));
  expect(result.current({ runId: "new" })).toBe(true);
  await act(async () => {});
});

it("rejects a previous chat and stale resolver result after switching sessions", async () => {
  let finish!: (value: unknown) => void;
  request.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const { result } = renderHook(useChatEventScope);
  act(() => useChatStore.getState().startRun("old-run"));
  const previous = result.current;
  request.mockResolvedValueOnce({ key: "agent:main:second" });
  act(() => useChatStore.getState().setSessionKey("second"));
  expect(previous({ sessionKey: "main", runId: "old-run" })).toBe(false);
  await act(async () => finish({ key: "agent:main:main" }));
  expect(result.current({ sessionKey: "agent:main:main", runId: "old-run" })).toBe(false);
  expect(result.current({ sessionKey: "agent:main:second", runId: "new-run" })).toBe(true);
});

it("invalidates a previous connection's callback immediately", () => {
  const { result } = renderHook(useChatEventScope);
  const previous = result.current;
  act(() =>
    useGatewayStore.setState({ client: new GatewayClient({ url: "ws://second.invalid" }) }),
  );
  expect(previous({ sessionKey: "main", runId: "old" })).toBe(false);
  act(() => useGatewayStore.setState({ status: "disconnected" }));
  expect(result.current({ sessionKey: "main", runId: "any" })).toBe(false);
});
