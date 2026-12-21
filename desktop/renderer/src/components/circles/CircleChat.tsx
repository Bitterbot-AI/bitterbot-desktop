import {
  MessageCircleQuestion,
  Pin,
  Reply,
  Send,
  LockKeyhole,
  X,
  Search,
  BellOff,
  Bell,
} from "lucide-react";
import { useEffect, useState, useRef } from "react";
import { unwrapForDisplay } from "../../lib/external-content-display";
import { cn } from "../../lib/utils";
import {
  memberName,
  useCirclesStore,
  type Circle,
  type CircleMessage,
} from "../../stores/circles-store";
import { circleIdentity } from "./circle-identity";
import { CircleMessageList } from "./CircleMessageList";
import { FrozenCircleBanner } from "./FrozenCircleBanner";
import { InviteTrustPrompt, type InvitePreview } from "./InviteTrustPrompt";
import { MessageWork, type Promotion } from "./MessageWork";
import { PrivateAssistant } from "./PrivateAssistant";
import { SkillCatalog } from "./SkillCatalog";
import { useHistorySearch } from "./useHistorySearch";
import { DueTasks } from "./WorkCards";

// PLAN-36 Phase A: the center chat pane — header, conversation stream, composer.
// A3 adds reply-to (a compact quote banner + the parent's envelope id on send).
interface Props {
  circle: Circle;
  visible?: boolean;
  selfPubkey: string | undefined;
}

function replyLabel(
  m: { direction: string; authorPubkey: string; agentAuthored?: boolean },
  selfPubkey: string | undefined,
  members: Circle["members"],
) {
  const isSelf = m.direction === "out" || m.authorPubkey === selfPubkey;
  const found = members.find((x) => x.memberPubkey === m.authorPubkey);
  const owner = isSelf ? "You" : found ? memberName(found) : "friend";
  // Review #5: provenance carries into the pinned bar too.
  return m.agentAuthored ? (isSelf ? "Your agent" : `${owner}'s agent`) : owner;
}

