import { useMemo } from "react";
import { useCronStore, cronJobHealth, type CronJob } from "./cron-store";
import { useGatewayStore } from "./gateway-store";
import { useOutbox, type Attempt } from "./outbox";
import { useReviewStore } from "./review-store";
import { type Receipt, useRunHistory } from "./run-history";
import { localKey, useSessionRuns } from "./session-runs";

type Runs = ReturnType<typeof useSessionRuns.getState>["byChat"];
export function attentionItems(
  attempts: Attempt[],
  runs: Runs,
  jobs: CronJob[],
  receipts: Receipt[] = [],
) {
  const items: {
    id: string;
    label: string;
    session?: string;
    job?: CronJob;
    runId?: string;
    receipt?: Receipt;
    ready?: boolean;
  }[] = [];
  const seen = new Set<string>();
  for (const attempt of attempts) {
    if (attempt.status === "sending") continue;
    seen.add(attempt.id);
    items.push({
      id: "delivery:" + attempt.id,
      session: attempt.session,
      label:
        attempt.status === "failed"
          ? "Message not sent"
          : attempt.status === "checking"
            ? "Checking delivery"
            : "Delivery unconfirmed",
    });
  }
  for (const [session, run] of Object.entries(runs)) {
    if (seen.has(run.id) || run.status === "Working" || run.status === "Stopped") continue;
    seen.add(run.id);
    items.push({
      ready: run.status === "Finished",
      id: "run:" + run.id,
      session,
      runId: run.id,
      label:
        run.status === "Finished"
          ? "Reply ready"
          : run.status === "Failed"
            ? "Run failed"
            : "Interrupted · check history",
    });
  }
  for (const job of jobs) {
    const health = cronJobHealth(job);
    if (health.tone === "bad" || health.tone === "warn")
      items.push({ id: "job:" + job.id, job, label: health.text });
  }
  for (const r of receipts) {
    if (seen.has(r.runId) || r.seen || r.state === "started" || r.state === "stopped") continue;
    seen.add(r.runId);
    items.push({
      id: "run:" + r.runId,
      session: localKey(r.sessionKey),
      runId: r.runId,
      receipt: r,
      ready: r.state === "reply",
      label:
        r.state === "reply"
          ? r.mode === "standard"
            ? "Reply ready"
            : "Draft ready"
          : r.state === "failed"
            ? "Run failed"
            : "Interrupted · check history",
    });
  }
  return items.sort((a, b) => Number(!!a.ready) - Number(!!b.ready));
}

export function useAttention() {
  const approvals = useReviewStore((s) => s.pending.length);
  const attempts = useOutbox((s) => s.attempts);
  const runs = useSessionRuns((s) => s.byChat);
  const jobs = useCronStore((s) => s.jobs);
  const receipts = useRunHistory((s) => s.runs);
  const items = useMemo(
    () => attentionItems(attempts, runs, jobs, receipts),
    [attempts, runs, jobs, receipts],
  );
  return { items, count: approvals + items.length };
}

// Never let a late list response overwrite a newer event or another account.
export function watchJobFailures() {
  const gateway = useGatewayStore.getState();
  if (gateway.status !== "connected" || !gateway.hello?.features?.methods?.includes("cron.list"))
    return;
  let live = true;
  let fetching = true;
  const original = useCronStore.getState().jobs;
  const changes = new Map<string, CronJob | null>();
  const unsubscribe = gateway.subscribe(({ event, payload }) => {
    if (event !== "cron" || gateway.client !== useGatewayStore.getState().client) return;
    const data = payload as { job?: CronJob; run?: { jobId?: string } } | null;
    const id = data?.job?.id ?? data?.run?.jobId;
    if (!id) return;
    const job = data?.job ?? null;
    if (fetching) changes.set(id, job);
    const state = useCronStore.getState();
    if (!job) state.removeJob(id);
    else if (state.jobs.some((j) => j.id === id)) state.updateJob(id, job);
    else state.addJob(job);
  });
  void gateway
    .request<{ jobs: CronJob[] }>("cron.list", { includeDisabled: true })
    .then(({ jobs }) => {
      if (!live || gateway.client !== useGatewayStore.getState().client || !Array.isArray(jobs))
        return;
      const current = useCronStore.getState();
      if (current.jobs !== original && changes.size === 0) return;
      const latest = new Map(jobs.map((j) => [j.id, j]));
      for (const [id, job] of changes) {
        if (job) latest.set(id, job);
        else latest.delete(id);
      }
      current.setJobs([...latest.values()]);
    })
    .catch(() => {
      /* CronView owns the retry UI for an unavailable scheduler. */
    })
    .finally(() => {
      fetching = false;
      changes.clear();
    });
  return () => {
    live = false;
    unsubscribe();
  };
}
