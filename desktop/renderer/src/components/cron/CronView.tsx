import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { scriptDraftRequested } from "../../../../../src/agents/draft-policy";
import { useGatewayEvent } from "../../hooks/useGatewayEvent";
import { openSession } from "../../lib/chat-nav";
import { describeError } from "../../lib/describe-error";
import { formatDate, formatRelativeTime, formatDateTime } from "../../lib/format";
import { cn } from "../../lib/utils";
import {
  cronJobHealth,
  useCronStore,
  type CronJob,
  type CronRunEntry,
} from "../../stores/cron-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useConfirm } from "../ui/confirm-dialog";
import { LoadError } from "../ui/load-error";
import { MonitorsSection } from "./MonitorsSection";
import { TasksSection } from "./TasksSection";

const HEALTH_TONE = {
  ok: "text-success",
  warn: "text-warning",
  bad: "text-danger",
  idle: "text-ink-secondary",
} as const;

/** The standing practices the gateway lists for a job (what you taught it), if any. */
export function taughtPractices(
  job: CronJob,
): Array<{ id: string; statement: string; savedAt: number }> {
  const raw = (job as { practices?: unknown }).practices;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (p): p is { id: string; statement: string; savedAt: number } =>
      Boolean(p) &&
      typeof (p as { id?: unknown }).id === "string" &&
      typeof (p as { statement?: unknown }).statement === "string" &&
      typeof (p as { savedAt?: unknown }).savedAt === "number",
  );
}

function describeDelivery(job: CronJob): string {
  if (job.privateVersion)
    return "Private draft · " + job.timeZone + " · " + job.privateVersion.slice(0, 8);
  const delivery = job.delivery;
  if (delivery?.mode === "none") return "Result stays in the session";
  if (delivery?.channel && delivery.to) return `Sends to ${delivery.channel} ${delivery.to}`;
  return "Dynamic destination · most recent chat at run time";
}

