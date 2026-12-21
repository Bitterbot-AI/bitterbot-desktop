import { useState } from "react";
import { memberName, useCirclesStore, type Circle } from "../../stores/circles-store";
import { useGatewayStore } from "../../stores/gateway-store";

type Weekly = { compiledAt: number; content: string };
export function CircleRecap({ circle }: { circle: Circle }) {
  const { circleId } = circle;
  const request = useGatewayStore((s) => s.request);
  const [weekly, setWeekly] = useState<Weekly | null>();
  const [review, setReview] = useState<string>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [supported, setSupported] = useState(false);
  const peers = circle.members.filter((m) => !m.isSelf);
  const audience = peers.map((p) => p.memberPubkey).sort();
  const signature = JSON.stringify(peers.map((m) => [m.memberPubkey, memberName(m)]));
  const same = review === signature;
  const run = async (action: "read" | "sync" | "share") => {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      if (action === "read") {
        const r = await request<{
          circleId: string;
          briefing: Weekly | null;
          chatRecovery?: boolean;
        }>("circles.briefing", { circleId });
        if (r.circleId !== circleId) throw Error();
        setSupported(r.chatRecovery === true);
        setWeekly(r.briefing);
      } else if (action === "sync") {
        await request("circles.sync", { circleId });
        const s = useCirclesStore.getState();
        await Promise.all([s.loadMessages(circleId), s.loadCards(circleId)]);
        setNotice("Checked for available history. Offline peers may take longer.");
      } else if (same && supported) {
        const result = await request<{ shared: number; more: boolean }>("circles.sync", {
          circleId,
          action: "sharePreviousChat",
          audience,
        });
        setReview(undefined);
        setNotice(
          result.shared +
            " messages made available for sync." +
            (result.more ? " Review again to share the next 100." : ""),
        );
      }
    } catch {
      setNotice("Couldn’t complete this action. Refresh the circle and try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <details
      className="rounded-lg border text-sm p-3 space-y-3"
      onToggle={(e) => {
        if (e.currentTarget.open) void run("read");
        else setReview(undefined);
      }}
    >
      <summary className="cursor-pointer font-medium">Weekly briefing and history</summary>
      {weekly ? (
        <>
          <p className="text-xs text-muted-foreground">
            {new Date(weekly.compiledAt).toLocaleDateString()} · Only this circle
          </p>
          <div className="whitespace-pre-wrap break-words">
            {weekly.content.replace(/^#+ /gm, "")}
          </div>
        </>
      ) : (
        weekly === null && <p>No weekly briefing yet.</p>
      )}
      {supported && !!peers.length && (
        <>
          <button disabled={busy} className="min-h-11 underline" onClick={() => void run("sync")}>
            Check for missing messages
          </button>
          {review === undefined ? (
            <button
              className="block text-circle-you min-h-11"
              disabled={busy}
              onClick={() => setReview(signature)}
            >
              Share my earlier messages…
            </button>
          ) : (
            <section className="rounded-lg bg-muted p-3 space-y-2">
              <strong>
                Make your earlier messages available to {peers.map((m) => memberName(m)).join(", ")}
                ?
              </strong>
              <p>
                This includes up to 100 of your own earlier messages, questions and answers,
                including approved agent replies. Members can keep copies. Hidden and deleted
                messages stay out.
              </p>
              {!same && <p role="alert">Membership changed. Cancel and review again.</p>}
              <div className="flex flex-wrap gap-2">
                <button
                  className="min-h-11 px-2"
                  disabled={busy}
                  onClick={() => setReview(undefined)}
                >
                  Cancel
                </button>
                <button
                  className="min-h-11 rounded-lg bg-circle-you text-circle-you-fg px-3 disabled:opacity-50"
                  disabled={busy || !same}
                  onClick={() => void run("share")}
                >
                  Share with {peers.length} {peers.length === 1 ? "member" : "members"}
                </button>
              </div>
            </section>
          )}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
    </details>
  );
}
