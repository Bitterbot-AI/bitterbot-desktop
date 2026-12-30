import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { readGatewayLockOwner } from "../infra/gateway-lock.js";
import { isPidAlive } from "../shared/pid-alive.js";
import { splitArgsPreservingQuotes } from "./arg-split.js";
import { resolveGatewayServiceDescription, resolveGatewayWindowsTaskName } from "./constants.js";
import { execFileUtf8 } from "./exec-file.js";
import { formatLine } from "./output.js";
import { resolveGatewayStateDir } from "./paths.js";
import { parseKeyValueOutput } from "./runtime-parse.js";
import { execSchtasks } from "./schtasks-exec.js";
import type { GatewayServiceRuntime } from "./service-runtime.js";
import type { GatewayServiceInstallArgs } from "./service.js";
import { buildWindowsTaskXml, encodeTaskXmlUtf16 } from "./windows-task-xml.js";

function resolveTaskName(env: Record<string, string | undefined>): string {
  const override = env.BITTERBOT_WINDOWS_TASK_NAME?.trim();
  if (override) {
    return override;
  }
  return resolveGatewayWindowsTaskName(env.BITTERBOT_PROFILE);
}

export function resolveTaskScriptPath(env: Record<string, string | undefined>): string {
  const override = env.BITTERBOT_TASK_SCRIPT?.trim();
  if (override) {
    return override;
  }
  const scriptName = env.BITTERBOT_TASK_SCRIPT_NAME?.trim() || "gateway.cmd";
  const stateDir = resolveGatewayStateDir(env);
  return path.join(stateDir, scriptName);
}

function quoteCmdArg(value: string): string {
  if (/[\r\n\0"]/.test(value)) throw new Error("Invalid Windows service argument");
  const escaped = value.replaceAll("%", "%%");
  return /[\s&|<>()^]/.test(value) ? `"${escaped}"` : escaped;
}

function resolveTaskUser(env: Record<string, string | undefined>): string | null {
  const username = env.USERNAME || env.USER || env.LOGNAME;
  if (!username) {
    return null;
  }
  if (username.includes("\\")) {
    return username;
  }
  const domain = env.USERDOMAIN;
  if (domain) {
    return `${domain}\\${username}`;
  }
  return username;
}

function parseCommandLine(value: string): string[] {
  // Also support escaped quotes from older scripts.
  // Keep all other backslashes literal so drive and UNC paths are preserved.
  return splitArgsPreservingQuotes(value, { escapeMode: "backslash-quote-only" });
}

export async function readScheduledTaskCommand(env: Record<string, string | undefined>): Promise<{
  programArguments: string[];
  workingDirectory?: string;
  environment?: Record<string, string>;
} | null> {
  const scriptPath = resolveTaskScriptPath(env);
  try {
    const content = await fs.readFile(scriptPath, "utf8");
    const escaped = content.includes("@setlocal DisableDelayedExpansion");
    const decode = (value: string) => (escaped ? value.replaceAll("%%", "%") : value);
    let workingDirectory = "";
    let commandLine = "";
    const environment: Record<string, string> = {};
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) {
        continue;
      }
      if (line.startsWith("@echo") || line.startsWith("@setlocal ") || line.startsWith("@chcp ")) {
        continue;
      }
      if (line.toLowerCase().startsWith("rem ")) {
        continue;
      }
      if (line.toLowerCase().startsWith("set ")) {
        const assignment = line
          .slice(4)
          .trim()
          .replace(/^"(.+)"$/, "$1");
        const index = assignment.indexOf("=");
        if (index > 0) {
          const key = assignment.slice(0, index).trim();
          const raw = assignment.slice(index + 1);
          const value = escaped ? decode(raw.replaceAll('"^""', '"')) : raw.trim();
          if (key) {
            environment[key] = value;
          }
        }
        continue;
      }
      if (line.toLowerCase().startsWith("cd /d ")) {
        workingDirectory = decode(line.slice("cd /d ".length).trim().replace(/^"|"$/g, ""));
        continue;
      }
      commandLine = line;
      break;
    }
    if (!commandLine) {
      return null;
    }
    return {
      programArguments: parseCommandLine(decode(commandLine)),
      ...(workingDirectory ? { workingDirectory } : {}),
      ...(Object.keys(environment).length > 0 ? { environment } : {}),
    };
  } catch {
    return null;
  }
}

