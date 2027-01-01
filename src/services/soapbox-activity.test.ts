import { afterEach, it, vi, expect } from "vitest";
import { HostActivity } from "./soapbox-activity.js";
afterEach(() => {
  vi.useRealTimers();
});
it("takes no readings by default, sends unknowns on failure and stops on opt-out", async () => {
  vi.useFakeTimers();
  const request = vi.fn().mockResolvedValue({});
  const read = vi
    .fn()
    .mockRejectedValueOnce(Error("unsupported"))
    .mockResolvedValue({ ac: true, idle_seconds: 500 });
  const monitor = new HostActivity({ request }, read);
  await vi.advanceTimersByTimeAsync(5000);
  expect(read).not.toHaveBeenCalled();
  monitor.setEnabled(true);
  await vi.advanceTimersByTimeAsync(2001);
  expect(request).toHaveBeenNthCalledWith(
    1,
    "POST",
    "/v1/host/sample",
    { ac: null, idle_seconds: null, at: expect.any(Number) },
    1500,
  );
  expect(request).toHaveBeenNthCalledWith(
    2,
    "POST",
    "/v1/host/sample",
    { ac: true, idle_seconds: 500, at: expect.any(Number) },
    1500,
  );
  monitor.setEnabled(false);
  await vi.advanceTimersByTimeAsync(5000);
  expect(read).toHaveBeenCalledTimes(2);
});
it("drops an in-flight sample when its operator is stopped", async () => {
  const request = vi.fn();
  const monitor = new HostActivity({ request }, async () => ({ ac: true, idle_seconds: 1800 }));
  monitor.setEnabled(true);
  monitor.setEnabled(false);
  await new Promise((resolve) => setImmediate(resolve));
  expect(request).not.toHaveBeenCalled();
});
