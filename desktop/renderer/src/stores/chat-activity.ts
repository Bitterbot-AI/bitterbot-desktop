import type { AgentEventPayload } from "../lib/message-utils";
import { formatToolOutput } from "../lib/message-utils";
import { useCoworkStore } from "./cowork-store";

const COMPLETE_TOOLS = new Set(["complete", "task_complete", "task-complete"]);
const SKIP_TOOLS = new Set([
  "read",
  "read-file",
  "read_file",
  "ls",
  "list-directory",
  "list_directory",
  "find",
  "grep",
  "plan",
  ...COMPLETE_TOOLS,
]);
const planId = (runId: string, id: string) => JSON.stringify(["plan", runId, id]);
const toolId = (runId: string, id: string) => JSON.stringify(["tool", runId, id]);

/** Ephemeral observations, deliberately separate from persisted task completion. */
export function recordChatActivity(event: AgentEventPayload) {
  const { upsertTask, updateTaskStatus, tasks } = useCoworkStore.getState();
  const { data, runId } = event;
  if (event.stream === "lifecycle") {
    if (data.phase === "start")
      upsertTask({
        id: runId,
        runId,
        kind: "run",
        label: typeof data.label === "string" ? data.label : "Agent run",
        status: "running",
        startedAt: event.ts,
      });
    if (data.phase === "end" || data.phase === "error") {
      const status =
        data.phase === "error" ? "error" : data.aborted === true ? "stopped" : "completed";
      updateTaskStatus(runId, status, typeof data.error === "string" ? data.error : undefined);
      // An unfinished tool did not return merely because its parent ended.
      for (const task of tasks.values())
        if (task.runId === runId && task.kind === "tool" && task.status === "running")
          updateTaskStatus(task.id, status === "error" ? "error" : "stopped");
    }
    return;
  }
  if (event.stream !== "tool" || typeof data.toolCallId !== "string") return;
  const name = typeof data.name === "string" ? data.name.toLowerCase() : "tool";
  if (data.phase === "start" && !SKIP_TOOLS.has(name)) {
    const args =
      data.args && typeof data.args === "object" ? (data.args as Record<string, unknown>) : {};
    const primary = [args.command, args.file_path, args.path, args.query, args.url].find(
      (value) => typeof value === "string",
    );
    const suffix = typeof primary === "string" ? primary.slice(0, 60) : "";
    upsertTask({
      id: toolId(runId, data.toolCallId),
      runId,
      kind: "tool",
      parentId: runId,
      label: suffix ? `${name}: ${suffix}` : name,
      status: "running",
      startedAt: event.ts,
    });
  }
  if (data.phase !== "result") return;
  updateTaskStatus(toolId(runId, data.toolCallId), data.isError === true ? "error" : "completed");
  if (data.isError === true || (name !== "plan" && !COMPLETE_TOOLS.has(name))) return;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(formatToolOutput(data.result) ?? "");
  } catch {
    return;
  }
  if (!parsed || typeof parsed !== "object") return;
  if (name === "plan" && Array.isArray(parsed.tasks))
    for (const raw of parsed.tasks) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Record<string, unknown>;
      if (typeof row.id !== "string" || typeof row.label !== "string") continue;
      // Keep rows flat under the run: untrusted plan parent IDs may be cyclic.
      upsertTask({
        id: planId(runId, row.id),
        runId,
        kind: "plan",
        parentId: runId,
        label: row.label,
        status: "pending",
      });
    }
  if (COMPLETE_TOOLS.has(name) && Array.isArray(parsed.tasks_completed)) {
    const completed = new Set(
      parsed.tasks_completed.filter((value): value is string => typeof value === "string"),
    );
    for (const task of tasks.values())
      if (task.runId === runId && task.kind === "plan" && completed.has(task.label))
        updateTaskStatus(task.id, "completed");
  }
}
