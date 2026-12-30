/**
 * The Windows scheduled task that starts the WSL gateway supervisor at logon.
 *
 * Registered through `schtasks.exe /Create /XML` rather than `/SC ONLOGON`
 * flags: the flags cannot turn off the default 72 hour ExecutionTimeLimit,
 * which would kill a supervisor that has to run for weeks. The XML is written
 * as UTF-16 LE with a BOM, the encoding schtasks expects for /XML input.
 */

import { normalizeGatewayProfile } from "./constants.js";
import { buildWindowsTaskXml } from "./windows-task-xml.js";
export {
  WINDOWS_TASK_SCHEMA as WSL_TASK_SCHEMA,
  encodeTaskXmlUtf16,
  escapeXml,
} from "./windows-task-xml.js";
export const WINDOWS_WSL_EXE = "C:\\Windows\\System32\\wsl.exe";

export type WslTaskSpec = {
  taskName: string;
  description: string;
  /** DOMAIN\\user as cmd.exe reports it; the logon trigger and principal. */
  windowsUser: string;
  distro: string;
  linuxUser: string;
  /**
   * The Linux program that runs `gateway supervise`: the release launcher
   * (["/home/u/.bitterbot/app/current/bin/bitterbot"]) or node plus the CLI
   * entry (["/usr/bin/node", "/opt/bitterbot/dist/entry.js"]).
   */
  launcher: string[];
  /** Defaults to C:\\Windows\\System32\\wsl.exe. */
  wslExe?: string;
};

export function resolveWslTaskName(distro: string, profile?: string): string {
  const normalized = normalizeGatewayProfile(profile);
  const base = `Bitterbot Gateway (WSL ${distro})`;
  return normalized ? `${base} (${normalized})` : base;
}

/** `wsl.exe -d <distro> -u <user> -- <launcher...> gateway supervise` */
export function buildWslTaskArguments(
  spec: Pick<WslTaskSpec, "distro" | "linuxUser" | "launcher">,
): string {
  const quote = (value: string) => (/\s/.test(value) ? `"${value}"` : value);
  return [
    "-d",
    quote(spec.distro),
    "-u",
    quote(spec.linuxUser),
    "--",
    ...spec.launcher.map(quote),
    "gateway",
    "supervise",
  ].join(" ");
}

export function buildWslTaskXml(spec: WslTaskSpec): string {
  return buildWindowsTaskXml({
    ...spec,
    command: spec.wslExe ?? WINDOWS_WSL_EXE,
    args: buildWslTaskArguments(spec),
  });
}
