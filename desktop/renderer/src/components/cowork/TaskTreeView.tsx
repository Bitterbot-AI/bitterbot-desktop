import {
  CheckCircle,
  Circle,
  Loader2,
  AlertTriangle,
  ChevronRight,
  ChevronDown,
  Square,
} from "lucide-react";
import { useState, useCallback } from "react";
import { cn } from "../../lib/utils";
import { useCoworkStore, type CoworkTask, type TaskStatus } from "../../stores/cowork-store";

function getStatusIcon(status: TaskStatus) {
  switch (status) {
    case "pending":
      return <Circle className="w-3.5 h-3.5 text-muted-foreground" />;
    case "running":
      return <Loader2 className="w-3.5 h-3.5 text-info animate-spin" />;
    case "completed":
      return <CheckCircle className="w-3.5 h-3.5 text-success" />;
    case "error":
      return <AlertTriangle className="w-3.5 h-3.5 text-danger" />;
    case "stopped":
      return <Square className="w-3.5 h-3.5 text-muted-foreground" />;
  }
}

function getStatusColor(status: TaskStatus) {
  switch (status) {
    case "pending":
    case "stopped":
      return "text-muted-foreground";
    case "running":
      return "text-info";
    case "completed":
      return "text-success";
    case "error":
      return "text-danger";
  }
}

function TaskNode({ task, depth = 0 }: { task: CoworkTask; depth?: number }) {
  const [expanded, setExpanded] = useState(true);
  const getChildren = useCoworkStore((s) => s.getChildren);
  const children = getChildren(task.id);
  const hasChildren = children.length > 0;

  const toggle = useCallback(() => setExpanded((e) => !e), []);

  return (
    <div>
      <div
        className={cn(
          "flex items-start gap-2 px-3 py-1.5 hover:bg-accent/50 transition-colors rounded-md cursor-default",
          task.status === "running" && "bg-info/5",
        )}
        style={{ paddingLeft: `${12 + depth * 16}px` }}
      >
        {/* Expand toggle */}
        {hasChildren ? (
          <button
            onClick={toggle}
            aria-label={`${expanded ? "Collapse" : "Expand"} ${task.label}`}
            aria-expanded={expanded}
            className="mt-0.5 flex-shrink-0 text-muted-foreground hover:text-foreground transition-colors"
          >
            {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          </button>
        ) : (
          <span className="w-3 flex-shrink-0" />
        )}

        {/* Status icon */}
        <span className="mt-0.5 flex-shrink-0">{getStatusIcon(task.status)}</span>

        {/* Label and info */}
        <div className="flex-1 min-w-0">
          <span className={cn("text-xs font-medium", getStatusColor(task.status))}>
            {task.label}
          </span>

          <p className="text-2xs text-muted-foreground">
            {task.status === "completed"
              ? task.kind === "plan"
                ? "Reported complete"
                : "Returned"
              : task.status}
          </p>

          {task.reasoning && (
            <p className="text-badge text-muted-foreground/60 mt-0.5 line-clamp-2">
              {task.reasoning}
            </p>
          )}

          {task.error && (
            <p className="text-badge text-danger/80 mt-0.5 line-clamp-2">{task.error}</p>
          )}
        </div>

        {/* Duration */}
        {task.startedAt && task.endedAt && (
          <span className="text-badge text-muted-foreground/40 flex-shrink-0 mt-0.5">
            {formatDuration(task.endedAt - task.startedAt)}
          </span>
        )}
      </div>

      {/* Children */}
      {expanded && hasChildren && (
        <div>
          {children.map((child) => (
            <TaskNode key={child.id} task={child} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const secs = Math.floor(ms / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const remainSecs = secs % 60;
  return `${mins}m ${remainSecs}s`;
}

export function TaskTreeView() {
  const tasks = useCoworkStore((s) => s.tasks);
  const rootTaskIds = useCoworkStore((s) => s.rootTaskIds);

  if (tasks.size === 0) {
    return null;
  }

  return (
    <div className="space-y-0.5">
      {rootTaskIds.map((id) => {
        const task = tasks.get(id);
        if (!task) return null;
        return <TaskNode key={id} task={task} />;
      })}
    </div>
  );
}
