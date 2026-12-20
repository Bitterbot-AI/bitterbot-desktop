import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GatewayClient, type GatewayEventFrame } from "../../lib/gateway-client";
import { useArtifactStore } from "../../stores/artifact-store";
import { useChatStore } from "../../stores/chat-store";
import { useCoworkStore } from "../../stores/cowork-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useUIStore } from "../../stores/ui-store";
import { ChatView } from "./ChatView";

vi.mock("./ChatInput", () => ({ ChatInput: () => null }));
vi.mock("./MessageList", () => ({ MessageList: () => null }));
vi.mock("./ModelPicker", () => ({ ModelPicker: () => null }));
vi.mock("./ChatHeader", () => ({ ChatHeader: () => null }));
vi.mock("./ReviewRequests", () => ({ ReviewRequests: () => null }));
const listeners = new Set<(event: GatewayEventFrame) => void>();
const request = vi.fn();
beforeEach(() => {
  listeners.clear();
  request
    .mockReset()
    .mockImplementation(async (method: string, params: { key?: string }) =>
      method === "sessions.resolve" ? { key: `agent:main:${params.key}` } : { messages: [] },
    );
  useGatewayStore.setState({
    status: "connected",
    client: new GatewayClient({ url: "ws://test.invalid" }),
    request,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  });
  useChatStore.setState({ sessionKey: "main", activeRun: null, toolCalls: [], messages: [] });
  useCoworkStore.getState().clearTasks();
  useArtifactStore.setState({ artifacts: new Map(), activeArtifactId: null, panelMode: "tools" });
  useUIStore.setState({ toolPanelOpen: false });
});
afterEach(cleanup);
const emit = (event: string, payload: unknown) =>
  act(() => {
    for (const listener of listeners) listener({ type: "event", event, payload });
  });

it("applies the session boundary to actual tool, lifecycle, and artifact handlers", async () => {
  render(<ChatView />);
  await act(async () => {});
  const payload = { runId: "foreign", sessionKey: "agent:other:main", ts: 100, seq: 1 };
  emit("agent", { ...payload, stream: "lifecycle", data: { phase: "start" } });
  emit("agent", {
    ...payload,
    stream: "tool",
    data: { phase: "start", toolCallId: "tool", name: "exec" },
  });
  emit("artifact", { ...payload, artifactId: "foreign-artifact", type: "html", title: "Foreign" });
  expect(useCoworkStore.getState().tasks.size).toBe(0);
  expect(useChatStore.getState().toolCalls).toHaveLength(0);
  expect(useArtifactStore.getState().artifacts.size).toBe(0);
  expect(useUIStore.getState().toolPanelOpen).toBe(false);

  const own = { ...payload, runId: "own", sessionKey: "agent:main:main" };
  emit("agent", { ...own, stream: "lifecycle", data: { phase: "start" } });
  emit("agent", {
    ...own,
    stream: "tool",
    data: { phase: "start", toolCallId: "tool", name: "exec" },
  });
  emit("artifact", { ...own, artifactId: "own-artifact", type: "html", title: "Own" });
  expect(useCoworkStore.getState().tasks.get("own")?.status).toBe("running");
  expect(useChatStore.getState().toolCalls).toHaveLength(1);
  expect(useArtifactStore.getState().artifacts.has("own-artifact")).toBe(true);
  emit("agent", { ...own, stream: "lifecycle", data: { phase: "end", aborted: true } });
  expect(useCoworkStore.getState().tasks.get("own")?.status).toBe("stopped");
});

it("does not let late history or events from the old chat overwrite the new selection", async () => {
  let finish!: (result: unknown) => void;
  const original = request.getMockImplementation()!;
  request.mockImplementation((method, params) =>
    method === "chat.history" && params.sessionKey === "main"
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : original(method, params),
  );
  render(<ChatView />);
  await act(async () => {});
  act(() => useChatStore.getState().setSessionKey("second"));
  await act(async () =>
    finish({ messages: [{ role: "assistant", content: "Old chat contents" }] }),
  );
  emit("agent", {
    runId: "old",
    sessionKey: "agent:main:main",
    stream: "lifecycle",
    data: { phase: "start" },
  });
  expect(useChatStore.getState().sessionKey).toBe("second");
  expect(useChatStore.getState().messages).toHaveLength(0);
  expect(useCoworkStore.getState().tasks.size).toBe(0);
});

