import { PanelLeftOpen } from "lucide-react";
import { lazy, Suspense, useEffect } from "react";
import { useSessionsSync } from "../../hooks/useSessionsSync";
import { useWorkspaceLayout } from "../../hooks/useWorkspaceLayout";
import { isControlTab } from "../../nav-manifest";
import { useUIStore, type TabId } from "../../stores/ui-store";
import { ChatView } from "../chat/ChatView";
import { ToolCallPanel } from "../chat/ToolCallPanel";
import { CirclesGlobalSync } from "../circles/CirclesGlobalSync";
import { OwnerNoticeToasts } from "../notices/OwnerNoticeToasts";
import { UsageBudgetToasts } from "../usage/UsageBudgetToasts";
import { CommandPalette } from "./CommandPalette";
import { ControlCenter } from "./ControlCenter";
import { Sidebar } from "./Sidebar";
import { StaleBundleBanner } from "./StaleBundleBanner";
import { UpdateBanner } from "./UpdateBanner";
import { WorkspaceSheet } from "./WorkspaceSheet";

const AgentsView = lazy(() =>
  import("../agents/AgentsView").then((m) => ({ default: m.AgentsView })),
);
const ChannelsView = lazy(() =>
  import("../channels/ChannelsView").then((m) => ({ default: m.ChannelsView })),
);
const CirclesView = lazy(() =>
  import("../circles/CirclesView").then((m) => ({ default: m.CirclesView })),
);
const ComputeView = lazy(() =>
  import("../compute/ComputeView").then((m) => ({ default: m.ComputeView })),
);
const ConfigView = lazy(() =>
  import("../config/ConfigView").then((m) => ({ default: m.ConfigView })),
);
const ConnectorsView = lazy(() =>
  import("../connectors/ConnectorsView").then((m) => ({ default: m.ConnectorsView })),
);
const CronView = lazy(() => import("../cron/CronView").then((m) => ({ default: m.CronView })));
const CuriosityView = lazy(() =>
  import("../curiosity/CuriosityView").then((m) => ({ default: m.CuriosityView })),
);
const DreamsView = lazy(() =>
  import("../dreams/DreamsView").then((m) => ({ default: m.DreamsView })),
);
const ActiveGuardsView = lazy(() =>
  import("../guards/ActiveGuardsView").then((m) => ({ default: m.ActiveGuardsView })),
);
const LogsView = lazy(() => import("../logs/LogsView").then((m) => ({ default: m.LogsView })));
const ManagementView = lazy(() =>
  import("../management/ManagementView").then((m) => ({ default: m.ManagementView })),
);
const MemoryView = lazy(() =>
  import("../memory/MemoryView").then((m) => ({ default: m.MemoryView })),
);
const ModelsView = lazy(() =>
  import("../models/ModelsView").then((m) => ({ default: m.ModelsView })),
);
const NodesView = lazy(() => import("../nodes/NodesView").then((m) => ({ default: m.NodesView })));
const OverviewView = lazy(() =>
  import("../overview/OverviewView").then((m) => ({ default: m.OverviewView })),
);
const P2pDashboard = lazy(() =>
  import("../p2p/P2pDashboard").then((m) => ({ default: m.P2pDashboard })),
);
const SkillsView = lazy(() =>
  import("../skills/SkillsView").then((m) => ({ default: m.SkillsView })),
);
const SpendGrantsView = lazy(() =>
  import("../spend-grants/SpendGrantsView").then((m) => ({ default: m.SpendGrantsView })),
);
const UsageView = lazy(() => import("../usage/UsageView").then((m) => ({ default: m.UsageView })));
const WalletView = lazy(() =>
  import("../wallet/WalletView").then((m) => ({ default: m.WalletView })),
);
const WorkspaceView = lazy(() =>
  import("../workspace/WorkspaceView").then((m) => ({ default: m.WorkspaceView })),
);

const VIEW_MAP: Record<TabId, () => JSX.Element> = {
  chat: () => <ChatView />,
  overview: () => <OverviewView />,
  channels: () => <ChannelsView />,
  usage: () => <UsageView />,
  cron: () => <CronView />,
  connectors: () => <ConnectorsView />,
  memory: () => <MemoryView />,
  curiosity: () => <CuriosityView />,
  agents: () => <AgentsView />,
  skills: () => <SkillsView />,
  guards: () => <ActiveGuardsView />,
  nodes: () => <NodesView />,
  workspace: () => <WorkspaceView />,
  wallet: () => <WalletView />,
  spendGrants: () => <SpendGrantsView />,
  p2p: () => <P2pDashboard />,
  people: () => <CirclesView />,
  dreams: () => <DreamsView />,
  management: () => <ManagementView />,
  models: () => <ModelsView />,
  config: () => <ConfigView />,
  compute: () => <ComputeView />,
  logs: () => <LogsView />,
};

export function AppShell() {
  const activeTab = useUIStore((s) => s.activeTab);
  const { rail: sidebarOpen, overlay, panelWidth } = useWorkspaceLayout();
  const drawerOpen = useUIStore((s) => s.drawerOpen);
  useEffect(() => {
    if (!overlay && drawerOpen) useUIStore.setState({ drawerOpen: false });
  }, [overlay, drawerOpen]);
  const setSidebarOpen = useUIStore((s) => s.setSidebarOpen);
  const toolPanelOpen = useUIStore((s) => s.toolPanelOpen);
  const closePanel = () => useUIStore.getState().setToolPanelOpen(false);

  const isChat = activeTab === "chat";
  const view = (
    <Suspense
      fallback={
        <div role="status" className="p-6 text-sm text-ink-secondary">
          Loading…
        </div>
      }
    >
      {VIEW_MAP[activeTab]()}
    </Suspense>
  );

  // One owner for the conversation list: sidebar, palette and usage strip
  // all read the sessions store this keeps fresh.
  useSessionsSync();

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-background">
      {/* Headless: keeps circles unread/approval counts fresh app-wide for
          the sidebar badge — only the active tab's view is mounted below. */}
      <CirclesGlobalSync />
      {sidebarOpen && <Sidebar />}
      {overlay && drawerOpen && (
        <WorkspaceSheet side="left" close={() => setSidebarOpen(false)}>
          <Sidebar />
        </WorkspaceSheet>
      )}
      <main
        className="flex-1 flex flex-col min-w-0"
        // The pane is fixed over the right edge; make room for it at its
        // current width, which the person can drag.
        style={isChat && toolPanelOpen && !overlay ? { marginRight: panelWidth } : undefined}
      >
        {/* With the sidebar closed, the way back is always here; the chat
            header carries its own. */}
        {!sidebarOpen && !isChat && (
          <div className="flex h-10 shrink-0 items-center px-2">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
              title="Open sidebar"
              className="grid size-8 place-items-center rounded-md text-ink-secondary transition-colors hover:bg-hover hover:text-ink"
            >
              <PanelLeftOpen className="size-[18px]" strokeWidth={1.75} />
            </button>
          </div>
        )}
        <StaleBundleBanner />
        <UpdateBanner />
        <UsageBudgetToasts />
        <OwnerNoticeToasts />
        {/* Main content */}
        <div className="flex-1 overflow-hidden">
          {isControlTab(activeTab) ? <ControlCenter>{view}</ControlCenter> : view}
        </div>
      </main>
      {isChat &&
        toolPanelOpen &&
        (overlay ? (
          <WorkspaceSheet side="right" close={closePanel}>
            <ToolCallPanel />
          </WorkspaceSheet>
        ) : (
          <ToolCallPanel />
        ))}
      <CommandPalette />
    </div>
  );
}
