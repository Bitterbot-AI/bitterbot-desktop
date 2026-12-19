import { openSession } from "../../lib/chat-nav";
import { useAttention } from "../../stores/attention";
import { useCronStore } from "../../stores/cron-store";
import { markSeen, useRunHistory } from "../../stores/run-history";
import { forgetRun } from "../../stores/session-runs";
import { sessionTitle, useSessionsStore } from "../../stores/sessions-store";
import { useUIStore } from "../../stores/ui-store";
import { ReviewRequests } from "./ReviewRequests";

export function AttentionInbox() {
  const { items, count } = useAttention();
  const sessions = useSessionsStore((s) => s.sessions);
  if (!count) return null;
  return (
    <section aria-label="Needs you" className="border-b border-line pb-2">
      <h3 className="px-4 py-3 text-sm font-semibold">Needs you · {count}</h3>
      <ReviewRequests global />
      <ul className="space-y-1 px-2">
        {items.map((item) => {
          const chat = sessions.find((s) => s.key === item.session);
          const title = item.job
            ? item.job.label || "Scheduled job"
            : chat
              ? sessionTitle(chat)
              : "Conversation";
          return (
            <li key={item.id}>
              <button
                type="button"
                className="flex w-full min-w-0 flex-col rounded-lg px-2 py-2 text-left text-sm hover:bg-hover focus-visible:ring-2 focus-visible:ring-focus"
                onClick={() => {
                  const ui = useUIStore.getState();
                  ui.setToolPanelOpen(false);
                  if (item.job) {
                    useCronStore.setState({ focusJob: item.job.id });
                    ui.setActiveTab("cron");
                  } else if (item.session) {
                    openSession(item.session);
                    const receipt =
                      item.receipt ??
                      useRunHistory.getState().runs.find((r) => r.runId === item.runId);
                    if (receipt) void markSeen(receipt);
                    if (item.runId) forgetRun(item.session, item.runId);
                  }
                }}
              >
                <span className="max-w-full truncate font-medium text-ink">{title}</span>
                <span className="text-xs text-ink-secondary">
                  {item.label} ·{" "}
                  {item.receipt ? new Date(item.receipt.started).toLocaleString() + " · " : ""}{" "}
                  <span className="text-link">{item.job ? "View history" : "Open chat"}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
