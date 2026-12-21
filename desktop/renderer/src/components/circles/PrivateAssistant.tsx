import { LockKeyhole, X } from "lucide-react";
import { useEffect, useState, useRef } from "react";
import { unwrapForDisplay } from "../../lib/external-content-display";
import {
  memberName,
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
  const cards = (useCirclesStore((s) => s.cardsByCircle[id]) ?? []).filter(
    (c) => c.cardType !== "perspectives",
  );
  const messages = useCirclesStore((s) => s.messagesByCircle[id]) ?? [];
  const target = useCirclesStore((s) => s.assistantTarget);
  const store = useCirclesStore.getState();
  const [helper, setHelper] = useState<NonNullable<AssistantScope["helper"]> | "">("");
  const [budget, setBudget] = useState(400);
  const [action, setAction] = useState<AssistantScope["action"]>("reply");
  const [source, setSource] = useState<"recent" | "unread" | "selected" | "none">("recent");
  const instructions = useCirclesStore((s) => s.privateNotes?.[id] ?? "");
  const setInstructions = (value: string) =>
    useCirclesStore.setState((s) => ({ privateNotes: { ...s.privateNotes, [id]: value } }));
  const input = useRef<HTMLTextAreaElement>(null);
  const exhausted = useCirclesStore((s) => s.historyExhaustedByCircle[id]);
  const [settings, setSettings] = useState(false);
  const [showContext, setShowContext] = useState(false);
  useEffect(() => {
    if (open) {
      if (thread && !selected) setSource("selected");
      input.current?.focus({ preventScroll: true });
    } else {
      setUseComposer(false);
      setSettings(false);
      setShowContext(false);
      setSave(false);
    }
  }, [open]);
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
        ...(config?.namedHelpers && helper ? { helper, maxTokens: budget, approved: true } : {}),
        ...(config?.namedHelpers &&
        action === "reply" &&
        context.length === 1 &&
        context[0].kind === "ask" &&
        context[0].threadId
          ? { answerTo: context[0].envelopeId! }
          : {}),
        cardIds: chosen,
        ...(config?.scopedReview
          ? {
              model: config.model,
              revisions: chosen.map(
                (key) => cards.find((c) => c.cardId === key)?.contextRevision ?? "",
              ),
            }
          : {}),
        ...(research && sources.length ? { sourceIds: sources.map((s) => s.sourceId) } : {}),
        messageIds: context.map((m) => m.envelopeId!),
        guidance: [guidance, useComposer ? composer : ""].filter(Boolean).join("\n"),
      });
      if (accepted) {
        setSources([]);
        setUseComposer(false);
        if (action === "match") setPreferences("");
        else if (useCirclesStore.getState().privateNotes?.[id] === instructions)
          setInstructions("");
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
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
          e.stopPropagation();
          close();
        }
      }}
      className={
        open ? "absolute inset-0 z-20 flex min-h-0 flex-col bg-background text-sm" : "hidden"
      }
    >
      <div className="flex flex-wrap items-center gap-2 bg-circle-agent-soft/50 px-3 border-b min-h-12">
        <LockKeyhole className="size-4 text-circle-agent" />
        <strong>Private assistant</strong>
        <button
          className="underline text-xs py-2"
          aria-expanded={settings}
          onClick={() => setSettings(!settings)}
        >
          Settings
        </button>
        <button type="button" className="ml-auto p-1" onClick={close} aria-label="Close assistant">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 [overflow-wrap:anywhere]">
        <p className="text-xs text-muted-foreground">Only you can see drafts · {circle.name}</p>
        {(settings || !enabled) && (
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
        )}
        {enabled && circle.status === "active" && (
          <>
            <p className="text-xs text-muted-foreground">
              Selected sources and instructions go to {config.model}, which may run remotely.
              Sharing requires a separate review.
            </p>
            {config.namedHelpers && (
              <fieldset className="space-y-1">
                <legend className="sr-only">Private helper</legend>
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label="Private helper"
                    className="rounded-md border bg-background px-2 min-h-11 flex-1"
                    value={helper}
                    onChange={(e) => setHelper(e.target.value as typeof helper)}
                  >
                    <option value="">My assistant</option>
                    <option value="Scout">Scout · Evidence</option>
                    <option value="Editor">Editor · Clarity</option>
                    <option value="Skeptic">Skeptic · Counterpoints</option>
                  </select>
                  {helper && (
                    <select
                      aria-label="Maximum output tokens"
                      className="rounded-md border bg-background px-2 min-h-11"
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value))}
                    >
                      {[200, 400, 700].map((n) => (
                        <option key={n} value={n}>
                          {n} tokens
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                {helper && (
                  <p className="text-xs text-muted-foreground">
                    One private request to {helper} using your configured model. Up to {budget}{" "}
                    output tokens. No tools or automatic sharing.
                  </p>
                )}
              </fieldset>
            )}
            {!config.scopedReview && (
              <p className="text-xs text-muted-foreground">
                This gateway cannot verify source changes before sharing. Update it for automatic
                checks.
              </p>
            )}
            {config.mode === "proactive" && (
              <p className="text-xs">
                Private proposals run only for negotiations when you also enable canvas
                participation.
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
            {source === "unread" && !exhausted && (
              <p className="text-xs text-muted-foreground">
                Only loaded messages are included. Earlier history may be missing.{" "}
                <button className="underline" onClick={() => void store.loadOlderMessages(id)}>
                  Load earlier messages
                </button>
              </p>
            )}
            {available.length > context.length && (
              <p className="text-xs">
                Latest {context.length} of {available.length} loaded messages
              </p>
            )}
            <details
              className="text-xs"
              open={showContext}
              onToggle={(e) => setShowContext(e.currentTarget.open)}
            >
              <summary className="cursor-pointer">
                {context.length} messages · {chosen.length} cards · Review sources
              </summary>
              {context.map((m, i) => (
                <p className="whitespace-pre-wrap py-1.5 border-b" key={m.messageId}>
                  <b>
                    [M{i + 1}]{" "}
                    {m.direction === "out"
                      ? "You"
                      : memberName(
                          circle.members.find((x) => x.memberPubkey === m.authorPubkey) ?? {
                            displayName: "Member",
                          },
                        )}
                    {m.agentAuthored ? " · agent" : ""}
                  </b>{" "}
                  · {new Date(m.createdAt).toLocaleString()}
                  <br />
                  {unwrapForDisplay(m.content.slice(0, 1600)).text}
                  {m.content.length > 1600 ? "… (shortened)" : ""}
                  {m.replyTo &&
                    !context.some((parent) => parent.envelopeId === m.replyTo) &&
                    " · Parent outside selection"}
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
                    <span>
                      {c.title}
                      {chosen.includes(c.cardId) && (
                        <span className="block whitespace-pre-wrap text-muted-foreground">
                          {c.text}
                          {c.task && (
                            <span className="block">
                              Task ·{" "}
                              {c.response?.status ??
                                (c.task.offer
                                  ? "Awaiting acceptance"
                                  : c.task.done
                                    ? "Done"
                                    : "Open")}{" "}
                              · {c.task.due || "No date"}
                            </span>
                          )}
                          {action !== "research" &&
                            c.slices
                              .filter((s) => s.slot !== "task-response")
                              .slice(0, 15)
                              .map((s) => (
                                <span className="block" key={s.authorPubkey + s.slot}>
                                  {s.value.slice(0, 1400)}
                                  {s.value.length > 1400 ? "…" : ""}
                                </span>
                              ))}
                        </span>
                      )}
                    </span>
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
              ref={input}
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
            {(advanced || config.routine) && (
              <WeeklyRoutine circleId={id} routine={config.routine} />
            )}
            {advanced && action !== "match" && (
              <label className="block text-xs">
                <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />{" "}
                Save this prompt for manual reuse on this device. Replaces the previous saved
                prompt.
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
                  Reuse {actions[recipe.action]}{" "}
                  {Date.now() >= recipe.next ? "· due this week" : ""}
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
          </>
        )}
        {jobs.map((j) => (
          <div key={j.draftId} role="status" className="flex gap-2 text-xs">
            {j.weekly
              ? "Weekly routine"
              : j.kind === "sandbox"
                ? "Enrolled negotiation"
                : j.action
                  ? actions[j.action]
                  : "Private request"}{" "}
            · {j.status} · {new Date(j.createdAt).toLocaleTimeString()}
            <button className="underline" onClick={() => void store.discardDraft(id, j.draftId)}>
              {["failed", "expired"].includes(j.status) ? "Dismiss" : "Cancel"}
            </button>
          </div>
        ))}
        {(outbound?.length ?? 0) > 0 && (
          <strong className="block">Actions awaiting approval</strong>
        )}
        {outbound?.map((p) => (
          <PendingOutboundCard key={p.id} pending={p} />
        ))}
        <CanvasLiveStrip circle={circle} selfPubkey={selfPubkey} />
        {drafts
          ?.filter((d) => !d.targetSlot)
          .map((d) => (
            <div key={d.draftId}>
              <details className="text-xs mb-2">
                <summary className="cursor-pointer py-2">Why am I seeing this?</summary>
                {d.scope?.weekly
                  ? "Your weekly routine ran. Open More actions to stop it."
                  : d.kind === "sandbox"
                    ? "You enrolled this negotiation for private proposals. Pause it on the card."
                    : d.scope
                      ? "You asked for a private draft."
                      : d.summonEnvelopeId
                        ? "Earlier mention request. Review its origin before sharing."
                        : "Private draft on this node."}{" "}
                · {new Date(d.createdAt).toLocaleString()} · Only you
              </details>
              {d.scope && (
                <div className="flex flex-wrap gap-2 mb-1 text-xs">
                  <span>
                    {d.scope.helper && d.scope.helper + " · " + d.scope.maxTokens + " tokens · "}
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
      </div>
      {enabled && circle.status === "active" && (
        <div className="border-t p-2 flex gap-2 items-center justify-between">
          <span className="text-xs min-w-0 truncate text-muted-foreground" title={config.model}>
            Only you · {config.model}
          </span>
          <button
            type="button"
            className="shrink-0 min-h-11 rounded-lg bg-circle-agent text-circle-agent-fg px-3 py-1.5 disabled:opacity-50"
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
            {busy
              ? "Requesting…"
              : config.namedHelpers && helper
                ? "Approve & ask " + helper
                : "Ask privately"}
          </button>
        </div>
      )}
    </aside>
  );
}
