import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ReadingListButton, readSources } from "./ReadingList";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("runs a sample offline, keeps a source link and lets the reader rename a topic", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  render(<ReadingListButton />);
  fireEvent.click(screen.getByText("Create a reading list"));
  fireEvent.click(screen.getByText("Try sample"));
  fireEvent.click(screen.getByText("Group abstracts"));
  await screen.findByText("Read first");
  expect(screen.getByText(/6 unique.*3 groups/)).toBeTruthy();
  fireEvent.click(screen.getAllByRole("button", { name: /^Abstract/ })[0]);
  expect(document.querySelector("details[open]")).toBeTruthy();
  const topic = screen.getByLabelText("Topic 1") as HTMLInputElement;
  fireEvent.change(topic, { target: { value: "Solar energy" } });
  expect(topic.value).toBe("Solar energy");
  fireEvent.click(screen.getByText("Clear list"));
  await waitFor(() => expect(screen.queryByText("Read first")).toBeNull());
  expect(fetch).not.toHaveBeenCalled();
});
it("rejects wrong formats and oversized selections before reading bytes", async () => {
  const read = vi.fn();
  for (const file of [
    { name: "secret.pdf", size: 5 },
    { name: "large.txt", size: 32769 },
  ]) {
    const source = new File(["a".repeat(file.size)], file.name);
    Object.defineProperty(source, "arrayBuffer", { value: read });
    await expect(readSources([source])).rejects.toThrow(/Select/);
  }
  expect(read).not.toHaveBeenCalled();
});
it("groups completed embedding batches locally and discloses verification limits", async () => {
  render(
    <ReadingListButton
      batch={{
        inputs: ["a", "b"],
        vectors: [
          [1, 0],
          [1, 0],
        ],
      }}
    />,
  );
  fireEvent.click(screen.getByText("Group as reading list"));
  await screen.findByText(/GPU batch similarity/);
  expect(screen.getByText(/2 unique.*1 groups/)).toBeTruthy();
});
