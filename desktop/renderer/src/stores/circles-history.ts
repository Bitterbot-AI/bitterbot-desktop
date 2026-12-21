import type { StoreApi } from "zustand";
import {
  HISTORY_PAGE,
  mergeMessages,
  type CircleMessage,
  type CirclesState,
  type MessageAnnotations,
} from "./circles-types";
export function historyActions(
  set: StoreApi<CirclesState>["setState"],
  get: StoreApi<CirclesState>["getState"],
  request: <T>(method: string, params?: unknown) => Promise<T>,
): Pick<CirclesState, "markRead" | "loadMessages" | "loadOlderMessages"> {
  // Older messages may have arrived after this tab paged to the beginning.
  // Remember only the progress counter, never conversation text.
  const revisions = new Map<string, number>();
  return {
    markRead: (circleId) => {
      // Optimistically clear the badge AND bump the local read marker — the
      // next selectCircle freeze must see this visit, not the pre-visit marker
      // the 45s-stale circles.list still carries. readSyncByCircle records the
      // act so refreshList can guard against a racing/stale list resurrecting
      // the badge, and the persist retries a couple of times instead of one
      // swallowed fire-and-forget (d638276 review #5).
      const now = Date.now();
      set((s) => ({
        readSyncByCircle: { ...s.readSyncByCircle, [circleId]: now },
        circles: s.circles.map((c) =>
          c.circleId === circleId
            ? { ...c, unread: 0, lastReadAt: Math.max(c.lastReadAt ?? 0, now) }
            : c,
        ),
      }));
      const push = (attempt: number) => {
        void request("circles.markRead", { circleId }).catch(() => {
          if (attempt < 3) setTimeout(() => push(attempt + 1), attempt * 5000);
        });
      };
      push(1);
    },

    loadMessages: async (circleId) => {
      try {
        const res = await request<{
          messages: CircleMessage[];
          annotations?: MessageAnnotations;
          chatRevision?: number;
        }>("circles.messages", { circleId });
        // The server returns the recent window newest-first (DESC LIMIT); the
        // chat renders chronologically, so store it oldest-first — newest lands
        // at the bottom of the thread under the auto-scroll. MERGE with what's
        // already loaded instead of replacing: older pages fetched via
        // loadOlderMessages must survive the 20s poll. The fresh window wins on
        // id collisions (tombstones, delivery-status flips).
        const window = [...(res.messages ?? [])].toReversed();
        const changed =
          typeof res.chatRevision === "number" &&
          revisions.has(circleId) &&
          res.chatRevision !== revisions.get(circleId);
        if (typeof res.chatRevision === "number") revisions.set(circleId, res.chatRevision);
        set((s) => {
          const prevMsgs = s.messagesByCircle[circleId] ?? [];
          const nextMsgs = mergeMessages(prevMsgs, window);
          // Annotation reference stability: idle polls return equal content in
          // fresh objects; keep the old reference so subscribers don't re-render.
          const nextAnn = res.annotations ?? { reactions: {}, pins: [] };
          const prevAnn = s.annotationsByCircle[circleId];
          const annChanged = !prevAnn || JSON.stringify(prevAnn) !== JSON.stringify(nextAnn);
          if (!changed && nextMsgs === prevMsgs && !annChanged && circleId in s.messagesByCircle)
            return s;
          return {
            ...(changed
              ? { historyExhaustedByCircle: { ...s.historyExhaustedByCircle, [circleId]: false } }
              : {}),
            messagesByCircle: { ...s.messagesByCircle, [circleId]: nextMsgs },
            annotationsByCircle: {
              ...s.annotationsByCircle,
              [circleId]: annChanged ? nextAnn : prevAnn,
            },
          };
        });
      } catch (err) {
        // Never leave the timeline on the skeleton forever: an unloaded circle
        // whose fetch failed degrades to an honest empty state + the notice.
        set((s) => ({
          notice: String(err),
          noticeLevel: "error" as const,
          messagesByCircle: s.messagesByCircle[circleId]
            ? s.messagesByCircle
            : { ...s.messagesByCircle, [circleId]: [] },
        }));
      }
    },

    loadOlderMessages: async (circleId) => {
      const s = get();
      if (s.historyExhaustedByCircle[circleId]) return 0;
      const existing = s.messagesByCircle[circleId] ?? [];
      const oldest = existing[0];
      if (!oldest) return 0;
      const PAGE = HISTORY_PAGE;
      try {
        const res = await request<{ messages: CircleMessage[] }>("circles.messages", {
          circleId,
          // Keyset cursor: ts + id tiebreak, so a burst sharing the boundary
          // millisecond is never skipped (review a324d9d #1).
          before: oldest.createdAt,
          beforeId: oldest.messageId,
          limit: PAGE,
        });
        const page = [...(res.messages ?? [])].toReversed();
        let added = 0;
        set((st) => {
          const current = st.messagesByCircle[circleId] ?? [];
          const merged = mergeMessages(current, page);
          added = merged.length - current.length;
          return {
            messagesByCircle: { ...st.messagesByCircle, [circleId]: merged },
            // A short page means the top of history. An older gateway ignores
            // `before` and echoes the recent window (all duplicates, added=0) —
            // treat that as exhausted too, or the button becomes a no-op loop.
            historyExhaustedByCircle: {
              ...st.historyExhaustedByCircle,
              [circleId]:
                page.length < PAGE || added === 0
                  ? true
                  : (st.historyExhaustedByCircle[circleId] ?? false),
            },
          };
        });
        return added;
      } catch (err) {
        // A transient RPC failure is NOT the top of history — latching
        // exhausted here would permanently hide the affordance (review #5).
        set({ notice: String(err), noticeLevel: "error" });
        return 0;
      }
    },
  };
}
