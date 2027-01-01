import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, it, vi, expect } from "vitest";
import { HostReadiness } from "./HostReadiness";
import { UseDonated } from "./UseDonated";
const fake = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../../stores/gateway-store", () => ({
  useGatewayStore: (select: (s: typeof fake) => unknown) => select(fake),
}));
afterEach(() => {
  cleanup();
  fake.request.mockReset();
});
it("separates inspection from the local installer and operator activation", async () => {
  fake.request.mockResolvedValue({
    ready: false,
    checks: [{ label: "Docker", ok: false, fix: "Start Docker." }],
    installer: "terminal",
  });
  render(<HostReadiness locked={false} />);
  const button = await screen.findByRole("button", { name: "Install prerequisites" });
  expect(fake.request.mock.calls).toEqual([["soapbox.setup.readiness"]]);
  fireEvent.click(button);
  await screen.findByText(/Confirm in the gateway terminal/);
  expect(fake.request.mock.calls[1]).toEqual(["soapbox.setup.prerequisites", { confirm: true }]);
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  await waitFor(() => expect(fake.request).toHaveBeenCalledTimes(3));
  expect(fake.request.mock.calls[2]).toEqual(["soapbox.setup.readiness"]);
});
it("starts private and patches only the approved free permissions after review", async () => {
  fake.request
    .mockResolvedValueOnce({ hash: "revision", config: {} })
    .mockResolvedValueOnce({ ok: true });
  render(<UseDonated onClose={() => {}} />);
  const workflows = screen.getByLabelText(/Complex workflows/) as HTMLInputElement;
  await waitFor(() => expect(workflows.disabled).toBe(false));
  expect(workflows.checked).toBe(false);
  fireEvent.click(workflows);
  expect(fake.request.mock.calls).toEqual([["config.get", {}]]);
  fireEvent.click(screen.getByText("Enable P2P and save"));
  await screen.findByText(/Saved\./);
  const [method, p] = fake.request.mock.calls[1];
  expect(method).toBe("config.patch");
  expect(p.baseHash).toBe("revision");
  expect(JSON.parse(p.raw)).toEqual({
    p2p: { enabled: true },
    compute: { enabled: true, autoUseWorkflows: true, autoUseDonated: false },
  });
});
it("keeps existing permissions on cancel without changing the configuration", async () => {
  fake.request.mockResolvedValueOnce({
    hash: "revision",
    config: { compute: { autoUseDonated: true } },
  });
  const close = vi.fn();
  render(<UseDonated onClose={close} />);
  await waitFor(() =>
    expect((screen.getByLabelText(/Research/) as HTMLInputElement).checked).toBe(true),
  );
  fireEvent.click(screen.getByText("Cancel"));
  expect(close).toHaveBeenCalledOnce();
  expect(fake.request).toHaveBeenCalledOnce();
});
