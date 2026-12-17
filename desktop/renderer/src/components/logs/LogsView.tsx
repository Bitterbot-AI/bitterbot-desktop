import { useCallback, useEffect, useRef } from "react";
import { cn } from "../../lib/utils";
import { useGatewayStore } from "../../stores/gateway-store";
import { useLogsStore } from "../../stores/logs-store";
import { LoadError } from "../ui/load-error";

const POLL_INTERVAL_MS = 2000;
const LOG_LEVELS = ["info", "warn", "error", "debug"] as const;

function parseLogLevel(line: string): string {
  const lower = line.toLowerCase();
  if (lower.includes("[error]") || lower.includes(" error ") || lower.includes("err:"))
    return "error";
  if (lower.includes("[warn]") || lower.includes(" warn ") || lower.includes("warning"))
    return "warn";
  if (lower.includes("[debug]") || lower.includes(" debug ")) return "debug";
  return "info";
}

function LogLine({ text }: { text: string }) {
  const level = parseLogLevel(text);

  return (
    <div
      className={cn(
        "px-4 py-0.5 font-mono text-xs leading-5 whitespace-pre-wrap break-all",
        level === "error" && "text-danger",
        level === "warn" && "text-warning",
        level === "debug" && "text-ink-secondary",
        level === "info" && "text-foreground/80",
      )}
    >
      {text}
    </div>
  );
}

export function LogsView() {
  const gwStatus = useGatewayStore((s) => s.status);
  const request = useGatewayStore((s) => s.request);
  const lines = useLogsStore((s) => s.lines);
  const error = useLogsStore((s) => s.error);
  const setError = useLogsStore((s) => s.setError);
  const pending = useRef(false);
  const autoScroll = useLogsStore((s) => s.autoScroll);
  const filter = useLogsStore((s) => s.filter);
  const levelFilter = useLogsStore((s) => s.levelFilter);
  const loading = useLogsStore((s) => s.loading);
  const setLines = useLogsStore((s) => s.setLines);
  const appendLines = useLogsStore((s) => s.appendLines);
  const setCursor = useLogsStore((s) => s.setCursor);
  const setAutoScroll = useLogsStore((s) => s.setAutoScroll);
  const setFilter = useLogsStore((s) => s.setFilter);
  const toggleLevel = useLogsStore((s) => s.toggleLevel);
  const setLoading = useLogsStore((s) => s.setLoading);
  const clear = () => setLines([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pollingRef = useRef<ReturnType<typeof setInterval>>();

  const fetchLogs = useCallback(async () => {
    if (gwStatus !== "connected" || pending.current) return;
    pending.current = true;
    const cursor = useLogsStore.getState().cursor;
    try {
      const params: Record<string, unknown> = { limit: 500 };
      if (cursor != null) params.cursor = cursor;
      const res = (await request("logs.tail", params)) as {
        lines?: string[];
        cursor?: number;
        reset?: boolean;
      };
      setError(null);
      if (res.lines && (res.lines.length > 0 || res.reset)) {
        if (res.reset || cursor == null) {
          setLines(res.lines);
        } else {
          appendLines(res.lines);
        }
      }
      if (typeof res.cursor === "number") {
        setCursor(res.cursor);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "The gateway did not return logs.");
    } finally {
      pending.current = false;
    }
  }, [gwStatus, request, setError, setLines, appendLines, setCursor]);

  // Initial load
  useEffect(() => {
    setLoading(true);
    fetchLogs().finally(() => setLoading(false));
  }, [fetchLogs, setLoading]);

  // Polling
  useEffect(() => {
    pollingRef.current = setInterval(fetchLogs, POLL_INTERVAL_MS);
    return () => clearInterval(pollingRef.current);
  }, [fetchLogs]);

  // Auto-scroll
  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [lines, autoScroll]);

  const query = filter.toLowerCase();
  const filteredLines = lines.filter(
    (l) => levelFilter.has(parseLogLevel(l)) && (!query || l.toLowerCase().includes(query)),
  );

  return (
    <div className="flex flex-col h-full">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3 px-4 py-4 border-b border-line">
        <h1 className="text-2xl font-semibold text-ink">Logs</h1>
        <input
          type="text"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="Filter logs"
          placeholder="Filter logs…"
          className={cn(
            "h-9 min-w-0 px-3 text-sm rounded-lg border bg-transparent flex-1 basis-44 max-w-xs",
            "border-control focus:border-brand focus:outline-none",
          )}
        />
        <div className="flex items-center gap-1">
          {LOG_LEVELS.map((level) => (
            <button
              key={level}
              aria-pressed={levelFilter.has(level)}
              onClick={() => toggleLevel(level)}
              className={cn(
                "px-2 py-2 text-xs rounded-lg transition-colors",
                levelFilter.has(level)
                  ? level === "error"
                    ? "bg-danger/20 text-danger"
                    : level === "warn"
                      ? "bg-warning/20 text-warning"
                      : level === "debug"
                        ? "bg-muted text-muted-foreground"
                        : "bg-brand/20 text-brand"
                  : "text-ink-muted",
              )}
            >
              {level}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={autoScroll}
            onChange={(e) => setAutoScroll(e.target.checked)}
            className="rounded"
          />
          Auto-scroll
        </label>
        <button
          onClick={clear}
          className="px-2 py-2 text-xs rounded-lg bg-muted/30 text-muted-foreground hover:bg-muted/60 transition-colors"
        >
          Clear
        </button>
      </div>

      {error && (
        <div className="p-4">
          <LoadError subject="logs" detail={error} retry={fetchLogs} />
        </div>
      )}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto bg-canvas"
        onScroll={(e) => {
          const el = e.currentTarget;
          const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 50;
          if (!atBottom && autoScroll) setAutoScroll(false);
        }}
      >
        {loading && lines.length === 0 ? (
          <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
            Loading logs…
          </div>
        ) : filteredLines.length === 0 ? (
          <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
            {lines.length ? "No entries match these filters." : error ? null : "No log entries"}
          </div>
        ) : (
          filteredLines.map((line, i) => <LogLine key={i} text={line} />)
        )}
      </div>
    </div>
  );
}
