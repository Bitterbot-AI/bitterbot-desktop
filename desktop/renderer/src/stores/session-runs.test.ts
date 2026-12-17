import { beforeEach, expect, it, vi } from "vitest";
import { openSession } from "../lib/chat-nav";
import { GatewayClient } from "../lib/gateway-client";
import { useChatStore } from "./chat-store";
import { useDraftStore } from "./draft-store";
import { useGatewayStore } from "./gateway-store";
import { watchConversationOwner } from "./reset-conversations";
import { beginRun, bindKey, useSessionRuns, observeRun, reconcileRuns } from "./session-runs";

beforeEach(() => {
  useSessionRuns.setState(useSessionRuns.getInitialState());
  useChatStore.setState(useChatStore.getInitialState());
});
it("reopens a live chat by its confirmed alias and ignores a foreign final", () => {
  beginRun("chat-a", "one");
  bindKey("chat-a", "agent:main:chat-a");
  openSession("agent:main:chat-a");
  expect(useChatStore.getState().activeRun?.runId).toBe("one");
  openSession("chat-b");
  observeRun({ sessionKey: "agent:other:chat-a", runId: "one", state: "final" });
  expect(useSessionRuns.getState().byChat["chat-a"].status).toBe("Working");
  observeRun({ sessionKey: "agent:main:chat-a", runId: "one", state: "final" });
  expect(useSessionRuns.getState().byChat["chat-a"].status).toBe("Finished");
  expect(useChatStore.getState().messages).toEqual([]);
});
it("reconciles without starting another operation", async () => {
  const request = vi.fn().mockResolvedValue({ status: "ok" });
  useGatewayStore.setState({
    request,
    hello: { type: "hello-ok", protocol: 3, features: { methods: ["sessions.search"] } },
  });
  beginRun("chat-a", "two");
  openSession("chat-a");
  await reconcileRuns();
  expect(request).toHaveBeenCalledWith("chat.send", {
    sessionKey: "chat-a",
    idempotencyKey: "two",
    resumeOnly: true,
    message: "",
  });
  expect(useChatStore.getState().activeRun).toBeNull();
});
it("clears local state when the client changes, preserving it across reconnects", () => {
  const unsubscribe = watchConversationOwner();
  useGatewayStore.setState({ client: new GatewayClient({ url: "ws://test.invalid" }) });
  useDraftStore.getState().setDraft("chat-a", "private");
  useGatewayStore.setState({ status: "connecting" });
  expect(useDraftStore.getState().drafts["chat-a"]).toBe("private");
  useGatewayStore.setState({ client: null });
  expect(useDraftStore.getState().drafts).toEqual({});
  unsubscribe();
});
