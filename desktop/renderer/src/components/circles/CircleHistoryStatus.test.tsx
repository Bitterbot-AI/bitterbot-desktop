import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { useCirclesStore, type CanvasHistoryStatus } from "../../stores/circles-store";
import { CircleHistoryStatus } from "./CircleHistoryStatus";

const request = vi.fn();
const gateway = { client: {}, request };
vi.mock("../../stores/gateway-store", () => ({
  useGatewayStore: Object.assign((selector: (s: unknown) => unknown) => selector(gateway), {
    getState: () => gateway,
  }),
}));
const realRetry = useCirclesStore.getState().retryCanvasHistory;
const retry = vi.fn();
const waiting: CanvasHistoryStatus = {
  state: "waiting",
  reason: "unreachable",
  applied: 32,
  updatedAt: 1,
};
beforeEach(() => {
  vi.resetAllMocks();
  gateway.client = {};
  useCirclesStore.setState({
    canvasHistoryByCircle: { c: waiting },
    retryCanvasHistory: retry,
    cardsByCircle: {},
  });
});

it("shows waiting and verified progress without declaring the canvas complete", () => {
  render(<CircleHistoryStatus circleId="c" active />);
  expect(screen.getByRole("status").textContent).toContain("Waiting for a connection");
  expect(screen.getByText("32 earlier changes loaded.")).toBeTruthy();
  expect(screen.queryByText(/complete/i)).toBeNull();
});

it("keeps failures visible and lets the user retry", async () => {
  retry.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  render(<CircleHistoryStatus circleId="c" active />);
  await userEvent.click(screen.getByRole("button", { name: "Check again" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Your existing canvas is kept");
  await userEvent.click(screen.getByRole("button", { name: "Check again" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(retry.mock.calls).toEqual([["c"], ["c"]]);
});

it("does not carry a late failure into a different Circle", async () => {
  let settle!: (value: boolean) => void;
  retry.mockReturnValue(
    new Promise<boolean>((resolve) => {
      settle = resolve;
    }),
  );
  const view = render(<CircleHistoryStatus circleId="c" active />);
  await userEvent.click(screen.getByRole("button", { name: "Check again" }));
  act(() =>
    useCirclesStore.setState({
      canvasHistoryByCircle: { c: waiting, next: { ...waiting, state: "checked", reason: null } },
    }),
  );
  view.rerender(<CircleHistoryStatus circleId="next" active />);
  await act(async () => {
    settle(false);
  });
  expect(screen.getByRole("status").textContent).toContain("checked");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("describes the age limit and hides retry for an archived circle", () => {
  useCirclesStore.setState({
    canvasHistoryByCircle: { c: { ...waiting, state: "limited", reason: "expired" } },
  });
  render(<CircleHistoryStatus circleId="c" active={false} />);
  expect(screen.getByRole("status").textContent).toContain("30 days");
  expect(screen.getByRole("status").textContent).toContain("incomplete");
  expect(screen.queryByRole("button")).toBeNull();
});

it("hides the status for older gateways that do not report it", () => {
  render(<CircleHistoryStatus circleId="unknown" active />);
  expect(screen.queryByRole("status")).toBeNull();
});

it("loads recovery state through the real store action and checks the selected circle", async () => {
  useCirclesStore.setState({ retryCanvasHistory: realRetry });
  request
    .mockResolvedValueOnce({ applied: 1 })
    .mockResolvedValueOnce({ cards: [], history: { ...waiting, state: "checked", reason: null } });
  expect(await realRetry("c")).toBe(true);
  expect(request.mock.calls).toEqual([
    ["circles.sync", { circleId: "c" }],
    ["circles.canvas.list", { circleId: "c" }],
  ]);
  expect(useCirclesStore.getState().canvasHistoryByCircle.c?.state).toBe("checked");
});

it("ignores a canvas response from a replaced gateway connection", async () => {
  let settle!: (value: unknown) => void;
  request.mockReturnValue(
    new Promise((resolve) => {
      settle = resolve;
    }),
  );
  const loading = useCirclesStore.getState().loadCards("c");
  gateway.client = {};
  settle({ cards: [{ cardId: "old-gateway" }], history: { ...waiting, state: "checked" } });
  await loading;
  expect(useCirclesStore.getState().cardsByCircle.c).toBeUndefined();
  expect(useCirclesStore.getState().canvasHistoryByCircle.c?.state).toBe("waiting");
});

it("reports failure when the follow-up canvas read fails after a successful sync request", async () => {
  request.mockResolvedValueOnce({ applied: 32 }).mockRejectedValueOnce(new Error("disconnected"));
  expect(await realRetry("c")).toBe(false);
  expect(useCirclesStore.getState().canvasHistoryByCircle.c?.state).toBe("waiting");
});
