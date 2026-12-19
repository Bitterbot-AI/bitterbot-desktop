import { useArtifactStore } from "./artifact-store";
import { useAttachmentStore } from "./attachment-store";
import { useChatStore } from "./chat-store";
import { useCoworkStore } from "./cowork-store";
import { useCronStore } from "./cron-store";
import { useDraftStore } from "./draft-store";
import { useGatewayStore } from "./gateway-store";
import { useModelsStore } from "./models-store";
import { useOutbox } from "./outbox";
import { useProjectsStore } from "./projects-store";
import { useReviewStore } from "./review-store";
import { useRunHistory } from "./run-history";
import { useSessionRuns } from "./session-runs";
import { useSessionsStore } from "./sessions-store";
import { useWorkspaceStore } from "./workspace-store";

// A reconnect reuses the client. Signing out or switching gateways replaces it.
export function watchConversationOwner() {
  return useGatewayStore.subscribe(({ client }, previous) => {
    if (!previous.client || previous.client === client) return;
    useRunHistory.setState(useRunHistory.getInitialState());
    useSessionRuns.setState(useSessionRuns.getInitialState());
    useCronStore.setState(useCronStore.getInitialState());
    useWorkspaceStore.getState().reset();
    useChatStore.setState(useChatStore.getInitialState());
    useDraftStore.setState(useDraftStore.getInitialState());
    useOutbox.setState(useOutbox.getInitialState());
    useAttachmentStore.setState(useAttachmentStore.getInitialState());
    useProjectsStore.setState(useProjectsStore.getInitialState());
    useSessionsStore.setState(useSessionsStore.getInitialState());
    useArtifactStore.setState(useArtifactStore.getInitialState());
    useReviewStore.setState(useReviewStore.getInitialState());
    useModelsStore.setState(useModelsStore.getInitialState());
    useCoworkStore.setState(useCoworkStore.getInitialState());
  });
}
