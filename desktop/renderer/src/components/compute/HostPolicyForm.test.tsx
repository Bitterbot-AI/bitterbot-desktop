import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { HostPolicyForm } from "./HostPolicyForm";
const request = vi.hoisted(() => vi.fn());
vi.mock("../../stores/gateway-store", () => ({
  useGatewayStore: (select: (s: { request: typeof request }) => unknown) => select({ request }),
}));
afterEach(() => {
  cleanup();
  request.mockReset();
});
const host = {
  version: 1 as const,
  worker: "local-worker" as const,
  device: crypto.randomUUID(),
  epoch: 1,
  reason: null,
  busy: false,
  used_seconds: 15,
  policy: { name: "Studio", idle_only: false, idle_minutes: 10, daily_minutes: 60 },
};
it("activates monitoring only after saving and omits all identifiers from the update", async () => {
  render(<HostPolicyForm host={host} disabled={false} />);
  expect(screen.queryByLabelText("Idle minutes")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByLabelText("Minutes per day"), { target: { value: 25 } });
  expect(request).not.toHaveBeenCalled();
  const policy = { ...host.policy, idle_only: true, daily_minutes: 25 };
  request.mockResolvedValue({ ...host, policy });
  fireEvent.click(screen.getByRole("button", { name: "Save device settings" }));
  await screen.findByText("Device settings saved.");
  expect(request).toHaveBeenCalledWith("soapbox.host.policy", policy);
});
it("shows a fail-closed reading state and disables edits when work is disabled", () => {
  render(<HostPolicyForm host={{ ...host, reason: "signal_missing" }} disabled />);
  expect(screen.getByText(/Waiting for current activity/)).toBeTruthy();
  expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(true);
});
