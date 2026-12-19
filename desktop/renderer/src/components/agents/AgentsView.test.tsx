import { render, screen, act, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, it, expect, vi } from "vitest";
import { useAgentsStore } from "../../stores/agents-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { AgentsView } from "./AgentsView";

const request = vi.fn();
const file = { name: "TOOLS.md", path: "TOOLS.md", missing: false };
function respond(method: string, params: { agentId: string }) {
  if (method === "agents.list") return { agents: [{ id: "first" }, { id: "second" }] };
  if (method === "agents.files.list") return { files: [file] };
  if (method === "agents.files.get")
    return { file: { ...file, revision: "base", content: params.agentId + " content" } };
  throw Error(method);
}
beforeEach(() => {
  useAgentsStore.setState(useAgentsStore.getInitialState());
  useGatewayStore.setState({ status: "connected", request });
  request.mockReset();
});
it("ignores files that arrive after switching agents", async () => {
  let finish!: (v: unknown) => void;
  const later = new Promise((resolve) => {
    finish = resolve;
  });
  request.mockImplementation(async (method: string, p: { agentId: string }) =>
    method === "agents.files.get" && p.agentId === "first" ? later : respond(method, p),
  );
  render(<AgentsView />);
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith("agents.files.get", { agentId: "first", name: file.name }),
  );
  await userEvent.selectOptions(screen.getByLabelText("Select agent"), "second");
  expect(await screen.findByText("second content")).toBeTruthy();
  await act(async () => {
    finish({ file: { ...file, content: "late content" } });
    await later;
  });
  expect(screen.queryByText("late content")).toBeNull();
  expect(screen.getByText("second content")).toBeTruthy();
});
it("keeps an unsaved edit through failure and saves to the right agent on retry", async () => {
  let fail = true;
  request.mockImplementation(async (method: string, p: { agentId: string }) => {
    if (method === "agents.files.set" && !fail) return { ok: true, file: { revision: "new" } };
    return respond(method, p);
  });
  render(<AgentsView />);
  await userEvent.click(await screen.findByText("Edit"));
  const input = screen.getByRole("textbox", { name: "Edit TOOLS.md" });
  fireEvent.change(input, { target: { value: "keep this edit" } });
  await userEvent.click(screen.getByText("Save"));
  expect(screen.getByDisplayValue("keep this edit")).toBeTruthy();
  fail = false;
  await userEvent.click(screen.getByText("Save"));
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.getByText("keep this edit")).toBeTruthy();
  expect(request).toHaveBeenCalledWith("agents.files.set", {
    agentId: "first",
    name: file.name,
    content: "keep this edit",
    expectedRevision: "base",
  });
});
it("never treats an unreadable file as an editable empty file", async () => {
  request.mockImplementation(async (method: string, p: { agentId: string }) =>
    method === "agents.files.get" ? {} : respond(method, p),
  );
  render(<AgentsView />);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Edit")).toBeNull();
  request.mockImplementation(respond);
  await userEvent.click(screen.getByText("Retry"));
  expect(await screen.findByText("first content")).toBeTruthy();
});
