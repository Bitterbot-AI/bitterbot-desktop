import { join, resolve } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { participantBinary } from "./soapbox-managed-runtime.js";
import { probeComputeHost } from "./soapbox-readiness.js";
const host = {
  supported: true,
  bundled: true,
  ubuntu: true,
  wsl: false,
  disk: true,
  terminal: true,
};
const probe = (info = "2 true gpu Ubuntu") =>
  vi.fn(async (file: string, args: string[]) =>
    file === "nvidia-smi" ? "NVIDIA GeForce RTX 4080" : args[0] === "info" ? info : "v1",
  );
describe("Compute readiness", () => {
  it("checks capabilities without running a workload or changing the host", async () => {
    const run = probe();
    const report = await probeComputeHost(run, host);
    expect(report.ready).toBe(true);
    expect(report.installer).toBeUndefined();
    expect(run.mock.calls.map(([f, a]) => [f, a[0]])).toEqual([
      ["nvidia-smi", "--query-gpu=name"],
      ["docker", "info"],
      ["docker", "buildx"],
    ]);
  });
  it("does not treat a driver alone as an isolated worker", async () => {
    const report = await probeComputeHost(probe("1 false  Ubuntu"), host);
    expect(report.checks.filter((c) => !c.ok).map((c) => c.label)).toEqual([
      "Memory isolation",
      "GPU containers",
    ]);
    expect(report.installer).toBe("terminal");
    expect(report.ready).toBe(false);
  });
  it("does not offer to reinstall slow dependencies", async () => {
    const report = await probeComputeHost(async (file, args) => {
      if (file === "docker") throw new DOMException("slow", "TimeoutError");
      return probe()(file, args);
    }, host);
    expect(report.ready).toBe(false);
    expect(report.installer).toBeUndefined();
    expect(report.checks.filter((c) => !c.ok).map((c) => c.fix)).toEqual([
      expect.stringContaining("timed out"),
      expect.stringContaining("timed out"),
    ]);
  });
  it("keeps buyers on unsupported platforms out of hardware setup", async () => {
    const run = probe();
    expect((await probeComputeHost(run, { ...host, supported: false })).ready).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });
  it("reports missing binaries, permits manual repair and retains the space check", async () => {
    const run = async () => {
      throw Error("not installed");
    };
    expect((await probeComputeHost(run, { ...host, terminal: false })).installer).toBe("manual");
    const blocked = await probeComputeHost(run, { ...host, disk: false });
    expect(blocked.installer).toBeUndefined();
    expect(blocked.ready).toBe(false);
    expect((await probeComputeHost(probe(), { ...host, bundled: false })).ready).toBe(false);
  });
  it("preserves custom paths but refuses to fall back to stale managed seller binaries", async () => {
    const dir = resolve("setup", "participant-one");
    const executable = resolve(
      "setup",
      "runtime",
      "abdaa5e1-261e-4a2d-982c-770581df81f4",
      "soapbox-runtime-0.3.0-rc.10-linux-x64",
      "bin",
      "soapbox",
    );
    const custom = join(dir, "custom");
    await expect(participantBinary(dir, custom, "missing")).resolves.toBe(custom);
    await expect(participantBinary(dir, executable)).resolves.toBe(executable);
    await expect(participantBinary(dir, executable, "missing")).rejects.toThrow();
  });
});
