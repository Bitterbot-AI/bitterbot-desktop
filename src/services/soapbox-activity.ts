import { execFile } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { release } from "node:os";
import { promisify } from "node:util";
import type { SoapboxClient } from "../infra/soapbox-client.js";

type Reading = { idle_seconds: number | null; ac: boolean | null };
const run = promisify(execFile);
const options = { timeout: 3000, windowsHide: true, maxBuffer: 4096 };
// Query the interactive Windows console behind WSL. Never inspect key codes,
// foreground applications, input content or user identity.
const consoleProbe = String.raw`
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class ConsoleIdle {
 [StructLayout(LayoutKind.Sequential)]
 struct Input {public uint size, time;}
 [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Input data);
 [DllImport("kernel32.dll")] static extern uint WTSGetActiveConsoleSessionId();
 public static long Seconds(){
   if (!Environment.UserInteractive || WTSGetActiveConsoleSessionId()!=System.Diagnostics.Process.GetCurrentProcess().SessionId) return -1;
   var data=new Input{size=8};
   if (!GetLastInputInfo(ref data)) return -1;
   return unchecked((uint)Environment.TickCount-data.time)/1000;
 }
}
'@
Add-Type -AssemblyName System.Windows.Forms
Write-Output ([ConsoleIdle]::Seconds())
Write-Output ([System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus.ToString())
`;

export async function readActivity(): Promise<Reading> {
  if (process.platform === "win32" || /microsoft/i.test(release())) {
    const executable =
      process.platform === "win32"
        ? "powershell.exe"
        : "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe";
    const { stdout } = await run(
      executable,
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", consoleProbe],
      options,
    );
    const [seconds, power] = stdout.trim().split(/\s+/);
    return {
      idle_seconds: seconds && /^\d+$/.test(seconds) ? Number(seconds) : null,
      ac: power === "Online" ? true : power === "Offline" ? false : null,
    };
  }
  // An absent mains sensor or a missing local X11 session is unknown.
  if (
    process.platform !== "linux" ||
    process.env.XDG_SESSION_TYPE !== "x11" ||
    !/^:\d+(\.\d+)?$/.test(process.env.DISPLAY ?? "")
  )
    return { idle_seconds: null, ac: null };
  const root = "/sys/class/power_supply/";
  let ac: boolean | null = null;
  for (const name of await readdir(root)) {
    const dir = root + name + "/";
    if ((await readFile(dir + "type", "utf8")).trim() === "Mains")
      ac = ac === true || (await readFile(dir + "online", "utf8")).trim() === "1";
  }
  const { stdout } = await run("xprintidle", [], options);
  return {
    idle_seconds: /^\d+$/.test(stdout.trim()) ? Math.floor(Number(stdout) / 1000) : null,
    ac,
  };
}

export class HostActivity {
  private generation = 0;
  private timer?: ReturnType<typeof setTimeout>;
  constructor(
    private client: Pick<SoapboxClient, "request">,
    private read = readActivity,
  ) {}
  setEnabled(enabled: boolean) {
    const generation = ++this.generation;
    clearTimeout(this.timer);
    if (!enabled) return;
    const tick = async () => {
      const at = Math.floor(Date.now() / 1000);
      const reading = await this.read().catch(() => ({ idle_seconds: null, ac: null }));
      if (this.generation !== generation) return;
      await this.client
        .request("POST", "/v1/host/sample", { at, ...reading }, 1500)
        .catch(() => undefined);
      if (this.generation === generation) this.timer = setTimeout(() => void tick(), 2000).unref();
    };
    void tick();
  }
}
