import { create } from "zustand";

/**
 * What a person left behind in each conversation: the unsent text and where
 * they were reading. Switching away and back restores both. Text stays in
 * this window unless the owner explicitly enables local draft recovery.
 */
export type ReadingAnchor = { signature: string; fraction: number };
interface DraftState {
  anchors: Record<string, ReadingAnchor>;
  selection: Record<string, [number, number]>;
  rememberSelection: (key: string, start: number, end: number) => void;
  reviewOnly: Record<string, boolean>;
  setReviewOnly: (key: string, value: boolean) => void;
  draftOnly: Record<string, boolean>;
  setDraftOnly: (key: string, value: boolean) => void;
  drafts: Record<string, string>;
  /** Distance from the top of the transcript, in pixels, per conversation. */
  scroll: Record<string, number>;
  setDraft: (sessionKey: string, text: string) => void;
  setScroll: (sessionKey: string, top: number, anchor?: ReadingAnchor) => void;
  /** Forget a conversation, for example once it is deleted. */
  forget: (sessionKey: string) => void;
}

/** Enough to cover a working session without growing forever. */
const MAX_REMEMBERED = 50;

function bounded<T>(record: Record<string, T>): Record<string, T> {
  const entries = Object.entries(record);
  return entries.length <= MAX_REMEMBERED
    ? record
    : Object.fromEntries(entries.slice(entries.length - MAX_REMEMBERED));
}

export const useDraftStore = create<DraftState>((set) => ({
  selection: {},
  rememberSelection: (key, start, end) =>
    set((s) => ({ selection: bounded<[number, number]>({ ...s.selection, [key]: [start, end] }) })),
  reviewOnly: {},
  setReviewOnly: (key, value) =>
    set((s) => ({
      draftOnly: { ...s.draftOnly, [key]: true },
      reviewOnly: { ...s.reviewOnly, [key]: value },
    })),
  draftOnly: {},
  setDraftOnly: (key, value) =>
    set((s) => ({
      draftOnly: { ...s.draftOnly, [key]: value },
      reviewOnly: value ? s.reviewOnly : { ...s.reviewOnly, [key]: false },
    })),
  drafts: {},
  scroll: {},
  anchors: {},
  setDraft: (sessionKey, text) =>
    set((s) => {
      const { [sessionKey]: _previous, ...rest } = s.drafts;
      // Re-inserting keeps the most recently edited draft last, so the bound
      // drops the oldest one.
      return { drafts: text ? bounded({ ...rest, [sessionKey]: text }) : rest };
    }),
  setScroll: (sessionKey, top, anchor) =>
    set((s) => {
      const { [sessionKey]: _previous, ...rest } = s.scroll;
      const { [sessionKey]: _old, ...anchors } = s.anchors;
      return {
        scroll: bounded({ ...rest, [sessionKey]: top }),
        anchors: anchor ? bounded({ ...anchors, [sessionKey]: anchor }) : anchors,
      };
    }),
  forget: (sessionKey) =>
    set((s) => {
      const { [sessionKey]: _draft, ...drafts } = s.drafts;
      const { [sessionKey]: _scroll, ...scroll } = s.scroll;
      const { [sessionKey]: _old, ...selection } = s.selection;
      const { [sessionKey]: _anchor, ...anchors } = s.anchors;
      const { [sessionKey]: _mode, ...draftOnly } = s.draftOnly;
      const { [sessionKey]: _review, ...reviewOnly } = s.reviewOnly;
      return { draftOnly, reviewOnly, drafts, scroll, selection, anchors };
    }),
}));
