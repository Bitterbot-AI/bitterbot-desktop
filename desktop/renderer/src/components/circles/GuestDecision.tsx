import { Check, Copy, LockKeyhole, UserRoundPlus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCirclesStore, type CanvasCard, type Circle } from "../../stores/circles-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";

type View = {
  host: boolean;
  paused: boolean;
  reason: string | null;
  binding: string;
  question: string;
  options: string[];
  count: number;
  inviter: string;
  tickets: {
    id: string;
    reference: string | null;
    expires: number;
    state: string;
    approval: boolean;
  }[];
  answers: { id: string; name: string; choice: number; hidden: boolean; reported: boolean }[];
};
type Result = {
  view: View;
  issuedId?: string;
  link?: string;
  qrPngBase64?: string;
  local: boolean;
};
const quiet = "rounded-lg px-3 py-2 border font-medium hover:bg-muted disabled:opacity-50";
const primary =
  "bg-circle-you text-circle-you-fg font-medium px-4 rounded-xl min-h-11 disabled:opacity-50";
const states: Record<string, string> = {
  waiting: "Waiting for approval",
  open: "Unused",
  claimed: "Opened",
  approved: "Approved",
  stale: "Question or audience changed",
};

export function GuestDecision({
  circle,
  card,
  closed,
}: {
  circle: Circle;
  card: CanvasCard;
  closed: boolean;
}) {
  const enabled = useCirclesStore((s) => s.status?.guestLinks);
  const host = circle.members.some((m) => m.isSelf && m.role === "creator");
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState<number>();
  if (
    enabled === undefined ||
    ((!enabled || !host || closed) && !card.guestResponses && !count && !open)
  )
    return null;
  const total = count ?? card.guestResponses ?? 0;
  return (
    <>
      <button
        type="button"
        className="ml-1 inline-flex items-center gap-1.5 rounded-lg text-circle-you font-medium px-2 py-2 hover:bg-muted"
        onClick={() => setOpen(true)}
      >
        <UserRoundPlus className="size-4" />
        {host && enabled && !closed ? "Ask a guest" : "Guest responses"}
        {total ? " · " + total : ""}
      </button>
      {open && (
        <GuestDialog
          circleId={circle.circleId}
          cardId={card.cardId}
          enabled={enabled}
          close={() => setOpen(false)}
          onCount={setCount}
        />
      )}
    </>
  );
}

