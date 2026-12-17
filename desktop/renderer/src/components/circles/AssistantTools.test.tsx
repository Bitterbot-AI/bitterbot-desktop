import { fireEvent, render, screen, waitFor, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PublicEvidence, WeeklyRoutine, DraftFeedback } from "./AssistantTools";
import { useHistorySearch } from "./useHistorySearch";
const { request, loadDrafts } = vi.hoisted(() => ({ request: vi.fn(), loadDrafts: vi.fn() }));
vi.mock("../../stores/gateway-store", () => ({
  useGatewayStore: { getState: () => ({ request }) },
}));
vi.mock("../../stores/circles-store", () => ({
  useCirclesStore: { getState: () => ({ loadDrafts }) },
}));
beforeEach(() => {
  request.mockReset();
  loadDrafts.mockReset();
});
it("waits for a direct action and sends only the typed public query before loading an excerpt", async () => {
  const onChange = vi.fn();
  render(<PublicEvidence circleId="c" sources={[]} onChange={onChange} />);
  fireEvent.click(screen.getByText(/Add public evidence/));
  fireEvent.change(screen.getByLabelText("Public query or HTTPS link"), {
    target: { value: "rail fares" },
  });
  expect(request).not.toHaveBeenCalled();
  request.mockResolvedValueOnce({ results: [{ title: "Fares", url: "https://example.org" }] });
  fireEvent.click(screen.getByText("Search web"));
  request.mockResolvedValueOnce({
    url: "https://example.org",
    sourceId: "s",
    excerpt: "Some evidence",
  });
  fireEvent.click(await screen.findByText(/Load · Fares/));
  await waitFor(() => expect(onChange).toHaveBeenCalled());
  expect(request.mock.calls[0]).toEqual([
    "circles.assistant.search",
    { circleId: "c", query: "rail fares" },
  ]);
  expect(request.mock.calls[1]).toEqual([
    "circles.assistant.source",
    { circleId: "c", url: "https://example.org" },
  ]);
});
it("does not schedule on open and can stop an existing weekly routine", async () => {
  const props = {
    circleId: "c",
    routine: { action: "tasks" as const, nextAt: Date.now() + 100000, guidance: "Focus" },
  };
  const view = render(<WeeklyRoutine {...props} routine={null} />);
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Start weekly drafts"));
  await waitFor(() => expect(loadDrafts).toHaveBeenCalledWith("c"));
  expect(request).toHaveBeenCalledWith("circles.assistant.routine", {
    circleId: "c",
    routine: expect.objectContaining({ action: "catchup" }),
  });
  view.rerender(<WeeklyRoutine {...props} />);
  fireEvent.click(screen.getByText("Stop weekly drafts"));
  await waitFor(() =>
    expect(request).toHaveBeenLastCalledWith("circles.assistant.routine", {
      circleId: "c",
      routine: null,
    }),
  );
});
it("rates a draft without sharing it", async () => {
  render(<DraftFeedback circleId="c" draftId="draft" />);
  fireEvent.click(screen.getByText("Off topic"));
  expect(await screen.findByText("Feedback saved locally")).toBeTruthy();
  expect(request.mock.calls).toEqual([
    ["circles.assistant.feedback", { circleId: "c", draftId: "draft", vote: "irrelevant" }],
  ]);
});
it("does not present a legacy gateway's recent window as search results", async () => {
  request.mockResolvedValue({ messages: [{ content: "unrelated" }] });
  const { result } = renderHook(() => useHistorySearch("c", "some topic"));
  await waitFor(() => expect(result.current.status).toContain("Update your gateway"));
  expect(result.current.rows).toEqual([]);
});
