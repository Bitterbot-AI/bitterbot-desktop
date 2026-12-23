import { getActiveTaskStore } from "../tasks/store.js";
import { isTerminal } from "../tasks/types.js";
import type { CronJob } from "./types.js";

export class TaskWakeupSkipped extends Error {}

// A stopped task can still have a pending or deferred wakeup. Check at
// dispatch and again after awaits, before submitting an announcement.
export function checkTaskWakeup(job: CronJob, phase: "start" | "announce") {
  if (job.payload.kind !== "agentTurn" || job.payload.taskId === undefined) return;
  const store = getActiveTaskStore();
  if (!store) throw new Error("Task storage unavailable. Cannot verify the wakeup.");
  const task = store.get(job.payload.taskId);
  // A run may complete its own task and still have a final result to report.
  if (!task || task.status === "stopped" || (phase === "start" && isTerminal(task.status))) {
    throw new TaskWakeupSkipped("Task missing or ended. Skipping the remaining wakeup work.");
  }
}
