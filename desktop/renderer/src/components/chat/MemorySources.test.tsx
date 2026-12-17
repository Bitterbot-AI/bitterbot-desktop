import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { GatewayClient } from "../../lib/gateway-client";
import { useChatStore } from "../../stores/chat-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { MemorySources } from "./MemorySources";

const source = {
  source: "memory",
  path: "memory/notes.md",
  snippet: "Reports on Friday",
  superseded: false,
};
const memory = {
  id: "real-id",
  path: source.path,
  kind: "own",
  editable: true,
  text: source.snippet,
};
const methods = [
  "sessions.resolve",
  "sessions.search",
  "memory.list",
  "memory.get",
  "memory.forgetPreview",
];
const request = vi.fn();
beforeEach(() => {
  const client = new GatewayClient({ url: "ws://test.invalid" });
  request.mockReset().mockImplementation(async (method: string) => {
    if (method === "sessions.resolve") return { key: "agent:work:report" };
    if (method === "memory.list") return { memories: [memory], nextCursor: null };
    if (method === "memory.get") return memory;
    if (method === "memory.forgetPreview") return { planHash: "verified", counts: {} };
    if (method === "memory.forget") return { ok: true };
    throw new Error("unexpected " + method);
  });
  client.request = request;
  useChatStore.setState({ sessionKey: "report" });
  useGatewayStore.setState({
    client,
    request,
    status: "connected",
    hello: { type: "hello-ok", protocol: 3, features: { methods } },
  });
});
it("shows project citations without personal memory controls", async () => {
  render(<MemorySources sources={[{ ...source, source: "project", name: "weekly.md" }]} />);
  await userEvent.click(screen.getByText("1 project result"));
  expect(screen.getByText("weekly.md")).toBeTruthy();
  expect(screen.queryByText("Manage memories")).toBeNull();
  expect(screen.queryByText("Check saved memory")).toBeNull();
  expect(request).not.toHaveBeenCalled();
});
async function open() {
  const user = userEvent.setup();
  render(<MemorySources sources={[source]} />);
  await user.click(screen.getByText("1 memory result"));
  return user;
}
it("checks the exact live record and binds the preview and delete to the selected agent", async () => {
  const user = await open();
  await user.click(screen.getByText("Check saved memory"));
  await user.click(await screen.findByText("Forget"));
  expect(request).toHaveBeenCalledWith("memory.forgetPreview", { id: "real-id", agentId: "work" });
  expect(request).not.toHaveBeenCalledWith("memory.forget", expect.anything());
  await user.click(await screen.findByRole("button", { name: "Forget" }));
  await screen.findByText("Memory forgotten.");
  expect(request).toHaveBeenCalledWith("memory.forget", {
    id: "real-id",
    agentId: "work",
    planHash: "verified",
  });
});
it("keeps ambiguous or outdated transcript hits read only", async () => {
  request
    .mockResolvedValueOnce({ key: "agent:work:report" })
    .mockResolvedValueOnce({ memories: [memory, memory], nextCursor: null });
  const user = await open();
  await user.click(screen.getByText("Check saved memory"));
  await screen.findByText(/Couldn’t verify/);
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("Forget")).toBeNull();
});
it("blocks a changed target between inspection and review", async () => {
  const user = await open();
  await user.click(screen.getByText("Check saved memory"));
  const forget = await screen.findByText("Forget");
  request.mockResolvedValueOnce({ key: "agent:other:report" });
  await user.click(forget);
  await screen.findByText(/Couldn’t verify/);
  expect(request).not.toHaveBeenCalledWith("memory.forgetPreview", expect.anything());
});
it("hides change controls for a read-only device even if it advertises every method", async () => {
  useGatewayStore.setState({
    hello: {
      type: "hello-ok",
      protocol: 3,
      features: { methods },
      auth: { scopes: ["operator.read"] },
    },
  });
  await open();
  expect(screen.queryByText("Check saved memory")).toBeNull();
  expect(request).not.toHaveBeenCalled();
});
