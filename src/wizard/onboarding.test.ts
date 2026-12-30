import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_BOOTSTRAP_FILENAME } from "../agents/workspace.js";
import type { RuntimeEnv } from "../runtime.js";
import { runOnboardingWizard } from "./onboarding.js";
import type { WizardPrompter } from "./prompts.js";

const ensureAuthProfileStore = vi.hoisted(() => vi.fn(() => ({ profiles: {} })));
const promptAuthChoiceGrouped = vi.hoisted(() => vi.fn(async () => "skip"));
const applyAuthChoice = vi.hoisted(() => vi.fn(async (args) => ({ config: args.config })));
const resolvePreferredProviderForAuthChoice = vi.hoisted(() => vi.fn(() => "openai"));
const warnIfModelConfigLooksOff = vi.hoisted(() => vi.fn(async () => {}));
const applyPrimaryModel = vi.hoisted(() => vi.fn((cfg) => cfg));
const promptDefaultModel = vi.hoisted(() => vi.fn(async () => ({ config: null, model: null })));
const promptCustomApiConfig = vi.hoisted(() => vi.fn(async (args) => ({ config: args.config })));
const configureGatewayForOnboarding = vi.hoisted(() =>
  vi.fn(async (args) => ({
    nextConfig: args.nextConfig,
    settings: {
      port: args.localPort ?? 18789,
      bind: "loopback",
      authMode: "token",
      gatewayToken: "test-token",
      tailscaleMode: "off",
      tailscaleResetOnExit: false,
    },
  })),
);
const finalizeOnboardingWizard = vi.hoisted(() =>
  vi.fn(async (options) => {
    if (!process.env.BRAVE_API_KEY) {
      await options.prompter.note("hint", "Web search (optional)");
    }

    if (options.opts.skipUi) {
      return { launchedTui: false };
    }

    const hatch = await options.prompter.select({
      message: "How do you want to hatch your bot?",
      options: [],
    });
    if (hatch !== "tui") {
      return { launchedTui: false };
    }

    let message: string | undefined;
    try {
      await fs.stat(path.join(options.workspaceDir, DEFAULT_BOOTSTRAP_FILENAME));
      message = "Wake up, my friend!";
    } catch {
      message = undefined;
    }

    await runTui({ deliver: false, message });
    return { launchedTui: true };
  }),
);
const listChannelPlugins = vi.hoisted(() => vi.fn(() => []));
const logConfigUpdated = vi.hoisted(() => vi.fn(() => {}));
const setupInternalHooks = vi.hoisted(() => vi.fn(async (cfg) => cfg));

const applyQuickstartHookDefaults = vi.hoisted(() => vi.fn((cfg) => cfg));

const setupChannels = vi.hoisted(() => vi.fn(async (cfg) => cfg));
const setupSkills = vi.hoisted(() => vi.fn(async (cfg) => cfg));
const setupWebSearchForOnboarding = vi.hoisted(() => vi.fn(async (args) => args.config));
const setupEmbeddingsForOnboarding = vi.hoisted(() => vi.fn(async (args) => args.config));
const gateNodeVersion = vi.hoisted(() => vi.fn(async () => {}));
const setupWalletForOnboarding = vi.hoisted(() => vi.fn(async (args) => args.config));
const setupGenomeForOnboarding = vi.hoisted(() => vi.fn(async () => {}));
const healthCommand = vi.hoisted(() => vi.fn(async () => {}));
const ensureWorkspaceAndSessions = vi.hoisted(() => vi.fn(async () => {}));
const writeConfigFile = vi.hoisted(() => vi.fn(async () => {}));
const readConfigFileSnapshot = vi.hoisted(() =>
  vi.fn(async () => ({ exists: false, valid: true, config: {} })),
);
const ensureSystemdUserLingerInteractive = vi.hoisted(() => vi.fn(async () => {}));
const isSystemdUserServiceAvailable = vi.hoisted(() => vi.fn(async () => true));
const runTui = vi.hoisted(() => vi.fn(async () => {}));
const setupOnboardingShellCompletion = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("../commands/onboard-channels.js", () => ({
  setupChannels,
}));

