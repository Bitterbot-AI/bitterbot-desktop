import { useState } from "react";
import {
  memberName,
  useCirclesStore,
  type CanvasCard,
  type Circle,
} from "../../stores/circles-store";

type Response = NonNullable<CanvasCard["response"]>["status"];
const labels = {
  accepted: "Accepted",
  reopened: "Reopened",
  done: "Done",
  declined: "Declined",
  change: "Change requested",
};
export function needsOwner(circle: Circle, card: CanvasCard) {
  const owner = card.task?.owner;
  return !!owner && !card.task?.done && !circle.members.some((m) => m.memberPubkey === owner);
}
export function taskStatus(card: CanvasCard, circle: Circle) {
  if (needsOwner(circle, card)) return "Needs a new owner";
  if (card.response) return labels[card.response.status];
  if (card.task?.done) return "Done";
  return card.task?.offer
    ? "Awaiting acceptance"
    : card.task?.owner
      ? "Assigned · acceptance unknown"
      : "Open";
}
export function isCommitted(card: CanvasCard) {
  return (
    !card.task?.offer ||
    card.response?.status === "accepted" ||
    card.response?.status === "reopened"
  );
}
export function snoozeKey(id: string, card: CanvasCard) {
  return [
    "circles.snooze",
    id,
    card.cardId,
    card.revision ?? card.updatedAt,
    card.response?.updatedAt,
  ].join(".");
}
export function localDay(d = new Date()) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
const button = "rounded-lg border px-3 py-2 font-medium hover:bg-muted disabled:opacity-50";
export function OfferActions({ circle, card }: { circle: Circle; card: CanvasCard }) {
  const [note, setNote] = useState("");
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [owner, setOwner] = useState(needsOwner(circle, card) ? "" : (card.task?.owner ?? ""));
  const [due, setDue] = useState(card.task?.due ?? "");
  const store = useCirclesStore.getState();
  const me = circle.members.find((m) => m.isSelf)?.memberPubkey;
  const task = card.task;
  if (!task || !card.revision) return null;
  const mine = !!me && me === task.owner;
  const answer = async (status: Response) => {
    if (busy) return;
    setBusy(true);
    if (
      await store.putSlice(
        circle.circleId,
        card.cardId,
        "task-response",
        status + ":" + card.revision,
        note.trim(),
      )
    )
      setNote("");
    setBusy(false);
  };
  const update = async () => {
    if (!owner || busy) return;
    setBusy(true);
    if (
      await store.putCard(
        circle.circleId,
        card.title,
        card.text,
        card.cardId,
        "task",
        { ...task, owner, offer: true, due: due || null, done: false },
        { expectedRevision: card.revision },
      )
    )
      setEdit(false);
    setBusy(false);
  };
  return (
    <div className="space-y-2 w-full">
      {card.response?.note && <p className="break-words">Owner’s note · {card.response.note}</p>}
      {mine && !edit && (
        <div className="space-y-2">
          {!task.done && (
            <input
              aria-label="Shared task response"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              placeholder={
                isCommitted(card)
                  ? "Completion note or link (optional)"
                  : "Optional note for the circle"
              }
              className="w-full p-2 rounded-md border bg-background"
            />
          )}
          <div className="flex gap-1 flex-wrap">
            {task.done ? (
              <button className={button} disabled={busy} onClick={() => void answer("reopened")}>
                Reopen
              </button>
            ) : (
              <>
                <button
                  className="rounded-lg bg-circle-you text-circle-you-fg px-3 py-2"
                  disabled={busy}
                  onClick={() => void answer(isCommitted(card) ? "done" : "accepted")}
                >
                  {isCommitted(card) ? "Mark done" : "Accept task"}
                </button>
                {card.response?.status !== "change" && (
                  <button
                    className={button}
                    disabled={!note.trim() || busy}
                    onClick={() => void answer("change")}
                  >
                    Request change
                  </button>
                )}
                {card.response?.status !== "declined" && (
                  <button
                    className={button}
                    disabled={busy}
                    onClick={() => void answer("declined")}
                  >
                    Decline
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {(me === card.authorPubkey || mine) &&
        !task.done &&
        (edit ? (
          <div className="space-y-2">
            <p>Changing the person or date requires a new acceptance.</p>
            <select
              aria-label="New proposed owner"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              className="w-full rounded border bg-background p-2"
            >
              <option value="" disabled>
                Choose a member
              </option>
              {circle.members.map((m) => (
                <option key={m.memberPubkey} value={m.memberPubkey}>
                  {memberName(m)}
                  {m.isSelf ? " (you)" : ""}
                </option>
              ))}
            </select>
            <input
              aria-label="New due date"
              type="date"
              className="rounded border bg-background p-2"
              value={due}
              onChange={(e) => setDue(e.target.value)}
            />
            <button
              className={button}
              disabled={busy || !circle.members.some((m) => m.memberPubkey === owner)}
              onClick={() => void update()}
            >
              Send new offer
            </button>
            <button className={button} onClick={() => setEdit(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <button className="underline p-1" onClick={() => setEdit(true)}>
            Change offer
          </button>
        ))}
    </div>
  );
}
