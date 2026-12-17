import { resolveGatewayHttpOrigin } from "../../lib/gateway-origin";
import { useGatewayStore } from "../../stores/gateway-store";
import { DashboardFrame } from "../ui/dashboard-frame";

/**
 * ManagementView: embeds the server-rendered management dashboard in an iframe.
 * The dashboard is served at GET /management on the gateway and communicates
 * via its own WebSocket connection for real-time updates.
 */
export function ManagementView() {
  const hello = useGatewayStore((s) => s.hello);

  // No token in the query string: /management is served by the gateway itself and
  // waives auth for loopback callers, so a same-origin iframe already carries the
  // trust the page was loaded with. The old `?token=` was ignored server-side
  // anyway, making it a pure leak into history and referrers.
  // `__BITTERBOT_GATEWAY_URL__` was read here and set by nothing; the shared
  // helper replaces both it and the hardcoded fallback.
  const dashboardUrl = `${resolveGatewayHttpOrigin()}/management`;

  return (
    <div className="flex flex-col h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 md:px-6 md:pt-6">
        <div>
          <h1 className="text-2xl font-semibold">Management</h1>
          <p className="text-sm text-muted-foreground">
            Network oversight, anomaly detection, and economic monitoring
          </p>
        </div>
        <a
          href={dashboardUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-muted-foreground hover:text-foreground transition-colors underline"
        >
          Open in new tab
        </a>
      </div>
      <DashboardFrame path="/management" title="Management Dashboard" reloadKey={hello ? 1 : 0} />
    </div>
  );
}
