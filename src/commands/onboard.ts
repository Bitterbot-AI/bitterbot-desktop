import { formatCliCommand } from "../cli/command-format.js";
import { readConfigFileSnapshot } from "../config/config.js";
import { assertSupportedRuntime } from "../infra/runtime-guard.js";
import type { RuntimeEnv } from "../runtime.js";
import { defaultRuntime } from "../runtime.js";
import { resolveUserPath } from "../utils.js";
import { isDeprecatedAuthChoice, normalizeLegacyOnboardAuthChoice } from "./auth-choice-legacy.js";
import { DEFAULT_WORKSPACE, handleReset } from "./onboard-helpers.js";
import { runInteractiveOnboarding } from "./onboard-interactive.js";
import { runNonInteractiveOnboarding } from "./onboard-non-interactive.js";
import type { OnboardOptions } from "./onboard-types.js";

export async function onboardCommand(opts: OnboardOptions, runtime: RuntimeEnv = defaultRuntime) {
  assertSupportedRuntime(runtime);
  // The state dir holds config, keys and memory: private to its owner.
  if (!process.env.VITEST) {
    const { resolveStateDir } = await import("../config/paths.js");
    const { securePrivateStateDir, stateDirPermsNotice } =
      await import("../infra/state-dir-perms.js");
    const notice = stateDirPermsNotice(
      securePrivateStateDir({ stateDir: resolveStateDir(process.env) }),
    );
    if (notice) {
      runtime.log(notice);
    }
  }
  const originalAuthChoice = opts.authChoice;
  const normalizedAuthChoice = normalizeLegacyOnboardAuthChoice(originalAuthChoice);
  if (opts.nonInteractive && isDeprecatedAuthChoice(originalAuthChoice)) {
    runtime.error(
      [
        `Auth choice "${String(originalAuthChoice)}" is deprecated.`,
        'Use "--auth-choice token" (Anthropic setup-token) or "--auth-choice openai-codex".',
      ].join("\n"),
    );
    runtime.exit(1);
    return;
  }
  if (originalAuthChoice === "claude-cli") {
    runtime.log('Auth choice "claude-cli" is deprecated; using setup-token flow instead.');
  }
  if (originalAuthChoice === "codex-cli") {
    runtime.log('Auth choice "codex-cli" is deprecated; using OpenAI Codex OAuth instead.');
  }
  const flow = opts.flow === "manual" ? ("advanced" as const) : opts.flow;
  const normalizedOpts =
    normalizedAuthChoice === opts.authChoice && flow === opts.flow
      ? opts
      : { ...opts, authChoice: normalizedAuthChoice, flow };

  if (normalizedOpts.nonInteractive && normalizedOpts.acceptRisk !== true) {
    runtime.error(
      [
        "Non-interactive onboarding requires explicit risk acknowledgement.",
        "Read: https://docs.bitterbot.ai/security",
        `Re-run with: ${formatCliCommand("bitterbot onboard --non-interactive --accept-risk ...")}`,
      ].join("\n"),
    );
    runtime.exit(1);
    return;
  }

  if (
    (normalizedOpts.localModel !== undefined || normalizedOpts.localMemoryDownload) &&
    (!normalizedOpts.localModel?.trim() ||
      !normalizedOpts.nonInteractive ||
      normalizedOpts.mode === "remote" ||
      normalizedOpts.reset)
  ) {
    runtime.error(
      "Use --local-model runtime/id with --non-interactive on the gateway host. Setup cannot reset existing data before testing a model.",
    );
    runtime.exit(1);
    return;
  }
  if (normalizedOpts.reset) {
    const snapshot = await readConfigFileSnapshot();
    const baseConfig = snapshot.valid ? snapshot.config : {};
    const workspaceDefault =
      normalizedOpts.workspace ?? baseConfig.agents?.defaults?.workspace ?? DEFAULT_WORKSPACE;
    await handleReset("full", resolveUserPath(workspaceDefault), runtime);
  }

  if (process.platform === "win32" && !normalizedOpts.json) {
    runtime.log(
      [
        "Using Ollama or LM Studio on Windows? Run Bitterbot in Windows too so it can find the local server.",
        "If you use WSL2, check that the model server is reachable from inside WSL.",
        "Guide: https://docs.bitterbot.ai/windows",
      ].join("\n"),
    );
  }

  if (normalizedOpts.nonInteractive) {
    await runNonInteractiveOnboarding(normalizedOpts, runtime);
    return;
  }

  // PLAN-56 Phase 4: the browser setup page is the default; --no-browser
  // (or a terminal-only flag) keeps the terminal wizard.
  const { detectOnboardEnvironment, resolveOnboardSurface, runBrowserOnboarding } =
    await import("./onboard-browser.js");
  const surface = resolveOnboardSurface({ opts: normalizedOpts, ...detectOnboardEnvironment() });
  if (surface.kind === "no-terminal") {
    runtime.error(surface.message);
    runtime.exit(1);
    return;
  }
  if (surface.kind === "browser") {
    await runBrowserOnboarding(normalizedOpts, runtime, surface);
    return;
  }

  await runInteractiveOnboarding(normalizedOpts, runtime);
}

export type { OnboardOptions } from "./onboard-types.js";
