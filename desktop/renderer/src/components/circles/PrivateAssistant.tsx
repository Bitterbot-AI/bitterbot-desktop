import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { unwrapForDisplay } from "../../lib/external-content-display";
import {
  useCirclesStore,
  type AssistantScope,
  type Circle,
  type CircleMessage,
} from "../../stores/circles-store";
import { AgentDraftCard } from "./AgentDraftCard";
import { WeeklyRoutine, PublicEvidence, type Source } from "./AssistantTools";
import { CanvasLiveStrip } from "./CanvasActivity";
import { PendingOutboundCard } from "./PendingOutboundCard";

const actions = {
  reply: "Draft a reply",
  catchup: "Catch me up",
  tasks: "Extract tasks",
  brief: "Build a brief",
  research: "Independent review",
  compare: "Compare evidence",
  conflicts: "Check for conflicts",
  match: "Match my preferences",
};
type Recipe = { action: AssistantScope["action"]; instructions: string; next: number };
function readRecipe(key: string): Recipe | null {
  try {
    const r = JSON.parse(localStorage.getItem(key) ?? "null") as Recipe | null;
    if (
      r &&
      Object.hasOwn(actions, r.action) &&
      typeof r.instructions === "string" &&
      typeof r.next === "number"
    )
      return r;
  } catch {
    /* ignore malformed local preferences */
  }
  return null;
}
export function PrivateAssistant({
  circle,
  selfPubkey,
  open,
  close,
  selected,
  thread,
  composer,
  onJump,
}: {
  circle: Circle;
  selfPubkey?: string;
  open: boolean;
  close: () => void;
  selected?: CircleMessage | null;
  thread?: CircleMessage[];
  composer: string;
  onJump: (id: string) => void;
}) {
  const id = circle.circleId;
  const config = useCirclesStore((s) => s.assistantByCircle[id]);
  const loadDrafts = useCirclesStore((s) => s.loadDrafts);
  const jobs = config?.jobs ?? [];
  const running = jobs.some((j) => j.status === "queued" || j.status === "drafting");
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void loadDrafts(id), 2500);
    return () => clearInterval(timer);
  }, [running, id, loadDrafts]);
  const drafts = useCirclesStore((s) => s.draftsByCircle[id]);
  const outbound = useCirclesStore((s) => s.outboundByCircle[id]);
  const cards = useCirclesStore((s) => s.cardsByCircle[id]) ?? [];
  const messages = useCirclesStore((s) => s.messagesByCircle[id]) ?? [];
  const target = useCirclesStore((s) => s.assistantTarget);
  const store = useCirclesStore.getState();
  const [action, setAction] = useState<AssistantScope["action"]>("reply");
  const [source, setSource] = useState<"recent" | "unread" | "selected" | "none">("recent");
  const [instructions, setInstructions] = useState("");
  const [preferences, setPreferences] = useState("");
  const guidance = action === "match" ? preferences : instructions;
  const setGuidance = action === "match" ? setPreferences : setInstructions;
  const [sources, setSources] = useState<Source[]>([]);
  const research = ["brief", "research", "compare", "conflicts"].includes(action);
  const [cardIds, setCardIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [useComposer, setUseComposer] = useState(false);
  const recipeKey = "circles.recipes." + id;
  const [recipe, setRecipe] = useState(() => readRecipe(recipeKey));
  const [save, setSave] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const frontier = useCirclesStore((s) => s.readFrontierByCircle[id]) ?? 0;
  useEffect(() => {
    if (target?.circleId !== id) return;
    setSources([]);
    setSource("none");
    setCardIds([target.cardId]);
    setAction(target.action);
    setInstructions("");
    setPreferences("");
    setSave(false);
    setUseComposer(false);
    setAdvanced(true);
    useCirclesStore.setState({ assistantTarget: null });
  }, [target, id]);
  useEffect(() => {
    if (selected) {
      setUseComposer(false);
      setSave(false);
      setSources([]);
      setSource("selected");
      setAction("reply");
      setCardIds([]);
    }
  }, [selected]);
  useEffect(() => {
    if (!thread && !selected && source === "selected") setSource("none");
  }, [thread, selected, source]);
  const available = (
    source === "none"
      ? []
      : source === "selected"
        ? selected
          ? [selected]
          : (thread ?? [])
        : source === "unread"
          ? messages.filter((m) => m.createdAt > frontier)
          : messages
  ).filter((m) => !m.deleted && m.envelopeId && m.kind !== "system");
  const context = available.slice(source === "recent" ? -10 : -30);
  const chosen = cardIds.filter((key) => cards.some((c) => c.cardId === key));
  const request = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const accepted = await store.requestChatDraft(id, {
        action,
        cardIds: chosen,
        ...(research && sources.length ? { sourceIds: sources.map((s) => s.sourceId) } : {}),
        messageIds: context.map((m) => m.envelopeId!),
        guidance: [guidance, useComposer ? composer : ""].filter(Boolean).join("\n"),
      });
      if (accepted) {
        setSources([]);
        setUseComposer(false);
        if (action === "match") setPreferences("");
      }
      if (accepted && save && action !== "match") {
        const updated = { action, instructions: guidance, next: Date.now() + 7 * 86400000 };
        localStorage.setItem(recipeKey, JSON.stringify(updated));
        setRecipe(updated);
        setSave(false);
      }
    } catch {
      store.setNotice("Could not save this routine on this device.");
    } finally {
      setBusy(false);
    }
  };
  const enabled = config?.enabled && config.mode !== "off";
  return (
    <aside
      hidden={!open}
      aria-label="Private assistant"
      className="border-y bg-muted/30 overflow-y-auto max-h-[55%] p-3 space-y-3 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <strong>Private assistant</strong>
        <span className="text-xs text-muted-foreground">Only you can see drafts</span>
        <button type="button" className="ml-auto p-1" onClick={close} aria-label="Close assistant">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label>
          In this circle{" "}
          <select
            className="rounded border p-1 bg-background"
            disabled={!config?.enabled}
            value={config?.mode ?? "request"}
            onChange={(e) =>
              void store.setAssistantMode(id, e.target.value as "off" | "request" | "proactive")
            }
          >
            <option value="off">Off</option>
            <option value="request">On request</option>
            <option value="proactive">Proactive</option>
          </select>
        </label>
        {config && (
          <button
            className="ml-auto underline"
            onClick={() => void store.setAgentDrafts(!config.enabled)}
          >
            {config.enabled ? "Disable for all circles" : "Enable for all circles"}
          </button>
        )}
      </div>
      {enabled && circle.status === "active" && (
        <>
          <p className="text-xs text-muted-foreground">
            Selected sources and instructions go to {config.model}, which may run remotely. Sharing
            requires a separate review.
          </p>
          {config.mode === "proactive" && (
            <p className="text-xs">
              Private proposals run only for negotiations when you also enable canvas participation.
            </p>
          )}
          <div className="flex gap-2 flex-wrap">
            <select
              aria-label="Assistant action"
              value={action}
              onChange={(e) => {
                const a = e.target.value as AssistantScope["action"];
                setAction(a);
                setSources([]);
                if (a === "catchup") setSource("unread");
                if (a === "match" || action === "match") {
                  setUseComposer(false);
                  setSave(false);
                }
              }}
              className="rounded border bg-background p-1.5"
            >
              {Object.entries(actions)
                .slice(0, advanced ? 8 : 4)
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </select>
            <select
              aria-label="Conversation scope"
              value={source}
              onChange={(e) => setSource(e.target.value as typeof source)}
              className="rounded border bg-background p-1.5"
            >
              <option value="recent">Last 10 messages</option>
              <option value="unread">Since last visit</option>
              {(selected || thread) && (
                <option value="selected">{selected ? "Selected message" : "Open thread"}</option>
              )}
              <option value="none">No chat</option>
            </select>
            <button
              className="underline text-xs"
              onClick={() => {
                setAdvanced(!advanced);
                if (advanced) {
                  setSources([]);
                  setAction("reply");
                }
              }}
            >
              {advanced ? "Fewer actions" : "More actions"}
            </button>
          </div>
          <details className="text-xs">
            <summary className="cursor-pointer">
              {context.length} messages · {chosen.length} cards · Review sources
            </summary>
            {context.length < available.length && (
              <p>
                Using the latest {context.length} of {available.length} loaded messages.
              </p>
            )}
            {context.map((m, i) => (
              <p className="truncate" key={m.messageId}>
                [M{i + 1}] {unwrapForDisplay(m.content).text}
              </p>
            ))}
            {open &&
              cards.map((c) => (
                <label key={c.cardId} className="flex gap-2 p-1">
                  <input
                    type="checkbox"
                    checked={chosen.includes(c.cardId)}
                    disabled={chosen.length >= 6 && !chosen.includes(c.cardId)}
                    onChange={(e) =>
                      setCardIds(
                        e.target.checked
                          ? [...chosen, c.cardId]
                          : chosen.filter((k) => k !== c.cardId),
                      )
                    }
                  />
                  {chosen.includes(c.cardId) ? "[C" + (chosen.indexOf(c.cardId) + 1) + "] " : ""}
                  {c.title}
                </label>
              ))}
          </details>
          {composer && (
            <label className="block text-xs">
              <input
                type="checkbox"
                checked={useComposer}
                onChange={(e) => setUseComposer(e.target.checked)}
              />{" "}
              Include my unsent message
            </label>
          )}
          <textarea
            className="w-full bg-background rounded border p-2"
            aria-label="Private instructions"
            placeholder={
              action === "match"
                ? "Describe your preferences privately…"
                : "Ask a question or give instructions…"
            }
            value={guidance}
            maxLength={2000}
            onChange={(e) => setGuidance(e.target.value)}
          />
          {action === "match" && (
            <p className="text-xs">For your eyes only. Preference matches cannot be published.</p>
          )}
          {research && (
            <PublicEvidence key={action} sources={sources} onChange={setSources} circleId={id} />
          )}
          {(advanced || config.routine) && <WeeklyRoutine circleId={id} routine={config.routine} />}
          {advanced && action !== "match" && (
            <label className="block text-xs">
              <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />{" "}
              Save this prompt for manual reuse on this device. Replaces the previous saved prompt.
            </label>
          )}
          {recipe && (
            <div className="text-xs flex gap-3 flex-wrap">
              <button
                className="underline"
                onClick={() => {
                  setSources([]);
                  setAction(recipe.action);
                  setInstructions(recipe.instructions);
                  setAdvanced(true);
                  setSave(true);
                  setUseComposer(false);
                }}
              >
                Reuse {actions[recipe.action]} {Date.now() >= recipe.next ? "· due this week" : ""}
              </button>
              <button
                onClick={() => {
                  localStorage.removeItem(recipeKey);
                  setRecipe(null);
                  setSave(false);
                }}
              >
                Forget prompt
              </button>
            </div>
          )}
          <button
            type="button"
            className="rounded bg-circle-agent text-circle-agent-fg px-3 py-1.5 disabled:opacity-50"
            disabled={
              busy ||
              (!context.length &&
                !chosen.length &&
                !(research && sources.length) &&
                !guidance.trim() &&
                !(useComposer && composer))
            }
            onClick={() => void request()}
          >
            Ask privately
          </button>
        </>
      )}
      {jobs.map((j) => (
        <div key={j.draftId} role="status" className="flex gap-2 text-xs">
          {j.kind} · {j.status}
          <button className="underline" onClick={() => void store.discardDraft(id, j.draftId)}>
            {["failed", "expired"].includes(j.status) ? "Dismiss" : "Cancel"}
          </button>
        </div>
      ))}
      {(outbound?.length ?? 0) > 0 && <strong className="block">Actions awaiting approval</strong>}
      {outbound?.map((p) => (
        <PendingOutboundCard key={p.id} pending={p} />
      ))}
      <CanvasLiveStrip circle={circle} selfPubkey={selfPubkey} />
      {drafts
        ?.filter((d) => !d.targetSlot)
        .map((d) => (
          <div key={d.draftId}>
            {d.scope && (
              <div className="flex flex-wrap gap-2 mb-1 text-xs">
                <span>
                  {d.scope.weekly ? "Weekly · " : ""}
                  {actions[d.scope.action]} · Sources
                </span>
                {d.scope.messageIds?.map((key, i) => (
                  <button
                    className="underline"
                    key={key}
                    onClick={() => {
                      close();
                      onJump(key);
                    }}
                  >
                    M{i + 1}
                  </button>
                ))}
                {d.scope.cardIds?.map((key, i) => (
                  <button
                    className="underline"
                    key={key}
                    onClick={() => {
                      close();
                      store.setFocusCard(key);
                    }}
                  >
                    C{i + 1}
                  </button>
                ))}
              </div>
            )}
            <AgentDraftCard draft={d} circle={circle} selfPubkey={selfPubkey} />
          </div>
        ))}
    </aside>
  );
}
