import { useChatStore } from "../stores/chat-store";
import { useGatewayStore } from "../stores/gateway-store";
import { useProjectsStore } from "../stores/projects-store";
import { useSessionsStore } from "../stores/sessions-store";
import { openSession } from "./chat-nav";

export function useCanOrganize() {
  return useGatewayStore(({ hello }) =>
    Boolean(
      hello?.features?.methods?.includes("sessions.search") &&
      (!hello.auth || hello.auth.scopes?.includes("operator.admin")),
    ),
  );
}
type Organization = { pinned?: boolean; archived?: boolean; projectId?: string | null };
export async function organize(key: string, patch: Organization, create = false) {
  const { client, request } = useGatewayStore.getState();
  const { key: canonical } = await request<{ key: string }>("sessions.patch", { key, ...patch });
  if (useGatewayStore.getState().client !== client) return;
  const store = useSessionsStore.getState();
  if (create) {
    store.setSessions([
      {
        key: canonical,
        updatedAt: Date.now(),
        projectId: patch.projectId ?? undefined,
        derivedTitle: "New chat",
      },
      ...store.sessions.filter((s) => s.key !== canonical),
    ]);
    openSession(canonical);
  } else {
    const { projectId, ...flags } = patch;
    store.updateSession(key, {
      ...flags,
      ...(projectId !== undefined ? { projectId: projectId ?? undefined } : {}),
    });
    if (projectId !== undefined && key === useChatStore.getState().sessionKey)
      useProjectsStore.getState().setActiveProjectId(projectId);
  }
  void store.refresh();
}
