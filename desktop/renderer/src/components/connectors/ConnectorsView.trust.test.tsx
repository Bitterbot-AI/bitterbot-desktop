import { render, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useGatewayStore } from "../../stores/gateway-store";
import { ConnectorsView } from "./ConnectorsView";

it("confirms the target and future authority before trusting a connector", async () => {
  const server = {
    name: "calendar",
    transport: "http",
    enabled: true,
    state: "connected",
    trustWrites: false,
    target: "https://calendar.invalid",
    reviewId: "v1",
    tools: [{ name: "book", readOnly: false }],
  };
  const request = vi.fn().mockResolvedValue({ servers: [server] });
  useGatewayStore.setState({ status: "connected", request });
  render(<ConnectorsView />);
  const check = await screen.findByLabelText(/Let this connector/);
  fireEvent.click(check);
  expect(screen.getByRole("dialog").textContent).toContain("calendar.invalid");
  expect(screen.getByRole("dialog").textContent).toContain("book");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(request.mock.calls.some(([m]) => m === "mcp.update")).toBe(false);
  fireEvent.click(check);
  fireEvent.click(screen.getByRole("button", { name: "Allow future changes" }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith("mcp.update", {
      name: "calendar",
      reviewId: "v1",
      patch: { trustWrites: true },
    }),
  );
});
