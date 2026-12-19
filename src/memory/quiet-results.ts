import { createHash } from "node:crypto";
// Temporary search preference only. No raw paths, text or session IDs retained.
const muted = new Map<string, number>();
function fingerprint(session: string, path: string, text: string) {
  return createHash("sha256")
    .update(JSON.stringify([session.trim().toLowerCase(), path, text.trim()]))
    .digest("hex");
}
export function quietResult(
  session: string,
  path: string,
  text: string,
  enable: boolean,
  now = Date.now(),
) {
  if (
    !session.startsWith("agent:") ||
    !path ||
    !text.trim() ||
    session.length > 1024 ||
    path.length > 1024 ||
    text.length > 8000
  )
    throw new Error("Choose an exact search result in a saved session.");
  const id = fingerprint(session, path, text);
  for (const [key, expires] of muted) if (expires <= now) muted.delete(key);
  if (!enable) {
    muted.delete(id);
    return null;
  }
  if (!muted.has(id) && muted.size >= 512) throw new Error("Temporary search controls are full.");
  const until = now + 3600000;
  muted.set(id, until);
  return until;
}
export function resultIsQuiet(
  session: string | undefined,
  hit: { source: string; path: string; snippet: string },
  now = Date.now(),
) {
  return Boolean(
    session &&
    hit.source === "memory" &&
    muted.size &&
    (muted.get(fingerprint(session, hit.path, hit.snippet)) ?? 0) > now,
  );
}
