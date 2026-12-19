import { render, fireEvent, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { sendChatMessage } from "../../lib/chat-send";
import { useChatStore, type TaskState } from "../../stores/chat-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useProjectsStore } from "../../stores/projects-store";
import { useWorkspaceStore } from "../../stores/workspace-store";
import { TaskSummary } from "./TaskSummary";
const request = vi.fn();
const task: TaskState = {
  runId: "a",
  goal: "Revise report",
  status: "Reply ready",
  policy: { mode: "review", tools: "none" },
};
beforeEach(() => {
  request.mockReset();
  useChatStore.setState({
    ...useChatStore.getInitialState(),
    task,
    runMessages: { a: "m" },
    messages: [
      {
        id: "m",
        role: "assistant",
        timestamp: 1,
        content: "Proposal\n```csv\nname,amount\nreport,2\n```",
      },
    ],
  });
  useProjectsStore.setState({ activeProjectId: null });
  useGatewayStore.setState({ status: "connected", request, hello: null });
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState());
});
it("never sends a proposal to an unsupported gateway", async () => {
  await expect(sendChatMessage("revise", [], undefined, true, true)).rejects.toThrow(/review mode/);
  expect(request).not.toHaveBeenCalled();
});
it("only stages into a clean tab after file selection and leaves saving separate", async () => {
  request.mockResolvedValueOnce({
    path: "weekly.csv",
    content: "old",
    revision: "base",
    size: 3,
    modifiedAt: 1,
  });
  await useWorkspaceStore.getState().openFile("weekly.csv");
  render(<TaskSummary task={task} />);
  fireEvent.click(screen.getByText(/Reply ready/));
  const stage = screen.getByText("Stage in Files") as HTMLButtonElement;
  expect(stage.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("File to review"), { target: { value: "weekly.csv" } });
  fireEvent.click(stage);
  expect(useWorkspaceStore.getState().openTabs.get("weekly.csv")).toMatchObject({
    content: "old",
    revision: "base",
    editing: true,
    dirty: true,
    editContent: "name,amount\nreport,2",
  });
  expect(request).toHaveBeenCalledTimes(1);
});
it("keeps project proposals out of personal files and ignores unrelated tool events", () => {
  useProjectsStore.setState({ activeProjectId: "private" });
  useChatStore.getState().addToolCall({
    id: "x",
    runId: "other",
    args: {},
    status: "running",
    timestamp: 0,
    name: "wrong tool",
  });
  render(<TaskSummary task={task} />);
  expect(screen.queryByText("Stage in Files")).toBeNull();
  expect(screen.getByText(/Project proposal only/)).toBeTruthy();
  expect(screen.queryByText(/wrong tool/)).toBeNull();
});
it("ignores stale feedback, does not infer success from empty or error results, and clears on session switch", () => {
  const chat = useChatStore.getState();
  chat.startRun("new", { mode: "standard", goal: "test" });
  chat.updateTask("a", { feedback: "yes" });
  chat.finalizeRun("new");
  expect(useChatStore.getState().task?.status).toBe("Check history");
  expect(useChatStore.getState().task?.feedback).toBeUndefined();
  chat.startRun("err", { mode: "review", goal: "test" });
  chat.finalizeRun("err", {
    id: "e",
    content: "failed",
    role: "assistant",
    timestamp: 1,
    stopReason: "error",
  });
  expect(useChatStore.getState().task?.status).toBe("Failed");
  chat.setSessionKey("elsewhere");
  expect(useChatStore.getState().task).toBeUndefined();
});
