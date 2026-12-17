import { beforeEach, expect, it } from "vitest";
import type { AgentEventPayload } from "../lib/message-utils";
import { recordChatActivity } from "./chat-activity";
import { useCoworkStore } from "./cowork-store";

beforeEach(() => useCoworkStore.getState().clearTasks());
const emit = (runId: string, stream: string, data: Record<string, unknown>) =>
  recordChatActivity({ runId, stream, data, seq: 1, ts: 100 } satisfies AgentEventPayload);
const rows = () => [...useCoworkStore.getState().tasks.values()];
const plan = (runId: string, label: string) =>
  emit(runId, "tool", {
    phase: "result",
    name: "plan",
    toolCallId: "plan",
    result: { tasks: [{ id: "one", label, parent_id: "one" }] },
  });

it("keeps identical plan IDs independent across runs and never infers unreported completion", () => {
  emit("a", "lifecycle", { phase: "start" });
  emit("b", "lifecycle", { phase: "start" });
  plan("a", "Check sources");
  plan("b", "Check sources");
  emit("a", "tool", {
    phase: "result",
    name: "complete",
    toolCallId: "finish",
    result: { tasks_completed: ["Check"] },
  });
  expect(
    rows()
      .filter((row) => row.kind === "plan")
      .every((row) => row.status === "pending"),
  ).toBe(true);
  emit("a", "tool", {
    phase: "result",
    name: "complete",
    toolCallId: "finish",
    result: { tasks_completed: ["Check sources"] },
  });
  expect(rows().find((row) => row.runId === "a" && row.kind === "plan")?.status).toBe("completed");
  expect(rows().find((row) => row.runId === "b" && row.kind === "plan")?.status).toBe("pending");
  expect(useCoworkStore.getState().tasks.get("a")?.status).toBe("running");
  emit("b", "lifecycle", { phase: "end", completedExplicitly: true });
  expect(rows().find((row) => row.runId === "b" && row.kind === "plan")?.status).toBe("pending");
  expect(
    rows()
      .filter((row) => row.kind === "plan")
      .every((row) => row.parentId === row.runId),
  ).toBe(true);
});

it("shows cancellation and does not turn unfinished tools or plans into successes", () => {
  emit("a", "lifecycle", { phase: "start" });
  plan("a", "Check sources");
  emit("a", "tool", { phase: "start", toolCallId: "exec", name: "exec" });
  emit("a", "lifecycle", { phase: "end", aborted: true });
  expect(rows().find((row) => row.kind === "run")?.status).toBe("stopped");
  expect(rows().find((row) => row.kind === "tool")?.status).toBe("stopped");
  expect(rows().find((row) => row.kind === "plan")?.status).toBe("pending");
});

it("preserves a returned tool and keeps a failed complete tool from certifying a plan", () => {
  emit("a", "lifecycle", { phase: "start" });
  plan("a", "Check sources");
  emit("a", "tool", { phase: "start", toolCallId: "exec", name: "exec" });
  emit("a", "tool", { phase: "result", toolCallId: "exec", name: "exec", result: "ok" });
  emit("a", "tool", {
    phase: "result",
    toolCallId: "finish",
    name: "complete",
    isError: true,
    result: { tasks_completed: ["Check sources"] },
  });
  emit("a", "lifecycle", { phase: "error", error: "provider failed" });
  expect(rows().find((row) => row.kind === "tool")?.status).toBe("completed");
  expect(rows().find((row) => row.kind === "plan")?.status).toBe("pending");
});
