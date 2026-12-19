import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, it, vi, expect } from "vitest";
import { GatewayClient } from "../../lib/gateway-client";
import { useConfigStore } from "../../stores/config-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { ConfigView } from "./ConfigView";
let hash = "original";
const request = vi.fn();
beforeEach(() => {
  hash = "original";
  request.mockReset().mockImplementation(async (method: string) => {
    if (method === "config.get") return { hash, valid: true, exists: true, raw: "{}", config: {} };
    if (method === "config.schema") return {};
    if (method === "config.apply") return { ok: false };
    throw new Error(method);
  });
  const client = new GatewayClient({ url: "ws://test.invalid" });
  client.request = request;
  useGatewayStore.setState({
    client,
    request,
    status: "connected",
    hello: {
      type: "hello-ok",
      protocol: 3,
      features: { methods: ["config.get", "config.apply", "config.patch"] },
    },
  });
  useConfigStore.setState({ ...useConfigStore.getInitialState(), rawMode: true });
});
it("keeps raw edits across refresh, refused save and remount, blocking a different base", async () => {
  const user = userEvent.setup();
  const view = render(<ConfigView />);
  const box = await screen.findByRole("textbox", { name: "Raw gateway settings" });
  await user.clear(box);
  await user.type(box, "edited");
  await user.click(screen.getByRole("button", { name: "Save & Apply" }));
  expect(request).not.toHaveBeenCalledWith("config.apply", expect.anything());
  await user.click(await screen.findByRole("button", { name: "Apply settings" }));
  await screen.findByText(/Save unconfirmed/);
  expect(request).toHaveBeenCalledWith("config.apply", { raw: "edited", baseHash: "original" });
  hash = "changed";
  view.unmount();
  render(<ConfigView />);
  await screen.findByText(/Settings changed elsewhere/);
  expect(screen.getByDisplayValue("edited")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Save & Apply" }));
  expect(request.mock.calls.filter(([method]) => method === "config.apply")).toHaveLength(1);
  await user.click(screen.getByText("Discard edits and refresh"));
  await user.click(await screen.findByRole("button", { name: "Discard edits" }));
  await waitFor(() => expect(useConfigStore.getState().snapshot?.baseHash).toBe("changed"));
  expect(screen.getByDisplayValue("{}")).toBeTruthy();
});
it("clears saved credentials and pending edits on logout", async () => {
  render(<ConfigView />);
  await screen.findByDisplayValue("{}");
  act(() => {
    useConfigStore.setState({ rawDraft: "private", form: new Map([["private", "value"]]) });
    useGatewayStore.getState().disconnect();
  });
  expect(useConfigStore.getState()).toMatchObject({
    rawDraft: "",
    snapshot: null,
    form: new Map(),
  });
});
