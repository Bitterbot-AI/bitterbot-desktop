import { CircleAlert, LoaderCircle, X } from "lucide-react";
import { cn } from "../../lib/utils";
import { selectAttachments, useAttachmentStore } from "../../stores/attachment-store";
import { useDraftStore } from "../../stores/draft-store";
import { DocumentCard } from "./DocumentCard";

/**
 * The images waiting in the composer, above the text. Each has a thumbnail
 * and a remove control. One that could not be attached stays, with the
 * reason, until it is removed or the message is sent without it.
 */
export function ComposerAttachments({ sessionKey }: { sessionKey: string }) {
  const attachments = useAttachmentStore(selectAttachments(sessionKey));
  const remove = useAttachmentStore((s) => s.remove);
  if (attachments.length === 0) return null;

  return (
    <ul
      aria-label="Attachments"
      className="max-h-[18dvh] overflow-y-auto flex flex-wrap items-start gap-2 px-3 pt-3"
    >
      {attachments.map((a) => (
        <li
          key={a.id}
          className={cn(
            "relative flex max-w-full items-center gap-2 rounded-xl border bg-canvas",
            a.status === "error"
              ? "max-w-[360px] border-danger/40 py-1.5 pl-2.5 pr-8"
              : "border-line",
          )}
        >
          {a.status === "error" ? (
            <>
              <CircleAlert className="size-4 shrink-0 text-danger" strokeWidth={1.75} />
              <span className="min-w-0 text-sm">
                <span className="block truncate text-ink">{a.name}</span>
                <span role="alert" className="block text-ink-secondary">
                  Not attached. {a.error}
                </span>
              </span>
            </>
          ) : a.document ? (
            <DocumentCard
              doc={a.document}
              restore={() => {
                const drafts = useDraftStore.getState();
                drafts.setDraft(
                  sessionKey,
                  [drafts.drafts[sessionKey], a.document?.text].filter(Boolean).join("\n\n"),
                );
                remove(sessionKey, a.id);
              }}
            />
          ) : a.image ? (
            <>
              <img
                src={`data:${a.image.mimeType};base64,${a.image.data}`}
                alt={a.name}
                title={a.name}
                className="size-10 rounded-xl object-cover"
              />
              <span className="max-w-32 truncate pr-3 text-xs">{a.name}</span>
            </>
          ) : (
            <span
              role="status"
              aria-label={`Preparing ${a.name}`}
              className="grid size-14 place-items-center text-ink-muted"
            >
              <LoaderCircle className="size-[18px] animate-spin" strokeWidth={1.75} />
            </span>
          )}
          <button
            type="button"
            onClick={() => remove(sessionKey, a.id)}
            aria-label={`Remove ${a.name}`}
            title="Remove"
            className={cn(
              "absolute grid size-6 place-items-center rounded-full transition-colors",
              a.status === "error"
                ? "right-1.5 top-1.5 text-ink-secondary hover:bg-hover hover:text-ink"
                : "-right-1.5 -top-1.5 border border-line bg-raised text-ink-secondary hover:text-ink",
            )}
          >
            <X className="size-3" strokeWidth={2} />
          </button>
        </li>
      ))}
    </ul>
  );
}