function CronJobCard({
  job,
  onToggle,
  onRun,
  onRemove,
  onLoadRuns,
  runs,
}: {
  job: CronJob;
  onToggle: (id: string, enabled: boolean) => void;
  onRun: (id: string, expectedVersion?: string) => void;
  onRemove: (id: string, label: string) => void;
  onLoadRuns: (id: string) => void;
  runs: CronRunEntry[] | undefined;
}) {
  const [showRuns, setShowRuns] = useState(false);
  const requested = useCronStore((s) => s.focusJob === job.id);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!requested || useCronStore.getState().focusJob !== job.id) return;
    useCronStore.setState({ focusJob: null });
    setShowRuns(true);
    onLoadRuns(job.id);
    card.current?.focus({ preventScroll: true });
    card.current?.scrollIntoView?.({ block: "center" });
  }, [requested, job.id, onLoadRuns]);
  const health = cronJobHealth(job);
  const toggleRuns = () => {
    if (!showRuns) onLoadRuns(job.id);
    setShowRuns(!showRuns);
  };
  return (
    <div
      ref={card}
      tabIndex={-1}
      className="rounded-xl border border-line bg-card p-4 focus-visible:ring-2 focus-visible:ring-focus"
    >
      <div className="flex flex-wrap items-start gap-3">
        <button
          role="switch"
          aria-checked={job.enabled}
          aria-label={job.label || "Scheduled job"}
          onClick={() => onToggle(job.id, !job.enabled)}
          className={cn(
            "mt-0.5 w-9 h-5 rounded-full transition-colors relative flex-shrink-0",
            job.enabled ? "bg-brand" : "bg-muted",
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform",
              job.enabled ? "left-[18px]" : "left-0.5",
            )}
          />
        </button>
        <div className="flex-1 min-w-0 basis-48 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="text-sm font-medium text-foreground">
              {job.label ?? "Untitled Job"}
            </span>
            <span className="text-xs font-mono text-ink-secondary">{job.schedule}</span>
          </div>
          <p className="text-xs text-muted-foreground line-clamp-2">{job.text}</p>
          {taughtPractices(job).length > 0 && (
            <ul
              className="mt-1 space-y-0.5 text-xs text-muted-foreground"
              data-testid="cron-practices"
            >
              {taughtPractices(job).map((p) => (
                <li key={p.id}>
                  You taught it: {p.statement}{" "}
                  <span className="text-ink-secondary">(since {formatDate(p.savedAt)})</span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-ink-secondary">
            {job.lastRunAt && <span>Last: {formatRelativeTime(job.lastRunAt)}</span>}
            {job.nextRunAt && <span>Next: {formatDateTime(job.nextRunAt)}</span>}
            {job.sessionKey && <span className="font-mono">{job.sessionKey}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 text-xs">
            <span className={HEALTH_TONE[health.tone]} data-testid="cron-health">
              {health.text}
            </span>
            <span className="text-ink-secondary">{describeDelivery(job)}</span>
            <button
              onClick={toggleRuns}
              className="text-ink-secondary hover:text-foreground underline-offset-2 hover:underline"
            >
              {showRuns ? "Hide history" : "History"}
            </button>
          </div>
          {showRuns && (
            <ul className="mt-2 space-y-1 text-xs" data-testid="cron-runs">
              {runs === undefined && <li className="text-ink-secondary">Loading…</li>}
              {runs?.length === 0 && <li className="text-ink-secondary">No runs yet</li>}
              {runs?.map((run) => (
                <li key={`${run.ts}:${run.status}`} className="flex gap-2">
                  <span className="text-ink-secondary flex-shrink-0">{formatDateTime(run.ts)}</span>
                  <span
                    className={cn(
                      "flex-shrink-0",
                      run.status === "ok"
                        ? "text-success"
                        : run.status === "error"
                          ? "text-danger"
                          : "text-muted-foreground",
                    )}
                  >
                    {run.status}
                  </span>
                  {run.error && (
                    <span className="text-muted-foreground break-words">{run.error}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="ml-auto flex items-center gap-1">
          {job.privateVersion && job.sessionKey && job.lastRunAt && (
            <button className="text-sm underline" onClick={() => openSession(job.sessionKey!)}>
              Open draft session
            </button>
          )}
          <button
            onClick={() => onRun(job.id, job.privateVersion)}
            className="px-2 py-1 text-xs rounded bg-brand/10 text-brand hover:bg-brand/30 border border-brand/20"
          >
            {job.privateVersion ? "Run current" : "Run"}
          </button>
          <button
            onClick={() => onRemove(job.id, job.label ?? job.id)}
            className="px-2 py-1 text-xs rounded bg-danger/10 text-danger hover:bg-danger/30 border border-danger/20"
          >
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}

export function AddCronForm({
  onAdd,
}: {
  onAdd: (params: Record<string, unknown>) => Promise<void>;
}) {
  const version = useRef(0);
  const submitting = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [schedule, setSchedule] = useState("0 9 * * *");
  const [text, setText] = useState("");
  const supports = useGatewayStore(
    (s) => s.hello?.features?.methods?.includes("cron.private") === true,
  );
  const [deliverTo, setDeliverTo] = useState<"private" | "last" | "chat" | "none">(
    supports ? "private" : "none",
  );
  const isPrivate = deliverTo === "private";
  const request = useGatewayStore((s) => s.request);
  const [tz, setTz] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const [sample, setSample] = useState("");
  const [pending, setPending] = useState(false);
  const [upcoming, setUpcoming] = useState("");
  const key = useRef<{ signature: string; id: string } | null>(null);
  useEffect(() => {
    setUpcoming("");
    if (!supports || !isPrivate) return;
    let active = true;
    const timer = setTimeout(() => {
      void request<{ times: number[]; tz: string }>("cron.preview", {
        text: "Preview",
        schedule,
        tz,
      })
        .then((res) => {
          if (!active) return;
          const fmt = new Intl.DateTimeFormat(undefined, {
            timeZone: res.tz,
            weekday: "short",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          });
          setUpcoming(
            "Next three in " + res.tz + " · " + res.times.map((t) => fmt.format(t)).join(" · "),
          );
        })
        .catch(() => {
          if (active) setUpcoming("Check the time zone and cron schedule.");
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [isPrivate, tz, schedule, supports, request]);
  const testDraft = async () => {
    if (!isPrivate || !supports || !text.trim() || pending) return;
    const snapshot = version.current;
    setPending(true);
    setSample("");
    setError(null);
    try {
      const res = await request<{ sample: string }>("cron.sample", {
        text: text.trim(),
        schedule,
        tz,
      });
      if (version.current === snapshot) setSample(res.sample);
    } catch (e) {
      if (version.current === snapshot) setError(describeError(e));
    } finally {
      setPending(false);
    }
  };
  const [channel, setChannel] = useState("");
  const [recipient, setRecipient] = useState("");
  const requiresPrivate =
    (isPrivate && !supports) || (scriptDraftRequested(text) && !isPrivate && deliverTo !== "none");
  const chatIncomplete = deliverTo === "chat" && (!channel.trim() || !recipient.trim());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (requiresPrivate || submitting.current || !text.trim() || !schedule.trim() || chatIncomplete)
      return;
    const snapshot = version.current;
    submitting.current = true;
    setSaving(true);
    setError(null);
    try {
      const signature = JSON.stringify([label.trim(), text.trim(), schedule, tz, deliverTo]);
      if (isPrivate && key.current?.signature !== signature)
        key.current = { signature, id: crypto.randomUUID() };
      await onAdd({
        ...(isPrivate ? { privateDraft: true, requestId: key.current!.id, tz } : {}),
        label: label.trim() || undefined,
        schedule,
        text: text.trim(),
        // "last" sends no delivery block: the gateway uses the most recent chat.
        ...(deliverTo === "chat"
          ? { delivery: { mode: "announce", channel: channel.trim(), to: recipient.trim() } }
          : deliverTo === "none" || isPrivate
            ? { delivery: { mode: "none" } }
            : {}),
      });
      key.current = null;
      if (version.current === snapshot) {
        version.current++;
        setSample("");
        setLabel("");
        setText("");
      }
    } catch (err) {
      setError(
        version.current === snapshot
          ? describeError(err)
          : "The previous job could not be saved. Your changes are still here.",
      );
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  };

  return (
    <form
      onChange={() => {
        version.current++;
        setSample("");
        setError(null);
      }}
      onSubmit={handleSubmit}
      className="rounded-xl border border-line bg-card p-4 space-y-3"
    >
      <h3 className="text-sm font-medium text-foreground">Add a scheduled job</h3>
      {supports && (
        <div className="flex items-center gap-3 flex-wrap text-sm">
          <label>
            Private schedule{" "}
            <select
              aria-label="Private schedule preset"
              className="bg-canvas border rounded p-1"
              value={
                isPrivate && ["0 9 * * *", "0 9 * * 1-5", "0 9 * * 1"].includes(schedule)
                  ? schedule
                  : ""
              }
              onChange={(e) => {
                if (e.target.value) {
                  setSchedule(e.target.value);
                  setDeliverTo("private");
                }
              }}
            >
              <option value="">Custom</option>
              <option value="0 9 * * *">Every day at 9 AM</option>
              <option value="0 9 * * 1-5">Weekdays at 9 AM</option>
              <option value="0 9 * * 1">Mondays at 9 AM</option>
            </select>
          </label>
          {isPrivate && (
            <label>
              Time zone{" "}
              <input
                aria-label="Time zone"
                className="bg-canvas border rounded px-2 py-1 max-w-full"
                value={tz}
                onChange={(e) => setTz(e.target.value)}
              />
            </label>
          )}
        </div>
      )}
      <div className="grid sm:grid-cols-2 gap-3">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          aria-label="Job label"
          placeholder="Label (optional)"
          className={cn(
            "h-8 px-3 text-sm rounded-lg border bg-transparent",
            "border-border/30 focus:border-brand focus:outline-none",
          )}
        />
        <input
          value={schedule}
          onChange={(e) => setSchedule(e.target.value)}
          aria-label="Cron schedule"
          aria-describedby={error ? "cron-error" : undefined}
          placeholder="Cron schedule"
          className={cn(
            "h-8 px-3 text-sm font-mono rounded-lg border bg-transparent",
            "border-border/30 focus:border-brand focus:outline-none",
          )}
        />
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert" id="cron-error">
          {error}
        </p>
      )}
      <textarea
        aria-label="Message"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Message text…"
        rows={2}
        className={cn(
          "w-full px-3 py-2 text-sm rounded-lg border bg-transparent resize-none",
          "border-border/30 focus:border-brand focus:outline-none",
        )}
      />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label htmlFor="cron-deliver" className="text-muted-foreground">
          Send the result to
        </label>
        <select
          id="cron-deliver"
          value={deliverTo}
          onChange={(e) => setDeliverTo(e.target.value as "private" | "last" | "chat" | "none")}
          className="h-8 px-2 rounded-lg border border-border/30 bg-transparent"
        >
          {(supports || isPrivate) && (
            <option value="private">a private draft session · tools off</option>
          )}
          <option value="last">most recent chat · dynamic</option>
          <option value="chat">a specific chat</option>
          <option value="none">nowhere (keep it in the session)</option>
        </select>
        {deliverTo === "chat" && (
          <>
            <input
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              placeholder="Channel, e.g. telegram"
              aria-label="Channel"
              className="h-8 px-3 rounded-lg border border-border/30 bg-transparent focus:border-brand focus:outline-none"
            />
            <input
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="Recipient id or number"
              aria-label="Recipient"
              className="h-8 px-3 rounded-lg border border-border/30 bg-transparent focus:border-brand focus:outline-none"
            />
          </>
        )}
      </div>
      {isPrivate && supports ? (
        <div className="space-y-2 text-sm">
          <p aria-live="polite">{upcoming}</p>
          <p>
            Missed occurrences while offline are skipped. Failed runs can delay later runs. No
            tools, channel delivery or notification webhook. The model receives your message. Cost
            unknown.
          </p>
          <button
            type="button"
            className="underline disabled:opacity-50"
            disabled={pending || saving || !text.trim()}
            onClick={() => void testDraft()}
          >
            {pending ? "Preparing sample…" : "Test without sending"}
          </button>
          {sample && (
            <div
              role="status"
              className="max-h-52 overflow-auto whitespace-pre-wrap break-words"
              tabIndex={0}
            >
              Sample · Separate test session{String.fromCharCode(10)}
              {sample}
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm">
          Standard job · Standing tool permissions apply.{" "}
          {deliverTo === "last"
            ? "The destination can change before the next run."
            : deliverTo === "none"
              ? "The reply stays in the session. Tools may still act."
              : "Check the channel and recipient before adding."}
        </p>
      )}
      {requiresPrivate && (
        <p role="alert" className="text-sm text-ink-secondary">
          Script drafts stay private. Choose “nowhere” to keep the result in the session.
        </p>
      )}
      <button
        type="submit"
        disabled={requiresPrivate || saving || !text.trim() || !schedule.trim() || chatIncomplete}
        className={cn(
          "px-4 py-1.5 text-xs rounded-lg font-medium",
          "bg-brand text-brand-foreground hover:bg-brand/90",
          "disabled:opacity-50 disabled:cursor-not-allowed",
          "transition-colors",
        )}
      >
        {saving ? "Saving…" : "Add Job"}
      </button>
    </form>
  );
}

export function CronView() {
  const [confirmDialog, confirmElement] = useConfirm();
  const gwStatus = useGatewayStore((s) => s.status);
  const request = useGatewayStore((s) => s.request);
  const jobs = useCronStore((s) => s.jobs);
  const loadError = useCronStore((s) => s.error);
  const loading = useCronStore((s) => s.loading);
  const setJobs = useCronStore((s) => s.setJobs);
  const setLoading = useCronStore((s) => s.setLoading);
  const setError = useCronStore((s) => s.setError);
  const removeJob = useCronStore((s) => s.removeJob);
  const updateJob = useCronStore((s) => s.updateJob);
  const addJob = useCronStore((s) => s.addJob);
  const runLogs = useCronStore((s) => s.runLogs);
  const setRunLogs = useCronStore((s) => s.setRunLogs);

  const refresh = useCallback(async () => {
    if (gwStatus !== "connected") return;
    const owner = useGatewayStore.getState().client;
    const before = useCronStore.getState().jobs;
    setLoading(true);
    try {
      const res = (await request("cron.list", { includeDisabled: true })) as {
        jobs?: CronJob[];
      };
      if (owner !== useGatewayStore.getState().client) return;
      if (res?.jobs && useCronStore.getState().jobs === before) setJobs(res.jobs);
      setError(null);
    } catch (err) {
      if (owner === useGatewayStore.getState().client)
        setError(err instanceof Error ? err.message : "Failed to load cron jobs");
    } finally {
      if (owner === useGatewayStore.getState().client) setLoading(false);
    }
  }, [gwStatus, request, setJobs, setLoading, setError]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const loadRuns = useCallback(
    async (id: string) => {
      const owner = useGatewayStore.getState().client;
      try {
        const res = (await request("cron.runs", { id, limit: 10 })) as { runs?: CronRunEntry[] };
        if (owner !== useGatewayStore.getState().client) return;
        setRunLogs(
          id,
          (res?.runs ?? []).toSorted((a, b) => b.ts - a.ts),
        );
      } catch {
        if (owner === useGatewayStore.getState().client) setRunLogs(id, []);
      }
    },
    [request, setRunLogs],
  );

  // The gateway reports every finished run: keep the cards current without a
  // manual refresh, including a job that was just turned off for failing.
  const onCronEvent = useCallback(
    (payload: unknown) => {
      const event = payload as { job?: CronJob | null; run?: CronRunEntry } | null;
      if (event?.job?.id) {
        updateJob(event.job.id, event.job);
        if (useCronStore.getState().runLogs[event.job.id]) void loadRuns(event.job.id);
      } else if (event?.run?.jobId) {
        // The run removed its job (a one-shot that succeeded).
        removeJob(event.run.jobId);
      }
    },
    [updateJob, removeJob, loadRuns],
  );
  useGatewayEvent("cron", onCronEvent);

  const handleToggle = useCallback(
    async (id: string, enabled: boolean) => {
      try {
        await request("cron.update", { id, patch: { enabled } });
        updateJob(id, { enabled });
      } catch (err) {
        toast.error("Toggle failed", {
          description: describeError(err),
        });
      }
    },
    [request, updateJob],
  );

  const handleRun = useCallback(
    async (id: string, expectedVersion?: string) => {
      try {
        await request("cron.run", {
          id,
          mode: "force",
          ...(expectedVersion ? { expectedVersion } : {}),
        });
        refresh();
      } catch (err) {
        toast.error("Run failed", {
          description: describeError(err),
        });
      }
    },
    [request, refresh],
  );

  const handleRemove = useCallback(
    async (id: string, label: string) => {
      if (
        !(await confirmDialog({
          title: `Remove cron job "${label}"?`,
          actionLabel: "Remove",
          destructive: true,
        }))
      )
        return;
      try {
        await request("cron.remove", { id });
        removeJob(id);
      } catch (err) {
        toast.error("Remove failed", {
          description: describeError(err),
        });
      }
    },
    [request, removeJob, confirmDialog],
  );

  const handleAdd = useCallback(
    async (params: Record<string, unknown>) => {
      const { privateDraft, ...payload } = params;
      const res = (await request(privateDraft ? "cron.private" : "cron.add", payload)) as CronJob;
      if (!res?.id || (privateDraft && !res.privateVersion))
        throw Error("No save receipt. Check existing jobs before retrying.");
      addJob(res);
    },
    [request, addJob],
  );

  return (
    <div className="mx-auto h-full w-full max-w-6xl overflow-y-auto p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Automations</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage scheduled jobs, monitors and ongoing tasks.
          </p>
        </div>
        <button
          onClick={refresh}
          disabled={loading}
          className={cn(
            "px-3 py-1.5 text-xs rounded-lg",
            "bg-brand/10 text-brand hover:bg-brand/30",
            "border border-brand/20 transition-colors",
            loading && "opacity-50",
          )}
        >
          {loading ? "Loading…" : "Refresh"}
        </button>
      </div>

      {loadError && (
        <LoadError subject="scheduled jobs" detail={loadError} retry={refresh} busy={loading} />
      )}
      <div>
        <h2 className="text-lg font-semibold text-foreground">Scheduled jobs</h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          {jobs.length} job{jobs.length !== 1 ? "s" : ""}. Things that happen at a set time.
        </p>
      </div>
      <AddCronForm onAdd={handleAdd} />

      <div className="space-y-3">
        {jobs.length === 0 && !loading && !loadError ? (
          <div className="p-8 text-center text-muted-foreground text-sm rounded-xl border border-line bg-card">
            No scheduled jobs yet
          </div>
        ) : (
          jobs.map((job) => (
            <CronJobCard
              key={job.id}
              job={job}
              onToggle={handleToggle}
              onRun={handleRun}
              onRemove={handleRemove}
              onLoadRuns={loadRuns}
              runs={runLogs[job.id]}
            />
          ))
        )}
      </div>
      <MonitorsSection />
      <TasksSection />
      {confirmElement}
    </div>
  );
}