vi.mock("../commands/onboard-skills.js", () => ({
  setupSkills,
}));

vi.mock("../agents/auth-profiles.js", () => ({
  ensureAuthProfileStore,
}));

vi.mock("../commands/auth-choice-prompt.js", () => ({
  promptAuthChoiceGrouped,
}));

vi.mock("../commands/auth-choice.js", () => ({
  applyAuthChoice,
  resolvePreferredProviderForAuthChoice,
  warnIfModelConfigLooksOff,
}));

vi.mock("../commands/model-picker.js", () => ({
  applyPrimaryModel,
  promptDefaultModel,
}));

vi.mock("../commands/onboard-custom.js", () => ({
  promptCustomApiConfig,
}));

vi.mock("../commands/health.js", () => ({
  healthCommand,
}));

vi.mock("../commands/onboard-hooks.js", () => ({
  setupInternalHooks,
  applyQuickstartHookDefaults,
  QUICKSTART_DEFAULT_HOOKS: ["session-memory", "boot-md", "command-logger"],
}));

vi.mock("../config/config.js", () => ({
  DEFAULT_GATEWAY_PORT: 18789,
  resolveGatewayPort: () => 18789,
  readConfigFileSnapshot,
  writeConfigFile,
}));

vi.mock("../commands/onboard-helpers.js", () => ({
  DEFAULT_WORKSPACE: "/tmp/bitterbot-workspace",
  applyWizardMetadata: (cfg: unknown) => cfg,
  summarizeExistingConfig: () => "summary",
  handleReset: async () => {},
  randomToken: () => "test-token",
  normalizeGatewayTokenInput: (value: unknown) => ({
    ok: true,
    token: typeof value === "string" ? value.trim() : "",
    error: null,
  }),
  validateGatewayPasswordInput: () => ({ ok: true, error: null }),
  ensureWorkspaceAndSessions,
  detectBrowserOpenSupport: vi.fn(async () => ({ ok: false })),
  openUrl: vi.fn(async () => true),
  printWizardHeader: vi.fn(),
  probeGatewayReachable: vi.fn(async () => ({ ok: true })),
  waitForGatewayReachable: vi.fn(async () => {}),
  formatControlUiSshHint: vi.fn(() => "ssh hint"),
  resolveControlUiLinks: vi.fn(() => ({
    httpUrl: "http://127.0.0.1:18789",
    wsUrl: "ws://127.0.0.1:18789",
  })),
}));

vi.mock("../commands/systemd-linger.js", () => ({
  ensureSystemdUserLingerInteractive,
}));

vi.mock("../daemon/systemd.js", () => ({
  isSystemdUserServiceAvailable,
}));

vi.mock("../channels/plugins/index.js", () => ({
  listChannelPlugins,
}));

vi.mock("../config/logging.js", () => ({
  logConfigUpdated,
}));

vi.mock("../tui/tui.js", () => ({
  runTui,
}));

vi.mock("./onboarding.gateway-config.js", () => ({
  configureGatewayForOnboarding,
}));

vi.mock("./onboarding.finalize.js", () => ({
  finalizeOnboardingWizard,
}));

// The "Keep running" step is offered where a service can be installed.
vi.mock("./setup-service.js", () => ({
  detectSetupServiceSupport: vi.fn(async () => ({
    kind: "available",
    label: "systemd user service",
  })),
}));

vi.mock("./onboarding.completion.js", () => ({
  setupOnboardingShellCompletion,
}));

vi.mock("./onboarding.web-search.js", () => ({
  setupWebSearchForOnboarding,
}));

vi.mock("./onboarding.embeddings.js", () => ({
  setupEmbeddingsForOnboarding,
}));

vi.mock("./onboarding.node-version.js", () => ({
  gateNodeVersion,
}));

vi.mock("./onboarding.wallet.js", () => ({
  setupWalletForOnboarding,
}));

vi.mock("./onboarding.genome.js", () => ({
  setupGenomeForOnboarding,
}));

