import { useArtifactStore } from "../stores/artifact-store";
import { useChatStore } from "../stores/chat-store";
import { useProjectsStore } from "../stores/projects-store";
import { localKey, useSessionRuns, forgetRun } from "../stores/session-runs";
import { useSessionsStore } from "../stores/sessions-store";
import { useUIStore } from "../stores/ui-store";

/** Open an existing conversation in the chat view. */
export function openSession(key: string, passage?: { through: number; query: string }): void {
  key = localKey(key);
  const chat = useChatStore.getState();
  if (chat.sessionKey !== key || passage || chat.passage) {
    useArtifactStore.getState().clearArtifacts();
    useUIStore.getState().setToolPanelOpen(false);
    const session = useSessionsStore.getState().sessions.find((s) => s.key === key);
    useProjectsStore.getState().setActiveProjectId(session?.projectId ?? null);
    chat.clearMessages();
    chat.setSessionKey(key);
    const tracked = useSessionRuns.getState().byChat[key];
    if (!passage && tracked?.status === "Working") chat.startRun(tracked.id);
    else if (!passage && tracked?.status === "Finished") forgetRun(key, tracked.id);
    useChatStore.setState({ passage, historyRevision: chat.historyRevision + 1 });
  }
  useUIStore.getState().setActiveTab("chat");
}

/** Start a fresh conversation and show it. */
export function startNewChat(): string {
  const key = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  openSession(key);
  return key;
}