function GuestDialog({
  circleId,
  cardId,
  enabled,
  close,
  onCount,
}: {
  circleId: string;
  cardId: string;
  enabled: boolean;
  close: () => void;
  onCount: (n: number) => void;
}) {
  const request = useGatewayStore((s) => s.request);
  const [result, setResult] = useState<Result>();
  const [link, setLink] = useState<{ url: string; qr?: string; id: string }>();
  const [approval, setApproval] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const seq = useRef(0);
  const loading = useRef(false);
  const previous = useRef("");
  const run = useCallback(
    async (action: string, params: Record<string, unknown> = {}) => {
      if (loading.current) return;
      const write = action !== "inspect";
      loading.current = write;
      const n = ++seq.current;
      if (write) setBusy(true);
      try {
        const r = await request<Result>("circles.guests", { circleId, cardId, action, ...params });
        if (n !== seq.current) return;
        setError("");
        if (previous.current && previous.current !== r.view.binding) {
          setLink(undefined);
          setApproval(true);
          setConfirm(false);
          setError("The question or audience changed. Review the preview again.");
        }
        previous.current = r.view.binding;
        setResult(r);
        onCount(r.view.answers.length);
        if (r.link) {
          const t = r.view.tickets.find((ticket) => ticket.id === r.issuedId);
          if (t) setLink({ url: r.link, qr: r.qrPngBase64, id: t.id });
          setCopied(false);
          setApproval(true);
          setConfirm(false);
        } else
          setLink((old) =>
            old && r.view.tickets.some((t) => t.id === old.id && t.state === "open")
              ? old
              : undefined,
          );
      } catch (e) {
        if (n === seq.current) setError(String(e));
      } finally {
        if (n === seq.current) {
          loading.current = false;
          setBusy(false);
        }
      }
    },
    [request, circleId, cardId, onCount],
  );
  useEffect(() => {
    void run("inspect");
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void run("inspect");
    }, 5000);
    return () => {
      clearInterval(timer);
      seq.current++;
    };
  }, [run]);
  const v = result?.view;
  return (
    <Dialog
      open
      onOpenChange={(value) => {
        if (!value && !busy) close();
      }}
    >
      <DialogContent className="max-w-lg w-[calc(100%-1rem)] max-h-[90dvh] overflow-y-auto [overflow-wrap:anywhere]">
        <DialogHeader>
          <DialogTitle>{v?.host && enabled ? "Ask a guest" : "Guest responses"}</DialogTitle>
          <DialogDescription>
            One decision, no account. Guests never join the circle or count toward the member vote.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        {!v && !error && <p role="status">Loading decision…</p>}
        {v && (
          <div className="space-y-4 text-sm">
            {v.host && enabled && (
              <>
                {v.reason ? (
                  <p className="rounded-lg p-3 bg-muted">{v.reason}</p>
                ) : (
                  <>
                    <div className="rounded-xl border bg-muted/30 p-4 space-y-2">
                      <div className="text-xs font-semibold text-circle-you flex items-center gap-2">
                        <LockKeyhole className="size-4" />
                        Guest preview · From {v.inviter}
                      </div>
                      <h3 className="font-semibold">{v.question}</h3>
                      <ul className="space-y-1">
                        {v.options.map((o) => (
                          <li className="border bg-background rounded-lg px-3 py-2" key={o}>
                            {o}
                          </li>
                        ))}
                      </ul>
                      <p className="text-xs text-muted-foreground">
                        Guests may pass. Responses go to {v.count} current{" "}
                        {v.count === 1 ? "member" : "members"}. No chat, votes or member list is
                        shared.
                      </p>
                    </div>
                    {result.local && (
                      <p className="text-xs">
                        Local test link · Open it in another browser on this computer. It won’t work
                        on a phone.
                      </p>
                    )}
                    {link ? (
                      <div className="space-y-2">
                        <p className="font-medium">Send privately to one person</p>
                        <input
                          className="block w-full rounded-lg border p-2 text-xs bg-background"
                          readOnly
                          value={link.url}
                          aria-label="Single-use guest link"
                          onFocus={(e) => e.target.select()}
                        />
                        <button
                          className={primary + " inline-flex gap-2 items-center"}
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(link.url);
                              setCopied(true);
                            } catch {
                              setError("Select the link above to copy it.");
                            }
                          }}
                        >
                          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                          {copied ? "Copied" : "Copy link"}
                        </button>
                        <button className="ml-3 underline" onClick={() => setLink(undefined)}>
                          Done
                        </button>
                        {link.qr && !result.local && (
                          <details>
                            <summary>Show QR code</summary>
                            <img
                              className="w-56 mx-auto"
                              alt="Guest link QR code"
                              src={"data:image/png;base64," + link.qr}
                            />
                          </details>
                        )}
                        <p className="text-xs text-muted-foreground">
                          Copy it now. You can revoke it later or issue a replacement.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <label className="flex gap-2 items-start">
                          <input
                            type="checkbox"
                            checked={approval}
                            onChange={(e) => {
                              setApproval(e.target.checked);
                              setConfirm(false);
                            }}
                            className="mt-1"
                          />
                          Approve this guest before revealing the question
                        </label>
                        {!approval && (
                          <label className="flex gap-2 items-start">
                            <input
                              type="checkbox"
                              checked={confirm}
                              onChange={(e) => setConfirm(e.target.checked)}
                              className="mt-1"
                            />
                            This question is safe to forward. The first person with the link can
                            answer.
                          </label>
                        )}
                        <button
                          className={primary + " w-full"}
                          disabled={busy || (!approval && !confirm)}
                          onClick={() =>
                            void run("issue", {
                              binding: v.binding,
                              approval,
                              forwardable: confirm,
                            })
                          }
                        >
                          Create single-use link
                        </button>
                        <p className="text-xs text-muted-foreground">
                          Valid for 24 hours or until the poll closes or changes. Keep this node
                          running. Nothing is sent automatically.
                        </p>
                      </div>
                    )}
                  </>
                )}
                {!!v.tickets.length && (
                  <section className="space-y-2">
                    <h3 className="font-medium">Guest links</h3>
                    {v.tickets.map((t) => (
                      <div key={t.id} className="border rounded-xl p-3 text-xs space-y-2">
                        <p>
                          <b>{states[t.state]}</b> · {t.reference ?? t.id.slice(-8)} · Expires{" "}
                          {new Date(t.expires).toLocaleString()}
                        </p>
                        {t.state === "waiting" && (
                          <p>Confirm the reference with the person you invited before approving.</p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {t.state === "waiting" && (
                            <button
                              className={primary}
                              disabled={busy || !!v.reason}
                              onClick={() =>
                                void run("approve", {
                                  id: t.id,
                                  binding: v.binding,
                                  reference: t.reference,
                                })
                              }
                            >
                              Approve access
                            </button>
                          )}
                          <button
                            className={quiet}
                            disabled={busy}
                            onClick={() => void run("revoke", { id: t.id })}
                          >
                            Revoke
                          </button>
                        </div>
                      </div>
                    ))}
                  </section>
                )}
              </>
            )}
            <section className="space-y-2 border-t pt-3">
              <h3 className="font-semibold">Guest responses · {v.answers.length}</h3>
              {!v.answers.length && <p className="text-muted-foreground">No guest answers yet.</p>}
              {v.answers.map((a) => (
                <div key={a.id} className="rounded-xl border p-3 space-y-2">
                  {a.hidden ? (
                    <p>{a.reported ? "Flagged on this node" : "Hidden on this node"}</p>
                  ) : (
                    <>
                      <p className="text-xs">
                        <b>{a.name || "Guest"} · Guest</b> · Self-reported name · via host
                      </p>
                      <p>{a.choice === -1 ? "Passed" : v.options[a.choice]}</p>
                    </>
                  )}
                  <div className="flex flex-wrap gap-3 text-xs">
                    <button
                      className="underline"
                      onClick={() => void run(a.hidden ? "restore" : "hide", { id: a.id })}
                    >
                      {a.hidden ? "Show" : "Hide"}
                    </button>
                    {!a.hidden && (
                      <button
                        className="underline"
                        onClick={() => void run("report", { id: a.id })}
                      >
                        Report locally
                      </button>
                    )}
                    {v.host && !a.hidden && (
                      <button className="underline" onClick={() => void run("block", { id: a.id })}>
                        Block session
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </section>
            {v.host && enabled && (
              <details className="text-xs border-t pt-3">
                <summary>Guest access on this node</summary>
                <p className="my-2">
                  Pausing revokes outstanding guest links in every circle. Existing shared responses
                  remain.
                </p>
                <button
                  disabled={busy}
                  className={quiet}
                  onClick={() => void run(v.paused ? "resume" : "pause")}
                >
                  {v.paused ? "Resume guest links" : "Pause and revoke all links"}
                </button>
              </details>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
