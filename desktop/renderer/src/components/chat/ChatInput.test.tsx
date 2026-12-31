import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAttachmentStore } from "../../stores/attachment-store";
import { useChatStore } from "../../stores/chat-store";
import { useDraftStore } from "../../stores/draft-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useModelsStore } from "../../stores/models-store";
import { ChatInput } from "./ChatInput";

const sendChatMessage = vi.fn((_text: string, _attachments: unknown[]) => Promise.resolve("run-1"));
vi.mock("../../lib/chat-send", () => ({
  sendChatMessage: (text: string, attachments: unknown[]) => sendChatMessage(text, attachments),
}));
const prepareImage = vi.fn((f: File) =>
  Promise.resolve({ data: "AAAA", mimeType: f.type, size: f.size }),
);
vi.mock("../../lib/image-prepare", async (original) => ({
  ...(await original<typeof import("../../lib/image-prepare")>()),
  prepareImage: (file: File) => prepareImage(file),
}));
// The picker and voice have their own tests; here they are noise.
vi.mock("./ModelPicker", () => ({ ModelPicker: () => null }));
vi.mock("./VoiceButton", () => ({ VoiceButton: () => null }));

const request = vi.fn(() => Promise.resolve({}));

beforeEach(() => {
  sendChatMessage.mockClear();
  request.mockClear();
  useGatewayStore.setState({ status: "connected", request } as never);
  useChatStore.setState({ sessionKey: "a", activeRun: null });
  useModelsStore.setState({ switching: {} });
  useDraftStore.setState({ drafts: {}, scroll: {} });
  useAttachmentStore.setState({ items: {} });
});

const png = (name = "shot.png") => new File(["x"], name, { type: "image/png" });

const box = () => screen.getByRole("textbox", { name: "Message Bitterbot" }) as HTMLTextAreaElement;

describe("composer", () => {
  it("keeps a draft in the composer until the session model switch finishes", async () => {
    const user = userEvent.setup();
    useModelsStore.setState({ switching: { a: true } });
    render(<ChatInput />);
    await user.type(box(), "use local{Enter}");
    expect(sendChatMessage).not.toHaveBeenCalled();
    expect(box().value).toBe("use local");
    act(() => useModelsStore.setState({ switching: { b: true } }));
    await user.keyboard("{Enter}");
    expect(sendChatMessage).toHaveBeenCalledWith("use local", []);
  });
  it("sends on Enter, clears the draft, and keeps Shift+Enter for a new line", async () => {
    const user = userEvent.setup();
    render(<ChatInput />);
    await user.type(box(), "line one{Shift>}{Enter}{/Shift}line two");
    expect(sendChatMessage).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(sendChatMessage).toHaveBeenCalledWith("line one\nline two", []);
    expect(box().value).toBe("");
  });

  it("does not send on the Enter that confirms an input-method candidate", () => {
    useDraftStore.getState().setDraft("a", "にほん");
    render(<ChatInput />);
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(box(), { key: "Enter", keyCode: 229 });
    expect(sendChatMessage).not.toHaveBeenCalled();
  });

  it("keeps a separate draft for each conversation", async () => {
    const user = userEvent.setup();
    render(<ChatInput />);
    await user.type(box(), "Which step still needs an owner?");
    act(() => useChatStore.setState({ sessionKey: "b" }));
    expect(box().value).toBe("");
    await user.type(box(), "Second draft");
    act(() => useChatStore.setState({ sessionKey: "a" }));
    expect(box().value).toBe("Which step still needs an owner?");
    act(() => useChatStore.setState({ sessionKey: "b" }));
    expect(box().value).toBe("Second draft");
  });

  it("keeps the draft editable while disconnected but will not send", async () => {
    useGatewayStore.setState({ status: "connecting" } as never);
    const user = userEvent.setup();
    render(<ChatInput />);
    await user.type(box(), "still typing{Enter}");
    expect(box().value).toBe("still typing");
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    expect(sendChatMessage).not.toHaveBeenCalled();
  });

  it("turns Send into Stop while a reply streams", async () => {
    useChatStore.setState({ activeRun: { runId: "r1", text: "", seq: 0, startedAt: 0 } });
    render(<ChatInput />);
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Stop" }));
    expect(request).toHaveBeenCalledWith("chat.abort", { sessionKey: "a", runId: "r1" });
  });

  it("attaches a picked image, shows it, and sends it with the text", async () => {
    const user = userEvent.setup();
    render(<ChatInput />);
    await user.upload(screen.getByTestId("attach-input"), png());
    expect(await screen.findByRole("img", { name: "shot.png" })).toBeTruthy();
    await user.type(box(), "What is this?{Enter}");
    expect(sendChatMessage).toHaveBeenCalledWith("What is this?", [
      expect.objectContaining({ name: "shot.png", status: "ready" }),
    ]);
    expect(screen.queryByRole("img", { name: "shot.png" })).toBeNull();
  });

  it("sends an image on its own, and not one that was removed", async () => {
    const user = userEvent.setup();
    render(<ChatInput />);
    await user.upload(screen.getByTestId("attach-input"), [png("keep.png"), png("drop.png")]);
    await user.click(await screen.findByRole("button", { name: "Remove drop.png" }));
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(sendChatMessage.mock.calls[0][0]).toBe("");
    expect(sendChatMessage.mock.calls[0][1]).toEqual([
      expect.objectContaining({ name: "keep.png" }),
    ]);
  });

  it("attaches a pasted image instead of pasting text", async () => {
    render(<ChatInput />);
    fireEvent.paste(box(), { clipboardData: { files: [png("pasted.png")] } });
    expect(await screen.findByRole("img", { name: "pasted.png" })).toBeTruthy();
    expect(box().value).toBe("");
  });

  it("requires a rejected attachment to be removed before sending", async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<ChatInput />);
    await user.upload(
      screen.getByTestId("attach-input"),
      new File(["x"], "notes.exe", { type: "application/octet-stream" }),
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(/Not attached\. Only PNG/);
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
    await user.type(box(), "hello{Enter}");
    expect(sendChatMessage).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Remove notes.exe" }));
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(sendChatMessage).toHaveBeenCalledWith("hello", []);
  });

  it("waits for an image that is still being prepared", async () => {
    let finish: (v: { data: string; mimeType: string; size: number }) => void = () => {};
    prepareImage.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    render(<ChatInput />);
    await user.upload(screen.getByTestId("attach-input"), png());
    await user.type(box(), "look{Enter}");
    expect(sendChatMessage).not.toHaveBeenCalled();
    finish({ data: "AAAA", mimeType: "image/png", size: 1 });
    await screen.findByRole("img", { name: "shot.png" });
    await user.keyboard("{Enter}");
    expect(sendChatMessage).toHaveBeenCalledTimes(1);
  });

  it("puts the text and images back when a send fails", async () => {
    sendChatMessage.mockRejectedValueOnce(new Error("payload too large"));
    const user = userEvent.setup();
    render(<ChatInput />);
    await user.upload(screen.getByTestId("attach-input"), png());
    await screen.findByRole("img", { name: "shot.png" });
    await user.type(box(), "What is this?{Enter}");
    expect((await screen.findByRole("alert")).textContent).toMatch(/was not sent/);
    await user.click(screen.getByRole("button", { name: "Edit" }));
    expect(box().value).toBe("What is this?");
    expect(screen.getByRole("img", { name: "shot.png" })).toBeTruthy();
  });
});
