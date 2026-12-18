import { useState } from "react";
import { readArtifact, useArtifactStore } from "../../stores/artifact-store";
import { useChatStore, type TaskState } from "../../stores/chat-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useProjectsStore } from "../../stores/projects-store";
import { useReviewStore } from "../../stores/review-store";
import { useUIStore } from "../../stores/ui-store";
import { useWorkspaceStore } from "../../stores/workspace-store";

const action = "underline underline-offset-4 px-1 py-1 text-sm disabled:opacity-60";

function StageProposal({ text, bound }: { text: string; bound: boolean }) {
  const tabs = useWorkspaceStore((s) => s.openTabs);
  const [selected, setSelected] = useState("");
  const project = useProjectsStore((s) => s.activeProjectId);
  const matches = [...text.matchAll(/^```[^\n]*\n([\s\S]*?)\n```\s*$/gm)];
  const proposed = matches.length === 1 ? matches[0][1] : null;
  if (project || bound)
    return <p>Project proposal only. Workspace handoff is unavailable in a project.</p>;
  if (!proposed) return <p>No single fenced replacement to stage. Review the reply manually.</p>;
  const targets = [...tabs.values()].filter(
    (t) => t.revision && !t.dirty && !t.pendingSave && /\.(txt|csv|tsv|md)$/i.test(t.path),
  );
  return (
    <div className="my-1">
      <p>
        Stage the proposed text for comparison. Only Save in Files can apply this replacement.{" "}
        {targets.length ? "" : "Open a saved text file in Files first."}
      </p>
      <select
        aria-label="File to review"
        className="max-w-full bg-canvas"
        value={selected}
        onChange={(e) => setSelected(e.target.value)}
      >
        <option value="">Choose an open file</option>
        {targets.map((t) => (
          <option key={t.path} value={t.path}>
            {t.path}
          </option>
        ))}
      </select>
      <button
        className={action}
        disabled={!targets.some((t) => t.path === selected)}
        onClick={() => {
          const state = useWorkspaceStore.getState();
          const tab = state.openTabs.get(selected);
          if (
            !tab?.revision ||
            tab.dirty ||
            tab.pendingSave ||
            useProjectsStore.getState().activeProjectId
          )
            return;
          state.activateTab(selected);
          state.setEditing(selected, true);
          state.updateEditContent(selected, proposed);
          useUIStore.getState().setActiveTab("workspace");
        }}
      >
        Stage in Files
      </button>
    </div>
  );
}

