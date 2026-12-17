import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { useCirclesStore, type CanvasCard } from "../../stores/circles-store";
import { CircleMarkdown } from "./CircleMarkdown";
import { EditCircleNoteDialog } from "./EditCircleNoteDialog";

const putCard = vi.fn();
const onClose = vi.fn();
const card: CanvasCard = {
  cardId: "note",
  cardType: "note",
  title: "Brief",
  text: "Original",
  authorPubkey: "self",
  slices: [],
  updatedAt: 100,
};
beforeEach(() => {
  vi.resetAllMocks();
  useCirclesStore.setState({ putCard });
});

it("keeps the draft after a failed save and retries the existing note", async () => {
  putCard.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  render(<EditCircleNoteDialog circleId="circle" card={card} onClose={onClose} />);
  fireEvent.change(screen.getByLabelText("Note content"), { target: { value: "Revised outcome" } });
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Your draft is kept");
  expect((screen.getByLabelText("Note content") as HTMLTextAreaElement).value).toBe(
    "Revised outcome",
  );
  expect(onClose).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(putCard.mock.calls).toEqual(
    Array.from({ length: 2 }, () => ["circle", "Brief", "Revised outcome", "note", "note"]),
  );
});

it("preserves the local draft and blocks saving over an observed peer revision", async () => {
  const { rerender } = render(
    <EditCircleNoteDialog circleId="circle" card={card} onClose={onClose} />,
  );
  fireEvent.change(screen.getByLabelText("Note content"), { target: { value: "My draft" } });
  rerender(
    <EditCircleNoteDialog
      circleId="circle"
      card={{ ...card, text: "Peer edit", updatedAt: 101 }}
      onClose={onClose}
    />,
  );
  expect(screen.getByRole("alert").textContent).toContain("changed while you were editing");
  expect((screen.getByLabelText("Note content") as HTMLTextAreaElement).value).toBe("My draft");
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(putCard).not.toHaveBeenCalled();
});

it("renders peer Markdown without active HTML, remote images or script links", () => {
  const { container } = render(
    <CircleMarkdown
      text={
        "## Outcome\n\n**Useful**\n\n![tracking](https://example.com/pixel.png)\n\n<script>alert(1)</script>\n\n[unsafe](javascript:alert%281%29)"
      }
    />,
  );
  expect(screen.getByText("Outcome")).toBeTruthy();
  expect(container.querySelector("strong")?.textContent).toBe("Useful");
  expect(container.querySelector("img, script")).toBeNull();
  expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
});
