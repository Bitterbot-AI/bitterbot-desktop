import { useRef, useState } from "react";
import { useCirclesStore } from "../../stores/circles-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import type { CircleStarter } from "./circle-starters";

export function StartCircleDialog({
  starter,
  onClose,
}: {
  starter: CircleStarter;
  onClose: () => void;
}) {
  const request = useGatewayStore((s) => s.request);
  const refreshList = useCirclesStore((s) => s.refreshList);
  const selectCircle = useCirclesStore((s) => s.selectCircle);
  const loadCirclePanes = useCirclesStore((s) => s.loadCirclePanes);
  const setNotice = useCirclesStore((s) => s.setNotice);
  const [name, setName] = useState(starter.name);
  const [text, setText] = useState(starter.text);
  const [circleId, setCircleId] = useState<string | null>(null);
  const [cardId] = useState(() => crypto.randomUUID());
  const [ready, setReady] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Synchronous lock covers double clicks before React commits the busy state.
  const inFlight = useRef(false);

  const openCircle = async (id: string) => {
    const result = await refreshList();
    if (!result.ok)
      throw new Error(
        "Your circle is saved, but the list could not refresh. Try opening it again.",
      );
    if (!useCirclesStore.getState().circles.some((circle) => circle.circleId === id)) {
      throw new Error(
        "Your circle was saved but is not in the refreshed list yet. Try opening it again.",
      );
    }
    selectCircle(id);
    // refreshList may already have auto-selected the first circle. In that
    // case selectCircle only refreshes messages, so load the saved canvas too.
    loadCirclePanes(id);
    setNotice(
      "Circle ready. Edit the canvas, ask your agent for a draft, or invite someone from the members pane.",
    );
    onClose();
  };

  const start = async () => {
    if (inFlight.current || uncertain || !name.trim() || !text.trim()) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    let target = circleId;
    try {
      if (!target) {
        try {
          const result = await request<{ circleId: string }>("circles.create", {
            name: name.trim(),
          });
          if (typeof result.circleId !== "string" || !result.circleId.trim()) {
            throw new Error("The gateway did not confirm the new circle.");
          }
          target = result.circleId;
          setCircleId(target);
        } catch {
          // A lost response may still have created the circle. Do not blindly
          // repeat this non-idempotent call and leave duplicate rooms behind.
          setUncertain(true);
          setError(
            "Could not confirm creation. Check your circles before starting again; the circle may already be saved.",
          );
          return;
        }
      }
      if (!ready) {
        await request("circles.canvas.put", {
          circleId: target,
          cardId,
          cardType: starter.cardType,
          title: starter.cardTitle,
          text: text.trim(),
        });
        setReady(true);
      }
      await openCircle(target);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const checkCircles = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const result = await refreshList();
      if (!result.ok) {
        setError("Could not load your circles. Check the gateway connection and try again.");
        return;
      }
      const activeId = useCirclesStore.getState().activeCircleId;
      if (activeId) loadCirclePanes(activeId);
      setNotice("Check the circle list for your saved circle before creating another.");
      onClose();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !inFlight.current) onClose();
      }}
    >
      <DialogContent className="max-w-xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Start a {starter.name.toLowerCase()}</DialogTitle>
          <DialogDescription>
            Make this starter yours. Your circle begins with just you and an editable canvas card.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void start();
          }}
          className="space-y-4"
        >
          <label className="block space-y-1.5 text-sm font-medium">
            <span>Circle name</span>
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              required
              disabled={busy || !!circleId || uncertain}
              className="w-full rounded-md border bg-background px-3 py-2 font-normal disabled:opacity-60"
            />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            <span>
              {starter.cardType === "study" ? "Guide sections — one per line" : "Starting brief"}
            </span>
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              required
              disabled={busy || !!circleId || uncertain}
              rows={10}
              className="w-full resize-y rounded-md border bg-background px-3 py-2 text-sm font-normal disabled:opacity-60"
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Invite members later from this circle. They will be able to see its shared content.
          </p>
          {error && (
            <div
              role="alert"
              className="space-y-1 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm"
            >
              {circleId && !ready && (
                <p className="font-medium">
                  Your circle is saved. Its starter still needs to be added.
                </p>
              )}
              <p>{error}</p>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              {circleId ? "Close" : "Cancel"}
            </Button>
            {uncertain ? (
              <Button type="button" disabled={busy} onClick={() => void checkCircles()}>
                {busy ? "Checking…" : "Check circles"}
              </Button>
            ) : (
              <Button type="submit" disabled={busy || !name.trim() || !text.trim()}>
                {busy
                  ? "Preparing circle…"
                  : ready
                    ? "Open circle"
                    : circleId
                      ? "Retry starter"
                      : "Create circle"}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
