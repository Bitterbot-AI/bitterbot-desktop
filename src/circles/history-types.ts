/** Wire-safe projection. No DB, credentials, raw envelopes, or transport errors. */
export type HistoryReason =
  | "unreachable"
  | "outdated_peer"
  | "rate_limited"
  | "expired"
  | "invalid"
  | "membership";
export type HistoryState = "pending" | "waiting" | "limited" | "checked";
export type CircleHistoryStatus = {
  state: HistoryState;
  applied: number;
  updatedAt: number;
  reason: HistoryReason | null;
};
