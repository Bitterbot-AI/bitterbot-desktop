import type { ErrorShape } from "./protocol/index.js";

export type DedupeEntry = {
  sessionKey?: string;
  ts: number;
  ok: boolean;
  payload?: unknown;
  error?: ErrorShape;
};