it("opens the Computer pane on a preview the agent just made, and stays closed for other tools", async () => {
  render(<ChatView />);
  await act(async () => {});
  const own = { runId: "own", sessionKey: "agent:main:main", ts: 100, seq: 1 };
  emit("agent", { ...own, stream: "lifecycle", data: { phase: "start" } });
  emit("agent", {
    ...own,
    stream: "tool",
    data: { phase: "start", toolCallId: "t1", name: "exec" },
  });
  emit("agent", {
    ...own,
    stream: "tool",
    data: { phase: "result", toolCallId: "t1", name: "exec", result: "ok" },
  });
  expect(useUIStore.getState().toolPanelOpen).toBe(false);

  emit("agent", {
    ...own,
    stream: "tool",
    data: { phase: "start", toolCallId: "t2", name: "create_artifact" },
  });
  expect(useUIStore.getState().toolPanelOpen).toBe(false);
  emit("agent", {
    ...own,
    stream: "tool",
    data: {
      phase: "result",
      toolCallId: "t2",
      name: "create_artifact",
      result: JSON.stringify({
        ok: true,
        artifactId: "galaxy",
        type: "html",
        title: "Spiral Galaxy",
      }),
    },
  });
  expect(useArtifactStore.getState().artifacts.get("galaxy")?.title).toBe("Spiral Galaxy");
  expect(useArtifactStore.getState().activeArtifactId).toBe("galaxy");
  expect(useArtifactStore.getState().panelMode).toBe("artifact");
  expect(useUIStore.getState().toolPanelOpen).toBe(true);
});

it("does not open the pane when the preview tool failed", async () => {
  render(<ChatView />);
  await act(async () => {});
  const own = { runId: "own", sessionKey: "agent:main:main", ts: 100, seq: 1 };
  emit("agent", { ...own, stream: "lifecycle", data: { phase: "start" } });
  emit("agent", {
    ...own,
    stream: "tool",
    data: { phase: "start", toolCallId: "t1", name: "create_artifact" },
  });
  emit("agent", {
    ...own,
    stream: "tool",
    data: {
      phase: "result",
      toolCallId: "t1",
      name: "create_artifact",
      result: "boom",
      isError: true,
    },
  });
  expect(useArtifactStore.getState().artifacts.size).toBe(0);
  expect(useUIStore.getState().toolPanelOpen).toBe(false);
});

it("opens the pane from the receipt the gateway sends, and not from a stripped result", async () => {
  render(<ChatView />);
  await act(async () => {});
  const own = { runId: "own", sessionKey: "agent:main:main", ts: 100, seq: 1 };
  emit("agent", { ...own, stream: "lifecycle", data: { phase: "start" } });
  const call = (toolCallId: string, result?: unknown) => {
    emit("agent", {
      ...own,
      stream: "tool",
      data: { phase: "start", toolCallId, name: "create_artifact", args: { identifier: "flow" } },
    });
    emit("agent", {
      ...own,
      stream: "tool",
      data: { phase: "result", toolCallId, name: "create_artifact", isError: false, result },
    });
  };

  // A result with its output removed is no evidence that anything was saved.
  call("t1");
  expect(useArtifactStore.getState().artifacts.size).toBe(0);
  expect(useUIStore.getState().toolPanelOpen).toBe(false);

  // The shape the gateway sends while the pane is closed: content blocks around the receipt.
  const receipt = {
    ok: true,
    artifactId: "flow",
    version: 1,
    revision: "a".repeat(64),
    updated: false,
    type: "html",
    title: "Neural Flow Field",
  };
  call("t2", {
    content: [{ type: "text", text: JSON.stringify(receipt, null, 2) }],
    details: receipt,
  });
  expect(useArtifactStore.getState().artifacts.get("flow")?.revision).toBe("a".repeat(64));
  expect(useArtifactStore.getState().activeArtifactId).toBe("flow");
  expect(useUIStore.getState().toolPanelOpen).toBe(true);
});