function createWizardPrompter(overrides?: Partial<WizardPrompter>): WizardPrompter {
  return {
    intro: vi.fn(async () => {}),
    outro: vi.fn(async () => {}),
    note: vi.fn(async () => {}),
    select: vi.fn(async () => "quickstart"),
    multiselect: vi.fn(async () => []),
    text: vi.fn(async () => ""),
    confirm: vi.fn(async () => false),
    progress: vi.fn(() => ({ update: vi.fn(), stop: vi.fn() })),
    ...overrides,
  };
}

function createRuntime(opts?: { throwsOnExit?: boolean }): RuntimeEnv {
  if (opts?.throwsOnExit) {
    return {
      log: vi.fn(),
      error: vi.fn(),
      exit: vi.fn((code: number) => {
        throw new Error(`exit:${code}`);
      }),
    };
  }

  return {
    log: vi.fn(),
    error: vi.fn(),
    exit: vi.fn(),
  };
}

describe("runOnboardingWizard", () => {
  let suiteRoot = "";
  let suiteCase = 0;

  beforeAll(async () => {
    suiteRoot = await fs.mkdtemp(path.join(os.tmpdir(), "bitterbot-onboard-suite-"));
  });

  afterAll(async () => {
    await fs.rm(suiteRoot, { recursive: true, force: true });
    suiteRoot = "";
    suiteCase = 0;
  });

  async function makeCaseDir(prefix: string): Promise<string> {
    const dir = path.join(suiteRoot, `${prefix}${++suiteCase}`);
    await fs.mkdir(dir, { recursive: true });
    return dir;
  }

  it("exits when config is invalid", async () => {
    readConfigFileSnapshot.mockResolvedValueOnce({
      path: "/tmp/.bitterbot/bitterbot.json",
      exists: true,
      raw: "{}",
      parsed: {},
      valid: false,
      config: {},
      issues: [{ path: "routing.allowFrom", message: "Legacy key" }],
      legacyIssues: [{ path: "routing.allowFrom", message: "Legacy key" }],
    });

    const select: WizardPrompter["select"] = vi.fn(async () => "quickstart");
    const prompter = createWizardPrompter({ select });
    const runtime = createRuntime({ throwsOnExit: true });

    await expect(
      runOnboardingWizard(
        {
          acceptRisk: true,
          flow: "quickstart",
          authChoice: "skip",
          installDaemon: false,
          skipProviders: true,
          skipSkills: true,
          skipHealth: true,
          skipUi: true,
        },
        runtime,
        prompter,
      ),
    ).rejects.toThrow("exit:1");

    expect(select).not.toHaveBeenCalled();
    expect(prompter.outro).toHaveBeenCalled();
  });

  it("skips prompts and setup steps when flags are set", async () => {
    const select: WizardPrompter["select"] = vi.fn(async () => "quickstart");
    const multiselect: WizardPrompter["multiselect"] = vi.fn(async () => []);
    const prompter = createWizardPrompter({ select, multiselect });
    const runtime = createRuntime({ throwsOnExit: true });

    await runOnboardingWizard(
      {
        acceptRisk: true,
        flow: "quickstart",
        authChoice: "skip",
        installDaemon: false,
        skipProviders: true,
        skipSkills: true,
        skipHealth: true,
        skipUi: true,
      },
      runtime,
      prompter,
    );

    expect(select).not.toHaveBeenCalled();
    expect(setupChannels).not.toHaveBeenCalled();
    expect(setupSkills).not.toHaveBeenCalled();
    expect(healthCommand).not.toHaveBeenCalled();
    expect(runTui).not.toHaveBeenCalled();
  });

  it("with --auth-choice on a terminal, still shows the recommended-defaults fork (P2P consent)", async () => {
    const messages: string[] = [];
    const select: WizardPrompter["select"] = vi.fn(async (params) => {
      messages.push(params.message);
      return params.initialValue ?? params.options[0]?.value;
    }) as WizardPrompter["select"];
    const prompter = createWizardPrompter({ select });
    const tty = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
    try {
      await runOnboardingWizard(
        {
          acceptRisk: true,
          flow: "quickstart",
          authChoice: "skip",
          installDaemon: false,
          skipHealth: true,
          skipUi: true,
        },
        createRuntime({ throwsOnExit: true }),
        prompter,
      );
    } finally {
      if (tty) {
        Object.defineProperty(process.stdin, "isTTY", tty);
      } else {
        delete (process.stdin as { isTTY?: boolean }).isTTY;
      }
    }
    const fork = messages.find((m) => m.includes("Recommended defaults for a hosted provider"));
    expect(fork).toContain("Which model should Bitterbot use?");
    expect(fork).toContain("P2P network");
  });

  async function runTuiHatchTest(params: {
    writeBootstrapFile: boolean;
    expectedMessage: string | undefined;
  }) {
    runTui.mockClear();

    const workspaceDir = await makeCaseDir("workspace-");
    if (params.writeBootstrapFile) {
      await fs.writeFile(path.join(workspaceDir, DEFAULT_BOOTSTRAP_FILENAME), "{}");
    }

    const select: WizardPrompter["select"] = vi.fn(async (opts) => {
      if (opts.message === "How do you want to hatch your bot?") {
        return "tui";
      }
      return "quickstart";
    });

    const prompter = createWizardPrompter({ select });
    const runtime = createRuntime({ throwsOnExit: true });

    await runOnboardingWizard(
      {
        acceptRisk: true,
        flow: "quickstart",
        mode: "local",
        workspace: workspaceDir,
        authChoice: "skip",
        skipProviders: true,
        skipSkills: true,
        skipHealth: true,
        installDaemon: false,
      },
      runtime,
      prompter,
    );

    expect(runTui).toHaveBeenCalledWith(
      expect.objectContaining({
        deliver: false,
        message: params.expectedMessage,
      }),
    );
  }

  it("launches TUI without auto-delivery when hatching", async () => {
    await runTuiHatchTest({ writeBootstrapFile: true, expectedMessage: "Wake up, my friend!" });
  });

  it("offers TUI hatch even without BOOTSTRAP.md", async () => {
    await runTuiHatchTest({ writeBootstrapFile: false, expectedMessage: undefined });
  });

  it("terminal QuickStart runs exactly the shared setup step model (PLAN-56 Phase 4)", async () => {
    // The browser renderer is pinned to the same list in setup-wizard.test.ts:
    // a prompt added to QuickStart outside the model, or a step the terminal
    // skips, fails here.
    const { SETUP_STEP_IDS } = await import("./setup-steps.js");
    let current: string | null = null;
    const sections: string[] = [];
    const prompts: Array<{ kind: string; section: string | null; message: string }> = [];
    const record = (kind: string, message: string) =>
      prompts.push({ kind, section: current, message });
    const select = vi.fn(async (params: Parameters<WizardPrompter["select"]>[0]) => {
      record("select", params.message);
      const values = new Set(params.options.map((o) => o.value as unknown));
      if (values.has("quickstart")) {
        return "quickstart";
      }
      if (values.has("custom")) {
        return "custom";
      }
      return params.initialValue ?? params.options[0]?.value;
    }) as WizardPrompter["select"];
    const confirm = vi.fn(async (params: { message: string }) => {
      record("confirm", params.message);
      return true;
    }) as WizardPrompter["confirm"];
    const text = vi.fn(async (params: { message: string }) => {
      record("text", params.message);
      return "";
    }) as WizardPrompter["text"];
    const prompter = createWizardPrompter({
      select,
      confirm,
      text,
      section: (info) => {
        current = info?.id ?? null;
        if (info) {
          sections.push(info.id);
        }
      },
    });
    finalizeOnboardingWizard.mockClear();
    await runOnboardingWizard(
      { skipHealth: true, skipUi: true },
      createRuntime({ throwsOnExit: true }),
      prompter,
    );
    expect(sections).toEqual([...SETUP_STEP_IDS]);
    // The step's answer (recommended: install) is what finalize acts on.
    expect(finalizeOnboardingWizard).toHaveBeenCalledWith(
      expect.objectContaining({ opts: expect.objectContaining({ installDaemon: true }) }),
    );
    const forkIndex = prompts.findIndex((p) =>
      p.message.includes("Recommended defaults for a hosted provider"),
    );
    expect(forkIndex).toBeGreaterThan(-1);
    // Before the model: the risk acknowledgement and the QuickStart/Manual
    // choice. After the fork: only prompts that belong to a model step.
    expect(prompts.slice(0, forkIndex).map((p) => p.kind)).toEqual(["confirm", "select"]);
    expect(prompts.slice(forkIndex + 1).filter((p) => p.section === null)).toEqual([]);
  });

  it("quickstart defers skills, hooks, channels, and the model pick (PLAN-41 D-M)", async () => {
    setupSkills.mockClear();
    setupChannels.mockClear();
    setupInternalHooks.mockClear();
    applyQuickstartHookDefaults.mockClear();
    promptDefaultModel.mockClear();

    // No skip flags and no pre-picked auth choice: this run exercises the
    // full quickstart path, so every prompt the wizard still owns is real.
    const select = vi.fn(async (params: Parameters<WizardPrompter["select"]>[0]) => {
      const values = params.options.map((o) => o.value);
      if (values.includes("quickstart")) return "quickstart";
      if (values.includes("recommended")) return "recommended";
      if (values.includes("skip")) return "skip";
      return params.initialValue ?? values[0];
    }) as WizardPrompter["select"];
    const confirm: WizardPrompter["confirm"] = vi.fn(async () => true);
    const multiselect: WizardPrompter["multiselect"] = vi.fn(async () => []);
    const text: WizardPrompter["text"] = vi.fn(async () => "");
    const prompter = createWizardPrompter({ select, confirm, multiselect, text });
    const runtime = createRuntime({ throwsOnExit: true });

    await runOnboardingWizard(
      {
        installDaemon: false,
        skipHealth: true,
        skipUi: true,
      },
      runtime,
      prompter,
    );

    // The deferred steps never run their prompts in quickstart.
    expect(setupSkills).not.toHaveBeenCalled();
    expect(setupChannels).not.toHaveBeenCalled();
    expect(setupInternalHooks).not.toHaveBeenCalled();
    expect(promptDefaultModel).not.toHaveBeenCalled();
    // ...but the zero-config hook defaults still land.
    expect(applyQuickstartHookDefaults).toHaveBeenCalled();

    // Prompt budget (plan §4 verification item 5): risk ack, flow select,
    // auth choice + key (mocked out here), P2P consent — nothing else.
    const interactivePromptCount =
      (select as ReturnType<typeof vi.fn>).mock.calls.length +
      (confirm as ReturnType<typeof vi.fn>).mock.calls.length +
      (multiselect as ReturnType<typeof vi.fn>).mock.calls.length +
      (text as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(interactivePromptCount).toBeLessThanOrEqual(6);
  });

  it("shows the web search hint at the end of onboarding", async () => {
    const prevBraveKey = process.env.BRAVE_API_KEY;
    delete process.env.BRAVE_API_KEY;

    try {
      const note: WizardPrompter["note"] = vi.fn(async () => {});
      const prompter = createWizardPrompter({ note });
      const runtime = createRuntime();

      await runOnboardingWizard(
        {
          acceptRisk: true,
          flow: "quickstart",
          authChoice: "skip",
          installDaemon: false,
          skipProviders: true,
          skipSkills: true,
          skipHealth: true,
          skipUi: true,
        },
        runtime,
        prompter,
      );

      const calls = (note as unknown as { mock: { calls: unknown[][] } }).mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      expect(calls.some((call) => call?.[1] === "Web search (optional)")).toBe(true);
    } finally {
      if (prevBraveKey === undefined) {
        delete process.env.BRAVE_API_KEY;
      } else {
        process.env.BRAVE_API_KEY = prevBraveKey;
      }
    }
  });
});
