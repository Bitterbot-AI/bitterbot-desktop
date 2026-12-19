import { beforeEach, describe, expect, it, vi } from "vitest";

const callGatewayMock = vi.fn();
vi.mock("../../gateway/call.js", () => ({
  callGateway: (opts: unknown) => callGatewayMock(opts),
}));

import { readLatestAssistantReply } from "./agent-step.js";

describe("readLatestAssistantReply", () => {
  beforeEach(() => {
    callGatewayMock.mockReset();
  });

  it("never treats an older or undated reply as the result of a private job", async () => {
    const earlier = [
      { role: "assistant", timestamp: 99, content: [{ type: "text", text: "old" }] },
      { role: "assistant", content: [{ type: "text", text: "undated" }] },
    ];
    callGatewayMock.mockResolvedValueOnce({ messages: earlier });
    expect(
      await readLatestAssistantReply({ sessionKey: "cron:job", notBefore: 100 }),
    ).toBeUndefined();
    callGatewayMock.mockResolvedValueOnce({
      messages: [
        ...earlier,
        { role: "assistant", timestamp: 100, content: [{ type: "text", text: "fresh" }] },
      ],
    });
    expect(await readLatestAssistantReply({ sessionKey: "cron:job", notBefore: 100 })).toBe(
      "fresh",
    );
  });

  it("returns the most recent assistant message when compaction markers trail history", async () => {
    callGatewayMock.mockResolvedValue({
      messages: [
        {
          role: "assistant",
          content: [{ type: "text", text: "All checks passed and changes were pushed." }],
        },
        { role: "toolResult", content: [{ type: "text", text: "tool output" }] },
        { role: "system", content: [{ type: "text", text: "Compaction" }] },
      ],
    });

    const result = await readLatestAssistantReply({ sessionKey: "agent:main:child" });

    expect(result).toBe("All checks passed and changes were pushed.");
    expect(callGatewayMock).toHaveBeenCalledWith({
      method: "chat.history",
      readOnly: true,
      params: { sessionKey: "agent:main:child", limit: 50 },
    });
  });

  it("falls back to older assistant text when latest assistant has no text", async () => {
    callGatewayMock.mockResolvedValue({
      messages: [
        { role: "assistant", content: [{ type: "text", text: "older output" }] },
        { role: "assistant", content: [] },
        { role: "system", content: [{ type: "text", text: "Compaction" }] },
      ],
    });

    const result = await readLatestAssistantReply({ sessionKey: "agent:main:child" });

    expect(result).toBe("older output");
  });
});
