import {
  BookOpen,
  Bot,
  GitBranch,
  ListChecks,
  MoreHorizontal,
  Plus,
  StickyNote,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "../../lib/utils";
import { memberName, useCirclesStore, type Circle } from "../../stores/circles-store";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { CardLiveLayer } from "./CardLiveLayer";
import { CircleHistoryStatus } from "./CircleHistoryStatus";
import { CircleMarkdown } from "./CircleMarkdown";
import { EditCircleNoteDialog } from "./EditCircleNoteDialog";
import { IndependentAnswers } from "./IndependentAnswers";
import { MermaidDiagram } from "./MermaidDiagram";
import { StudyGuideCard } from "./StudyGuideCard";
import { WorkCardActions, Poll, WorkComposer } from "./WorkCards";
import { TaskSummary } from "./WorkCards";

// PLAN-36 Phase C: the group canvas — a board of typed cards folded from the
// circle event log (canvas.* events). C1 shipped the shared note; C2 adds the
// Decision Card (a constraint-aware poll whose votes are per-member slices);
// C3 the study-guide Co-Canvas (sections that assemble from per-member
// contribution slices — the §2.5 beachhead). Card content is peer content:
// injection-scanned on receipt; notes use restricted Markdown without raw HTML
// or image loads, just like messages.

type Mode = "perspectives" | "note" | "decision" | "study" | "diagram" | null;

function nameFor(circle: Circle, pubkey: string, selfPubkey: string | undefined): string {
  if (pubkey === selfPubkey) return "You";
  const found = circle.members.find((m) => m.memberPubkey === pubkey);
  return found ? memberName(found) : "friend";
}

function fmtWhen(ts: number): string {
  const mins = Math.floor((Date.now() - ts) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function CircleCanvas({
  circle,
  selfPubkey,
}: {
  circle: Circle;
  selfPubkey: string | undefined;
}) {
  const cards = useCirclesStore((s) => s.cardsByCircle[circle.circleId]);
  const sandbox = useCirclesStore((s) => s.sandboxByCircle[circle.circleId]);
  const removeCard = useCirclesStore((s) => s.removeCard);
  const clearCard = useCirclesStore((s) => s.clearCard);
  const focusCardId = useCirclesStore((s) => s.focusCardId);
  const setFocusCard = useCirclesStore((s) => s.setFocusCard);
  const putCard = useCirclesStore((s) => s.putCard);
  const putDecision = useCirclesStore((s) => s.putDecision);
  const putStudyGuide = useCirclesStore((s) => s.putStudyGuide);
  const setCanvasParticipation = useCirclesStore((s) => s.setCanvasParticipation);
  const proactive = useCirclesStore(
    (s) => s.assistantByCircle[circle.circleId]?.mode === "proactive",
  );
  const [mode, setMode] = useState<Mode>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Note composer
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  // Decision composer
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<string[]>(["", ""]);
  // Study-guide composer
  const [guideTitle, setGuideTitle] = useState("");
  const [guideSections, setGuideSections] = useState("");
  // Diagram composer (mermaid source; preview renders live below the editor,
  // debounced — most intermediate keystroke states are parse failures)
  const [diagramTitle, setDiagramTitle] = useState("");
  const [diagramCode, setDiagramCode] = useState("");
  const [previewCode, setPreviewCode] = useState("");

  // §3.2.8: a chat item's card chip focuses its card here — scroll it into
  // view, flash a ring, then release the focus so the next chip works too.
  useEffect(() => {
    if (!focusCardId) return;
    // The Work pane may still be hidden when this effect runs. Scroll once
    // the parent has switched panes and the frame has layout.
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(`canvas-card-${focusCardId}`);
      if (!el || !el.getClientRects().length) return;
      el.focus({ preventScroll: true });
      el.scrollIntoView?.({
        behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
          ? "instant"
          : "smooth",
        block: "center",
      });
    });
    const t = setTimeout(() => setFocusCard(null), 1600);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(t);
    };
  }, [focusCardId, setFocusCard]);

  const focusRing = (cardId: string) =>
    focusCardId === cardId ? " ring-2 ring-circle-agent ring-offset-1" : "";

  const reset = () => {
    setMode(null);
    setTitle("");
    setText("");
    setQuestion("");
    setOptions(["", ""]);
    setGuideTitle("");
    setGuideSections("");
    setDiagramTitle("");
    setDiagramCode("");
  };

  const submitNote = async () => {
    if ((!title.trim() && !text.trim()) || saving) return;
    setSaving(true);
    const ok = await putCard(circle.circleId, title, text);
    setSaving(false);
    if (ok) reset();
  };

  const submitDecision = async () => {
    const opts = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || (mode !== "perspectives" && opts.length < 2) || saving) return;
    setSaving(true);
    const ok =
      mode === "perspectives"
        ? await putDecision(circle.circleId, question, [], "perspectives")
        : await putDecision(circle.circleId, question, opts);
    setSaving(false);
    if (ok) reset();
  };

  useEffect(() => {
    const timer = setTimeout(() => setPreviewCode(diagramCode), 400);
    return () => clearTimeout(timer);
  }, [diagramCode]);

  const submitDiagram = async () => {
    if (!diagramCode.trim() || saving) return;
    setSaving(true);
    const ok = await putCard(circle.circleId, diagramTitle, diagramCode, undefined, "mermaid");
    setSaving(false);
    if (ok) reset();
  };

  const submitStudyGuide = async () => {
    const secs = guideSections
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!guideTitle.trim() || secs.length === 0 || saving) return;
    setSaving(true);
    const ok = await putStudyGuide(circle.circleId, guideTitle, secs);
    setSaving(false);
    if (ok) reset();
  };

  const list = cards ?? [];
  const editingCard = list.find((card) => card.cardId === editingId);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Shared canvas
        </span>
        {mode === null && circle.status === "active" && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setMode("note")}
              className="text-xs font-medium text-circle-you flex items-center gap-1"
            >
              <StickyNote className="w-3.5 h-3.5" /> Note
            </button>
            <button
              type="button"
              onClick={() => setMode("decision")}
              className="text-xs font-medium text-circle-you flex items-center gap-1"
            >
              <ListChecks className="w-3.5 h-3.5" /> Decision
            </button>
            <button
              type="button"
              onClick={() => setMode("perspectives")}
              className="text-xs font-medium text-circle-you flex items-center gap-1"
            >
              <ListChecks className="size-3.5" /> Independent answers
            </button>
            <button
              type="button"
              onClick={() => setMode("study")}
              className="text-xs font-medium text-circle-you flex items-center gap-1"
            >
              <BookOpen className="w-3.5 h-3.5" /> Guide
            </button>
            <button
              type="button"
              onClick={() => setMode("diagram")}
              className="text-xs font-medium text-circle-you flex items-center gap-1"
            >
              <GitBranch className="w-3.5 h-3.5" /> Diagram
            </button>
          </div>
        )}
      </div>

      <CircleHistoryStatus
        key={circle.circleId}
        circleId={circle.circleId}
        active={circle.status === "active"}
      />

      {circle.status === "active" &&
        (proactive || sandbox?.participation?.mode === "propose") &&
        (() => {
          // Phase C honesty: when agent generation is disabled on this node
          // (circles.sandbox.enabled=false), ticking the box would be a
          // silent no-op — say so and disable it instead (wired-but-dead
          // review). `undefined` sandbox = still loading; keep it enabled.
          // Revoking is ALWAYS possible: a standing "propose" consent must be
          // withdrawable even while generation is off, or it silently
          // resumes when the flag flips back (d638276 review #6).
          const generationOff = sandbox !== undefined && sandbox.generationEnabled === false;
          const consented = sandbox?.participation?.mode === "propose";
          const locked = generationOff && !consented;
          return (
            <label
              className={cn(
                "flex items-center gap-2 px-3 py-1.5 border-b text-2xs text-muted-foreground",
                locked ? "cursor-not-allowed opacity-70" : "cursor-pointer",
              )}
            >
              <input
                type="checkbox"
                checked={consented}
                disabled={locked}
                onChange={(e) =>
                  void setCanvasParticipation(circle.circleId, e.target.checked ? "propose" : "off")
                }
                className="accent-circle-agent"
              />
              <Bot className="w-3 h-3 text-circle-agent" />
              <span>
                {generationOff ? (
                  <>
                    Canvas assistance is off.{" "}
                    {consented
                      ? "Your previous approval remains; uncheck to withdraw it before assistance returns."
                      : "You can still edit and share cards."}
                  </>
                ) : (
                  <>
                    Suggest contributions on negotiation cards
                    {sandbox?.participation?.mode === "propose" && (
                      <span className="text-muted-foreground">
                        {" "}
                        — it suggests, you decide
                        {sandbox.participation.turnBudget > 0 && (
                          <span className="tabular-nums">
                            {" "}
                            ({sandbox.participation.turnsUsed}/{sandbox.participation.turnBudget}{" "}
                            turns)
                          </span>
                        )}
                      </span>
                    )}
                  </>
                )}
              </span>
            </label>
          );
        })()}

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {mode === null && circle.status === "active" && <WorkComposer circle={circle} />}
        {mode === "note" && (
          <div className="rounded-lg border bg-card p-2.5 space-y-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Card title"
              autoFocus
              className="w-full rounded border bg-background/50 px-2 py-1 text-sm font-semibold outline-none focus:border-circle-you"
            />
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Anything the whole circle should see…"
              rows={3}
              className="w-full resize-none rounded border bg-background/50 px-2 py-1 text-sm outline-none focus:border-circle-you"
            />
            <ComposerActions onCancel={reset} onSave={() => void submitNote()} saving={saving} />
          </div>
        )}

        {mode === "diagram" && (
          <div className="rounded-lg border bg-card p-2.5 space-y-2">
            <input
              value={diagramTitle}
              onChange={(e) => setDiagramTitle(e.target.value)}
              placeholder="Diagram title (optional)"
              autoFocus
              className="w-full rounded border bg-background/50 px-2 py-1 text-sm font-semibold outline-none focus:border-circle-you"
            />
            <textarea
              value={diagramCode}
              onChange={(e) => setDiagramCode(e.target.value)}
              placeholder={
                "Mermaid source, e.g.\ngraph TD\n  Trip --> Cabin\n  Trip --> Car\n  Cabin --> Split[Split on the tab]"
              }
              rows={6}
              spellCheck={false}
              className="w-full resize-none rounded border bg-background/50 px-2 py-1 text-sm font-mono outline-none focus:border-circle-you"
            />
            {previewCode.trim() && (
              <div className="rounded border border-border/40 bg-background/40 p-2">
                <MermaidDiagram code={previewCode} />
              </div>
            )}
            <ComposerActions
              onCancel={reset}
              onSave={() => void submitDiagram()}
              saving={saving}
              saveLabel="Post diagram"
            />
          </div>
        )}

        {mode === "perspectives" && (
          <form
            className="space-y-2 rounded-xl border bg-card p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submitDecision();
            }}
          >
            <label className="text-sm font-semibold">
              Ask for independent views
              <input
                autoFocus
                className="mt-2 p-2 w-full border rounded-lg bg-background"
                value={question}
                maxLength={200}
                placeholder="What should each person consider?"
                onChange={(e) => setQuestion(e.target.value)}
              />
            </label>
            <p className="text-xs text-muted-foreground">
              Each member can share an answer with evidence or pass. Responses are attributed and
              separate from votes.
            </p>
            <button
              className="min-h-11 rounded-lg bg-circle-you text-circle-you-fg px-3 text-sm disabled:opacity-50"
              disabled={saving || !question.trim()}
            >
              Invite answers
            </button>
            <button
              className="px-3 min-h-11 text-sm"
              type="button"
              disabled={saving}
              onClick={reset}
            >
              Cancel
            </button>
          </form>
        )}
        {mode === "decision" && (
          <div className="rounded-lg border bg-card p-2.5 space-y-2">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="What are we deciding? (e.g. when do we review?)"
              autoFocus
              className="w-full rounded border bg-background/50 px-2 py-1 text-sm font-semibold outline-none focus:border-circle-you"
            />
            {options.map((opt, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  value={opt}
                  onChange={(e) =>
                    setOptions((prev) => prev.map((o, j) => (j === i ? e.target.value : o)))
                  }
                  placeholder={`Option ${i + 1}`}
                  className="flex-1 bg-transparent text-sm outline-none border-b border-border/60 py-0.5"
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    aria-label="Remove option"
                    onClick={() => setOptions((prev) => prev.filter((_, j) => j !== i))}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() => setOptions((prev) => [...prev, ""])}
              className="text-xs text-muted-foreground flex items-center gap-1"
            >
              <Plus className="w-3 h-3" /> Add option
            </button>
            <ComposerActions
              onCancel={reset}
              onSave={() => void submitDecision()}
              saving={saving}
              saveLabel="Post decision"
            />
          </div>
        )}

        {mode === "study" && (
          <div className="rounded-lg border bg-card p-2.5 space-y-2">
            <input
              value={guideTitle}
              onChange={(e) => setGuideTitle(e.target.value)}
              placeholder="Study guide title (e.g. BIO-204 Midterm 2)"
              autoFocus
              className="w-full rounded border bg-background/50 px-2 py-1 text-sm font-semibold outline-none focus:border-circle-you"
            />
            <textarea
              value={guideSections}
              onChange={(e) => setGuideSections(e.target.value)}
              placeholder={
                "Sections, one per line — everyone fills their piece\nGlycolysis\nKrebs cycle\nElectron transport"
              }
              rows={4}
              className="w-full resize-none rounded border bg-background/50 px-2 py-1 text-sm outline-none focus:border-circle-you"
            />
            <ComposerActions
              onCancel={reset}
              onSave={() => void submitStudyGuide()}
              saving={saving}
              saveLabel="Start guide"
            />
          </div>
        )}

        {list.length === 0 && mode === null && (
          <div className="text-center text-sm text-muted-foreground px-4 py-10">
            Save a message, start a poll or assign the first task.
          </div>
        )}

        {list.map((card) => {
          const origin = card.sourceEnvelopeId && (
            <button
              type="button"
              className="text-xs text-circle-you underline py-1"
              onClick={() =>
                useCirclesStore.setState({
                  sourceTarget: { circleId: circle.circleId, envelopeId: card.sourceEnvelopeId! },
                })
              }
            >
              View source message
            </button>
          );
          const live =
            card.cardType === "negotiation" ? (
              <CardLiveLayer
                cardId={card.cardId}
                circle={circle}
                selfPubkey={selfPubkey}
                sandbox={sandbox}
              />
            ) : (
              <WorkCardActions circle={circle} card={card} />
            );
          // §3.2.9: every card can die — clear starts the work fresh under
          // the same title; delete tombstones it (undo-able above).
          const actions = circle.status === "active" && (
            <div className="absolute right-2 top-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Card actions"
                    className="rounded p-1 text-muted-foreground hover:bg-muted/90"
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {["note", "brief", "task", "commission", "procedure"].includes(card.cardType) &&
                    circle.status === "active" && (
                      <DropdownMenuItem onClick={() => setEditingId(card.cardId)}>
                        {card.cardType === "note" ? "Edit note" : "Edit card"}
                      </DropdownMenuItem>
                    )}
                  <DropdownMenuItem
                    onClick={() => void clearCard(circle.circleId, card.cardId, true)}
                  >
                    Start fresh (keep content)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => void clearCard(circle.circleId, card.cardId, false)}
                  >
                    Start fresh (empty)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onClick={() => void removeCard(circle.circleId, card.cardId)}
                  >
                    Delete card
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
          if (card.cardType === "perspectives")
            return (
              <section
                key={card.cardId}
                id={"canvas-card-" + card.cardId}
                tabIndex={-1}
                className={"relative rounded-xl border bg-card p-3 " + focusRing(card.cardId)}
              >
                {actions}
                <IndependentAnswers key={card.revision} card={card} circle={circle} />
              </section>
            );
          if (card.cardType === "decision") {
            return (
              <div
                key={card.cardId}
                tabIndex={-1}
                id={`canvas-card-${card.cardId}`}
                className={`relative rounded-lg border bg-card p-3${focusRing(card.cardId)}`}
              >
                {actions}
                <div className="text-badge font-bold uppercase tracking-wide text-muted-foreground mb-1">
                  Decision
                </div>
                <div className="text-sm font-semibold pr-6">{card.title}</div>
                <div className="mt-1 flex items-center gap-1.5 text-2xs text-muted-foreground">
                  <span className="font-medium">
                    {nameFor(circle, card.authorPubkey, selfPubkey)}
                  </span>
                  <span>·</span>
                  <span>{fmtWhen(card.updatedAt)}</span>
                </div>
                {origin}
                <Poll circle={circle} card={card} selfPubkey={selfPubkey} />
                {live}
              </div>
            );
          }
          if (card.cardType === "study") {
            return (
              <div
                key={card.cardId}
                tabIndex={-1}
                id={`canvas-card-${card.cardId}`}
                className={`relative${focusRing(card.cardId)}`}
              >
                {actions}
                <StudyGuideCard card={card} circle={circle} selfPubkey={selfPubkey}>
                  <div className="px-3 pb-3">{live}</div>
                </StudyGuideCard>
              </div>
            );
          }
          return (
            <div
              key={card.cardId}
              tabIndex={-1}
              id={`canvas-card-${card.cardId}`}
              className={`relative rounded-lg border bg-card p-3${focusRing(card.cardId)}`}
            >
              {actions}
              {["task", "brief", "commission", "negotiation", "procedure"].includes(
                card.cardType,
              ) && (
                <div className="text-badge uppercase tracking-wide font-semibold text-muted-foreground mb-1">
                  {card.cardType === "commission" ? "Review request" : card.cardType}
                </div>
              )}
              {card.title && (
                <div className="text-sm font-semibold mb-1 pr-6 break-words">{card.title}</div>
              )}
              {origin}
              {card.task && <TaskSummary circle={circle} card={card} />}
              {card.cardType === "mermaid" ? (
                <MermaidDiagram code={card.text} />
              ) : (
                card.text && (
                  <div className="text-sm text-muted-foreground break-words">
                    <CircleMarkdown text={card.text} />
                  </div>
                )
              )}
              <div className="mt-2 flex items-center gap-1.5 text-2xs text-muted-foreground">
                <span className="font-medium">
                  {nameFor(circle, card.authorPubkey, selfPubkey)}
                </span>
                <span>·</span>
                <span>{fmtWhen(card.updatedAt)}</span>
              </div>
              {live}
            </div>
          );
        })}
      </div>
      {editingCard && (
        <EditCircleNoteDialog
          key={editingCard.cardId}
          circleId={circle.circleId}
          card={editingCard}
          onClose={() => setEditingId(null)}
        />
      )}
    </div>
  );
}

function ComposerActions({
  onCancel,
  onSave,
  saving,
  saveLabel = "Add to canvas",
}: {
  onCancel: () => void;
  onSave: () => void;
  saving: boolean;
  saveLabel?: string;
}) {
  return (
    <div className="flex items-center gap-2 justify-end">
      <button type="button" onClick={onCancel} className="text-xs text-muted-foreground px-2 py-1">
        Cancel
      </button>
      <button
        type="button"
        onClick={onSave}
        disabled={saving}
        className="text-xs font-medium px-3 py-1 rounded bg-circle-you text-circle-you-fg disabled:opacity-50"
      >
        {saveLabel}
      </button>
    </div>
  );
}
