/**
 * Task Scheduler ends its action (PowerShell), but Windows can leave cmd
 * and node running. Follow only our launcher's PID, never a process found
 * by port or name. Signal zero probes existence without sending a signal.
 */
export function followWindowsTask(
  pid: number,
  stop: () => void,
  probe: (pid: number) => void = (owner) => process.kill(owner, 0),
) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return;
  const timer = setInterval(() => {
    try {
      probe(pid);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ESRCH") return;
      clearInterval(timer);
      stop();
    }
  }, 500);
  timer.unref();
  return timer;
}
