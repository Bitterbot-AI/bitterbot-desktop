import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AddCronForm } from "./CronView";

it("keeps a refused job and sends the same values on retry", async () => {
  const onAdd = vi
    .fn()
    .mockRejectedValueOnce(new Error("Invalid schedule"))
    .mockResolvedValue(undefined);
  render(<AddCronForm onAdd={onAdd} />);
  const message = screen.getByLabelText("Message") as HTMLTextAreaElement;
  fireEvent.change(message, { target: { value: "Send summary" } });
  fireEvent.change(screen.getByLabelText("Job label"), { target: { value: "Weekly" } });
  fireEvent.click(screen.getByText("Add Job"));
  expect((await screen.findByRole("alert")).textContent).toContain("Invalid schedule");
  expect(message.value).toBe("Send summary");
  await act(async () => fireEvent.click(screen.getByText("Add Job")));
  expect(onAdd.mock.calls[0]).toEqual(onAdd.mock.calls[1]);
  expect(message.value).toBe("");
});

it("submits once and leaves a newer edit intact on delayed success", async () => {
  let done!: () => void;
  const onAdd = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        done = resolve;
      }),
  );
  render(<AddCronForm onAdd={onAdd} />);
  const message = screen.getByLabelText("Message") as HTMLTextAreaElement;
  fireEvent.change(message, { target: { value: "first" } });
  fireEvent.submit(message.form!);
  fireEvent.submit(message.form!);
  fireEvent.change(message, { target: { value: "next" } });
  await act(async () => done());
  expect(onAdd).toHaveBeenCalledTimes(1);
  expect(message.value).toBe("next");
});
