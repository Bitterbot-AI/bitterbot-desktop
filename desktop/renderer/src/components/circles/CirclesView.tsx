import { useCallback, useEffect, useState, useLayoutEffect, useRef } from "react";
import { useGatewayEvent } from "../../hooks/useGatewayEvent";
import { cn } from "../../lib/utils";
import { useCirclesStore } from "../../stores/circles-store";
import { EnableFlagButton } from "../config/EnableFlagButton";
import { LoadError } from "../ui/load-error";
import { CIRCLE_STARTERS, type CircleStarter } from "./circle-starters";
import { CircleChat } from "./CircleChat";
import { CircleRail } from "./CircleRail";
import { CircleRightPane } from "./CircleRightPane";
import { CirclesWelcome } from "./CirclesWelcome";
import { InvitePanel } from "./InvitePanel";
import { PersonalWork } from "./PersonalWork";
import { PublicationDialog } from "./PublicationDialog";
import { StartCircleDialog } from "./StartCircleDialog";

// A narrow workspace opens on chat. A wide one can show a second panel.
export function CirclesView() {
  const {
    status,
    circles,
    activeCircleId,
    loading,
    notice,
    noticeLevel,
    refresh,
    selectCircle,
    loadCirclePanes,
    loadMessages,
    loadDrafts,
    focusCardId,
    assistantTarget,
    sourceTarget,
    setNotice,
  } = useCirclesStore();
  const [showInvite, setShowInvite] = useState(false);
  const [starter, setStarter] = useState<CircleStarter | null>(null);
  const [inviteJoinCode, setInviteJoinCode] = useState<string | null>(null);
  const pendingJoinCode = useCirclesStore((s) => s.pendingJoinCode);
  const setPendingJoinCode = useCirclesStore((s) => s.setPendingJoinCode);

  // A bitterbot://join deep link stashed a code (lib/deep-link): open the
  // invite panel PREFILLED with it. The panel runs the same inviteInfo trust
  // preview as paste-to-join — the deep link never redeems by itself.
  useEffect(() => {
    if (!pendingJoinCode) return;
    setInviteJoinCode(pendingJoinCode);
    setPendingJoinCode(null);
    setShowInvite(true);
  }, [pendingJoinCode, setPendingJoinCode]);

  // Mount: refresh immediately (CirclesGlobalSync keeps the list warm
  // app-wide on its own 45s cadence).
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const panel = useRef<HTMLDivElement>(null);
  const [pane, setPane] = useState<"chat" | "canvas" | "members" | "you" | "changes">(() =>
    window.innerWidth < 980 ? "chat" : "canvas",
  );
  // Measure the actual workspace once it mounts. The app rail can be collapsed.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const width = el.clientWidth;
    if (width && width < 980 && !useCirclesStore.getState().focusCardId) setPane("chat");
  }, [activeCircleId, loading]);
  useEffect(() => {
    if (focusCardId) setPane("canvas");
  }, [focusCardId]);
  useEffect(() => {
    if (assistantTarget || sourceTarget) setPane("chat");
  }, [assistantTarget, sourceTarget]);
  const onCirclesEvent = useCallback(
    (payload: unknown) => {
      if (!activeCircleId) return;
      const event = payload as { source?: string; circleId?: string; kind?: string } | undefined;
      if (event?.circleId && event.circleId !== activeCircleId) return;
      if (event?.source === "drafts") {
        void loadDrafts(activeCircleId);
        return;
      }
      if (event?.source === "direct" && ["message", "answer", "ask"].includes(event.kind ?? "")) {
        void loadMessages(activeCircleId);
        return;
      }
      loadCirclePanes(activeCircleId);
    },
    [activeCircleId, loadCirclePanes, loadDrafts, loadMessages],
  );
  useGatewayEvent("circles", onCirclesEvent);

  if (!status && noticeLevel === "error" && notice)
    return (
      <div className="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6">
        <h1 className="text-2xl font-semibold">Circles</h1>
        <LoadError
          subject="circles"
          detail={notice}
          retry={() => {
            setNotice(null);
            void refresh();
          }}
        />
      </div>
    );
  if (loading) {
    return <div className="p-8 text-muted-foreground">Loading your circles…</div>;
  }

  if (status && !status.enabled) {
    return (
      <div className="p-8 max-w-lg space-y-3">
        <h1 className="text-xl font-semibold">Circles are off on this node</h1>
        <p className="text-sm text-muted-foreground">
          Chat with friends and work together on a shared canvas.
        </p>
        <EnableFlagButton
          patch={{ circles: { enabled: true } }}
          label="Enable circles"
          onDone={() => void refresh()}
        />
      </div>
    );
  }

  const personal = pane === "you" || pane === "changes";
  const choose = (id: string) => {
    setPane("chat");
    selectCircle(id);
  };
  const openWork = (id: string, cardId?: string) => {
    if (activeCircleId !== id) selectCircle(id);
    if (cardId) {
      setPane("canvas");
      useCirclesStore.getState().setFocusCard(cardId);
    } else {
      setPane("chat");
      useCirclesStore.setState({ reviewTarget: id });
    }
  };
  const activeCircle = circles.find((c) => c.circleId === activeCircleId) ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PublicationDialog circleId={activeCircleId} />
      {notice && (
        <div
          role={noticeLevel === "error" ? "alert" : "status"}
          className={cn(
            "flex items-center justify-between gap-3 px-4 py-2 text-xs border-b",
            // Phase D: a failed send must not look like a friendly tip.
            noticeLevel === "error"
              ? "bg-destructive/10 text-destructive border-destructive/30"
              : "bg-circle-you-soft/60 text-foreground",
          )}
        >
          <span className="[overflow-wrap:anywhere]">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline shrink-0">
            dismiss
          </button>
        </div>
      )}

      <div className="@container/shell flex flex-1 min-h-0">
        <div className="hidden @min-[760px]/shell:flex shrink-0">
          <CircleRail
            circles={circles}
            activeCircleId={activeCircleId}
            onSelect={choose}
            onAdd={() => setShowInvite(true)}
          />
        </div>
        {activeCircle ? (
          <div ref={panel} className="@container flex-1 min-w-0 min-h-0 flex flex-col">
            <div className="flex flex-wrap gap-1 border-b px-2 py-1 text-xs items-center min-w-0">
              <select
                aria-label="Switch circle"
                className="max-w-28 shrink min-w-0 rounded bg-muted py-2 px-1 @min-[760px]/shell:hidden"
                value={activeCircle.circleId}
                onChange={(e) =>
                  e.target.value === "+" ? setShowInvite(true) : choose(e.target.value)
                }
              >
                {circles.map((c) => (
                  <option key={c.circleId} value={c.circleId}>
                    {c.name}
                    {c.unread ? " (" + c.unread + ")" : ""}
                  </option>
                ))}
                <option value="+">Create or join…</option>
              </select>
              <button
                className="ml-auto @min-[460px]:hidden text-circle-you px-2 py-2"
                onClick={() => setShowInvite(true)}
              >
                Create or join
              </button>
              <div className="flex min-w-0 flex-1 basis-[290px] overflow-x-auto items-center gap-1 [&>button]:shrink-0 [&>button]:min-h-10 [&>button]:px-1.5">
                {(["chat", "canvas", "you", "changes", "members"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={p === pane}
                    onClick={() => setPane(p === pane ? "chat" : p)}
                    className={
                      p === pane
                        ? "bg-muted px-3 py-1.5 rounded-md font-semibold"
                        : "hover:bg-muted px-3 py-1.5 rounded-md"
                    }
                  >
                    {
                      {
                        chat: "Chat",
                        canvas: "Work",
                        you: "For you",
                        changes: "Catch up",
                        members: "Members",
                      }[p]
                    }
                  </button>
                ))}
              </div>
              <select
                aria-label="New circle from template"
                className="ml-auto hidden @min-[620px]:block max-w-28 bg-background rounded border p-1"
                value=""
                onChange={(e) =>
                  setStarter(CIRCLE_STARTERS.find((x) => x.id === e.target.value) ?? null)
                }
              >
                <option value="">Templates</option>
                {CIRCLE_STARTERS.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </div>
            {personal && (
              <PersonalWork
                key={pane + activeCircle.circleId}
                circle={activeCircle}
                mode={pane}
                back={() => setPane("chat")}
                open={openWork}
              />
            )}
            <div
              className={personal ? "hidden" : "flex flex-1 min-h-0 flex-col @min-[980px]:flex-row"}
            >
              <div
                className={
                  (pane === "chat" ? "flex" : "hidden @min-[980px]:flex") +
                  " flex-col flex-1 min-w-0 min-h-0"
                }
              >
                <CircleChat
                  key={activeCircle.circleId}
                  circle={activeCircle}
                  selfPubkey={status?.pubkey}
                  visible={personal ? false : pane === "chat" ? true : undefined}
                />
              </div>
              <div className={pane === "chat" || personal ? "hidden" : "contents"}>
                <CircleRightPane
                  key={activeCircle.circleId}
                  circle={activeCircle}
                  selfPubkey={status?.pubkey}
                  membersOnly={pane === "members"}
                />
              </div>
            </div>
          </div>
        ) : (
          <CirclesWelcome onStart={setStarter} onJoin={() => setShowInvite(true)} />
        )}
      </div>

      {showInvite && (
        <InvitePanel
          initialJoinCode={inviteJoinCode ?? undefined}
          onStartWithTemplate={() => {
            setShowInvite(false);
            setInviteJoinCode(null);
            setStarter(CIRCLE_STARTERS[0]);
          }}
          onClose={() => {
            setShowInvite(false);
            setInviteJoinCode(null);
          }}
        />
      )}
      {starter && <StartCircleDialog starter={starter} onClose={() => setStarter(null)} />}
    </div>
  );
}
