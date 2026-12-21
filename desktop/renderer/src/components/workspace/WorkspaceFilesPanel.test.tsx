import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useGatewayStore } from "../../stores/gateway-store";
import { useWorkspaceStore } from "../../stores/workspace-store";
import { WorkspaceFilesPanel } from "./WorkspaceFilesPanel";

const request = vi.fn();
const state = useWorkspaceStore.getState;
const empty = { root: "/workspace", tree: [] };
beforeEach(() => {
  request.mockReset();
  useGatewayStore.setState({ request, status: "connected", connectionEpoch: 1 });
  state().reset();
});

it("shows a refused read once and keeps an empty workspace settled after retry", async () => {
  request
    .mockRejectedValueOnce(Error("unavailable"))
    .mockResolvedValueOnce(empty)
    .mockImplementation(() => new Promise(() => {}));
  render(<WorkspaceFilesPanel />);
  expect((await screen.findByRole("alert")).textContent).toContain("unavailable");
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await screen.findByText("Workspace is empty");
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenLastCalledWith("workspace.tree", {}, { timeoutMs: 60000 });
});

it("shares an in-flight scan and coalesces file events into a single refresh", async () => {
  let finish!: (value: unknown) => void;
  request
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce(empty);
  render(<WorkspaceFilesPanel />);
  const done = state().loadTree();
  await act(async () => {
    void state().loadTree(undefined, true);
    void state().loadTree(undefined, true);
    expect(request).toHaveBeenCalledTimes(1);
    finish({ root: "/old", tree: [] });
    await done;
  });
  expect(request).toHaveBeenCalledTimes(2);
  expect(state().root).toBe(empty.root);
  expect(state().treeLoading).toBe(false);
});

it("ignores late reads after reconnect and after reset", async () => {
  for (const reset of [false, true]) {
    let finish!: (value: unknown) => void;
    request.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const early = state().loadTree();
    if (reset) state().reset();
    else {
      useGatewayStore.setState({ connectionEpoch: 2 });
      request.mockResolvedValueOnce(empty);
      await state().loadTree();
    }
    finish({ root: "/old", tree: [] });
    await early;
    expect(state().root).toBe(reset ? null : empty.root);
    expect(state().treeLoading).toBe(false);
  }
});
