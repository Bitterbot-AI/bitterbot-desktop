import { ArrowRight, CheckCircle2, Inbox } from "lucide-react";
import { useEffect, useState } from "react";
import { unwrapForDisplay } from "../../lib/external-content-display";
import {
  useCirclesStore,
  type Circle,
  type CanvasCard,
  memberName,
} from "../../stores/circles-store";
import { CircleHistoryStatus } from "./CircleHistoryStatus";
import { CircleRecap } from "./CircleRecap";
import { isCommitted, needsOwner, taskStatus, snoozeKey, localDay } from "./TaskOffer";

type Item = { circle: Circle; card: CanvasCard; rank: number; label: string; changed: number };
function latest(card: CanvasCard) {
  return card.slices.reduce(
    (time, s) => (s.slot === "task-response" ? time : Math.max(time, s.updatedAt)),
    Math.max(card.updatedAt, card.response?.updatedAt ?? 0),
  );
}
export function personalItems(circles: Circle[], cards: Record<string, CanvasCard[]>): Item[] {
  const items: Item[] = [];
  for (const circle of circles) {
    const me = circle.members.find((m) => m.isSelf)?.memberPubkey;
    if (!me || circle.status === "archived") continue;
    for (const card of cards[circle.circleId] ?? []) {
      const t = card.task;
      if (!t || t.done) continue;
      const feedback =
        needsOwner(circle, card) ||
        card.response?.status === "change" ||
        card.response?.status === "declined";
      if (feedback && card.authorPubkey !== me) continue;
      if (!feedback && t.owner !== me) continue;
      const rank = feedback || !isCommitted(card) ? 0 : 1;
      items.push({ circle, card, rank, label: taskStatus(card, circle), changed: latest(card) });
    }
  }
  return items.sort(
    (a, b) =>
      a.rank - b.rank ||
      (a.card.task?.due ?? "9999").localeCompare(b.card.task?.due ?? "9999") ||
      b.changed - a.changed,
  );
}
export function PersonalWork({
  circle,
  mode,
  open,
  back,
}: {
  circle: Circle;
  mode: "you" | "changes";
  open: (id: string, cardId?: string) => void;
  back: () => void;
}) {
  const circles = useCirclesStore((s) => s.circles);
  const cards = useCirclesStore((s) => s.cardsByCircle);
  const history = useCirclesStore((s) => s.canvasHistoryByCircle);
  const load = useCirclesStore((s) => s.loadCards);
  const id = circle.circleId;
  const frontier = useCirclesStore((s) => s.readFrontierByCircle[id]);
  const recent = useCirclesStore((s) => s.messagesByCircle[id]);
  const exhausted = useCirclesStore((s) => s.historyExhaustedByCircle[id]);
  const [people, setPeople] = useState(false);
  const [filtered, setFiltered] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(0);
  const [retry, setRetry] = useState(0);
  const [, refresh] = useState(0);
  const ids = JSON.stringify(circles.filter((c) => c.status !== "archived").map((c) => c.circleId));
  const changes = mode === "changes";
  useEffect(() => {
    if (changes) return;
    let stopped = false;
    const queue = JSON.parse(ids) as string[];
    let errors = 0;
    async function worker() {
      while (!stopped && queue.length) {
        const next = queue.shift();
        if (next && !(await load(next))) errors++;
      }
    }
    setLoading(true);
    void Promise.all([worker(), worker(), worker()]).then(() => {
      if (!stopped) {
        setLoading(false);
        setFailed(errors);
      }
    });
    return () => {
      stopped = true;
    };
  }, [changes, ids, load, retry]);
  const [today, setToday] = useState(localDay);
  useEffect(() => {
    const timer = setInterval(() => setToday(localDay()), 60000);
    return () => clearInterval(timer);
  }, []);
  const snoozed = (item: Item) =>
    localStorage.getItem(snoozeKey(item.circle.circleId, item.card)) === today;
  const all = personalItems(circles, cards);
  const items: Item[] = changes
    ? (cards[id] ?? [])
        .filter((c) => latest(c) > (frontier ?? 0))
        .map((card) => ({
          card,
          circle,
          rank: 2,
          label: card.task
            ? taskStatus(card, circle)
            : card.cardType === "decision"
              ? "Poll"
              : card.cardType,
          changed: latest(card),
        }))
        .sort((a, b) => b.changed - a.changed)
    : all.filter((i) => filtered || !snoozed(i));
  const incomplete = circles.some(
    (c) => c.status !== "archived" && history[c.circleId]?.state !== "checked",
  );
  const unseen = recent?.filter(
    (m) => !m.deleted && m.createdAt > (frontier ?? 0) && m.kind !== "system",
  );
  return (
    <section
      className="flex-1 min-h-0 overflow-y-auto bg-muted/20"
      aria-label={changes ? "Catch up" : "Your work"}
    >
      <div className="mx-auto max-w-3xl p-4 sm:p-6 space-y-4">
        <header className="flex gap-3 items-center justify-between">
          <h2 className="text-lg font-semibold">{changes ? "Since your last visit" : "For you"}</h2>
          <button onClick={back} className="text-xs rounded-lg border px-3 py-2">
            Back to chat
          </button>
        </header>
        {changes ? (
          <div className="rounded-xl border bg-card space-y-2 p-4">
            <strong>{circle.name}</strong>
            <p className="text-sm">
              {frontier ? new Date(frontier).toLocaleString() : "Showing available history"} ·{" "}
              {unseen?.length ?? 0} loaded messages · {items.length} updated cards
            </p>
            <p className="text-xs text-muted-foreground">
              From records on this node. No assistant request. Earlier chat depends on what each
              author has shared.
            </p>
            <CircleRecap key={id} circle={circle} />
            {!exhausted && (
              <button
                className="text-xs underline"
                onClick={() => void useCirclesStore.getState().loadOlderMessages(id)}
              >
                Load earlier messages
              </button>
            )}
            <CircleHistoryStatus circleId={id} active={circle.status === "active"} />
            {!!unseen?.length && (
              <>
                <h3 className="text-sm font-semibold">
                  {unseen.length > 5 ? "Latest five messages" : "Recent messages"}
                </h3>
                {unseen.slice(-5).map((message) => {
                  const author = circle.members.find(
                    (m) => m.memberPubkey === message.authorPubkey,
                  );
                  const body = unwrapForDisplay(message.content).text;
                  const key = message.envelopeId;
                  return (
                    <button
                      key={message.messageId}
                      type="button"
                      className="block w-full text-left border-t py-2 text-sm hover:bg-muted rounded-sm"
                      onClick={() => {
                        back();
                        if (key)
                          useCirclesStore.setState({
                            sourceTarget: { circleId: id, envelopeId: key },
                          });
                      }}
                    >
                      <span className="block text-xs text-muted-foreground">
                        {author?.isSelf ? "You" : author ? memberName(author) : "Member"}
                        {message.agentAuthored ? " · Agent" : ""} ·{" "}
                        {new Date(message.createdAt).toLocaleString()}
                      </span>
                      <span className="line-clamp-2 [overflow-wrap:anywhere]">
                        {body.slice(0, 200)}
                      </span>
                    </button>
                  );
                })}
                <button className="block text-xs underline" onClick={back}>
                  Read conversation
                </button>
              </>
            )}
          </div>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Requests and commitments across your circles. Opening this list leaves other chats
              unread.
            </p>
            <div className="flex items-center gap-4 text-xs flex-wrap">
              <label>
                <input
                  type="checkbox"
                  checked={people}
                  onChange={(e) => setPeople(e.target.checked)}
                />{" "}
                Hide agent approvals
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={filtered}
                  onChange={(e) => setFiltered(e.target.checked)}
                />{" "}
                Include snoozed
              </label>
              <button className="underline" onClick={() => setRetry((n) => n + 1)}>
                Refresh
              </button>
            </div>
            {loading ? (
              <p role="status" className="text-xs">
                Checking circles…
              </p>
            ) : (
              (failed > 0 || incomplete) && (
                <p role="status" className="text-xs">
                  Some shared work may be missing or out of date. Check the circle’s history.
                </p>
              )
            )}
          </>
        )}
        {!loading && !items.length && (
          <p className="flex items-center gap-2 text-sm py-3">
            <CheckCircle2 className="size-4" />
            {changes ? "No new shared work found here." : "No open task requests or commitments."}
          </p>
        )}
        {items.map((item) => {
          const { card, circle: c } = item;
          const owner = c.members.find((m) => m.memberPubkey === card.task?.owner);
          const changedBy = c.members.find((m) => m.memberPubkey === card.authorPubkey);
          const later = snoozed(item);
          return (
            <div
              key={JSON.stringify([c.circleId, card.cardId])}
              className="rounded-xl border bg-card p-4"
            >
              <button
                className="w-full text-left flex gap-4 items-center justify-between"
                onClick={() => open(c.circleId, card.cardId)}
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-medium text-circle-you">
                    {c.name} · {item.label}
                  </p>
                  <p className="font-semibold break-words">{card.title || "Untitled card"}</p>
                  <p className="text-xs text-muted-foreground">
                    {owner
                      ? "Owner · " + memberName(owner)
                      : changedBy
                        ? "From " + memberName(changedBy)
                        : "Shared work"}
                    {card.task?.due ? " · Due " + card.task.due : ""} · Updated{" "}
                    {new Date(item.changed).toLocaleString()}
                  </p>
                  {card.response?.note && (
                    <p className="text-sm break-words">{card.response.note}</p>
                  )}
                </div>
                <ArrowRight className="size-4 shrink-0" />
              </button>
              {!changes && (
                <button
                  className="mt-2 underline text-xs py-1"
                  onClick={() => {
                    const k = snoozeKey(c.circleId, card);
                    if (later) localStorage.removeItem(k);
                    else localStorage.setItem(k, today);
                    refresh((n) => n + 1);
                  }}
                >
                  {later ? "Unsnooze" : "Snooze until tomorrow"}
                </button>
              )}
            </div>
          );
        })}
        {!changes &&
          !people &&
          circles
            .filter((c) => c.status !== "archived" && c.pendingApprovals)
            .map((c) => (
              <button
                className="flex w-full p-3 text-sm border rounded-lg gap-2 items-center"
                key={c.circleId}
                onClick={() => open(c.circleId)}
              >
                <Inbox className="size-4" />
                {c.name} · {c.pendingApprovals} agent actions to review
              </button>
            ))}
      </div>
    </section>
  );
}
