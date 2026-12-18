import { beforeEach, expect, it, vi } from "vitest";
import { useGatewayStore } from "./gateway-store";
import { useWorkspaceStore } from "./workspace-store";

const request = vi.fn();
const state = useWorkspaceStore.getState;
const path = "weekly.csv";
const response = { path, content: "old", revision: "a", modifiedAt: 8, size: 3 };
const receipt = {
  id: "proof",
  before: "a",
  revision: "b",
  action: "save",
  at: 9,
  bytes: 6,
  retained: true,
};
const tab = () => state().openTabs.get(path)!;
beforeEach(() => {
  request.mockReset();
  useGatewayStore.setState({ request, status: "connected" });
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState());
});
async function edit() {
  request.mockResolvedValueOnce(response);
  await state().openFile(path);
  state().setEditing(path, true);
  state().updateEditContent(path, "edited");
}
it("uses the exact base, holds a single save and keeps text typed after submission", async () => {
  await edit();
  let finish!: (value: unknown) => void;
  request.mockReturnValueOnce(
    new Promise((r) => {
      finish = r;
    }),
  );
  const saving = state().saveActiveFile();
  await state().saveActiveFile();
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenLastCalledWith("workspace.save", {
    path,
    expectedRevision: "a",
    content: "edited",
  });
  state().updateEditContent(path, "next");
  finish({ receipt });
  await saving;
  expect(tab()).toMatchObject({
    content: "edited",
    editContent: "next",
    dirty: true,
    editing: true,
    revision: "b",
  });
});
it("keeps draft through a conflict, compares latest, and requires explicit rebase", async () => {
  await edit();
  request.mockRejectedValueOnce(Error("conflict"));
  await state().saveActiveFile();
  expect(tab().reviewError).toContain("conflict");
  request.mockResolvedValueOnce({ ...response, content: "another", revision: "c" });
  await state().checkVersion(path, "latest");
  expect(tab().content).toBe("old");
  await state().checkVersion(path, "adopt");
  expect(tab()).toMatchObject({
    revision: "c",
    content: "another",
    editContent: "edited",
    dirty: true,
  });
});
it("never downgrades to unconditional writes on old gateways or accepts missing proof", async () => {
  request.mockResolvedValueOnce({ ...response, revision: undefined });
  await state().openFile(path);
  state().updateEditContent(path, "edited");
  await state().saveActiveFile();
  expect(request).toHaveBeenCalledTimes(1);
  expect(tab().dirty).toBe(true);
  state().closeTab(path);
  await edit();
  request.mockResolvedValueOnce({ written: true });
  await state().saveActiveFile();
  expect(tab().reviewError).toContain("unconfirmed");
  expect(tab().dirty).toBe(true);
});
it("rejects a late file read and restores by version id, never arbitrary submitted text", async () => {
  let finish!: (value: unknown) => void;
  request.mockReturnValueOnce(
    new Promise((r) => {
      finish = r;
    }),
  );
  const late = state().openFile("late.csv");
  await edit();
  finish({ ...response, path: "late.csv" });
  await late;
  expect(state().activeTabPath).toBe(path);
  await state().checkVersion(path, "keep");
  request.mockResolvedValueOnce({ receipt });
  await state().saveActiveFile();
  expect(request.mock.calls.at(-1)?.[0]).toBe("workspace.retain");
  request.mockResolvedValueOnce({ version: { ...receipt, content: "old" } });
  await state().checkVersion(path, "history");
  request.mockResolvedValueOnce({
    receipt: { ...receipt, action: "restore", before: "b", revision: "a", id: "new" },
  });
  await state().checkVersion(path, "restore");
  expect(request).toHaveBeenLastCalledWith("workspace.restore", {
    path,
    expectedRevision: "b",
    id: "proof",
  });
  expect(tab().content).toBe("old");
});