function mergeThread(root: string, history: CircleMessage[], recent: CircleMessage[]) {
  const all = new Map([...history, ...recent].map((m) => [m.messageId, m]));
  const ids = new Set([
    root,
    ...history.map((m) => m.envelopeId).filter((id): id is string => !!id),
  ]);
  return [...all.values()]
    .sort((a, b) => a.createdAt - b.createdAt || a.messageId.localeCompare(b.messageId))
    .filter((m) => {
      if (!m.envelopeId || (!ids.has(m.envelopeId) && !(m.replyTo && ids.has(m.replyTo))))
        return false;
      ids.add(m.envelopeId);
      return true;
    });
}
export function CircleChat({ circle, selfPubkey, visible: chatVisible }: Props) {
  const section = useRef<HTMLElement>(null);
  const messages = useCirclesStore((s) => s.messagesByCircle[circle.circleId]);
  const annotations = useCirclesStore((s) => s.annotationsByCircle[circle.circleId]);
  const readFrontier = useCirclesStore((s) => s.readFrontierByCircle[circle.circleId]);
  const historyExhausted = useCirclesStore((s) => s.historyExhaustedByCircle[circle.circleId]);
  const loadOlderMessages = useCirclesStore((s) => s.loadOlderMessages);
  const agentDrafts = useCirclesStore((s) => s.draftsByCircle[circle.circleId]);
  const pendingOutbound = useCirclesStore((s) => s.outboundByCircle[circle.circleId]);
  const send = useCirclesStore((s) => s.send);
  const react = useCirclesStore((s) => s.react);
  const setPinned = useCirclesStore((s) => s.setPinned);
  const removeMember = useCirclesStore((s) => s.removeMember);
  const deleteMessage = useCirclesStore((s) => s.deleteMessage);
  const reviewTarget = useCirclesStore((s) => s.reviewTarget);
  useEffect(() => {
    if (reviewTarget !== circle.circleId) return;
    setPromote(null);
    setAssistant(true);
    useCirclesStore.setState({ reviewTarget: undefined });
  }, [reviewTarget, circle.circleId]);
  const sourceTarget = useCirclesStore((s) => s.sourceTarget);
  const trigger = useRef<HTMLButtonElement>(null);
  const assistantTarget = useCirclesStore((s) => s.assistantTarget);
  const [assistant, setAssistant] = useState(false);
  const [selection, setSelection] = useState<CircleMessage | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const markRead = useCirclesStore((s) => s.markRead);
  const loadMessages = useCirclesStore((s) => s.loadMessages);
  const waitingForReceipt = messages?.some(
    (m) =>
      m.deliveryStatus === "queued" ||
      m.deliveryStatus === "pending" ||
      m.recipients?.some((r) => r.state === "queued"),
  );
  useEffect(() => {
    if (!waitingForReceipt) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && section.current?.getClientRects().length)
        void loadMessages(circle.circleId);
    }, 15000);
    return () => clearInterval(timer);
  }, [circle.circleId, waitingForReceipt, loadMessages]);
  const followedKey = "circles.follow." + circle.circleId;
  const [followed, setFollowed] = useState<string[]>(() =>
    (localStorage.getItem(followedKey) ?? "").split(",").filter(Boolean),
  );
  const [promote, setPromote] = useState<Promotion | null>(null);
  const history = useHistorySearch(circle.circleId, query, threadId);
  const visible = history.rows;
  const thread = threadId ? mergeThread(threadId, visible, messages ?? []) : undefined;
  useEffect(() => {
    if (assistantTarget?.circleId === circle.circleId) {
      setSelection(null);
      setPromote(null);
      setAssistant(true);
    }
  }, [assistantTarget, circle.circleId]);
  useEffect(() => {
    const read = () => {
      if (
        (chatVisible ?? !!section.current?.getClientRects().length) &&
        document.hasFocus() &&
        document.visibilityState === "visible" &&
        !assistant &&
        !promote &&
        atBottom &&
        !query &&
        !threadId &&
        messages?.length
      )
        markRead(circle.circleId);
    };
    read();
    const observer =
      chatVisible === undefined && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(read)
        : null;
    if (section.current) observer?.observe(section.current);
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      observer?.disconnect();
      window.removeEventListener("focus", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, [
    chatVisible,
    assistant,
    promote,
    atBottom,
    query,
    threadId,
    circle.circleId,
    messages?.at(-1)?.messageId,
    markRead,
  ]);
  const joinInvite = useCirclesStore((s) => s.joinInvite);
  const inviteInfo = useCirclesStore((s) => s.inviteInfo);
  // Join-from-message consent: parse + signature-verify the code first so the
  // human sees who is REALLY asking (the code's signer can differ from the
  // message sender), then join only on their explicit tap.
  const [joinPrompt, setJoinPrompt] = useState<InvitePreview | null>(null);

  const previewInvite = async (code: string) => {
    const info = await inviteInfo(code);
    if (info) setJoinPrompt({ code, ...info });
  };
  const composer = useCirclesStore((s) => s.composerByCircle[circle.circleId]);
  const draft = composer?.text ?? "";
  const replyTo = composer?.reply ?? null;
  const changeComposer = (patch: {
    text?: string;
    reply?: CircleMessage | null;
    question?: boolean;
  }) =>
    useCirclesStore.setState((s) => ({
      composerByCircle: {
        ...s.composerByCircle,
        [circle.circleId]: { ...(s.composerByCircle[circle.circleId] ?? { text: "" }), ...patch },
      },
    }));
  const setReplyTo = (reply: CircleMessage | null) => changeComposer({ reply, question: false });
  const [sending, setSending] = useState(false);
  const [showPins, setShowPins] = useState(false);
  const [showSkills, setShowSkills] = useState(false);
  // Phase D: message delete confirms IN-APP (native confirm() is gone) and
  // pins jump to their message (the whole point of a pin).
  const [confirmDelete, setConfirmDelete] = useState<{ m: CircleMessage; own: boolean } | null>(
    null,
  );
  const [focusEnvelopeId, setFocusEnvelopeId] = useState<string | null>(null);
  const jumpToSource = (id: string) => {
    setSearching(false);
    setQuery("");
    setAssistant(false);
    setPromote(null);
    if (messages?.some((m) => m.envelopeId === id && !m.deleted)) {
      setThreadId(null);
      setFocusEnvelopeId(id);
    } else setThreadId(id);
  };
  useEffect(() => {
    if (sourceTarget?.circleId !== circle.circleId) return;
    jumpToSource(sourceTarget.envelopeId);
    useCirclesStore.setState({ sourceTarget: undefined });
  }, [sourceTarget, circle.circleId]);
  const peerCount = circle.members.length;
  const reviews =
    (agentDrafts ?? []).filter((d) => !d.targetSlot || d.kind === "sandbox").length +
    (pendingOutbound ?? []).length;
  // Phase D: toggle one emoji in MY reaction set on a message.
  const toggleReaction = (m: CircleMessage, emoji: string) => {
    if (!m.envelopeId) return;
    const mine =
      annotations?.reactions[m.envelopeId]?.find((r) => r.authorPubkey === selfPubkey)?.emojis ??
      [];
    const next = mine.includes(emoji) ? mine.filter((e) => e !== emoji) : [...mine, emoji];
    void react(circle.circleId, m.envelopeId, next);
  };

  // Server-resolved (no window limit — a pin's point is surfacing OLD
  // messages); fall back to the local buffer for older gateways.
  const pinnedMessages =
    annotations?.pinnedMessages ??
    (annotations?.pins ?? [])
      .map((envId) => (messages ?? []).find((m) => m.envelopeId === envId))
      .filter((m): m is CircleMessage => !!m)
      .map((m) => ({
        envelopeId: m.envelopeId ?? m.messageId,
        authorPubkey: m.authorPubkey,
        direction: m.direction,
        agentAuthored: m.agentAuthored,
        content: m.content,
        createdAt: m.createdAt,
      }));

  const submit = async () => {
    if (
      chatVisible === false ||
      assistant ||
      promote ||
      circle.status !== "active" ||
      !draft.trim() ||
      draft.length > 8000 ||
      sending
    )
      return;
    setSending(true);
    const target = replyTo?.envelopeId ?? threadId ?? undefined;
    const parent = replyTo ?? thread?.find((m) => m.envelopeId === threadId);
    const answering = parent?.kind === "ask" && parent.threadId && target;
    const ok = answering
      ? await send(circle.circleId, draft, target, "answer")
      : composer?.question && !target
        ? await send(circle.circleId, draft, undefined, "ask")
        : await send(circle.circleId, draft, target);
    setSending(false);
    if (ok && useCirclesStore.getState().composerByCircle[circle.circleId] === composer)
      changeComposer({ text: "", reply: null, question: false });
  };

  return (
    <section ref={section} className="relative flex-1 flex flex-col min-w-0 min-h-0">
      <div
        ref={(el) => {
          if (el) el.inert = assistant || !!promote;
        }}
        aria-hidden={assistant || !!promote}
        className="flex flex-col min-w-0 min-h-0 flex-1"
      >
        <header className="flex flex-wrap items-center justify-between gap-x-2 px-3 py-1.5 border-b">
          <div className="flex items-center gap-2.5 min-w-0">
            {(() => {
              // Phase B: the same identity as the rail tile, so the pane and the
              // rail read as one thing.
              const id = circleIdentity(circle.circleId, circle.name);
              return (
                <div
                  aria-hidden="true"
                  className="w-7 h-7 rounded-lg shrink-0 grid place-items-center text-xs font-bold text-white"
                  style={{ background: id.gradient }}
                >
                  {id.emoji ?? id.initials}
                </div>
              );
            })()}
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="font-semibold text-base truncate">{circle.name}</span>
              <span className="text-xs text-muted-foreground">
                {peerCount === 1 ? "Just you" : peerCount + " members"}
                {circle.status !== "active" && ` · ${circle.status}`}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-1 items-center text-xs [&>button]:min-h-10 [&>button]:min-w-10">
            <button
              type="button"
              aria-label="Search messages"
              className="p-1.5"
              onClick={() => {
                setSearching(!searching);
                setQuery("");
                setThreadId(null);
              }}
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              title={circle.muted ? "Unmute circle" : "Mute circle badges"}
              aria-label={circle.muted ? "Unmute circle" : "Mute circle badges"}
              onClick={() => useCirclesStore.getState().mute(circle.circleId, !circle.muted)}
            >
              {circle.muted ? <BellOff className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
            </button>
            <button type="button" onClick={() => setShowSkills(true)}>
              Skills
            </button>
            <button
              className="rounded-md px-2 py-1.5 border text-circle-agent"
              ref={trigger}
              aria-label="Open private assistant"
              aria-expanded={assistant}
              onClick={() => {
                setSelection(replyTo);
                setAssistant(true);
              }}
            >
              <LockKeyhole className="inline size-3.5 mr-1" />
              Assistant{reviews ? " · " + reviews : ""}
            </button>
          </div>
        </header>
        <DueTasks key={circle.circleId} circle={circle} />
        {searching && (
          <div className="px-3 py-2 border-b text-xs space-y-2">
            <input
              autoFocus
              className="p-2 border rounded bg-background w-full"
              placeholder="Search all messages in this circle…"
              maxLength={200}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query.trim() && (
              <span role="status">
                {history.status || visible.length + (history.more ? "+" : "") + " results"}{" "}
                {(history.more || history.status.startsWith("Search failed")) && (
                  <button className="underline" onClick={() => void history.load()}>
                    {history.more ? "Earlier results" : "Retry"}
                  </button>
                )}
              </span>
            )}
            {followed.map((key) => (
              <button
                key={key}
                className="block max-w-full truncate underline"
                onClick={() => {
                  setThreadId(key);
                  setQuery("");
                  setSearching(false);
                }}
              >
                Following ·{" "}
                {
                  unwrapForDisplay(
                    messages?.find((m) => m.envelopeId === key)?.content ?? "Earlier thread",
                  ).text
                }
              </button>
            ))}
          </div>
        )}
        {threadId && (
          <div className="px-3 py-2 border-b flex flex-wrap gap-3 text-xs">
            <strong>Thread · {thread?.length}</strong>
            {!thread?.length && !history.status && (
              <span>This source isn’t available on this node.</span>
            )}
            {history.status && <span role="status">{history.status}</span>}
            {history.more && (
              <button className="underline" onClick={() => void history.load()}>
                Earlier replies
              </button>
            )}
            <button
              onClick={() => {
                const next = followed.includes(threadId)
                  ? followed.filter((k) => k !== threadId)
                  : [...followed, threadId];
                setFollowed(next);
                localStorage.setItem(followedKey, next.join(","));
              }}
            >
              {followed.includes(threadId) ? "Unfollow" : "Follow thread"}
            </button>
            <button
              className="ml-auto"
              onClick={() => {
                setThreadId(null);
                setReplyTo(null);
              }}
            >
              Back to chat
            </button>
          </div>
        )}
        {showSkills && (
          <SkillCatalog
            circleId={circle.circleId}
            selfPubkey={selfPubkey}
            onClose={() => setShowSkills(false)}
          />
        )}

        {pinnedMessages.length > 0 && (
          <div className="mx-3 mt-2 rounded-lg border border-circle-you/20 bg-circle-you-soft/60 text-xs">
            <button
              type="button"
              onClick={() => setShowPins((v) => !v)}
              className="w-full flex items-center gap-1.5 px-3 py-1.5 text-muted-foreground hover:text-foreground"
            >
              <Pin className="w-3 h-3 text-circle-you shrink-0" />
              <span className="font-medium">
                {pinnedMessages.length} pinned{" "}
                {pinnedMessages.length === 1 ? "message" : "messages"}
              </span>
              <span className="ml-auto">{showPins ? "hide" : "show"}</span>
            </button>
            {showPins && (
              <div className="px-3 pb-2 space-y-1.5">
                {pinnedMessages.map((m) => (
                  <button
                    key={m.envelopeId}
                    type="button"
                    onClick={() => setFocusEnvelopeId(m.envelopeId)}
                    title="Jump to this message"
                    className="flex items-baseline gap-2 min-w-0 w-full text-left hover:text-foreground"
                  >
                    <span className="font-medium shrink-0">
                      {replyLabel(m, selfPubkey, circle.members)}
                    </span>
                    <span className="truncate">{unwrapForDisplay(m.content).text}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <CircleMessageList
          messages={thread ?? (query.trim() ? visible : messages)}
          onAtBottom={setAtBottom}
          onThread={(m) => {
            setThreadId(m.replyTo ?? m.envelopeId ?? null);
            setQuery("");
            setSearching(false);
            setReplyTo(null);
          }}
          onAsk={(m) => {
            setSelection(m);
            setAssistant(true);
          }}
          onRetry={(m) => {
            if (m.envelopeId)
              void useCirclesStore.getState().retryDelivery(circle.circleId, m.envelopeId);
          }}
          members={circle.members}
          selfPubkey={selfPubkey}
          readFrontier={readFrontier}
          onLoadOlder={
            query.trim() || threadId ? history.load : () => loadOlderMessages(circle.circleId)
          }
          hasMoreHistory={query.trim() || threadId ? history.more : !historyExhausted}
          onReply={setReplyTo}
          annotations={annotations}
          onToggleReaction={circle.status === "active" ? toggleReaction : undefined}
          onJoinInvite={(code) => void previewInvite(code)}
          onRemoveMember={
            circle.status === "active"
              ? (memberPubkey) => removeMember(circle.circleId, memberPubkey)
              : undefined
          }
          onTogglePin={
            circle.status === "active"
              ? (m, pinned) => {
                  if (m.envelopeId) void setPinned(circle.circleId, m.envelopeId, pinned);
                }
              : undefined
          }
          onAddToCanvas={
            circle.status === "active"
              ? (m, text, kind) => {
                  const author = circle.members.find(
                    (member) => member.memberPubkey === m.authorPubkey,
                  )?.displayName;
                  if (m.envelopeId)
                    setPromote({
                      kind,
                      sourceEnvelopeId: m.envelopeId,
                      title:
                        kind === "note"
                          ? author
                            ? "From " + author
                            : "Saved message"
                          : text.trim().split("\n")[0],
                      text,
                    });
                }
              : undefined
          }
          focusEnvelopeId={focusEnvelopeId}
          onFocusConsumed={() => setFocusEnvelopeId(null)}
          onDelete={(m, own) => {
            if (!m.envelopeId) return;
            setConfirmDelete({ m, own });
          }}
        />

        {circle.status === "frozen" && <FrozenCircleBanner circle={circle} />}

        {replyTo && (
          <div className="mx-3 -mb-1 flex items-center gap-2 text-xs text-muted-foreground border rounded-t-lg bg-muted/50 px-3 py-1.5">
            <Reply className="w-3.5 h-3.5 shrink-0" />
            <span className="shrink-0 font-medium">
              {replyTo.kind === "ask" && replyTo.threadId ? "Answering" : "Replying to"}{" "}
              {replyLabel(replyTo, selfPubkey, circle.members)}
            </span>
            <span className="truncate opacity-80">{unwrapForDisplay(replyTo.content).text}</span>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              aria-label="Cancel reply"
              className="ml-auto shrink-0 hover:text-foreground"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {confirmDelete && (
          <div className="mx-3 mb-1 motion-enter-conversation rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs space-y-1.5">
            <p>
              {confirmDelete.own
                ? "Delete this message? It is removed here and on your friends' devices (as far as their nodes cooperate)."
                : "Hide this message on this device? Other members still see it."}
            </p>
            <div className="flex items-center gap-2 justify-end">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="text-muted-foreground px-2 py-0.5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const { m, own } = confirmDelete;
                  setConfirmDelete(null);
                  if (m.envelopeId) void deleteMessage(circle.circleId, m.envelopeId, own);
                }}
                className="font-medium px-2.5 py-0.5 rounded bg-destructive text-danger-foreground"
              >
                {confirmDelete.own ? "Delete" : "Hide"}
              </button>
            </div>
          </div>
        )}

        {joinPrompt && (
          <div className="mx-3 mb-1 motion-enter-conversation">
            <InviteTrustPrompt
              preview={joinPrompt}
              onCancel={() => setJoinPrompt(null)}
              onJoin={() => {
                const code = joinPrompt.code;
                setJoinPrompt(null);
                void joinInvite(code);
              }}
            />
          </div>
        )}

        {draft.length > 8000 && (
          <div role="alert" className="text-xs text-destructive px-3">
            Message is {draft.length - 8000} characters too long
          </div>
        )}
        <div className="m-2 rounded-xl border bg-card flex items-end gap-2 p-2 focus-within:ring-2 focus-within:ring-circle-you">
          {!replyTo && !threadId && (
            <button
              type="button"
              aria-label="Ask the circle a question"
              title="Ask the circle a question"
              aria-pressed={!!composer?.question}
              onClick={() => changeComposer({ question: !composer?.question })}
              disabled={sending || circle.status !== "active"}
              className="rounded-lg min-h-11 min-w-11 px-2 inline-grid place-items-center text-sm font-medium text-muted-foreground hover:bg-muted aria-pressed:bg-circle-you aria-pressed:text-circle-you-fg"
            >
              {composer?.question ? "Ask" : <MessageCircleQuestion className="size-4" />}
            </button>
          )}
          <textarea
            aria-label="Message the circle"
            value={draft}
            onChange={(e) => changeComposer({ text: e.target.value })}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault();
                void submit();
              }
            }}
            rows={1}
            placeholder={
              circle.status === "active"
                ? threadId
                  ? "Reply to thread…"
                  : composer?.question && !replyTo
                    ? "Ask everyone…"
                    : "Message the circle…"
                : "This circle is frozen — messages are paused"
            }
            disabled={circle.status !== "active"}
            className="flex-1 min-w-0 resize-none field-sizing-content bg-transparent text-sm outline-none px-1 py-1.5 max-h-32 disabled:opacity-50"
          />
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!draft.trim() || draft.length > 8000 || sending || circle.status !== "active"}
            className="w-11 h-11 shrink-0 rounded-lg grid place-items-center bg-circle-you text-circle-you-fg disabled:opacity-40"
            aria-label={
              composer?.question && !replyTo && !threadId
                ? "Send question"
                : replyTo?.kind === "ask"
                  ? "Send answer"
                  : "Send message"
            }
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>
      {promote && <MessageWork circle={circle} source={promote} close={() => setPromote(null)} />}
      <PrivateAssistant
        circle={circle}
        selfPubkey={selfPubkey}
        selected={selection ?? replyTo}
        thread={thread}
        composer={draft}
        open={assistant}
        close={() => {
          setAssistant(false);
          setSelection(null);
          requestAnimationFrame(() => trigger.current?.focus());
        }}
        onJump={jumpToSource}
      />
    </section>
  );
}
