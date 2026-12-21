import "./circles-view.setup";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import type { CanvasCard, Circle } from "../../stores/circles-types";
import { CIRCLE, requestMock, stubRpcs, openTray } from "./circles-view.fixtures";
import { CirclesView } from "./CirclesView";
import { IndependentAnswers, independentViews } from "./IndependentAnswers";

it("keeps independent answers hidden during entry, preserves differing views, and distinguishes silence", async () => {
  const circle = { ...CIRCLE, status: "active" } as Circle;
  const card: CanvasCard = {
    cardId: "one",
    title: "Where?",
    cardType: "perspectives",
    text: "",
    revision: "r",
    updatedAt: 1,
    authorPubkey: "ed25519:maya",
    slices: [
      {
        slot: "perspective",
        value: "r\nanswer\nOutdoors",
        note: "Good forecast",
        updatedAt: 1,
        authorPubkey: "ed25519:maya",
      },
    ],
  };
  const view = render(<IndependentAnswers circle={circle} card={card} />);
  expect(screen.queryByText("Outdoors")).toBeNull();
  expect(screen.getByText(/1 pending/)).toBeTruthy();
  const self = {
    slot: "perspective",
    value: "r\nanswer\nInside",
    note: "Allergies",
    updatedAt: 2,
    authorPubkey: "ed25519:self",
  };
  view.rerender(
    <IndependentAnswers circle={circle} card={{ ...card, slices: [...card.slices, self] }} />,
  );
  expect(screen.getByText("Inside")).toBeTruthy();
  expect(screen.getByText("Outdoors")).toBeTruthy();
  expect(screen.getByText(/Good forecast/)).toBeTruthy();
  expect(
    independentViews({ ...card, slices: [{ ...self, value: "r\npass", note: "" }] }, circle).map(
      (s) => s.state,
    ),
  ).toEqual(["pass", "waiting"]);
  expect(independentViews({ ...card, revision: "changed" }, circle).map((s) => s.state)).toEqual([
    "waiting",
    "unavailable",
  ]);
});
it("only requests a named helper with an explicit action and selected budget", async () => {
  stubRpcs();
  const base = requestMock.getMockImplementation()!;
  requestMock.mockImplementation((method: string, params: unknown) =>
    method === "circles.drafts.list"
      ? Promise.resolve({
          drafts: [],
          model: "local",
          enabled: true,
          namedHelpers: true,
          scopedReview: true,
          mode: "request",
        })
      : method === "circles.assistant.request"
        ? Promise.resolve({ queued: true })
        : base(method, params),
  );
  render(<CirclesView />);
  await openTray();
  await userEvent.selectOptions(await screen.findByLabelText("Private helper"), "Editor");
  await userEvent.selectOptions(screen.getByLabelText("Maximum output tokens"), "200");
  await userEvent.type(screen.getByLabelText("Private instructions"), "Shorten this");
  expect(requestMock).not.toHaveBeenCalledWith("circles.assistant.request", expect.anything());
  await userEvent.click(screen.getByRole("button", { name: "Approve & ask Editor" }));
  await waitFor(() =>
    expect(requestMock).toHaveBeenCalledWith(
      "circles.assistant.request",
      expect.objectContaining({
        scope: expect.objectContaining({ helper: "Editor", approved: true, maxTokens: 200 }),
      }),
    ),
  );
  expect(requestMock).not.toHaveBeenCalledWith("circles.send", expect.anything());
});
it("makes question mode explicit, with no model invocation", async () => {
  stubRpcs();
  render(<CirclesView />);
  await userEvent.click(await screen.findByRole("button", { name: "Ask the circle a question" }));
  await userEvent.type(screen.getByLabelText("Message the circle"), "Where next?{Enter}");
  await waitFor(() =>
    expect(requestMock).toHaveBeenCalledWith("circles.ask", {
      circleId: "c1",
      category: "question",
      question: "Where next?",
    }),
  );
  expect(requestMock).not.toHaveBeenCalledWith("circles.assistant.request", expect.anything());
});