export function TaskSummary({ task }: { task: TaskState }) {
  const { runId, status, policy } = task;
  const { configuredExec: exec } = policy;
  const calls = useChatStore((s) => s.toolCalls).filter((call) => call.runId === runId);
  const message = useChatStore((s) => s.messages.find((m) => m.id === s.runMessages[runId]));
  const sessionKey = useChatStore((s) => s.sessionKey);
  const update = useChatStore((s) => s.updateTask);
  const canCascade = useGatewayStore((s) => s.hello?.features?.methods?.includes("chat.stopTree"));
  const history = useReviewStore((s) => s.history);
  const pending = useReviewStore((s) => s.pending);
  const decisions = [
    ...new Map(
      [...pending, ...history]
        .filter((d) => d.runId === runId && d.sessionKey === sessionKey)
        .map((d) => [d.id, d]),
    ).values(),
  ];
  const [mark, setMark] = useState("");
  async function record(value: "yes" | "no" | "delete") {
    if (!task.receiptKey) {
      if (value !== "delete") update(runId, { feedback: value });
      return;
    }
    setMark("Saving…");
    try {
      const res = await useGatewayStore
        .getState()
        .request<{ ok: boolean }>("chat.receipt.mark", {
          runId,
          sessionKey: task.receiptKey,
          mark: value,
        });
      if (!res?.ok) throw Error();
      if (value === "delete") update(runId, { receiptKey: undefined, feedback: undefined });
      else update(runId, { feedback: value });
      setMark(
        value === "delete"
          ? "Receipt deleted. The conversation stays in history."
          : "Feedback saved for this run.",
      );
    } catch {
      setMark("Couldn’t update this receipt. Try again.");
    }
  }
  const [stopping, setStopping] = useState(false);
  const proof = calls
    .filter(
      (t) => t.status === "completed" && ["create_artifact", "create-artifact"].includes(t.name),
    )
    .map((t) => readArtifact(t.result))
    .filter(Boolean);
  const stopAll = async () => {
    if (stopping) return;
    setStopping(true);
    const active = useChatStore.getState().activeRun?.runId === runId;
    update(runId, {
      ...(active ? { status: "Stop requested" as const } : {}),
      stopDetail: "Requesting stop…",
    });
    try {
      const res = await useGatewayStore
        .getState()
        .request<{ children: number; queued: number; runIds: string[] }>("chat.stopTree", {
          sessionKey,
        });
      update(runId, {
        stopDetail:
          res.runIds.length +
          " run stops requested · " +
          res.children +
          " child tasks signalled · " +
          res.queued +
          " queued items cleared",
        ...(active &&
        !res.runIds.includes(runId) &&
        useChatStore.getState().activeRun?.runId === runId
          ? { status: "Stop unconfirmed" as const }
          : {}),
      });
    } catch {
      update(runId, {
        ...(useChatStore.getState().activeRun?.runId === runId
          ? { status: "Stop unconfirmed" as const }
          : {}),
        stopDetail: "Conversation stop was not confirmed. Check child tasks and permissions.",
      });
    } finally {
      setStopping(false);
    }
  };
  return (
    <details className="mx-auto w-full max-w-[800px] max-h-56 overflow-auto px-4 text-sm text-ink-secondary">
      <summary className="cursor-pointer py-2 break-words">
        <span role="status">
          {status} ·{" "}
          {policy.mode === "review"
            ? "File proposal"
            : policy.mode === "draft"
              ? "Draft only"
              : "Configured access"}
          {calls.length ? " · " + calls.length + " steps · " + calls.at(-1)?.name : ""}
        </span>
        <span className="block truncate">{task.goal}</span>
      </summary>
      <p>
        {policy.projectOnly ? "Project scope. " : ""}
        {policy.tools === "none"
          ? "Gateway disabled tools, commands, delegation and delivery."
          : policy.tools === "configured"
            ? "Standing rules apply. Configured command host " +
              (exec?.host ?? "default") +
              ", security " +
              (exec?.security ?? "default") +
              ", approval " +
              (exec?.ask ?? "default") +
              ". Session and host restrictions can narrow these settings."
            : "Gateway scope unconfirmed."}
      </p>
      <p>
        {message?.usage?.cost != null
          ? "Reported model cost $" + message.usage.cost.toFixed(4)
          : "Cost unavailable"}{" "}
        ·{" "}
        {calls.length
          ? calls.filter((t) => t.status === "error").length + " reported tool errors"
          : "No tool events received"}
      </p>
      {decisions.map((d) => (
        <p key={d.id}>
          {d.tool} · {d.status} · {d.id}
        </p>
      ))}
      {proof.map(
        (a) =>
          a && (
            <button
              key={a.revision + a.id}
              className={action}
              onClick={() => {
                useArtifactStore.getState().openArtifact(a.id, a);
                useUIStore.getState().setToolPanelOpen(true);
              }}
            >
              {a.title} · Saved v{a.version}
            </button>
          ),
      )}
      {calls.length > 0 && (
        <button
          className={action}
          onClick={() => {
            useArtifactStore.getState().setPanelMode("tools");
            useUIStore.getState().setToolPanelOpen(true);
          }}
        >
          Inspect this run in Computer
        </button>
      )}
      {status === "Reply ready" &&
        policy.mode === "review" &&
        policy.tools === "none" &&
        message && <StageProposal bound={policy.projectOnly === true} text={message.content} />}
      {status === "Reply ready" && (
        <div>
          Did this work?{" "}
          {(["yes", "no"] as const).map((value) => (
            <button
              key={value}
              className={action}
              aria-pressed={task.feedback === value}
              disabled={mark === "Saving…"}
              onClick={() => void record(value)}
            >
              {value === "yes" ? "Yes" : "No"}
            </button>
          ))}
          {task.feedback && !task.receiptKey && (
            <span>Marked {task.feedback} for this run in this view only.</span>
          )}
        </div>
      )}
      {task.receiptKey && (
        <p>
          Run metadata stays on this gateway for up to 7 days.{" "}
          <button
            disabled={mark === "Saving…"}
            className={action}
            onClick={() => void record("delete")}
          >
            Delete receipt
          </button>
        </p>
      )}
      {mark && <p role="status">{mark}</p>}
      {canCascade && policy.mode === "standard" && (
        <button className={action} disabled={stopping} onClick={() => void stopAll()}>
          Stop all runs and child tasks in this conversation
        </button>
      )}
      {task.stopDetail && <p role="status">{task.stopDetail}</p>}
      {(task.stopDetail || status.startsWith("Stop")) && (
        <p>Stopping cannot reverse completed actions. Inspect external effects separately.</p>
      )}
    </details>
  );
}
