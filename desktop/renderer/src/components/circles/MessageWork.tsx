import { useState } from "react";
import { memberName, useCirclesStore, type Circle } from "../../stores/circles-store";

export type Promotion = {
  kind: "note" | "decision" | "task";
  title: string;
  text: string;
  sourceEnvelopeId: string;
};
const field = "w-full p-2 rounded-lg border bg-background text-sm";
export function MessageWork({
  circle,
  source,
  close,
}: {
  circle: Circle;
  source: Promotion;
  close: () => void;
}) {
  const { kind, sourceEnvelopeId } = source;
  const [title, setTitle] = useState(source.title.slice(0, 200));
  const [body, setBody] = useState(kind === "decision" ? "Yes\nNo" : source.text);
  const [person, setPerson] = useState("");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [id] = useState(() => crypto.randomUUID());
  const options = body
    .split("\n")
    .map((o) => o.trim())
    .filter(Boolean);
  const invalid =
    kind === "decision" &&
    (options.length < 2 ||
      new Set(options).size !== options.length ||
      options.some((o) => o.length > 200));
  const save = async () => {
    if (busy || invalid || !title.trim() || body.length > 4000) return;
    setBusy(true);
    const store = useCirclesStore.getState();
    const ok = await store.putCard(
      circle.circleId,
      title,
      kind === "decision" ? options.join("\n") : body,
      id,
      kind,
      kind === "task"
        ? {
            owner: person || null,
            due: due || null,
            remind: !!person && !!due,
            done: false,
            ...(person ? { offer: true as const } : {}),
          }
        : undefined,
      { sourceEnvelopeId },
    );
    setBusy(false);
    if (ok) {
      if (kind === "decision") void store.loadSandbox(circle.circleId);
      close();
    }
  };
  return (
    <section
      aria-label="Create shared work"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy && !e.nativeEvent.isComposing && e.keyCode !== 229) {
          e.stopPropagation();
          close();
        }
      }}
      className="absolute inset-0 z-20 flex flex-col bg-background text-sm"
    >
      <div className="p-3 border-b">
        <strong>
          {kind === "decision"
            ? "Start a decision"
            : kind === "task"
              ? "Create a task"
              : "Share a note"}{" "}
          in {circle.name}
        </strong>
        <p className="text-xs text-muted-foreground">
          Visible to the circle · Linked to the original message
        </p>
      </div>
      <div className="flex-1 min-h-0 overflow-auto p-4 space-y-3">
        <label className="block">
          {kind === "decision" ? "Question" : kind === "task" ? "Task title" : "Note title"}
          <input
            autoFocus
            maxLength={200}
            className={field}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        {kind === "task" && (
          <>
            <label className="block">
              Offer to
              <select className={field} value={person} onChange={(e) => setPerson(e.target.value)}>
                <option value="">Unassigned</option>
                {circle.members.map((m) => (
                  <option key={m.memberPubkey} value={m.memberPubkey}>
                    {memberName(m)}
                    {m.isSelf ? " (you)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Due date
              <input
                className={field}
                type="date"
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </label>
            {person && (
              <p className="text-xs">
                The owner must accept. A due date enables a local reminder after acceptance.
                {circle.members.find(
                  (m) => m.memberPubkey === person && !m.isSelf && m.workVersion !== 1,
                ) && " This member may need to update Bitterbot to respond."}
              </p>
            )}
          </>
        )}
        <label className="block">
          {kind === "decision"
            ? "Options, one per line"
            : kind === "task"
              ? "Details"
              : "Shared note"}
          <textarea
            className={field}
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
        {invalid && (
          <p role="alert">Add two or more distinct choices, up to 200 characters each.</p>
        )}
        {body.length > 4000 && <p role="alert">Shorten by {body.length - 4000} characters.</p>}
      </div>
      <div className="p-3 border-t flex justify-end gap-3">
        <button onClick={close} disabled={busy}>
          Cancel
        </button>
        <button
          onClick={() => void save()}
          disabled={busy || invalid || !title.trim() || body.length > 4000}
          className="rounded-lg bg-circle-you text-circle-you-fg min-h-11 px-4 disabled:opacity-50"
        >
          {kind === "decision"
            ? "Start vote"
            : kind === "task"
              ? person
                ? "Offer task"
                : "Create task"
              : "Save to canvas"}
        </button>
      </div>
    </section>
  );
}