export type ScheduledTaskInfo = {
  status?: string;
  lastRunTime?: string;
  lastRunResult?: string;
};

export function parseSchtasksQuery(output: string): ScheduledTaskInfo {
  const entries = parseKeyValueOutput(output, ":");
  const info: ScheduledTaskInfo = {};
  const status = entries.status;
  if (status) {
    info.status = status;
  }
  const lastRunTime = entries["last run time"];
  if (lastRunTime) {
    info.lastRunTime = lastRunTime;
  }
  const lastRunResult = entries["last result"] ?? entries["last run result"];
  if (lastRunResult) {
    info.lastRunResult = lastRunResult;
  }
  return info;
}

function buildTaskScript({
  description,
  programArguments,
  workingDirectory,
  environment,
}: {
  description?: string;
  programArguments: string[];
  workingDirectory?: string;
  environment?: Record<string, string | undefined>;
}): string {
  const lines: string[] = ["@echo off", "@setlocal DisableDelayedExpansion", "@chcp 65001 >nul"];
  if (description?.trim()) {
    lines.push(`rem ${description.trim().replace(/[\r\n%&<>|^]/g, " ")}`);
  }
  if (workingDirectory) {
    lines.push(`cd /d ${quoteCmdArg(workingDirectory)}`);
  }
  if (environment) {
    for (const [key, value] of Object.entries(environment)) {
      if (!value) {
        continue;
      }
      if (!/^[\w.-]+$/.test(key) || /[\r\n\0]/.test(value)) {
        throw new Error("Invalid Windows service environment variable");
      }
      const literal = value.replaceAll("%", "%%").replaceAll('"', '"^""');
      lines.push(`set "${key}=${literal}"`);
    }
  }
  const command = programArguments.map(quoteCmdArg).join(" ");
  lines.push(command);
  return `${lines.join("\r\n")}\r\n`;
}

async function assertSchtasksAvailable() {
  const res = await execSchtasks(["/Query"]);
  if (res.code === 0) {
    return;
  }
  const detail = res.stderr || res.stdout;
  throw new Error(`schtasks unavailable: ${detail || "unknown error"}`.trim());
}

// The logon trigger retries once even when Windows reports a console close
// instead of a failed task. Honor an explicit stop during that window, but
// never suppress the next sign-in (even immediately after a logout).
async function rememberGatewayStop(scriptPath: string) {
  const whoami = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "whoami.exe");
  const result = await execFileUtf8(whoami, ["/logonid"], { windowsHide: true });
  const session = result.stdout.match(/S-1-5-5-\d+-\d+/)?.[0];
  if (session) await fs.writeFile(scriptPath + ".stopped", session, "utf8");
}

function taskAction(scriptPath: string, retryAtLogon: boolean) {
  const script = scriptPath.replaceAll("'", "''");
  const commands = [
    `$script='${script}'`,
    ...(retryAtLogon
      ? [
          "$stop=$script+'.stopped'",
          "$marker=Get-Item -LiteralPath $stop -ErrorAction SilentlyContinue",
          "function Get-LogonId { [regex]::Match((& (Join-Path $env:SystemRoot 'System32\\whoami.exe') /logonid | Out-String),'S-1-5-5-\\d+-\\d+').Value }",
          "if($marker -and $marker.LastWriteTimeUtc -gt [DateTime]::UtcNow.AddMinutes(-2)){" +
            "$session=Get-LogonId; if($session -and $session -eq [IO.File]::ReadAllText($stop)){exit 0}}",
        ]
      : []),
    "$env:BITTERBOT_TASK_OWNER_PID=$PID",
    "& $script",
    "$result=$LASTEXITCODE",
    // A clean shutdown from the Control UI must also survive the retry.
    ...(retryAtLogon ? ["if($result -eq 0){[IO.File]::WriteAllText($stop,(Get-LogonId))}"] : []),
    "exit $result",
  ];
  return `-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -Command "${commands.join("; ")}"`;
}

