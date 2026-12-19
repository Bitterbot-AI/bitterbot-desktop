import { useState, useEffect } from "react";
import {
  memberName,
  useCirclesStore,
  type CanvasCard,
  type Circle,
  type AssistantScope,
} from "../../stores/circles-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { GuestDecision } from "./GuestDecision";
import { OfferActions, taskStatus, isCommitted, snoozeKey, localDay } from "./TaskOffer";

type Context = { card: CanvasCard; circle: Circle };
type Revision = {
  hash: string;
  text: string;
  title: string;
  authorPubkey: string;
  updatedAt: number;
};
const field = "w-full rounded border p-2 bg-background text-sm";
const button = "rounded border px-2 py-1 hover:bg-muted text-xs disabled:opacity-50";
const labels = {
  task: "Task",
  brief: "Research brief",
  commission: "Request reviews",
  negotiation: "Negotiation",
  procedure: "Procedure",
};

export function WorkComposer({ circle }: { circle: Circle }) {
  const [type, setType] = useState<keyof typeof labels | "">("");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [person, setPerson] = useState("");
  const [date, setDate] = useState("");
  const [remind, setRemind] = useState(false);
  const [busy, setBusy] = useState(false);
  const put = useCirclesStore((s) => s.putCard);
  const reset = () => {
    setTitle("");
    setText("");
    setDate("");
    setRemind(false);
    setPerson("");
    setType("");
  };
  const selected = circle.members.find((m) => m.memberPubkey === person);
  const owner = selected?.displayName || (selected ? selected.memberPubkey.slice(-8) : "");
  const body = [
    type === "commission"
      ? "Review requested from " +
        (owner || "all members") +
        ". Each person chooses whether to contribute."
      : "",
    text,
  ]
    .filter(Boolean)
    .join("\n\n");
  const submit = async () => {
    if (!type || busy || !title.trim()) return;
    setBusy(true);
    if (
      await put(
        circle.circleId,
        title,
        body,
        undefined,
        type,
        type === "task"
          ? {
              owner: person || null,
              due: date || null,
              done: false,
              remind,
              ...(person ? { offer: true as const } : {}),
            }
          : undefined,
      )
    )
      reset();
    setBusy(false);
  };
  return (
    <div className="space-y-2">
      <button
        type="button"
        className="text-sm text-circle-you font-medium rounded-md border px-3 py-2"
        aria-pressed={type === "task"}
        onClick={() => {
          reset();
          setType("task");
        }}
      >
        + Task
      </button>
      <details open={type && type !== "task" ? true : undefined}>
        <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
          More card types
        </summary>
        <div className="flex gap-1 flex-wrap mt-2">
          {(Object.keys(labels) as (keyof typeof labels)[])
            .filter((k) => k !== "task")
            .map((k) => (
              <button
                type="button"
                key={k}
                className={button}
                aria-pressed={type === k}
                onClick={() => {
                  reset();
                  setType(k);
                }}
              >
                {labels[k]}
              </button>
            ))}
        </div>
      </details>
      {type && (
        <div className="space-y-2 border rounded-lg p-3">
          <input
            className={field}
            placeholder={type === "task" ? "Task title" : "Question or title"}
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          {(type === "task" || type === "commission") && (
            <select
              className={field}
              aria-label={type === "task" ? "Task owner" : "Reviewer"}
              value={person}
              onChange={(e) => setPerson(e.target.value)}
            >
              <option value="">{type === "task" ? "Unassigned" : "All members"}</option>
              {circle.members.map((m) => (
                <option key={m.memberPubkey} value={m.memberPubkey}>
                  {m.displayName || m.memberPubkey.slice(-8)}
                  {m.isSelf ? " (you)" : ""}
                </option>
              ))}
            </select>
          )}
          {type === "task" && (
            <input
              type="date"
              aria-label="Due date"
              className={field}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          )}
          {type === "task" && person && (
            <p className="text-xs">
              This sends an offer. The owner must accept before reminders start. Earlier versions
              may show only the assignment.
            </p>
          )}
          {type === "task" && person && date && (
            <label className="text-xs block">
              <input
                type="checkbox"
                checked={remind}
                onChange={(e) => setRemind(e.target.checked)}
              />{" "}
              Remind the assignee in Circles on the due date
            </label>
          )}
          {type === "procedure" && (
            <p className="text-xs">
              Write the steps you want to share. Members can reuse a copy without changing this
              version.
            </p>
          )}
          <textarea
            className={field}
            maxLength={4000}
            placeholder={type === "task" ? "Details" : "Add context and source links…"}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {type === "commission" && (
            <p className="text-xs">
              Everyone can see the request. Reviewers can run their own private analysis before
              sharing.
            </p>
          )}
          {type === "negotiation" && (
            <p className="text-xs">
              A shared space for options and constraints. Assistant proposals require proactive mode
              and participation.
            </p>
          )}
          {body.length > 4000 && (
            <p role="alert" className="text-xs text-destructive">
              Shorten this card by {body.length - 4000} characters.
            </p>
          )}
          <div className="flex gap-2">
            <button className={button} onClick={reset}>
              Cancel
            </button>
            <button
              className={button}
              disabled={busy || !title.trim() || body.length > 4000}
              onClick={() => void submit()}
            >
              Share {labels[type].toLowerCase()}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function Poll({ circle, card, selfPubkey }: Context & { selfPubkey?: string }) {
  const poll = useCirclesStore((s) =>
    s.sandboxByCircle[circle.circleId]?.sessions.find((p) => p.cardId === card.cardId),
  );
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<boolean>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const store = useCirclesStore.getState();
  if (!poll)
    return (
      <button className={button} onClick={() => void store.loadSandbox(circle.circleId)}>
        Load votes
      </button>
    );
  const closed = poll.status === "closed";
  const count = Object.values(poll.votes).flat().length;
  return (
    <div className="mt-2 space-y-2 text-xs">
      <div>
        {closed ? "Closed" : "Open poll"} · {count} of {circle.members.length} voted
      </div>
      {poll.options.map((o) => {
        const voters = poll.votes[o.optionId] ?? [];
        const mine = !!selfPubkey && voters.includes(selfPubkey);
        return (
          <div key={o.optionId} className="rounded border flex items-center gap-2 p-2">
            <div className="min-w-0 flex-1">
              <strong className="break-words">{o.label}</strong>
              <div className="mt-1 h-1 rounded bg-muted">
                <div
                  className="bg-circle-you h-1 rounded"
                  style={{
                    width: (100 * voters.length) / Math.max(1, circle.members.length) + "%",
                  }}
                />
              </div>
              <span className="text-muted-foreground">
                {circle.members
                  .filter((m) => voters.includes(m.memberPubkey))
                  .map((m) => (m.isSelf ? "You" : memberName(m)))
                  .join(", ")}
              </span>
            </div>
            <span>{voters.length}</span>
            {!closed && circle.status === "active" && (
              <button
                className={button}
                disabled={busy || mine}
                onClick={() =>
                  void run(() =>
                    store.sandboxMove(circle.circleId, card.cardId, "vote", {
                      optionId: o.optionId,
                    }),
                  )
                }
              >
                {mine ? "Your vote" : "Vote"}
              </button>
            )}
          </div>
        );
      })}
      <GuestDecision circle={circle} card={card} closed={closed} />
      {poll.agreedOptionId && (
        <p>
          Everyone agrees on {poll.options.find((o) => o.optionId === poll.agreedOptionId)?.label}
        </p>
      )}
      {!closed && circle.status === "active" && (
        <button
          className={button}
          disabled={busy}
          onClick={() => void run(() => store.closeSandbox(circle.circleId, card.cardId, "done"))}
        >
          {poll.agreedOptionId ? "Lock it in" : "Close poll"}
        </button>
      )}
    </div>
  );
}

export function WorkCardActions({ circle, card }: Context) {
  const [history, setHistory] = useState<Revision[] | null>(null);
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  const store = useCirclesStore.getState();
  const ask = (action: AssistantScope["action"]) =>
    useCirclesStore.setState({
      assistantTarget: { circleId: circle.circleId, cardId: card.cardId, action },
    });
  const fetchHistory = async () => {
    if (history) {
      setHistory(null);
      return;
    }
    try {
      const response = await useGatewayStore
        .getState()
        .request<{ revisions: Revision[] }>("circles.canvas.list", {
          circleId: circle.circleId,
          revisionsFor: card.cardId,
        });
      setHistory(response.revisions ?? []);
    } catch (err) {
      store.setNotice(String(err));
    }
  };
  const reviews = card.slices.filter((s) => s.slot === "review");
  const name = (key: string) => {
    const m = circle.members.find((m) => m.memberPubkey === key);
    return m ? memberName(m) : "Former member";
  };
  const done = card.task?.done ?? /^Status · Done$/m.test(card.text);
  return (
    <div className="mt-2 space-y-2 text-xs">
      {reviews.map((r) => (
        <details key={r.authorPubkey} className="border rounded p-2">
          <summary className="cursor-pointer">
            Review by {name(r.authorPubkey)} · {r.note}
          </summary>
          <p className="whitespace-pre-wrap break-words">{r.value}</p>
        </details>
      ))}
      <div className="flex flex-wrap gap-1">
        {circle.status === "active" && (
          <>
            {card.cardType === "procedure" && (
              <button
                className={button}
                onClick={() =>
                  void store.putCard(
                    circle.circleId,
                    "Copy of " + card.title.slice(0, 192),
                    card.text,
                    undefined,
                    "note",
                  )
                }
              >
                Use a copy
              </button>
            )}
            {card.task?.offer && <OfferActions key={card.revision} circle={circle} card={card} />}
            {card.cardType === "task" && !card.task?.offer && (
              <button
                className={button}
                onClick={() =>
                  void store.putCard(
                    circle.circleId,
                    card.title,
                    card.task
                      ? card.text
                      : card.text.replace(
                          /^Status · (Open|Done)$/m,
                          done ? "Status · Open" : "Status · Done",
                        ),
                    card.cardId,
                    "task",
                    card.task ? { ...card.task, done: !done } : undefined,
                  )
                }
              >
                {done ? "Reopen" : "Mark done"}
              </button>
            )}
            {card.cardType === "commission" && (
              <button className={button} onClick={() => setEditing(!editing)}>
                Write review
              </button>
            )}
            <details className="text-circle-agent px-1 py-1">
              <summary className="cursor-pointer">Assistant</summary>
              <div className="flex gap-1 flex-wrap mt-1">
                <button
                  className={button}
                  onClick={() => ask(card.cardType === "decision" ? "match" : "research")}
                >
                  {card.cardType === "decision" ? "Match privately" : "Review privately"}
                </button>
                {(reviews.length > 0 ||
                  card.cardType === "brief" ||
                  card.cardType === "decision") && (
                  <>
                    <button className={button} onClick={() => ask("compare")}>
                      Compare
                    </button>
                    <button className={button} onClick={() => ask("conflicts")}>
                      Check conflicts
                    </button>
                  </>
                )}
              </div>
            </details>
          </>
        )}
        <button className={button} onClick={() => void fetchHistory()}>
          {history ? "Hide history" : "History"}
        </button>
      </div>
      {editing && (
        <>
          <textarea
            className={field}
            aria-label="Review with sources"
            value={note}
            maxLength={2000}
            onChange={(e) => setNote(e.target.value)}
          />
          <button
            className={button}
            disabled={!note.trim()}
            onClick={async () => {
              if (
                await store.putSlice(circle.circleId, card.cardId, "review", note, "Member review")
              )
                setEditing(false);
            }}
          >
            Share my review
          </button>
        </>
      )}
      {history?.map((r, i) => (
        <details key={r.hash}>
          <summary className="cursor-pointer">
            {i === 0 ? "Current" : "Earlier"} · {name(r.authorPubkey)} ·{" "}
            {new Date(r.updatedAt).toLocaleString()}
          </summary>
          <strong>{r.title}</strong>
          <div className="grid gap-2 grid-cols-2 whitespace-pre-wrap break-words">
            <div>{r.text}</div>
            <div>{card.text}</div>
          </div>
          <p className="text-muted-foreground">
            Revision compared with current · {r.hash.slice(0, 12)}
          </p>
        </details>
      ))}
    </div>
  );
}

export function TaskSummary({ circle, card }: Context) {
  const t = card.task;
  if (!t) return null;
  const person = circle.members.find((m) => m.memberPubkey === t.owner);
  return (
    <p className="text-xs text-muted-foreground">
      {taskStatus(card, circle)} ·{" "}
      {person ? memberName(person) : t.owner ? "Former member" : "Unassigned"}
      {t.due && (
        <>
          {" "}
          · {t.due < localDay() && !t.done ? "Overdue" : "Due"} {t.due}
        </>
      )}
      {t.remind && person && isCommitted(card) && !t.done ? " · Reminder on" : ""}
    </p>
  );
}
export function DueTasks({ circle }: { circle: Circle }) {
  const cards = useCirclesStore((s) => s.cardsByCircle?.[circle.circleId]);
  const key = (card: CanvasCard) => snoozeKey(circle.circleId, card);
  const [today, setToday] = useState(localDay);
  const [, refresh] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setToday(localDay()), 60000);
    return () => clearInterval(timer);
  }, []);
  const self = circle.members.find((m) => m.isSelf)?.memberPubkey;
  const due = cards?.filter(
    (c) =>
      isCommitted(c) &&
      localStorage.getItem(key(c)) !== today &&
      c.task?.owner === self &&
      c.task?.remind &&
      !c.task.done &&
      c.task.due &&
      c.task.due <= today,
  );
  if (!self || !due?.length) return null;
  return (
    <div className="flex gap-2 items-center py-1 px-3 text-xs border-b" role="status">
      <button
        className="truncate text-left underline"
        onClick={() => useCirclesStore.getState().setFocusCard(due[0].cardId)}
      >
        {due.length} due · {due[0].title || "Open task"}
      </button>
      <button
        className="ml-auto shrink-0"
        onClick={() => {
          localStorage.setItem(key(due[0]), today);
          refresh((n) => n + 1);
        }}
      >
        Snooze until tomorrow
      </button>
    </div>
  );
}
