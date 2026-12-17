import { useCallback, useEffect, useMemo, useState } from "react";
import { useChatStore } from "../stores/chat-store";
import { useCoworkStore } from "../stores/cowork-store";
import { useGatewayStore } from "../stores/gateway-store";
import { bindKey } from "../stores/session-runs";

/** Bind broadcast events to the selected chat and the current connection. */
export function useChatEventScope() {
  return useChatScope().acceptsEvent;
}
export function useChatScope() {
  const [resolved, setResolved] = useState<{ scope: object; key: string } | null>(null);
  const sessionKey = useChatStore((state) => state.sessionKey);
  const client = useGatewayStore((state) => state.client);
  const status = useGatewayStore((state) => state.status);
  const request = useGatewayStore((state) => state.request);
  const scope = useMemo(
    () => ({ canonical: "", runs: new Set<string>() }),
    [sessionKey, client, status],
  );
  useEffect(() => {
    useCoworkStore.getState().clearTasks();
    if (status !== "connected") return;
    let cancelled = false;
    void request<{ key: string }>("sessions.resolve", { key: sessionKey })
      .then((result) => {
        if (!cancelled && typeof result?.key === "string") {
          scope.canonical = result.key;
          bindKey(sessionKey, result.key);
          setResolved({ scope, key: result.key });
        }
      })
      .catch(() => {
        /* A new chat has no stored session yet; its local run ID supplies lineage. */
      });
    return () => {
      cancelled = true;
    };
  }, [scope, sessionKey, request, status]);
  const acceptsEvent = useCallback(
    (event: { sessionKey?: string; runId: string }) => {
      const gateway = useGatewayStore.getState();
      const chat = useChatStore.getState();
      if (
        gateway.status !== "connected" ||
        gateway.client !== client ||
        chat.sessionKey !== sessionKey
      )
        return false;
      const matchesSession =
        Boolean(event.sessionKey) &&
        (event.sessionKey === sessionKey || event.sessionKey === scope.canonical);
      const matchesRun = event.runId === chat.activeRun?.runId || scope.runs.has(event.runId);
      if (
        event.sessionKey &&
        !matchesSession &&
        (scope.canonical ||
          sessionKey.startsWith("agent:") ||
          !event.sessionKey.startsWith("agent:"))
      )
        return false;
      if (!matchesSession && !matchesRun) return false;
      scope.runs.add(event.runId);
      if (scope.runs.size > 128) scope.runs.delete(scope.runs.values().next().value!);
      return true;
    },
    [client, sessionKey, scope],
  );
  return { acceptsEvent, canonical: resolved?.scope === scope ? resolved.key : undefined };
}
