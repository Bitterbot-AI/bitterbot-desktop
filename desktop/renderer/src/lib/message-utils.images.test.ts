import { describe, expect, it } from "vitest";
import { normalizeMessages } from "./message-utils";

describe("images in history", () => {
  it("shows an image the person sent, including one sent with no text", () => {
    const [withText, alone] = normalizeMessages([
      {
        role: "user",
        content: [
          { type: "text", text: "What is this?" },
          { type: "image", data: "AAAA", mimeType: "image/jpeg" },
        ],
      },
      { role: "user", content: [{ type: "image", data: "BBBB", mimeType: "image/png" }] },
    ]);
    expect(withText.images).toEqual([{ type: "base64", mimeType: "image/jpeg", data: "AAAA" }]);
    expect(alone.images).toEqual([{ type: "base64", mimeType: "image/png", data: "BBBB" }]);
  });

  it("still reads provider-style image blocks", () => {
    const [msg] = normalizeMessages([
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/png", data: "CCCC" } },
        ],
      },
    ]);
    expect(msg.images).toEqual([{ type: "base64", mimeType: "image/png", data: "CCCC" }]);
  });
});
