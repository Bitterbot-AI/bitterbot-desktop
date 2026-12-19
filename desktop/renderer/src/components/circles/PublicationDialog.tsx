import { useEffect, useState, useRef } from "react";
import { usePublication } from "../../stores/publication";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter } from "../ui/dialog";
export function PublicationDialog({ circleId }: { circleId: string | null }) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [expired, setExpired] = useState(false);
  const pending = usePublication((s) => s.pending);
  useEffect(() => () => usePublication.getState().pending?.finish(false), [circleId]);
  useEffect(() => {
    if (!pending) return;
    const delay = pending.preview.expires - Date.now();
    setExpired(delay <= 0);
    const id = setTimeout(() => setExpired(true), Math.max(0, delay));
    return () => clearTimeout(id);
  }, [pending]);
  if (!pending || pending.preview.circleId !== circleId) return null;
  const { preview: p, finish } = pending;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) finish(false);
      }}
    >
      <DialogContent
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancel.current?.focus();
        }}
        className="max-h-[85dvh] overflow-y-auto [overflow-wrap:anywhere]"
      >
        <DialogTitle>Share with {p.name}?</DialogTitle>
        <DialogDescription>
          {p.target} · Copies can remain with members. Publishing requests no payment.
        </DialogDescription>
        <p className="text-sm">
          Current members ·{" "}
          {p.members
            .map((m) => (m.name || m.key.slice(0, 12)) + (m.you ? " (you)" : ""))
            .join(", ")}
        </p>
        <div className="whitespace-pre-wrap p-3 bg-muted rounded-md text-sm" dir="auto">
          {p.text}
        </div>
        <p className="text-xs text-muted-foreground">
          {p.handoff
            ? "Selected text only. "
            : p.edited
              ? "Edited before sharing. " + p.removedLines + " original lines changed or removed."
              : "Original draft."}{" "}
          Check the text for private details. No project access or private study history is
          attached.
        </p>
        <details className="text-xs">
          <summary className="cursor-pointer">
            Member keys and draft references ({p.references.length})
          </summary>
          {p.members.map((m) => (
            <p key={m.key}>
              {m.name} · {m.key}
            </p>
          ))}
          {p.references.map((r, i) => (
            <p key={i}>{r}</p>
          ))}
        </details>
        {expired && (
          <p role="alert">Review expired. Keep the draft private and open a fresh review.</p>
        )}
        <DialogFooter>
          <button
            ref={cancel}
            type="button"
            className="rounded-md border px-4 py-2 text-sm"
            onClick={() => finish(false)}
          >
            Keep private
          </button>
          <Button
            disabled={expired}
            className="max-w-full h-auto whitespace-normal"
            onClick={() => finish(true)}
          >
            Publish to {p.name}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
