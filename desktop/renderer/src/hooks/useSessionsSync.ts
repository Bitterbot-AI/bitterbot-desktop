import { useEffect } from "react";
import { useCanOrganize } from "../lib/organize";
import { watchJobFailures } from "../stores/attention";
import { useChatStore } from "../stores/chat-store";
import { useGatewayStore } from "../stores/gateway-store";
import { reconcileOutbox } from "../stores/outbox";
import { useProjectsStore } from "../stores/projects-store";
import { refreshReceipts } from "../stores/run-history";
import { observeRun, reconcileRuns } from "../stores/session-runs";
import { useSessionsStore } from "../stores/sessions-store";
import { useGatewayEvent } from "./useGatewayEvent";

const POLL_MS = 30_000;
/** A new conversation only exists on the gateway after its first send. */
const AFTER_SWITCH_MS = 1_000;

/**
 * Keeps the conversation list in the sessions store fresh for the whole app.
 * Mounted once by the shell; the sidebar, palette and usage strip all read
 * the same list.
 */
export function useSessionsSync(): void {
  useGatewayEvent("chat", observeRun);
  const status = useGatewayStore((s) => s.status);
  const loadProjects = useCanOrganize();
  const supportsProjects = useGatewayStore((s) =>
    s.hello?.features?.methods?.includes("projects.list"),
  );
  const client = useGatewayStore((s) => s.client);
  useEffect(watchJobFailures, [status, client]);
  useGatewayEvent("cron", () => void refreshReceipts());
  useEffect(() => {
    if (status === "connected" && loadProjects && supportsProjects)
      void useProjectsStore.getState().fetchProjects();
  }, [status, client, loadProjects, supportsProjects]);
  const sessionKey = useChatStore((s) => s.sessionKey);

  useEffect(() => {
    if (status !== "connected") return;
    void reconcileRuns();
    void reconcileOutbox();
    void useSessionsStore.getState().refresh();
    void refreshReceipts();
    const timer = setInterval(() => {
      void refreshReceipts();
      void useSessionsStore.getState().refresh();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [status, client]);

  useEffect(() => {
    if (status !== "connected") return;
    const timer = setTimeout(() => void useSessionsStore.getState().refresh(), AFTER_SWITCH_MS);
    return () => clearTimeout(timer);
  }, [status, sessionKey]);
}
