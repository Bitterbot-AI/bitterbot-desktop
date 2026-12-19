import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useGatewayStore } from "../../stores/gateway-store";
import { ActivityPanel } from "./ActivityPanel";

vi.mock("./AttentionInbox", () => ({ AttentionInbox: () => null }));
vi.mock("./BrowserReplays", () => ({
  BrowserReplays: ({ sessions }: { sessions: { id: string }[] }) => (
    <p>{sessions.map((s) => s.id).join(" ")}</p>
  ),
  ReplayPlayer: () => null,
}));
afterEach(() => {
  act(() => useGatewayStore.setState(useGatewayStore.getInitialState()));
});
it("drops visible replays and late payment responses after reconnecting with limited access", async () => {
  let finish!: (value: unknown) => void;
  const payment = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  const request = vi.fn((method: string) =>
    method === "review.spends"
      ? payment
      : Promise.resolve({ sessions: [{ id: "private-replay" }] }),
  );
  useGatewayStore.setState({
    status: "connected",
    connectionEpoch: 1,
    request: request as ReturnType<typeof useGatewayStore.getState>["request"],
  });
  render(<ActivityPanel />);
  expect(await screen.findByText("private-replay")).toBeTruthy();
  request.mockRejectedValue(new Error("Denied"));
  await act(async () => {
    useGatewayStore.setState({ connectionEpoch: 2 });
  });
  expect(screen.queryByText("private-replay")).toBeNull();
  await act(async () =>
    finish({
      decisions: [{ id: "old", ts: 1, amountUsd: 1, payee: "private-payee", outcome: "sent" }],
    }),
  );
  expect(screen.queryByText(/private-payee/)).toBeNull();
  expect(screen.queryByTestId("activity-payments")).toBeNull();
});
