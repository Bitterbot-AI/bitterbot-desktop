/** Serialized on a signed task card. The assignee is a public member key, never a local petname. */
export type CircleTask = {
  owner: string | null;
  due: string | null;
  done: boolean;
  remind: boolean;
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
  return { owner, due, done, remind: !!(remind && due && owner) };
}
