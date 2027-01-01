import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, statfs } from "node:fs/promises";
import { homedir, release } from "node:os";
import path from "node:path";
import { resolveBitterbotPackageRootSync } from "../infra/bitterbot-root.js";
import type { SoapboxReadiness } from "../infra/soapbox-setup-types.js";
import { runSetupCommand, SOAPBOX_SETUP_RELEASE } from "./soapbox-setup-runtime.js";

function resources() {
  const root = resolveBitterbotPackageRootSync({ moduleUrl: import.meta.url });
  return root ? path.join(root, "resources", "soapbox") : undefined;
}

function localTerminal() {
  const dir = resources();
  if (!dir || !existsSync(path.join(dir, "prepare-host.sh")) || !process.getuid?.()) return;
  const script = path.join(dir, "prepare-host.sh");
  if (process.env.DISPLAY && existsSync("/usr/bin/x-terminal-emulator"))
    return { file: "/usr/bin/x-terminal-emulator", args: ["-e", "/bin/bash", script] };
  // Service-launched WSL gateways may not have DISPLAY. Use a new Windows
  // Terminal in the same distro. No shell command or path comes from the UI.
  const distro = process.env.WSL_DISTRO_NAME;
  const terminal = process.env.PATH?.split(":").find((p) =>
    /^\/mnt\/c\/Users\/[\w .-]+\/AppData\/Local\/Microsoft\/WindowsApps\/?$/i.test(p),
  );
  if (
    distro &&
    /^[\w][\w.-]*$/.test(distro) &&
    terminal &&
    /^\/[\w./-]+$/.test(script) &&
    existsSync(path.join(terminal, "wt.exe"))
  ) {
    return {
      file: path.join(terminal, "wt.exe"),
      args: [
        "-w",
        "new",
        "new-tab",
        "C:\\Windows\\System32\\wsl.exe",
        "--distribution",
        distro,
        "--exec",
        "/bin/bash",
        script,
      ],
    };
  }
}

type Probe = (file: string, args: string[]) => Promise<string>;
export async function probeComputeHost(
  probe: Probe,
  host: {
    supported: boolean;
    bundled: boolean;
    ubuntu: boolean;
    wsl: boolean;
    disk: boolean;
    terminal: boolean;
  },
): Promise<SoapboxReadiness> {
  const checks: SoapboxReadiness["checks"] = [];
  const check = (label: string, ok: boolean, fix: string) => checks.push({ label, ok, fix });
  check("Linux x64", host.supported, "Hosting needs an Ubuntu 24.04 x64 gateway, including WSL2.");
  if (host.supported) {
    const read = (cmd: string, args: string[]) =>
      probe(cmd, args).catch((error: unknown) =>
        error instanceof Error && error.name === "TimeoutError" ? null : "",
      );
    const timedOut = "The check timed out. Select Check again in Compute once startup finishes.";
    const [gpu, info, buildx] = await Promise.all([
      read(
        host.wsl && existsSync("/usr/lib/wsl/lib/nvidia-smi")
          ? "/usr/lib/wsl/lib/nvidia-smi"
          : "nvidia-smi",
        ["--query-gpu=name", "--format=csv,noheader"],
      ),
      read("docker", [
        "info",
        "--format",
        '{{.CgroupVersion}} {{.SwapLimit}} {{if index .Runtimes "nvidia"}}gpu{{end}} {{.OperatingSystem}}',
      ]),
      read("docker", ["buildx", "version"]),
    ]);
    const name = gpu?.split("\n")[0]?.trim().slice(0, 80);
    check(
      "Bundled Soapbox runtime",
      host.bundled,
      "Install the current Linux x64 Bitterbot release.",
    );
    check("4 GiB free space", host.disk, "Free at least 4 GiB on the gateway.");
    check(
      name || "NVIDIA GPU",
      Boolean(name),
      gpu === null
        ? timedOut
        : host.wsl
          ? "Install the Windows NVIDIA driver and restart WSL2."
          : "Connect an NVIDIA GPU and install its driver.",
    );
    check(
      "Docker engine",
      Boolean(info),
      info === null ? timedOut : "Start Docker and check this account’s access to it.",
    );
    check("Docker Buildx", Boolean(buildx), buildx === null ? timedOut : "Install Docker Buildx.");
    if (info) {
      check(
        "Memory isolation",
        info.startsWith("2 true "),
        "Enable cgroup v2 and Docker swap limits.",
      );
      check(
        "GPU containers",
        / gpu |Docker Desktop/i.test(info),
        "Configure NVIDIA Container Toolkit for Docker.",
      );
    }
    const missingDeps =
      !info || !buildx || !/ gpu |Docker Desktop/i.test(info) || (!name && !host.wsl);
    const installer =
      gpu !== null &&
      info !== null &&
      buildx !== null &&
      host.bundled &&
      host.ubuntu &&
      missingDeps &&
      !/Docker Desktop/i.test(info) &&
      host.disk;
    return {
      checks,
      ready: checks.every((c) => c.ok),
      installer: installer ? (host.terminal ? "terminal" : "manual") : undefined,
    };
  }
  return { checks, ready: false };
}

