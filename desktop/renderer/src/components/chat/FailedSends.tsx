import { useChatStore } from "../../stores/chat-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useModelsStore } from "../../stores/models-store";
import {
  useOutbox,
  checkDelivery,
  deliver,
  discardAttempt,
  editAttempt,
  sameContext,
} from "../../stores/outbox";

export function FailedSends({ draftBusy }: { draftBusy: boolean }) {
  const key = useChatStore((s) => s.sessionKey);
  const connected = useGatewayStore((s) => s.status === "connected");
  const active = useChatStore((s) => s.activeRun);
  useModelsStore((s) => s.sessionModels[key]);
  const rows = useOutbox((s) => s.attempts).filter(
    (a) => a.session === key && a.status !== "sending",
  );
  if (!rows.length) return null;
  return (
    <div className="mx-auto max-h-[25dvh] w-full max-w-[800px] overflow-y-auto">
      {rows.map((a) => (
        <div className="mb-2 break-words rounded-xl bg-warning-soft p-3 text-sm" key={a.id}>
          <p role="alert" className="font-medium">
            {a.status === "failed" ? "Message was not sent" : "Delivery unconfirmed"}
          </p>
          <p className="whitespace-pre-wrap">{a.text}</p>
          {a.attachments.map((f) => (
            <span key={f.id} className="mr-2">
              {f.name}
            </span>
          ))}
          <p className="text-xs">{a.error}</p>
          <div className="mt-2 flex flex-wrap gap-3 font-medium">
            {a.status === "failed" && sameContext(a) && (
              <button disabled={!connected || !!active} onClick={() => void deliver(a)}>
                Retry
              </button>
            )}
            {a.status !== "failed" && (
              <button
                disabled={!connected || a.status === "checking"}
                onClick={() => void checkDelivery(a)}
              >
                Check delivery
              </button>
            )}
            <button
              disabled={draftBusy}
              title={
                draftBusy
                  ? "Finish the current draft before editing this one"
                  : "Restore in composer"
              }
              onClick={() => editAttempt(a)}
            >
              Edit
            </button>
            <button onClick={() => discardAttempt(a.id)}>Discard</button>
          </div>
        </div>
      ))}
    </div>
  );
}
