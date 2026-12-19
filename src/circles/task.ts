import type { DatabaseSync } from "node:sqlite";

// A signed heartbeat is a compatibility hint only. Forget it on restart or
// after a day, so an offline owner is never reported as definitely compatible.
const versions = new WeakMap<
  DatabaseSync,
  Map<string, { version: number; seen: number; guests: boolean }>
>();
export function observeWorkVersion(
  db: DatabaseSync,
  key: string,
  version: unknown,
  now: number,
  guests?: unknown,
) {
  const peers =
    versions.get(db) ?? new Map<string, { version: number; seen: number; guests: boolean }>();
  peers.set(key, { version: version === 1 ? 1 : 0, seen: now, guests: guests === 1 });
  versions.set(db, peers);
}
export function supportsGuestAnswers(db: DatabaseSync, key: string) {
  const hint = versions.get(db)?.get(key);
  return !!hint?.guests && Date.now() - hint.seen < 86400000;
}
export function peerWorkVersion(db: DatabaseSync, key: string) {
  const hint = versions.get(db)?.get(key);
  return hint && Date.now() - hint.seen < 86400000 ? hint.version : null;
}

/** Serialized on a signed task card. The assignee is a public member key, never a local petname. */
export type CircleTask = {
  owner: string | null;
  due: string | null;
  done: boolean;
  remind: boolean;
  /** Offers require a separate response signed by the proposed owner. */
  offer?: true;
};
export function parseTask(raw: unknown): CircleTask | undefined {
  if (!raw || typeof raw !== "object") return;
  const { owner, due, done, remind } = raw as Record<string, unknown>;
  if (owner !== null && (typeof owner !== "string" || !/^ed25519:[0-9a-f]{64}$/.test(owner)))
    return;
  if (
    due !== null &&
    (typeof due !== "string" ||
      !/^\d{4}-\d\d-\d\d$/.test(due) ||
      !Number.isFinite(Date.parse(due)) ||
      new Date(due).toISOString().slice(0, 10) !== due)
  )
    return;
  if (typeof done !== "boolean" || typeof remind !== "boolean") return;
  const offer = owner && (raw as Record<string, unknown>).offer === true;
  return {
    owner,
    due,
    done: offer ? false : done,
    remind: !!(remind && due && owner),
    ...(offer ? { offer: true } : {}),
  };
}

export const taskResponses = ["accepted", "declined", "change", "done", "reopened"] as const;
export type TaskResponse = (typeof taskResponses)[number];

/** A response to a previous version never commits somebody to changed terms. */
export function taskResponse(value: string, revision: string) {
  return taskResponses.find((status) => value === status + ":" + revision);
}
export function canRespond(current: TaskResponse | undefined, next: TaskResponse) {
  if (next === "done") return current === "accepted" || current === "reopened";
  if (next === "reopened") return current === "done";
  return current !== "done" && current !== next;
}
