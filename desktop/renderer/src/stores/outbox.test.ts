import { beforeEach, expect, it, vi } from "vitest";
import { useAttachmentStore } from "./attachment-store";
import { useChatStore } from "./chat-store";
import { useDraftStore } from "./draft-store";
import { useGatewayStore } from "./gateway-store";
import {
  useOutbox,
  submitDraft,
  checkDelivery,
  deliver,
  forgetLocalChat,
  reconcileOutbox,
} from "./outbox";

const request = vi.fn();
beforeEach(() => {
  useOutbox.setState({ attempts: [] });
  useChatStore.setState({ sessionKey: "a", messages: [], activeRun: null });
  useDraftStore.setState({ drafts: { a: "original" } });
  useAttachmentStore.setState({
    items: {
      a: [
        {
          id: "img",
          status: "ready",
          name: "weekly.png",
          image: { data: "YQ==", mimeType: "image/png", size: 1 },
        },
      ],
    },
  });
  useGatewayStore.setState({ status: "connected", request: request.mockReset(), hello: null });
});
it("probes lost acknowledgements once on a capable reconnect and never resends the payload", async () => {
  request.mockRejectedValueOnce(Object.assign(new Error("lost"), { kind: "timeout" }));
  submitDraft("a");
  await vi.waitFor(() => expect(useOutbox.getState().attempts[0].status).toBe("unknown"));
  const attempt = useOutbox.getState().attempts[0];
  await deliver(attempt);
  await reconcileOutbox();
  expect(request).toHaveBeenCalledTimes(1);
  useGatewayStore.setState({
    hello: { type: "hello-ok", protocol: 3, features: { methods: ["chat.delivery"] } },
  });
  request.mockResolvedValueOnce({ status: "unknown" });
  await Promise.all([reconcileOutbox(), reconcileOutbox()]);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1]).toEqual(["chat.delivery", { sessionKey: "a", runId: attempt.id }]);
  expect(useOutbox.getState().attempts[0].status).toBe("unknown");
  request.mockResolvedValueOnce({ status: "ok" });
  await reconcileOutbox();
  expect(useOutbox.getState().attempts).toEqual([]);
  expect(request.mock.calls.filter(([name]) => name === "chat.send")).toHaveLength(1);
});
it("separates late failures, later text, and the selected chat", async () => {
  let reject!: (err: Error) => void;
  request.mockImplementationOnce(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      }),
  );
  submitDraft("a");
  useDraftStore.getState().setDraft("a", "follow up");
  useChatStore.getState().setSessionKey("b");
  reject(new Error("no"));
  await vi.waitFor(() => expect(useOutbox.getState().attempts[0].status).toBe("failed"));
  const failed = useOutbox.getState().attempts[0];
  expect(failed).toMatchObject({
    session: "a",
    text: "original",
    attachments: [{ name: "weekly.png" }],
  });
  expect(useDraftStore.getState().drafts.a).toBe("follow up");
  expect(useAttachmentStore.getState().items.a).toBeUndefined();
  await deliver(failed);
  expect(request).toHaveBeenCalledTimes(1);
  useChatStore.getState().setSessionKey("a");
  request.mockResolvedValueOnce({ status: "started" });
  await deliver(failed);
  expect(request.mock.calls[1]).toEqual(request.mock.calls[0]);
  expect(useOutbox.getState().attempts).toEqual([]);
});
it("only checks delivery on a lost acknowledgement and clears state on deletion", async () => {
  request.mockRejectedValueOnce(Object.assign(new Error("lost"), { kind: "disconnect" }));
  submitDraft("a");
  await vi.waitFor(() => expect(useOutbox.getState().attempts[0].status).toBe("unknown"));
  request.mockResolvedValueOnce({ status: "unknown" });
  await checkDelivery(useOutbox.getState().attempts[0]);
  expect(request.mock.calls[1][1]).toEqual({
    resumeOnly: true,
    idempotencyKey: request.mock.calls[0][1].idempotencyKey,
    sessionKey: "a",
    message: "",
  });
  expect(useOutbox.getState().attempts[0].status).toBe("unknown");
  forgetLocalChat("a");
  expect(useOutbox.getState().attempts).toEqual([]);
});
it("preserves draft authority across retries and refuses an older gateway", async () => {
  useDraftStore.getState().setDraftOnly("a", true);
  try {
    useGatewayStore.setState({
      hello: { type: "hello-ok", protocol: 3, features: { methods: ["chat.draft"] } },
    });
    request.mockRejectedValueOnce(new Error("denied"));
    submitDraft("a");
    await vi.waitFor(() => expect(useOutbox.getState().attempts[0]?.status).toBe("failed"));
    expect(request.mock.calls[0][0]).toBe("chat.draft");
    useDraftStore.getState().setDraftOnly("a", false);
    useGatewayStore.setState({ hello: null });
    await deliver(useOutbox.getState().attempts[0]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(useOutbox.getState().attempts[0].error).toMatch(/cannot enforce/i);
  } finally {
    useDraftStore.getState().setDraftOnly("a", false);
  }
});
it("keeps ambiguous follow-ups private after a script draft", async () => {
  useGatewayStore.setState({
    hello: { type: "hello-ok", protocol: 3, features: { methods: ["chat.draft"] } },
  });
  request.mockResolvedValue({ status: "ok" });
  try {
    for (const text of ["Write a script to clean up files", "Revise it", "Explain that change"]) {
      useDraftStore.getState().setDraft("a", text);
      submitDraft("a");
      await vi.waitFor(() => expect(useOutbox.getState().attempts).toHaveLength(0));
    }
    expect(request.mock.calls.map(([name]) => name)).toEqual([
      "chat.draft",
      "chat.draft",
      "chat.draft",
    ]);
  } finally {
    useDraftStore.getState().setDraftOnly("a", false);
  }
});
