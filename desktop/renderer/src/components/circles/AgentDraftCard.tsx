import { Sparkles, X } from "lucide-react";
import { useState } from "react";
import {
  memberName,
  useCirclesStore,
  type AgentDraft,
  type Circle,
} from "../../stores/circles-store";
import { DraftFeedback } from "./AssistantTools";
import { RedactableDraftLines, useDraftConsent } from "./RedactableDraftLines";

// Only the visible, approved text can be shared. Model calls may be remote.

function draftHeadline(circle: Circle, draft: AgentDraft, selfPubkey: string | undefined): string {
  // No summon envelope = the chat-scoped "Ask my agent" request.
  if (draft.scope) return "Private draft · " + circle.name;
  if (!draft.summonEnvelopeId) return "Your agent drafted a reply (you asked for it)";
  const who = !draft.summonAuthorPubkey
    ? "someone"
    : draft.summonAuthorPubkey === selfPubkey
      ? "you"
      : (() => {
          const found = circle.members.find((m) => m.memberPubkey === draft.summonAuthorPubkey);
          return found ? memberName(found) : "a friend";
        })();
  return `Your agent drafted a reply (${who} summoned it)`;
}

export function AgentDraftCard({
  draft,
  circle,
  selfPubkey,
}: {
  draft: AgentDraft;
  circle: Circle;
  selfPubkey: string | undefined;
}) {
  const publishDraft = useCirclesStore((s) => s.publishDraft);
  const discardDraft = useCirclesStore((s) => s.discardDraft);
  const consent = useDraftConsent(draft.content);
  const [busy, setBusy] = useState(false);

  type Destination = "canvas" | "review" | "procedure" | "chat";
  const [destination, setDestination] = useState<Destination>(
    draft.scope?.action === "research" && draft.scope.cardIds?.length === 1 ? "review" : "chat",
  );
  const [review, setReview] = useState<{ text: string; audience: string } | null>(null);
  const audience = JSON.stringify(circle.members.map((m) => m.memberPubkey).sort());
  const publish = async () => {
    if (!review || busy || review.audience !== audience) return;
    setBusy(true);
    await publishDraft(
      circle.circleId,
      draft.draftId,
      review.text,
      destination === "chat" ? undefined : destination,
      circle.members.map((m) => m.memberPubkey).sort(),
    );
    setBusy(false);
  };
  const discard = async () => {
    if (busy) return;
    setBusy(true);
    await discardDraft(circle.circleId, draft.draftId);
    setBusy(false);
  };

  if (review)
    return (
      <section className="rounded-xl border p-3 space-y-2 text-sm">
        <strong>Share with {circle.name}</strong>
        <p className="text-xs">
          {circle.members.map((m) => (m.isSelf ? "You" : memberName(m))).join(", ")} ·{" "}
          {destination === "chat"
            ? "Chat · Agent reply"
            : destination === "review"
              ? "Review on the shared card"
              : destination === "procedure"
                ? "Shared procedure"
                : "Shared canvas"}
        </p>
        <div className="bg-card rounded p-3 whitespace-pre-wrap break-words">{review.text}</div>
        {review.audience !== audience && (
          <p role="alert">The membership changed. Go back and review who can see this.</p>
        )}
        <div className="flex gap-2 flex-wrap">
          <button disabled={busy} onClick={() => setReview(null)} className="p-2">
            Back to draft
          </button>
          <button
            disabled={busy || review.audience !== audience}
            className="min-h-11 px-3 bg-circle-you text-circle-you-fg rounded-lg disabled:opacity-50"
            onClick={() => void publish()}
          >
            Share with {circle.members.length} {circle.members.length === 1 ? "member" : "members"}
          </button>
        </div>
      </section>
    );
  return (
    <div className="mx-3 mb-1 rounded-lg border border-circle-agent/40 border-l-2 border-l-circle-agent bg-circle-agent-soft/50 p-2.5 space-y-1.5">
      <div className="flex items-center gap-1.5 text-xs">
        <Sparkles className="w-3.5 h-3.5 text-circle-agent shrink-0" />
        <span className="font-medium text-circle-agent">
          {draftHeadline(circle, draft, selfPubkey)}
        </span>
        <span className="text-muted-foreground">· only you can see this</span>
        <button
          type="button"
          onClick={() => void discard()}
          aria-label="Discard draft"
          className="ml-auto shrink-0 text-muted-foreground hover:text-foreground"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      {/* Mockup consent card: share only what you choose. Multi-line drafts
          review line-by-line with per-line redact; "Edit first" is the
          free-text escape hatch. Redacted lines never leave the node. */}
      {consent.editing ? (
        <textarea
          value={consent.text}
          onChange={(e) => consent.setText(e.target.value)}
          rows={3}
          maxLength={2000}
          className="w-full resize-none rounded border bg-background/60 text-sm outline-none px-2 py-1.5"
        />
      ) : (
        <RedactableDraftLines
          lines={consent.lines}
          redacted={consent.redacted}
          onToggle={consent.toggle}
        />
      )}
      <DraftFeedback circleId={circle.circleId} draftId={draft.draftId} />
      <div className="flex flex-wrap items-center gap-2 justify-end">
        <button
          type="button"
          onClick={() => void discard()}
          disabled={busy}
          className="text-xs text-muted-foreground px-2 py-1"
        >
          Discard
        </button>
        {!consent.editing && (
          <button
            type="button"
            onClick={consent.startEditing}
            disabled={busy}
            className="text-xs font-medium px-2 py-1 rounded border text-muted-foreground hover:text-foreground"
          >
            Edit first
          </button>
        )}
        {draft.scope?.action !== "match" && draft.kind !== "study" && (
          <>
            {draft.scope && (
              <select
                className="text-xs rounded-lg border bg-background p-2"
                aria-label="Share destination"
                value={destination}
                onChange={(e) => setDestination(e.target.value as Destination)}
              >
                <option value="chat">Chat</option>
                {draft.scope.action === "research" && draft.scope.cardIds?.length === 1 && (
                  <option value="review">Contribute to card</option>
                )}
                <option value="canvas">Shared canvas</option>
                <option value="procedure">Shared procedure</option>
              </select>
            )}
            <button
              type="button"
              className="text-xs font-medium px-3 py-2 rounded-lg bg-circle-agent text-circle-agent-fg disabled:opacity-50"
              disabled={!consent.finalText() || busy}
              onClick={() => setReview({ text: consent.finalText(), audience })}
            >
              Review before sharing
            </button>
          </>
        )}
      </div>
    </div>
  );
}
