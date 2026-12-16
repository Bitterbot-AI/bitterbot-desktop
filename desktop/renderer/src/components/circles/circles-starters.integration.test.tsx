import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { resetUnsupportedMethodsForTests, useCirclesStore } from "../../stores/circles-store";
import type { CanvasCard, Circle } from "../../stores/circles-types";
import { CirclesView } from "./CirclesView";

const request = vi.fn();
const gateway = { request, status: "connected", subscribe: () => () => {} };
vi.mock("../../stores/gateway-store", () => ({
  useGatewayStore: Object.assign((selector: (s: typeof gateway) => unknown) => selector(gateway), {
    getState: () => gateway,
  }),
}));

beforeEach(() => {
  request.mockReset();
  resetUnsupportedMethodsForTests();
  useCirclesStore.setState({
    status: null,
    circles: [],
    activeCircleId: null,
    loading: true,
    notice: null,
    cardsByCircle: {},
    messagesByCircle: {},
    draftsByCircle: {},
    outboundByCircle: {},
  });
});

it("opens a saved starter in the actual circle canvas through the gateway contract", async () => {
  const circles: Circle[] = [];
  const cards: CanvasCard[] = [];
  request.mockImplementation(async (method: string, params: Record<string, unknown> = {}) => {
    switch (method) {
      case "circles.status":
        return { enabled: true, pubkey: "self" };
      case "circles.list":
        return { circles };
      case "circles.create":
        circles.push({
          circleId: "created",
          name: String(params.name),
          kind: "connection",
          status: "active",
          members: [],
        });
        return { circleId: "created" };
      case "circles.canvas.put":
        const saved = {
          cardId: String(params.cardId),
          cardType: String(params.cardType),
          title: String(params.title),
          text: String(params.text),
          authorPubkey: "self",
          slices: [],
          updatedAt: Date.now(),
        };
        const index = cards.findIndex((card) => card.cardId === saved.cardId);
        if (index < 0) cards.push(saved);
        else cards[index] = saved;
        return { cardId: params.cardId };
      case "circles.canvas.list":
        return { cards };
      case "circles.messages":
        return { messages: [], annotations: { reactions: {}, pins: [] } };
      default:
        return {};
    }
  });
  render(<CirclesView />);
  await userEvent.click(await screen.findByRole("button", { name: /Project sprint/ }));
  await userEvent.click(screen.getByRole("button", { name: "Create circle" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await screen.findByText("Sprint brief")).toBeTruthy();
  expect(await screen.findByText("Evidence of completion")).toBeTruthy();
  expect(useCirclesStore.getState().activeCircleId).toBe("created");
  expect(circles).toHaveLength(1);
  expect(cards).toHaveLength(1);
  const cardId = cards[0].cardId;
  await userEvent.click(screen.getByRole("button", { name: "Card actions" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Edit note" }));
  const content = screen.getByLabelText("Note content");
  await userEvent.clear(content);
  await userEvent.type(content, "## Outcome\nA finished research brief.");
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(await screen.findByText("A finished research brief.")).toBeTruthy();
  expect(cards).toHaveLength(1);
  expect(cards[0].cardId).toBe(cardId);
  expect(request.mock.calls.filter(([method]) => method === "circles.invite")).toHaveLength(0);
});
