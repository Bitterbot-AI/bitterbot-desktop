import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { it, expect, vi } from "vitest";
import { GatewayClient } from "../../lib/gateway-client";
import { useGatewayStore } from "../../stores/gateway-store";
import { CopyToCircle } from "./CopyToCircle";
it("shares only edited text after a separate audience review, never the conversation or its files", async () => {
  const client = new GatewayClient({ url: "ws://test.invalid" });
  const request = vi.fn(async (method: string, params?: unknown) => {
    if (method === "circles.list")
      return {
        circles: [
          { name: "Reports", circleId: "one", status: "active" },
          { name: "Other", circleId: "two", status: "frozen" },
        ],
      };
    if (method === "circles.drafts.review")
      return {
        ...(params as object),
        name: "Reports",
        target: "Chat",
        handoff: true,
        members: [{ name: "Bob", key: "bob" }],
        token: "proposal",
        expires: Date.now() + 300000,
        references: [],
      };
    if (method === "circles.drafts.publishReviewed") return { delivered: ["bob"] };
    throw new Error(method);
  });
  client.request = request as typeof client.request;
  useGatewayStore.setState({
    client,
    status: "connected",
    hello: {
      type: "hello-ok",
      protocol: 3,
      features: { methods: ["sessions.search", "circles.drafts.publishReviewed"] },
    },
  });
  const user = userEvent.setup();
  render(<CopyToCircle text={"Public total\nprivate discussion"} />);
  await user.click(screen.getByRole("button", { name: "Copy text to a Circle" }));
  await user.selectOptions(await screen.findByLabelText("Destination Circle"), "one");
  expect(screen.queryByRole("option", { name: /Other/ })).toBeNull();
  const editor = screen.getByLabelText("Text to share");
  await user.clear(editor);
  await user.type(editor, "Total 42");
  await user.click(screen.getByText("Review audience and text"));
  const publish = await screen.findByRole("button", { name: "Publish to Reports" });
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.getByText(/Current members · Bob/)).toBeTruthy();
  await user.click(publish);
  await screen.findByText(/Confirmed deliveries · 1/);
  expect(request).toHaveBeenLastCalledWith("circles.drafts.publishReviewed", {
    circleId: "one",
    draftId: expect.stringMatching(/^copy-/),
    text: "Total 42",
    token: "proposal",
  });
  expect(JSON.stringify(request.mock.calls)).not.toContain("private discussion");
});
