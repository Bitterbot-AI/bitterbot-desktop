import { useRef, useState } from "react";
import { useCirclesStore, type CanvasCard } from "../../stores/circles-store";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";

export function EditCircleNoteDialog({
  circleId,
  card,
  onClose,
}: {
  circleId: string;
  card: CanvasCard;
  onClose: () => void;
}) {
  const label = card.cardType === "note" ? "Note" : "Card";
  const putCard = useCirclesStore((s) => s.putCard);
  const members = useCirclesStore((s) => s.circles?.find((c) => c.circleId === circleId)?.members);
  const [task, setTask] = useState(card.task);
  const [title, setTitle] = useState(card.title);
  const [text, setText] = useState(card.text);
  const [revision] = useState(card.revision ?? card.updatedAt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const changed = (card.revision ?? card.updatedAt) !== revision;

  const save = async () => {
    if (inFlight.current || changed || (!title.trim() && !text.trim())) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const fields = [circleId, title, text, card.cardId, card.cardType] as const;
      const saved = task
        ? await putCard(
            ...fields,
            task.owner ? { ...task, offer: true } : task,
            card.revision ? { expectedRevision: card.revision } : undefined,
          )
        : await putCard(...fields);
      if (saved) onClose();
      else setError("Could not save. Your draft is kept here; try again when connected.");
    } catch {
      setError("Could not save. Your draft is kept here; try again when connected.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !inFlight.current) onClose();
      }}
    >
      <DialogContent className="max-w-xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit shared {label.toLowerCase()}</DialogTitle>
          <DialogDescription>
            Saved changes are shared with everyone in this circle.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label className="block space-y-1.5 text-sm font-medium">
            <span>{label} title</span>
            <input
              autoFocus
              maxLength={200}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              disabled={busy}
              className="w-full rounded-md border bg-background px-3 py-2 font-normal"
            />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            <span>{label} content</span>
            <textarea
              value={text}
              maxLength={4000}
              onChange={(event) => setText(event.target.value)}
              disabled={busy}
              rows={12}
              className="w-full resize-y rounded-md border bg-background px-3 py-2 font-normal"
            />
          </label>
          {task && (
            <fieldset className="flex gap-2 flex-wrap text-sm" disabled={busy}>
              {task.owner && (
                <p className="text-xs">
                  Saving changes sends a new offer. The proposed owner must accept the revised task.
                </p>
              )}
              <select
                className="bg-background border p-1"
                aria-label="Task owner"
                value={task.owner ?? ""}
                onChange={(e) => setTask({ ...task, owner: e.target.value || null })}
              >
                <option value="">Unassigned</option>
                {members?.map((m) => (
                  <option key={m.memberPubkey} value={m.memberPubkey}>
                    {m.displayName || m.memberPubkey.slice(-8)}
                  </option>
                ))}
              </select>
              <input
                aria-label="Due date"
                type="date"
                className="bg-background border p-1"
                value={task.due ?? ""}
                onChange={(e) => setTask({ ...task, due: e.target.value || null })}
              />
              <label>
                <input
                  type="checkbox"
                  checked={task.remind}
                  disabled={!task.due || !task.owner}
                  onChange={(e) => setTask({ ...task, remind: e.target.checked })}
                />{" "}
                Remind assignee on due date
              </label>
            </fieldset>
          )}
          {(changed || error) && (
            <p role="alert" className="text-sm text-destructive">
              {changed
                ? "This " +
                  label.toLowerCase() +
                  " changed while you were editing. Copy any draft you want to keep, then close and reopen the latest " +
                  label.toLowerCase() +
                  "."
                : error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || changed || (!title.trim() && !text.trim())}>
              {busy ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
