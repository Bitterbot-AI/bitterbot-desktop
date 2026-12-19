import { Users } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { useChatStore } from "../../stores/chat-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useProjectsStore } from "../../stores/projects-store";
import { reviewPublication, type PublicationPreview } from "../../stores/publication";
import { PublicationDialog } from "../circles/PublicationDialog";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
} from "../ui/dialog";

type Target = { circleId: string; name: string; status: string };
export function CopyToCircle({ text }: { text: string }) {
  const enabled = useGatewayStore(
    (s) =>
      s.status === "connected" &&
      s.hello?.features?.methods?.includes("circles.drafts.publishReviewed") &&
      (s.hello.auth
        ? s.hello.auth.scopes?.includes("operator.admin")
        : s.hello.features?.methods?.includes("sessions.search")),
  );
  const [open, setOpen] = useState(false);
  if (!enabled) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="Copy text to a Circle"
          title="Copy text to a Circle"
          className="rounded-md p-2 text-muted-foreground hover:bg-muted"
        >
          <Users className="size-4" />
        </button>
      </DialogTrigger>
      {open && <CopyEditor text={text} />}
    </Dialog>
  );
}
function CopyEditor({ text }: { text: string }) {
  const [body, setBody] = useState(text);
  const [circleId, select] = useState("");
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [notice, setNotice] = useState("");
  const [id] = useState(() => "copy-" + crypto.randomUUID());
  const [owner] = useState(() => ({
    client: useGatewayStore.getState().client,
    key: useChatStore.getState().sessionKey,
    project: useProjectsStore.getState().activeProjectId,
    text,
  }));
  const alive = useRef(false);
  const current = () =>
    alive.current &&
    owner.text === text &&
    owner.client === useGatewayStore.getState().client &&
    owner.key === useChatStore.getState().sessionKey &&
    owner.project === useProjectsStore.getState().activeProjectId;
  useEffect(() => {
    alive.current = true;
    const client = owner.client;
    if (client)
      void client
        .request<{ circles: Target[] }>("circles.list", {})
        .then((r) => setTargets(r.circles.filter((c) => c.status === "active")))
        .catch(() => setNotice("Circle list unavailable. Reconnect and reopen to retry."));
    return () => {
      alive.current = false;
    };
  }, [owner]);
  const prepare = async () => {
    if (busy || sent || !current() || !owner.client) return;
    const args = { circleId, draftId: id, text: body.trim() };
    setBusy(true);
    setNotice("");
    let submitted = false;
    try {
      const p = await owner.client.request<PublicationPreview>("circles.drafts.review", args);
      if (!current() || !p.handoff || !p.token || p.circleId !== circleId || p.text !== args.text)
        throw new Error();
      if (
        !(await reviewPublication({
          ...p,
          edited: body !== owner.text,
          removedLines: owner.text.split("\n").filter((l) => l.trim() && !body.includes(l.trim()))
            .length,
        })) ||
        !current()
      )
        return;
      submitted = true;
      const result = await owner.client.request<{ delivered?: string[]; failed?: unknown[] }>(
        "circles.drafts.publishReviewed",
        { ...args, token: p.token },
      );
      setSent(true);
      setNotice(
        "Published. Confirmed deliveries · " +
          (result.delivered?.length ?? 0) +
          ". Check the Circle for outstanding receipts.",
      );
    } catch {
      setNotice(
        submitted
          ? "Publication unconfirmed. Check the Circle before retrying."
          : "Review unavailable. Check the Circle and its assistant settings, then retry.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogTitle>Prepare a private copy</DialogTitle>
      <DialogDescription>
        Edit or remove lines before review. Only this text will go to the Circle. Files, source
        access and conversation history stay behind.
      </DialogDescription>
      <select
        aria-label="Destination Circle"
        className="border rounded-md p-2 max-w-full bg-background"
        value={circleId}
        disabled={busy || sent}
        onChange={(e) => select(e.target.value)}
      >
        <option value="">
          {targets === null
            ? "Loading Circles…"
            : targets.length
              ? "Choose a Circle"
              : "No active Circles"}
        </option>
        {targets?.map((c) => (
          <option key={c.circleId} value={c.circleId}>
            {c.name} · {c.circleId.slice(0, 8)}
          </option>
        ))}
      </select>
      <textarea
        aria-label="Text to share"
        className="border p-3 min-w-0 rounded-md text-sm"
        value={body}
        rows={8}
        disabled={busy || sent}
        onChange={(e) => setBody(e.target.value)}
      />
      <p className="text-xs">
        {body.trim().length} / 4,000 characters ·{" "}
        {text.split("\n").filter((l) => l.trim() && !body.includes(l.trim())).length} original lines
        changed or removed
      </p>
      {notice && <p role="status">{notice}</p>}
      <DialogFooter>
        <Button
          disabled={busy || sent || !circleId || !body.trim() || body.trim().length > 4000}
          onClick={() => void prepare()}
        >
          Review audience and text
        </Button>
      </DialogFooter>
      <PublicationDialog circleId={circleId} />
    </DialogContent>
  );
}
