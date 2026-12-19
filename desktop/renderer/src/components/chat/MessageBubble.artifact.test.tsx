import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useArtifactStore } from "../../stores/artifact-store";
import type { ChatMessage } from "../../stores/chat-store";
import { useUIStore } from "../../stores/ui-store";
import { MessageBubble } from "./MessageBubble";

const galaxyCall = {
  id: "t1",
  name: "create_artifact",
  args: {
    type: "html",
    title: "Spiral Galaxy",
    identifier: "galaxy",
    content: "<canvas></canvas>",
  },
  isSuccess: true,
};

const reply = (id: string, toolCalls = [galaxyCall]): ChatMessage => ({
  id,
  role: "assistant",
  content: "Done. The spiral galaxy is in the preview.",
  timestamp: 0,
  toolCalls,
});

beforeEach(() => {
  useArtifactStore.setState({ artifacts: new Map(), activeArtifactId: null, panelMode: "tools" });
  useUIStore.setState({ toolPanelOpen: false });
});
afterEach(cleanup);

describe("preview tool call in a reply", () => {
  it("keeps the recorded source and offers the preview on a turn loaded from history", async () => {
    render(<MessageBubble message={reply("hist-3")} />);

    expect(screen.getByText("Spiral Galaxy (source).txt")).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("button", { name: /Open preview/ }));

    const artifacts = useArtifactStore.getState();
    expect(artifacts.activeArtifactId).toBe("galaxy");
    expect(artifacts.panelMode).toBe("artifact");
    expect(artifacts.artifacts.get("galaxy")).toMatchObject({
      type: "html",
      title: "Spiral Galaxy",
    });
    expect(useUIStore.getState().toolPanelOpen).toBe(true);
  });

  it("offers no preview for a history turn whose preview call failed", () => {
    render(<MessageBubble message={reply("hist-3", [{ ...galaxyCall, isSuccess: false }])} />);

    expect(screen.getByText("Spiral Galaxy (source).txt")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Open preview/ })).toBeNull();
  });

  it("opens the preview from the chip on a live turn, under the id the gateway stored", async () => {
    const now = Date.now();
    useArtifactStore.getState().upsertArtifact({
      id: "my_galaxy",
      type: "html",
      title: "Spiral Galaxy",
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    const call = { ...galaxyCall, args: { ...galaxyCall.args, identifier: "my galaxy" } };
    render(<MessageBubble message={reply("m7", [call])} />);

    await userEvent.setup().click(screen.getByRole("button", { name: /Spiral Galaxy/ }));

    expect(useArtifactStore.getState().activeArtifactId).toBe("my_galaxy");
    expect(useUIStore.getState().toolPanelOpen).toBe(true);
  });
});
