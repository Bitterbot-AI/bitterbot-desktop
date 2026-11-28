import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useFileDrop } from "./useFileDrop";

function Target({ onFiles }: { onFiles: (files: File[]) => void }) {
  const { dragging, dropProps } = useFileDrop(onFiles);
  return (
    <div data-testid="target" {...dropProps}>
      <span data-testid="child">{dragging ? "dragging" : "idle"}</span>
    </div>
  );
}

const png = new File(["x"], "shot.png", { type: "image/png" });
const withFiles = { dataTransfer: { types: ["Files"], files: [png] } };

describe("file drop target", () => {
  it("shows while files are held over it, across its children, and hands them over on drop", () => {
    const onFiles = vi.fn();
    render(<Target onFiles={onFiles} />);
    const target = screen.getByTestId("target");
    const child = screen.getByTestId("child");
    fireEvent.dragEnter(target, withFiles);
    fireEvent.dragEnter(child, withFiles);
    fireEvent.dragLeave(child, withFiles);
    expect(child.textContent).toBe("dragging");
    fireEvent.drop(target, withFiles);
    expect(child.textContent).toBe("idle");
    expect(onFiles).toHaveBeenCalledWith([png]);
  });

  it("ignores dragged text", () => {
    const onFiles = vi.fn();
    render(<Target onFiles={onFiles} />);
    const target = screen.getByTestId("target");
    const text = { dataTransfer: { types: ["text/plain"], files: [] } };
    fireEvent.dragEnter(target, text);
    expect(screen.getByTestId("child").textContent).toBe("idle");
    fireEvent.drop(target, text);
    expect(onFiles).not.toHaveBeenCalled();
  });
});
