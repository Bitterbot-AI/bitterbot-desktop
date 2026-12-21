import { useState } from "react";
import { memberName, useCirclesStore, type Circle } from "../../stores/circles-store";
import type { CanvasCard } from "../../stores/circles-types";

export function independentViews(card: CanvasCard, circle: Circle) {
  const responses = card.slices.filter((s) => s.slot === "perspective");
  return circle.members.map((member) => {
    const name = member.isSelf ? "You" : memberName(member);
    const slice = responses.find((s) => s.authorPubkey === member.memberPubkey);
    const base = { member, name };
    if (!slice || !card.revision) return { ...base, state: "waiting" as const };
    const [rev, kind, ...parts] = slice.value.split("\n");
    const answer = parts.join("\n").trim();
    if (rev === card.revision && kind === "answer" && answer)
      return { ...base, state: "answer" as const, answer, evidence: slice.note.trim() };
    if (rev === card.revision && kind === "pass" && !answer && !slice.note)
      return { ...base, state: "pass" as const };
    return { ...base, state: "unavailable" as const };
  });
}

const primary =
  "rounded-lg text-sm px-3 min-h-11 font-medium bg-circle-you text-circle-you-fg disabled:opacity-50";
const field = "w-full bg-background border rounded-lg p-2 text-sm";
export function IndependentAnswers({ card, circle }: { card: CanvasCard; circle: Circle }) {
  const put = useCirclesStore((s) => s.putSlice);
  const [answer, setAnswer] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const rows = independentViews(card, circle);
  const me = rows.find((r) => r.member.isSelf);
  const answered = rows.filter((r) => r.state === "answer");
  const passed = rows.filter((r) => r.state === "pass");
  const waiting = rows.filter((r) => r.state === "waiting" || r.state === "unavailable");
  const contribute = async (pass: boolean) => {
    if (!card.revision || busy || (!pass && !answer.trim())) return;
    setBusy(true);
    try {
      const ok = await put(
        circle.circleId,
        card.cardId,
        "perspective",
        card.revision + (pass ? "\npass" : "\nanswer\n" + answer.trim()),
        pass ? "" : source.trim(),
      );
      setError(!ok);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3 text-sm">
      <div className="text-xs font-medium text-muted-foreground">Independent answers</div>
      <h3 className="font-semibold pr-8 break-words">{card.title}</h3>
      <p className="text-xs text-muted-foreground" role="status">
        {answered.length} answered · {passed.length} passed · {waiting.length} pending
      </p>
      {me && me.state !== "answer" && me.state !== "pass" && circle.status === "active" ? (
        <>
          <p className="text-xs">
            Write your view before comparing. Answers and passes are shared immediately with the
            circle. Other answers are hidden here until you respond.
          </p>
          <textarea
            className={field}
            rows={3}
            aria-label="Your independent answer"
            placeholder="What do you think and why?"
            maxLength={1600}
            disabled={busy}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
          />
          <input
            className={field}
            aria-label="Supporting evidence"
            placeholder="Evidence or source (optional)"
            maxLength={800}
            disabled={busy}
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <button
              className={primary}
              disabled={!card.revision || busy || !answer.trim()}
              onClick={() => void contribute(false)}
            >
              Share answer
            </button>
            <button
              disabled={!card.revision || busy || !!answer.trim() || !!source.trim()}
              className="rounded-lg border min-h-11 px-3 disabled:opacity-50"
              onClick={() => void contribute(true)}
            >
              Pass
            </button>
          </div>
          {error && (
            <p role="alert">Couldn’t save this response. Refresh the question and try again.</p>
          )}
        </>
      ) : (
        <>
          <h4 className="font-medium">Compare views</h4>
          {answered.map((row) => (
            <section className="rounded-lg bg-muted/50 p-3 space-y-1" key={row.member.memberPubkey}>
              <strong>{row.name}</strong>
              <p className="whitespace-pre-wrap break-words">{row.answer}</p>
              <p className="text-xs break-words text-muted-foreground">
                {row.evidence ? "Evidence · " + row.evidence : "No evidence supplied"}
              </p>
            </section>
          ))}
          {passed.length > 0 && <p>Passed · {passed.map((p) => p.name).join(", ")}</p>}
          {waiting.length > 0 && <p>Missing views · {waiting.map((p) => p.name).join(", ")}</p>}
          <p className="text-xs text-muted-foreground">
            Each current member has one view. A pass or missing answer implies no agreement.
          </p>
        </>
      )}
    </div>
  );
}