export async function startScheduledTask(env: Record<string, string | undefined>) {
  const taskName = resolveTaskName(env);
  await fs.rm(resolveTaskScriptPath(env) + ".stopped", { force: true });
  const res = await execSchtasks(["/Run", "/TN", taskName]);
  if (res.code !== 0) throw new Error(`schtasks run failed: ${res.stderr || res.stdout}`.trim());
}

export async function installScheduledTask({
  env,
  stdout,
  programArguments,
  workingDirectory,
  environment,
  description,
  deferStart,
}: GatewayServiceInstallArgs): Promise<{ scriptPath: string }> {
  await assertSchtasksAvailable();
  const scriptPath = resolveTaskScriptPath(env);
  await fs.mkdir(path.dirname(scriptPath), { recursive: true });
  const taskDescription = resolveGatewayServiceDescription({ env, environment, description });
  const script = buildTaskScript({
    description: taskDescription,
    programArguments,
    workingDirectory,
    environment,
  });
  const taskName = resolveTaskName(env);
  const taskUser = resolveTaskUser(env);
  if (!taskUser) throw new Error("Cannot determine the Windows account for the sign-in task.");
  // Keep secrets in the per-user script, never in the task definition or
  // process arguments. Wait for the script so Task Scheduler owns its lifetime.
  const nativeGateway = environment?.BITTERBOT_SERVICE_KIND === "gateway";
  const xml = buildWindowsTaskXml({
    nativeGateway,
    taskName,
    description: taskDescription,
    windowsUser: taskUser,
    command: "%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    args: taskAction(scriptPath, nativeGateway),
  });
  const xmlPath = `${scriptPath}.${randomUUID()}.xml`;
  const previous = await fs.readFile(scriptPath).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== "ENOENT") throw err;
    return undefined;
  });
  try {
    await fs.writeFile(xmlPath, encodeTaskXmlUtf16(xml), { flag: "wx" });
    await fs.writeFile(scriptPath, script, "utf8");
    const create = await execSchtasks(["/Create", "/F", "/TN", taskName, "/XML", xmlPath]);
    if (create.code !== 0) {
      if (previous) await fs.writeFile(scriptPath, previous);
      else await fs.unlink(scriptPath);
      throw new Error(`schtasks create failed: ${create.stderr || create.stdout}`.trim());
    }
  } finally {
    await fs.rm(xmlPath, { force: true });
  }

  if (!deferStart) await startScheduledTask(env);
  // Ensure we don't end up writing to a clack spinner line (wizards show progress without a newline).
  stdout.write("\n");
  stdout.write(`${formatLine("Installed Scheduled Task", taskName)}\n`);
  stdout.write(`${formatLine("Task script", scriptPath)}\n`);
  return { scriptPath };
}

export async function uninstallScheduledTask({
  env,
  stdout,
}: {
  env: Record<string, string | undefined>;
  stdout: NodeJS.WritableStream;
}): Promise<void> {
  await assertSchtasksAvailable();
  const taskName = resolveTaskName(env);
  const removed = await execSchtasks(["/Delete", "/F", "/TN", taskName]);
  if (removed.code !== 0)
    throw new Error(`schtasks delete failed: ${removed.stderr || removed.stdout}`.trim());

  const scriptPath = resolveTaskScriptPath(env);
  await fs.rm(scriptPath + ".stopped", { force: true });
  try {
    await fs.unlink(scriptPath);
    stdout.write(`${formatLine("Removed task script", scriptPath)}\n`);
  } catch {
    stdout.write(`Task script not found at ${scriptPath}\n`);
  }
}

