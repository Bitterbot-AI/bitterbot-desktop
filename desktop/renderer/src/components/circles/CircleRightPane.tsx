import { useEffect, useState, type CSSProperties } from "react";
import type { Circle } from "../../stores/circles-store";
import { CircleCanvas } from "./CircleCanvas";
import { CircleMembers } from "./CircleMembers";

// Chat stays mounted while the user chooses a side panel. Width is local.

const MIN_WIDTH = 260;
const MAX_WIDTH = 760;
const DEFAULT_WIDTH = 410;
const WIDTH_KEY = "circles.rightPaneWidth";

function readStoredWidth(): number {
  try {
    const saved = Number(localStorage.getItem(WIDTH_KEY));
    if (Number.isFinite(saved) && saved >= MIN_WIDTH && saved <= MAX_WIDTH) return saved;
  } catch {
    /* localStorage unavailable — fall through to default */
  }
  return DEFAULT_WIDTH;
}

export function CircleRightPane({
  circle,
  selfPubkey,
  membersOnly,
}: {
  membersOnly?: boolean;
  circle: Circle;
  selfPubkey: string | undefined;
}) {
  const [width, setWidth] = useState<number>(readStoredWidth);

  useEffect(() => {
    try {
      localStorage.setItem(WIDTH_KEY, String(width));
    } catch {
      /* ignore persistence failure */
    }
  }, [width]);

  // Drag the left-edge handle to resize; the pane is on the RIGHT, so dragging
  // LEFT (clientX decreasing) widens it.
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startW + (startX - ev.clientX)));
      setWidth(next);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.userSelect = "";
    };
    document.body.style.userSelect = "none"; // no text selection while dragging
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <aside
      style={{ "--circle-pane-width": `${width}px` } as CSSProperties}
      className="relative w-full flex-1 border-t bg-card flex flex-col min-h-0 @min-[720px]:flex-none @min-[720px]:w-[var(--circle-pane-width)] @min-[720px]:max-w-[48%] @min-[720px]:border-t-0 @min-[720px]:border-l"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize pane"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={width}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            setWidth((current) =>
              Math.min(
                MAX_WIDTH,
                Math.max(MIN_WIDTH, current + (event.key === "ArrowLeft" ? 20 : -20)),
              ),
            );
          }
          if (event.key === "Home") {
            event.preventDefault();
            setWidth(DEFAULT_WIDTH);
          }
        }}
        onMouseDown={startResize}
        onDoubleClick={() => setWidth(DEFAULT_WIDTH)}
        title="Drag or use arrow keys to resize · double-click or Home to reset"
        className="hidden @min-[720px]:block absolute left-0 top-0 h-full w-1.5 -translate-x-1/2 cursor-col-resize z-10 hover:bg-circle-you/40"
      />
      {membersOnly ? (
        <div className="overflow-y-auto">
          <CircleMembers circle={circle} />
        </div>
      ) : (
        <CircleCanvas circle={circle} selfPubkey={selfPubkey} />
      )}
    </aside>
  );
}
