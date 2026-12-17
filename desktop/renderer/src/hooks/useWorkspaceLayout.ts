import { useSyncExternalStore } from "react";
import { clampToolPanelWidth, useUIStore } from "../stores/ui-store";

function subscribe(refresh: () => void) {
  window.addEventListener("resize", refresh);
  return () => window.removeEventListener("resize", refresh);
}

export function workspaceLayout(
  width: number,
  sidebar: boolean,
  inspector: boolean,
  preferred: number,
) {
  const overlay = width < 1024;
  const full = width < 760;
  const rail = !overlay && sidebar && (!inspector || width >= 1200);
  const available = width - (rail ? 260 : 0);
  const panelWidth = full
    ? width
    : overlay
      ? Math.min(width, 420)
      : clampToolPanelWidth(preferred, available);
  return { overlay, full, rail, panelWidth, maxWidth: clampToolPanelWidth(Infinity, available) };
}

export function useWorkspaceLayout() {
  const width = useSyncExternalStore(subscribe, () => window.innerWidth);
  const sidebar = useUIStore((s) => s.sidebarOpen);
  const inspector = useUIStore((s) => s.activeTab === "chat" && s.toolPanelOpen);
  const preferred = useUIStore((s) => s.toolPanelWidth);
  return workspaceLayout(width, sidebar, inspector, preferred);
}