function isTaskNotRunning(res: { stdout: string; stderr: string; code: number }): boolean {
  const detail = (res.stderr || res.stdout).toLowerCase();
  return detail.includes("not running");
}

async function endTask(env: Record<string, string | undefined>, stopping = false) {
  const taskName = resolveTaskName(env);
  // /End only acknowledges the launcher exit. Let its gateway finish draining
  // before reporting success or asking Windows to start a replacement.
  const command = await readScheduledTaskCommand(env);
  const owner =
    command?.environment?.BITTERBOT_SERVICE_KIND === "gateway"
      ? await readGatewayLockOwner({ env: { ...env, ...command.environment } })
      : null;
  if (stopping && command?.environment?.BITTERBOT_SERVICE_KIND === "gateway") {
    await rememberGatewayStop(resolveTaskScriptPath(env));
  }
  const res = await execSchtasks(["/End", "/TN", taskName]);
  if (res.code !== 0 && !isTaskNotRunning(res)) {
    if (stopping) await fs.rm(resolveTaskScriptPath(env) + ".stopped", { force: true });
    throw new Error(`schtasks end failed: ${res.stderr || res.stdout}`.trim());
  }
  if (owner?.status === "alive" && owner.pid) {
    const deadline = Date.now() + 30_000;
    while (isPidAlive(owner.pid)) {
      if (Date.now() >= deadline) {
        throw new Error(
          `Gateway process ${owner.pid} is still running. Check bitterbot gateway status.`,
        );
      }
      await delay(200);
    }
  }
}

export async function stopScheduledTask({
  stdout,
  env,
}: {
  stdout: NodeJS.WritableStream;
  env?: Record<string, string | undefined>;
}): Promise<void> {
  await assertSchtasksAvailable();
  const taskName = resolveTaskName(env ?? process.env);
  await endTask(env ?? process.env, true);
  stdout.write(`${formatLine("Stopped Scheduled Task", taskName)}\n`);
}

export async function restartScheduledTask({
  stdout,
  env,
}: {
  stdout: NodeJS.WritableStream;
  env?: Record<string, string | undefined>;
}): Promise<void> {
  await assertSchtasksAvailable();
  const taskName = resolveTaskName(env ?? process.env);
  await endTask(env ?? process.env);
  await startScheduledTask(env ?? process.env);
  stdout.write(`${formatLine("Restarted Scheduled Task", taskName)}\n`);
}

export async function isScheduledTaskInstalled(args: {
  env?: Record<string, string | undefined>;
}): Promise<boolean> {
  await assertSchtasksAvailable();
  const taskName = resolveTaskName(args.env ?? (process.env as Record<string, string | undefined>));
  const res = await execSchtasks(["/Query", "/TN", taskName]);
  return res.code === 0;
}

export async function readScheduledTaskRuntime(
  env: Record<string, string | undefined> = process.env as Record<string, string | undefined>,
): Promise<GatewayServiceRuntime> {
  try {
    await assertSchtasksAvailable();
  } catch (err) {
    return {
      status: "unknown",
      detail: String(err),
    };
  }
  const taskName = resolveTaskName(env);
  const res = await execSchtasks(["/Query", "/TN", taskName, "/V", "/FO", "LIST"]);
  if (res.code !== 0) {
    const detail = (res.stderr || res.stdout).trim();
    const missing = detail.toLowerCase().includes("cannot find the file");
    return {
      status: missing ? "stopped" : "unknown",
      detail: detail || undefined,
      missingUnit: missing,
    };
  }
  const parsed = parseSchtasksQuery(res.stdout || "");
  const statusRaw = parsed.status?.toLowerCase();
  const status = statusRaw === "running" ? "running" : statusRaw ? "stopped" : "unknown";
  return {
    status,
    state: parsed.status,
    lastRunTime: parsed.lastRunTime,
    lastRunResult: parsed.lastRunResult,
  };
}
