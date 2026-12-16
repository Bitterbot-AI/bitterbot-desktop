import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCirclesStore } from "../../stores/circles-store";
import { CIRCLE_STARTERS } from "./circle-starters";
import { CirclesWelcome } from "./CirclesWelcome";
import { StartCircleDialog } from "./StartCircleDialog";

const request = vi.fn();
const refreshList = vi.fn();
const selectCircle = vi.fn();
const onClose = vi.fn();
vi.mock("../../stores/gateway-store", () => ({
  useGatewayStore: (selector: (s: { request: typeof request }) => unknown) => selector({ request }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  request.mockReset();
  refreshList.mockReset().mockResolvedValue({ ok: true });
  request.mockImplementation(async (method: string) => {
    if (method === "circles.create") return { circleId: "new-circle" };
    return { ok: true };
  });
  useCirclesStore.setState({
    refreshList,
    selectCircle,
    loadCirclePanes: vi.fn(),
    notice: null,
    circles: [
      {
        circleId: "new-circle",
        name: "Team launch",
        kind: "connection",
        status: "active",
        members: [],
      },
    ],
  });
});

describe("starting useful circles", () => {
  it("offers three concrete starters and a join path without writing anything", async () => {
    const onStart = vi.fn();
    const onJoin = vi.fn();
    render(<CirclesWelcome onStart={onStart} onJoin={onJoin} />);
    await userEvent.click(screen.getByRole("button", { name: /Research brief/ }));
    expect(onStart).toHaveBeenCalledWith(CIRCLE_STARTERS[1]);
    await userEvent.click(screen.getByRole("button", { name: "Have an invite?" }));
    expect(onJoin).toHaveBeenCalledOnce();
    expect(request).not.toHaveBeenCalled();
  });

  it.each(CIRCLE_STARTERS)(
    "creates an editable $name card and selects its circle",
    async (starter) => {
      render(<StartCircleDialog starter={starter} onClose={onClose} />);
      await userEvent.clear(screen.getByLabelText("Circle name"));
      await userEvent.type(screen.getByLabelText("Circle name"), "Team launch");
      const brief = screen.getByRole("textbox", { name: /Starting brief|Guide sections/ });
      fireEvent.change(brief, { target: { value: "Our edited brief" } });
      await userEvent.click(screen.getByRole("button", { name: "Create circle" }));
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
      expect(request.mock.calls).toEqual([
        ["circles.create", { name: "Team launch" }],
        [
          "circles.canvas.put",
          {
            circleId: "new-circle",
            cardId: expect.any(String),
            cardType: starter.cardType,
            title: starter.cardTitle,
            text: "Our edited brief",
          },
        ],
      ]);
      expect(selectCircle).toHaveBeenCalledWith("new-circle");
      // No invite, agent run, or automatic sharing was requested.
      expect(useCirclesStore.getState().notice).toContain("Circle ready");
    },
  );

  it("retries a failed starter in the saved circle with the same card identity", async () => {
    let writes = 0;
    request.mockImplementation(async (method: string) => {
      if (method === "circles.create") return { circleId: "new-circle" };
      if (++writes === 1) throw new Error("Connection interrupted");
      return { ok: true };
    });
    render(<StartCircleDialog starter={CIRCLE_STARTERS[0]} onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: "Create circle" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Your circle is saved");
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Retry starter" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(request.mock.calls.filter(([method]) => method === "circles.create")).toHaveLength(1);
    const cards = request.mock.calls.filter(([method]) => method === "circles.canvas.put");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toEqual(cards[1]);
  });

  it("does not repeat writes when only refreshing the saved circle failed", async () => {
    refreshList.mockResolvedValueOnce({ ok: false, error: "offline" });
    render(<StartCircleDialog starter={CIRCLE_STARTERS[0]} onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: "Create circle" }));
    expect((await screen.findByRole("alert")).textContent).toContain("could not refresh");
    await userEvent.click(screen.getByRole("button", { name: "Open circle" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("checks the list after ambiguous creation instead of creating duplicates", async () => {
    request.mockRejectedValue(new Error("Request timed out"));
    render(<StartCircleDialog starter={CIRCLE_STARTERS[0]} onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: "Create circle" }));
    expect((await screen.findByRole("alert")).textContent).toContain("may already be saved");
    expect(screen.queryByRole("button", { name: "Create circle" })).toBeNull();
    refreshList.mockResolvedValueOnce({ ok: false });
    await userEvent.click(screen.getByRole("button", { name: "Check circles" }));
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Check circles" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(request).toHaveBeenCalledTimes(1);
    expect(selectCircle).not.toHaveBeenCalled();
  });

  it("keeps the saved starter recoverable when the refreshed list has not caught up", async () => {
    const savedCircles = useCirclesStore.getState().circles;
    useCirclesStore.setState({ circles: [] });
    render(<StartCircleDialog starter={CIRCLE_STARTERS[0]} onClose={onClose} />);
    await userEvent.click(screen.getByRole("button", { name: "Create circle" }));
    expect((await screen.findByRole("alert")).textContent).toContain("not in the refreshed list");
    expect(selectCircle).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    useCirclesStore.setState({ circles: savedCircles });
    await userEvent.click(screen.getByRole("button", { name: "Open circle" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("keeps one creation in flight and prevents dismissal until it settles", async () => {
    let resolveCreate!: (value: { circleId: string }) => void;
    request.mockImplementation((method: string) =>
      method === "circles.create"
        ? new Promise((resolve) => {
            resolveCreate = resolve;
          })
        : Promise.resolve({ ok: true }),
    );
    render(<StartCircleDialog starter={CIRCLE_STARTERS[0]} onClose={onClose} />);
    const button = screen.getByRole("button", { name: "Create circle" });
    fireEvent.click(button);
    fireEvent.click(button);
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(request).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => resolveCreate({ circleId: "new-circle" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });
});
