import { useEffect, useRef } from "react";
import { openSession } from "../../lib/chat-nav";
import { useChatStore } from "../../stores/chat-store";
import { useProjectsStore } from "../../stores/projects-store";
import { defaults, markSeen, refreshReceipts, useRunHistory } from "../../stores/run-history";
import { localKey } from "../../stores/session-runs";
import { sessionTitle, useSessionsStore } from "../../stores/sessions-store";
import { useUIStore } from "../../stores/ui-store";

export function WorkList() {
  const { runs, expanded, filters, focusId, stale } = useRunHistory();
  const projects = useProjectsStore((s) => s.projects);
  const sessions = useSessionsStore((s) => s.sessions);
  const drawer = useUIStore((s) => s.drawerOpen);
  const sidebar = useUIStore((s) => s.sidebarOpen);
  const focus = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!expanded || !focusId || !(window.innerWidth < 1024 ? drawer : sidebar)) return;
    const frame = requestAnimationFrame(() => focus.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [drawer, sidebar, expanded, focusId]);
  if (stale)
    return (
      <button className="text-sm" onClick={() => void refreshReceipts()}>
        Run history unavailable · Retry
      </button>
    );
  if (!runs.length) return null;
  const entries = runs.map((run) => {
    const key = localKey(run.sessionKey);
    const chat = sessions.find((s) => s.key === key);
    const project = run.project ? (chat?.projectId ?? "project") : "personal";
    const source = run.source ?? chat?.channel ?? "chat";
    const owner = run.sessionKey.startsWith("agent:") ? run.sessionKey.split(":")[1] : "default";
    const output =
      run.mode === "standard" ? "standard" : run.mode === "review" ? "proposal" : "draft";
    return { run, key, chat, project, source, owner, output, state: run.state };
  });
  const fields = Object.keys(defaults) as (keyof typeof defaults)[];
  const found = entries.filter((e) => fields.every((k) => !filters[k] || filters[k] === e[k]));
  return (
    <section aria-label="Recent work">
      <button
        aria-expanded={expanded}
        className="text-sm px-3 py-1"
        onClick={() => useRunHistory.setState({ expanded: !expanded })}
      >
        Recent work · {runs.length}
      </button>
      {expanded && (
        <div className="p-2 text-sm">
          <div className="grid grid-cols-2 gap-1">
            {fields.map((field) => (
              <label className="min-w-0 capitalize" key={field}>
                {field === "owner" ? "Agent" : field}
                <select
                  className="w-full bg-canvas border rounded py-1"
                  value={filters[field]}
                  onChange={(e) =>
                    useRunHistory.setState({ filters: { ...filters, [field]: e.target.value } })
                  }
                >
                  <option value="">All</option>
                  {[...new Set(entries.map((e) => e[field]))].map((value) => (
                    <option key={value} value={value}>
                      {field === "project"
                        ? (projects.find((p) => p.id === value)?.name ?? value)
                        : value}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <button
              className="underline"
              onClick={() => useRunHistory.setState({ filters: defaults })}
            >
              Reset
            </button>
          </div>
          <p className="my-2">{found.length} runs · Up to 7 days</p>
          <div className="max-h-64 overflow-y-auto">
            {found.map(({ key, chat, run, output }) => (
              <button
                key={run.runId}
                ref={focusId === run.runId ? focus : undefined}
                className="w-full text-left block rounded-md hover:bg-hover p-2 focus-visible:ring-2 focus-visible:ring-inset"
                onClick={() => {
                  useRunHistory.setState({ focusId: run.runId });
                  openSession(key);
                  if (run.state !== "started") void markSeen(run);
                }}
              >
                <span className="block truncate">{chat ? sessionTitle(chat) : "Conversation"}</span>
                <span className="block text-xs">
                  {output} · {run.state} · {new Date(run.started).toLocaleString()}
                </span>
                <span className="block text-xs">
                  {run.tools} tool results · {run.errors} errors{" "}
                  {run.version && " · " + run.version.slice(0, 8)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
export function ReturnToWork() {
  const run = useRunHistory((s) => s.runs.find((r) => r.runId === s.focusId));
  const session = useChatStore((s) => s.sessionKey);
  if (!run || localKey(run.sessionKey) !== session) return null;
  return (
    <button
      className="text-sm underline self-start px-5 py-1"
      onClick={() => {
        useUIStore.getState().setSidebarOpen(true);
        useRunHistory.setState({ expanded: true });
        const list = document.querySelector('section[aria-label="Recent work"]');
        if (list && window.innerWidth >= 1024)
          (list.querySelector("button[aria-expanded]") as HTMLButtonElement | null)?.focus();
      }}
    >
      Back to recent work · {run.state} · {new Date(run.started).toLocaleString()}
    </button>
  );
}
