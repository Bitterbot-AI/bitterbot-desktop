import { loadSessionEntry } from "../session-utils.js";
import type { GatewayRequestOptions } from "./types.js";

// Project instructions, files and transcripts share the same owner boundary
// as sessions.patch. Internal calls without a connection are trusted, as in
// authorizeGatewayMethod.
export function canOpenProjectSessions(client: GatewayRequestOptions["client"]): boolean {
  return (
    !client?.connect ||
    ((client.connect.role ?? "operator") === "operator" &&
      client.connect.scopes?.includes("operator.admin") === true)
  );
}

// Membership can change while a stream or node subscription is open.
// Resolve against the current session store on each delivery, not just at
// subscription time. A failed lookup must never widen the recipient list.
export function requiresProjectAccess(sessionKey: string): boolean {
  try {
    return Boolean(loadSessionEntry(sessionKey).entry?.projectId);
  } catch {
    return true;
  }
}
