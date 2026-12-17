import { create } from "zustand";
import { acceptsDocument, readDocument, textLimit, type TextDocument } from "../lib/documents";
import {
  isSupportedImage,
  MAX_SOURCE_BYTES,
  prepareImage,
  type PreparedImage,
} from "../lib/image-prepare";

/** Most images one message may carry. */
export const MAX_ATTACHMENTS = 20;
/**
 * Bytes of prepared images one message may carry. The gateway caps a frame at
 * 8 MiB and base64 adds a third, so this is what fits with room for the text.
 */
export const MAX_MESSAGE_BYTES = 5_000_000;

export interface ComposerAttachment {
  id: string;
  name: string;
  status: "preparing" | "ready" | "error";
  /** Why it was not attached; set when `status` is "error". */
  error?: string;
  /** Present once ready. */
  image?: PreparedImage;
  document?: TextDocument;
}

interface AttachmentState {
  /** Images waiting in each conversation's composer. */
  items: Record<string, ComposerAttachment[]>;
  add: (sessionKey: string, files: File[]) => Promise<void>;
  remove: (sessionKey: string, id: string) => void;
  /** Empty a conversation's composer and hand back what was ready to send. */
  take: (sessionKey: string) => ComposerAttachment[];
  /** Put attachments back, for a send that failed. */
  restore: (sessionKey: string, attachments: ComposerAttachment[]) => void;
}

let counter = 0;
const nextId = () => `att-${++counter}`;

const EMPTY: ComposerAttachment[] = [];

export function selectAttachments(sessionKey: string) {
  return (s: AttachmentState) => s.items[sessionKey] ?? EMPTY;
}

function readyBytes(list: ComposerAttachment[]): number {
  return list.reduce((sum, a) => sum + (a.status === "ready" ? (a.image?.size ?? 0) : 0), 0);
}

export const useAttachmentStore = create<AttachmentState>((set, get) => {
  const update = (sessionKey: string, fn: (list: ComposerAttachment[]) => ComposerAttachment[]) =>
    set((s) => {
      const next = fn(s.items[sessionKey] ?? EMPTY);
      const { [sessionKey]: _previous, ...rest } = s.items;
      return { items: next.length > 0 ? { ...rest, [sessionKey]: next } : rest };
    });

  return {
    items: {},

    add: async (sessionKey, files) => {
      const pending: Array<{ id: string; file: File }> = [];
      update(sessionKey, (list) => {
        const next = [...list];
        let held = next.filter((a) => a.status !== "error").length;
        for (const file of files) {
          const id = nextId();
          const reject = (error: string) =>
            next.push({ id, name: file.name, status: "error", error });
          if (!isSupportedImage(file) && !acceptsDocument(file.name)) {
            reject(
              "Only PNG, JPEG, WebP, GIF, CSV, PDF, TXT, Markdown, DOCX and XLSX files are supported.",
            );
          } else if (file.size > MAX_SOURCE_BYTES) {
            reject("Larger than 25 MB.");
          } else if (held >= MAX_ATTACHMENTS) {
            reject(`A message holds up to ${MAX_ATTACHMENTS} files.`);
          } else {
            held += 1;
            next.push({ id, name: file.name, status: "preparing" });
            pending.push({ id, file });
          }
        }
        return next;
      });

      // One at a time: decoding several large photos at once is heavy.
      for (const { id, file } of pending) {
        let result: Partial<ComposerAttachment>;
        try {
          if (acceptsDocument(file.name)) {
            const document = await readDocument(file);
            const length = (get().items[sessionKey] ?? EMPTY).reduce(
              (n, a) => n + (a.document?.text.length ?? 0),
              document.text.length,
            );
            result =
              length > textLimit
                ? {
                    status: "error",
                    error: "Documents exceed 64,000 characters together. Send separately.",
                  }
                : { status: "ready", document };
          } else {
            const image = await prepareImage(file);
            const others = (get().items[sessionKey] ?? EMPTY).filter((a) => a.id !== id);
            result =
              readyBytes(others) + image.size > MAX_MESSAGE_BYTES
                ? { status: "error", error: "No room left in this message. Send it separately." }
                : { status: "ready", image };
          }
        } catch (err) {
          result = {
            status: "error",
            error: err instanceof Error ? err.message : "This image could not be read.",
          };
        }
        // Removed while it was being prepared: the map finds nothing to change.
        update(sessionKey, (list) => list.map((a) => (a.id === id ? { ...a, ...result } : a)));
      }
    },

    remove: (sessionKey, id) => update(sessionKey, (list) => list.filter((a) => a.id !== id)),

    take: (sessionKey) => {
      const ready = (get().items[sessionKey] ?? EMPTY).filter((a) => a.status === "ready");
      update(sessionKey, () => []);
      return ready;
    },

    restore: (sessionKey, attachments) => update(sessionKey, (list) => [...attachments, ...list]),
  };
});
