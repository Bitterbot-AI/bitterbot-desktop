import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ComposerAttachment } from "../stores/attachment-store";
import { useChatStore } from "../stores/chat-store";
import { useGatewayStore } from "../stores/gateway-store";
import { useProjectsStore } from "../stores/projects-store";
import { sendChatMessage } from "./chat-send";

const request = vi.fn();
const image: ComposerAttachment = {
  id: "att-1",
  name: "shot.png",
  status: "ready",
  image: { data: "AAAA", mimeType: "image/png", size: 3 },
};

beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue({});
  useGatewayStore.setState({ status: "connected", request } as never);
  useChatStore.setState({ sessionKey: "a", messages: [], activeRun: null });
  useProjectsStore.setState({ activeProjectId: null } as never);
});

describe("sending a chat message", () => {
  it("sends images as attachments and shows them on the person's message", async () => {
    const runId = await sendChatMessage("What is this?", [image]);
    expect(request).toHaveBeenCalledWith("chat.send", {
      sessionKey: "a",
      message: "What is this?",
      idempotencyKey: runId,
      attachments: [
        { type: "image", mimeType: "image/png", fileName: "shot.png", content: "AAAA" },
      ],
    });
    expect(useChatStore.getState().messages[0]).toMatchObject({
      role: "user",
      content: "What is this?",
      images: [{ type: "base64", mimeType: "image/png", data: "AAAA" }],
    });
  });

  it("sends an image with no text", async () => {
    await sendChatMessage("  ", [image]);
    expect(request.mock.calls[0][1]).toMatchObject({ message: "", attachments: [{}] });
  });

  it("leaves attachments out of a plain text send", async () => {
    await sendChatMessage("hello");
    expect(request.mock.calls[0][1]).not.toHaveProperty("attachments");
  });

  it("sends nothing when there is neither text nor an image", async () => {
    expect(await sendChatMessage("   ")).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it("takes the message and its run back when the gateway refuses it", async () => {
    request.mockRejectedValueOnce(new Error("payload too large"));
    await expect(sendChatMessage("hello", [image])).rejects.toThrow("payload too large");
    expect(useChatStore.getState().messages).toEqual([]);
    expect(useChatStore.getState().activeRun).toBeNull();
  });
});
