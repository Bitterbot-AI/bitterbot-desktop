import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { execSchtasks } from "./schtasks-exec.js";
import {
  installScheduledTask,
  readScheduledTaskCommand,
  restartScheduledTask,
  uninstallScheduledTask,
} from "./schtasks.js";
import { followWindowsTask } from "./windows-task-lifetime.js";

vi.mock("./schtasks-exec.js", () => ({ execSchtasks: vi.fn() }));
const exec = vi.mocked(execSchtasks);
const ok = { code: 0, stdout: "", stderr: "" };
const denied = { code: 1, stderr: "Access is denied.", stdout: "" };

describe("native Windows sign-in service", () => {
  let dir: string;
  let xml: string;
  let fail: string;
  const params = () => ({
    env: {
      USERNAME: "user",
      USERDOMAIN: "HOST",
      BITTERBOT_STATE_DIR: dir,
      BITTERBOT_PROFILE: "test",
    },
    stdout: process.stdout,
    programArguments: [
      "C:\\Program Files\\node.exe",
      "C:\\Apps & Tools\\entry.js",
      "gateway",
      "--port",
      "38722",
    ],
    environment: {
      PATH: 'C:\\Program Files (x86)\\A&B;"C:\\Apps"',
      BITTERBOT_GATEWAY_TOKEN: "literal%USER%&!token",
    },
  });
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "bb ' task "));
    fail = "";
    exec.mockReset().mockImplementation(async (args) => {
      if (args[0] === "/Create") {
        const file = args[args.indexOf("/XML") + 1];
        xml = await fs.readFile(file, "utf16le");
      }
      return args[0] === fail ? denied : ok;
    });
  });
  afterEach(async () => {
    vi.useRealTimers();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("registers only this user and keeps gateway credentials out of the task XML", async () => {
    const args = params();
    await installScheduledTask(args);
    expect(xml).toContain("<UserId>HOST\\user</UserId>");
    expect(xml).toContain("<RunLevel>LeastPrivilege</RunLevel>");
    expect(xml).toContain("<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>");
    expect(xml).toContain("BITTERBOT_TASK_OWNER_PID=$PID");
    expect(xml).toContain("&apos;&apos; task ");
    expect(xml).not.toContain(args.environment.BITTERBOT_GATEWAY_TOKEN);
    expect(exec).toHaveBeenLastCalledWith(["/Run", "/TN", "Bitterbot Gateway (test)"]);
    expect(await fs.readdir(dir)).toEqual(["gateway.cmd"]);
    expect(await readScheduledTaskCommand(args.env)).toMatchObject({
      environment: args.environment,
      programArguments: args.programArguments,
    });
  });
  it("registers without competing for the browser setup gateway's port", async () => {
    await installScheduledTask({ ...params(), deferStart: true });
    expect(exec.mock.calls.map(([args]) => args[0])).toEqual(["/Query", "/Create"]);
  });
  it("restores the previous script when Windows rejects an update", async () => {
    const script = path.join(dir, "gateway.cmd");
    await fs.writeFile(script, "previous");
    fail = "/Create";
    await expect(installScheduledTask(params())).rejects.toThrow("Access is denied");
    expect(await fs.readFile(script, "utf8")).toBe("previous");
    expect(await fs.readdir(dir)).toEqual(["gateway.cmd"]);
  });
  it("reports run, restart and deletion errors without losing the registered script", async () => {
    fail = "/Run";
    await expect(installScheduledTask(params())).rejects.toThrow("run failed");
    fail = "/End";
    await expect(restartScheduledTask(params())).rejects.toThrow("end failed");
    fail = "/Delete";
    await expect(uninstallScheduledTask(params())).rejects.toThrow("delete failed");
    expect(await fs.readdir(dir)).toEqual(["gateway.cmd"]);
  });
  it("rejects a multiline environment before writing a command file", async () => {
    await expect(
      installScheduledTask({ ...params(), environment: { VALUE: "one\r\ntwo" } }),
    ).rejects.toThrow("environment");
    expect(await fs.readdir(dir)).toEqual([]);
  });
  it("shuts down exactly once when the owning task exits", () => {
    vi.useFakeTimers();
    const stop = vi.fn();
    const probe = vi
      .fn()
      .mockImplementationOnce(() => {})
      .mockImplementationOnce(() => {
        throw Object.assign(new Error("permission"), { code: "EPERM" });
      })
      .mockImplementation(() => {
        throw Object.assign(new Error("gone"), { code: "ESRCH" });
      });
    expect(followWindowsTask(-1, stop, probe)).toBeUndefined();
    followWindowsTask(1234, stop, probe);
    vi.advanceTimersByTime(1000);
    expect(stop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(probe).toHaveBeenCalledTimes(3);
    expect(probe).toHaveBeenCalledWith(1234);
  });
});
