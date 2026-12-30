// Shared by the native Windows service and the WSL supervisor. A user-specific
// logon trigger works without elevation and the task may run past 72 hours.
export const WINDOWS_TASK_SCHEMA = "http://schemas.microsoft.com/windows/2004/02/mit/task";

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function buildWindowsTaskXml(spec: {
  taskName: string;
  description: string;
  windowsUser: string;
  command: string;
  args: string;
  /** Native gateway only. A console interruption can bypass RestartOnFailure. */
  nativeGateway?: boolean;
}): string {
  const user = escapeXml(spec.windowsUser);
  const lines = [
    '<?xml version="1.0" encoding="UTF-16"?>',
    `<Task version="1.4" xmlns="${WINDOWS_TASK_SCHEMA}">`,
    "  <RegistrationInfo>",
    `    <Description>${escapeXml(spec.description)}</Description>`,
    `    <URI>\\${escapeXml(spec.taskName)}</URI>`,
    "  </RegistrationInfo>",
    "  <Triggers>",
    "    <LogonTrigger>",
    // Exactly one further opportunity to launch. IgnoreNew skips it when
    // the original gateway is alive, even when a cold boot takes minutes.
    ...(spec.nativeGateway
      ? [
          "      <Repetition>",
          "        <Interval>PT1M</Interval>",
          "        <Duration>PT1M30S</Duration>",
          "        <StopAtDurationEnd>false</StopAtDurationEnd>",
          "      </Repetition>",
        ]
      : []),
    "      <Enabled>true</Enabled>",
    `      <UserId>${user}</UserId>`,
    ...(spec.nativeGateway ? ["      <Delay>PT15S</Delay>"] : []),
    "    </LogonTrigger>",
    "  </Triggers>",
    "  <Principals>",
    '    <Principal id="Author">',
    `      <UserId>${user}</UserId>`,
    "      <LogonType>InteractiveToken</LogonType>",
    "      <RunLevel>LeastPrivilege</RunLevel>",
    "    </Principal>",
    "  </Principals>",
    "  <Settings>",
    "    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>",
    "    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>",
    "    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>",
    "    <AllowHardTerminate>true</AllowHardTerminate>",
    "    <StartWhenAvailable>true</StartWhenAvailable>",
    "    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>",
    "    <IdleSettings>",
    "      <StopOnIdleEnd>false</StopOnIdleEnd>",
    "      <RestartOnIdle>false</RestartOnIdle>",
    "    </IdleSettings>",
    "    <AllowStartOnDemand>true</AllowStartOnDemand>",
    "    <Enabled>true</Enabled>",
    "    <Hidden>false</Hidden>",
    "    <RunOnlyIfIdle>false</RunOnlyIfIdle>",
    "    <WakeToRun>false</WakeToRun>",
    "    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>",
    // The native process also serves interactive chat. Use normal Windows
    // priority for it and preserve the WSL supervisor's background priority.
    spec.nativeGateway ? "    <Priority>6</Priority>" : "    <Priority>7</Priority>",
    "    <RestartOnFailure>",
    "      <Interval>PT1M</Interval>",
    "      <Count>3</Count>",
    "    </RestartOnFailure>",
    "  </Settings>",
    '  <Actions Context="Author">',
    "    <Exec>",
    `      <Command>${escapeXml(spec.command)}</Command>`,
    `      <Arguments>${escapeXml(spec.args)}</Arguments>`,
    "    </Exec>",
    "  </Actions>",
    "</Task>",
  ];
  return `${lines.join("\r\n")}\r\n`;
}

/** UTF-16 LE with BOM, as schtasks.exe /XML expects. */
export function encodeTaskXmlUtf16(xml: string): Buffer {
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml, "utf16le")]);
}
