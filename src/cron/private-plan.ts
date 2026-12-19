import { createHash, randomUUID } from "node:crypto";
import { buildJobFromParams } from "./normalize.js";
import { parseSchedule } from "./schedule.js";
import type { CronJob } from "./types.js";

export function privatePlan(p: Record<string, unknown>, preview = false, now = Date.now()) {
  const id = preview ? randomUUID() : p.requestId;
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{10,80}$/.test(id))
    throw Error("A stable request ID is required.");
  if (typeof p.tz !== "string" || !p.tz.trim()) throw Error("Choose an IANA time zone.");
  const tz = new Intl.DateTimeFormat("en", { timeZone: p.tz.trim() }).resolvedOptions().timeZone;
  if (typeof p.schedule !== "string" || p.schedule.trim().split(/\s+/).length !== 5)
    throw Error("Use five cron fields from minutes through weekdays.");
  if (typeof p.text !== "string" || !p.text.trim()) throw Error("Enter a message.");
  const job = buildJobFromParams({
    jobId: "draft_" + id,
    schedule: p.schedule.trim(),
    tz,
    sessionTarget: "isolated",
    message: p.text.trim(),
    label: p.label,
    delivery: { mode: "none" },
    notify: false,
  });
  const version = createHash("sha256")
    .update(JSON.stringify([job.schedule, job.name, job.payload]))
    .digest("hex");
  job.privateVersion = version;
  const parser = parseSchedule(job.schedule);
  const times: number[] = [];
  let cursor = now + 1;
  for (let i = 0; i < 3; i++) {
    const next = parser.nextRunAt(cursor);
    if (next == null || !Number.isFinite(next))
      throw Error("No future occurrence. Check the schedule.");
    times.push(next);
    cursor = next + 1;
  }
  return { job, times, tz };
}
export function assertPrivateJob(job: CronJob) {
  if (!job.privateVersion) return;
  if (
    job.delivery?.mode !== "none" ||
    job.notify ||
    job.sessionTarget !== "isolated" ||
    job.schedule.kind !== "cron" ||
    job.payload.kind !== "agentTurn"
  )
    throw Error("Private jobs must stay isolated with delivery off.");
  const version = createHash("sha256")
    .update(JSON.stringify([job.schedule, job.name, job.payload]))
    .digest("hex");
  if (job.privateVersion !== version)
    throw Error("The private job changed. Review a new schedule.");
}