// Offline, bounded probes only. No model download, network discovery, privileged
// command, configuration write or worker activation during onboarding.
let inFlight: Promise<SoapboxReadiness> | undefined;
export function computeReadiness() {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const supported = process.platform === "linux" && process.arch === "x64";
    const dir = resources();
    const os = supported ? await readFile("/etc/os-release", "utf8").catch(() => "") : "";
    const fs = supported ? await statfs(homedir()).catch(() => null) : null;
    return probeComputeHost(
      async (file, args) => {
        // Cold Docker clients on WSL can take tens of seconds under I/O pressure.
        // Keep the overall check below the default 30-second gateway RPC timeout.
        const signal = AbortSignal.timeout(25000);
        try {
          return await runSetupCommand(file, args, signal, 26000);
        } catch (error) {
          if (signal.aborted) throw new DOMException("Host check timed out", "TimeoutError");
          throw error;
        }
      },
      {
        supported,
        wsl: /microsoft/i.test(release()),
        ubuntu: /^ID=ubuntu$/m.test(os) && /^VERSION_ID="?24\.04"?$/m.test(os),
        disk: Boolean(fs && fs.bavail * fs.bsize >= 4 * 1024 ** 3),
        bundled: Boolean(dir && existsSync(path.join(dir, SOAPBOX_SETUP_RELEASE.filename))),
        terminal: supported && Boolean(localTerminal()),
      },
    );
  })().finally(() => {
    inFlight = undefined;
  });
  return inFlight;
}

let lastOpened = 0;
export async function openComputeInstaller() {
  const terminal = localTerminal();
  if (!terminal || (await computeReadiness()).installer !== "terminal")
    throw Error("Use the prerequisite installer on the gateway computer.");
  if (Date.now() - lastOpened < 30000) throw Error("Check the installer window on the gateway.");
  lastOpened = Date.now();
  const env: NodeJS.ProcessEnv = { PATH: "/usr/sbin:/usr/bin:/sbin:/bin" };
  for (const key of [
    "HOME",
    "USER",
    "LANG",
    "DISPLAY",
    "WAYLAND_DISPLAY",
    "DBUS_SESSION_BUS_ADDRESS",
    "XDG_RUNTIME_DIR",
    "XAUTHORITY",
    "WSL_INTEROP",
    "WSL_DISTRO_NAME",
  ])
    if (process.env[key]) env[key] = process.env[key];
  await new Promise<void>((resolve, reject) => {
    const child = spawn(terminal.file, terminal.args, {
      cwd: "/",
      detached: true,
      stdio: "ignore",
      env,
    });
    child.once("error", () =>
      reject(Error("Could not open a terminal. Run the installer on the gateway.")),
    );
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
  return { opened: true };
}
