import { afterEach, it, expect, vi } from "vitest";
import { checkForUpdate, getStatus } from "./updater";
const api = vi.hoisted(() => ({ check: vi.fn(), relaunch: vi.fn() }));
vi.mock("@tauri-apps/plugin-updater", () => ({ check: api.check }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: api.relaunch }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
it("never calls the installer in the browser", async () => {
  await checkForUpdate({ install: true, expectedVersion: "1" });
  expect(api.check).not.toHaveBeenCalled();
});
it("checks the reviewed version again and never reports ready on a failed signature or relaunches", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  const install = vi.fn(async (cb: (s: { event: string }) => void) => {
    cb({ event: "Finished" });
    expect(getStatus().state).not.toBe("ready");
    throw new Error("bad signature https://private.invalid");
  });
  const close = vi.fn();
  api.check.mockResolvedValue({
    version: "2",
    available: true,
    downloadAndInstall: install,
    close,
  });
  await checkForUpdate({ install: true, expectedVersion: "1" });
  expect(install).not.toHaveBeenCalled();
  const result = await checkForUpdate({ install: true, expectedVersion: "2" });
  expect(result.state).toBe("error");
  expect(JSON.stringify(result)).not.toContain("private.invalid");
  expect(api.relaunch).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledTimes(2);
});
it("relaunches only after native installation succeeds", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  const install = vi.fn();
  api.check.mockResolvedValue({
    version: "3",
    available: true,
    downloadAndInstall: install,
    close: vi.fn(),
  });
  await checkForUpdate({ install: true, expectedVersion: "3" });
  expect(install).toHaveBeenCalledOnce();
  expect(api.relaunch).toHaveBeenCalledOnce();
  expect(getStatus()).toEqual({ state: "ready", version: "3" });
});
