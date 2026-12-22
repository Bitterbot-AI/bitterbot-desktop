import type { ErrorShape } from "./protocol/index.js";

export type DedupeEntry = {
  chatBinding?: { sessionId: string; projectId?: string };
  sessionKey?: string;
  ts: number;
  ok: boolean;
  payload?: unknown;
  error?: ErrorShape;
};
