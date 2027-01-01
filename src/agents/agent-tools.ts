import type { BitterbotConfig } from "../config/config.js";
import type { ToolHotSetLane } from "../config/types.tools.js";
import { logWarn } from "../logger.js";
import { getPluginToolMeta } from "../plugins/tools.js";
import {
  isA2aTaskSessionKey,
  isSkillEvolvePeerValidationSessionKey,
  isSkillEvolveValidationSessionKey,
  isSubagentSessionKey,
} from "../routing/session-key.js";
import {
  INTERNAL_MESSAGE_CHANNEL,
  resolveGatewayMessageChannel,
} from "../utils/message-channel.js";
import { resolveA2aRemoteToolPolicy } from "./a2a-remote-policy.js";
import { resolveAgentConfig } from "./agent-scope.js";
import { wrapToolWithAbortSignal } from "./agent-tools.abort.js";
import { wrapToolWithBeforeToolCallHook } from "./agent-tools.before-tool-call.js";
import { wrapToolsWithCache } from "./agent-tools.cache.js";
import {
  isToolAllowedByPolicies,
  resolveEffectiveToolPolicy,
  resolveGroupToolPolicy,
  resolveSubagentToolPolicy,
} from "./agent-tools.policy.js";
import {
  assertRequiredParams,
  CLAUDE_PARAM_GROUPS,
  createBitterbotReadTool,
  createSandboxedEditTool,
  createSandboxedReadTool,
  createSandboxedWriteTool,
  localFileTool,
  normalizeToolParams,
  patchToolSchemaForClaudeCompatibility,
  wrapToolWorkspaceRootGuard,
  wrapToolParamNormalization,
} from "./agent-tools.read.js";
import { cleanToolSchemaForGemini, normalizeToolParameters } from "./agent-tools.schema.js";
import type { AnyAgentTool } from "./agent-tools.types.js";
import { wrapToolWithUpdateGuard } from "./agent-tools.update-guard.js";
import { createApplyPatchTool } from "./apply-patch.js";
import {
  createExecTool,
  createProcessTool,
  type ExecToolDefaults,
  type ProcessToolDefaults,
} from "./bash-tools.js";
import { createBitterbotTools, createLocalReadTools } from "./bitterbot-tools.js";
import { listChannelAgentTools } from "./channel-tools.js";
import { otherAgentGenomeFiles, wrapToolWithGenomeGuard } from "./genome-guard.js";
import { localToolCeiling } from "./local-route.js";
import { wrapToolWithMemoryOwnerGuard } from "./memory-owner-guard.js";
import type { ModelAuthMode } from "./model-auth.js";
import { createProjectMemoryTools, type ProjectTurn } from "./project-turn.js";
import { isNativeToolSearchActive } from "./providers/anthropic/config.js";
import { wrapToolWithOwnerContext } from "./run-owner-context.js";
import {
  CODING_FILE_TOOL_NAMES,
  createEditTool,
  createReadTool,
  createWriteTool,
} from "./runtime/tools/coding/index.js";
import type { SandboxContext } from "./sandbox.js";
import { resolveSandboxRuntimeStatus } from "./sandbox/runtime-status.js";
import {
  resolveSkillValidationToolPolicy,
  validationExecEnabled,
  SKILL_VALIDATION_SAFE_BINS,
} from "./skill-validation-policy.js";
import {
  type EnforcerContext,
  wrapToolsWithCapabilityEnforcer,
} from "./skills/capability-enforcer.js";
import {
  isPackageTrialActive,
  observePackageTrialTools,
} from "./skills/collective/execution-context.js";
import { captureSkillReadContext } from "./skills/skill-read-provenance.js";
import { getSubagentDepthFromSessionStore } from "./subagent-depth.js";
import { ToolCache } from "./tool-cache.js";
import {
  applyToolPolicyPipeline,
  buildDefaultToolPolicyPipelineSteps,
} from "./tool-policy-pipeline.js";
import {
  applyOwnerOnlyToolPolicy,
  collectExplicitAllowlist,
  mergeAlsoAllowPolicy,
  resolveToolProfilePolicy,
} from "./tool-policy.js";
import { applyHotSetExposure, resolveToolLane } from "./tools/tool-registry-hot-set.js";
import {
  resolveToolResultMaxChars,
  resolveToolResultsDir,
  wrapToolsWithResultSpill,
} from "./tools/tool-result-spill.js";
import { resolveWorkspaceRoot } from "./workspace-dir.js";

/** PLAN-45 4.5: exec-approvals identity for validation shells (no operator allow-always entries). */
export const SKILL_VALIDATION_EXEC_AGENT_ID = "skill-validation";

function isOpenAIProvider(provider?: string) {
  const normalized = provider?.trim().toLowerCase();
  return normalized === "openai" || normalized === "openai-codex";
}

function isApplyPatchAllowedForModel(params: {
  fullLocal: boolean;
  modelProvider?: string;
  modelId?: string;
  allowModels?: string[];
}) {
  const allowModels = Array.isArray(params.allowModels) ? params.allowModels : [];
  if (allowModels.length === 0) {
    return true;
  }
  const modelId = params.modelId?.trim();
  if (!modelId) {
    return false;
  }
  const normalizedModelId = modelId.toLowerCase();
  const provider = params.modelProvider?.trim().toLowerCase();
  // Local IDs can contain slashes (including a hosted provider's prefix).
  // Require a qualified entry for these so a tag cannot impersonate another route.
  if (params.fullLocal && normalizedModelId.includes("/")) {
    return allowModels.some(
      (entry) => entry.trim().toLowerCase() === `${provider}/${normalizedModelId}`,
    );
  }
  const normalizedFull =
    provider && !normalizedModelId.includes("/")
      ? `${provider}/${normalizedModelId}`
      : normalizedModelId;
  return allowModels.some((entry) => {
    const normalized = entry.trim().toLowerCase();
    if (!normalized) {
      return false;
    }
    return normalized === normalizedModelId || normalized === normalizedFull;
  });
}

function resolveExecConfig(params: { cfg?: BitterbotConfig; agentId?: string }) {
  const cfg = params.cfg;
  const globalExec = cfg?.tools?.exec;
  const agentExec =
    cfg && params.agentId ? resolveAgentConfig(cfg, params.agentId)?.tools?.exec : undefined;
  return {
    host: agentExec?.host ?? globalExec?.host,
    security: agentExec?.security ?? globalExec?.security,
    ask: agentExec?.ask ?? globalExec?.ask,
    node: agentExec?.node ?? globalExec?.node,
    pathPrepend: agentExec?.pathPrepend ?? globalExec?.pathPrepend,
    safeBins: agentExec?.safeBins ?? globalExec?.safeBins,
    backgroundMs: agentExec?.backgroundMs ?? globalExec?.backgroundMs,
    timeoutSec: agentExec?.timeoutSec ?? globalExec?.timeoutSec,
    approvalRunningNoticeMs:
      agentExec?.approvalRunningNoticeMs ?? globalExec?.approvalRunningNoticeMs,
    cleanupMs: agentExec?.cleanupMs ?? globalExec?.cleanupMs,
    notifyOnExit: agentExec?.notifyOnExit ?? globalExec?.notifyOnExit,
    notifyOnExitEmptySuccess:
      agentExec?.notifyOnExitEmptySuccess ?? globalExec?.notifyOnExitEmptySuccess,
    applyPatch: agentExec?.applyPatch ?? globalExec?.applyPatch,
    commandRulesAllow: agentExec?.commandRules?.allow ?? globalExec?.commandRules?.allow,
  };
}

function resolveFsConfig(params: { cfg?: BitterbotConfig; agentId?: string }) {
  const cfg = params.cfg;
  const globalFs = cfg?.tools?.fs;
  const agentFs =
    cfg && params.agentId ? resolveAgentConfig(cfg, params.agentId)?.tools?.fs : undefined;
  return {
    workspaceOnly: agentFs?.workspaceOnly ?? globalFs?.workspaceOnly,
  };
}

export const __testing = {
  cleanToolSchemaForGemini,
  normalizeToolParams,
  patchToolSchemaForClaudeCompatibility,
  wrapToolParamNormalization,
  assertRequiredParams,
} as const;

export function createBitterbotCodingTools(options?: {
  project?: ProjectTurn;
  exec?: ExecToolDefaults & ProcessToolDefaults;
  messageProvider?: string;
  agentAccountId?: string;
  messageTo?: string;
  messageThreadId?: string | number;
  sandbox?: SandboxContext | null;
  sessionKey?: string;
  /** Transcript session id (file stem) so transcript readers target the right file. */
  sessionId?: string;
  /** Transcript file of this run (topic and forked sessions are not named after the id). */
  sessionFile?: string;
  agentDir?: string;
  workspaceDir?: string;
  config?: BitterbotConfig;
  abortSignal?: AbortSignal;
  /**
   * Provider of the currently selected model (used for provider-specific tool quirks).
   * Example: "anthropic", "openai", "google", "openai-codex".
   */
  modelProvider?: string;
  /** Post-policy registry available to use_tool for this run only. */
  onLocalToolCatalog?: (tools: readonly AnyAgentTool[]) => void;
  /** Model id for the current provider (used for model-specific tool gating). */
  modelId?: string;
  /**
   * Auth mode for the current provider. We only need this for Anthropic OAuth
   * tool-name blocking quirks.
   */
  modelAuthMode?: ModelAuthMode;
  /** Current channel ID for auto-threading (Slack). */
  currentChannelId?: string;
  /** Current thread timestamp for auto-threading (Slack). */
  currentThreadTs?: string;
  /** Group id for channel-level tool policy resolution. */
  groupId?: string | null;
  /** Group channel label (e.g. #general) for channel-level tool policy resolution. */
  groupChannel?: string | null;
  /** Group space label (e.g. guild/team id) for channel-level tool policy resolution. */
  groupSpace?: string | null;
  /** Parent session key for subagent group policy inheritance. */
  spawnedBy?: string | null;
  senderId?: string | null;
  senderName?: string | null;
  senderUsername?: string | null;
  senderE164?: string | null;
  /** Reply-to mode for Slack auto-threading. */
  replyToMode?: "off" | "first" | "all";
  /** Mutable ref to track if a reply was sent (for "first" mode). */
  hasRepliedRef?: { value: boolean };
  /** If true, the model has native vision capability */
  modelHasVision?: boolean;
  /** Require explicit message targets (no implicit last-route sends). */
  requireExplicitMessageTarget?: boolean;
  /** If true, omit the message tool from the tool list. */
  disableMessageTool?: boolean;
  /** Whether the sender is an owner (required for owner-only tools). */
  senderIsOwner?: boolean;
  /** Optional tool cache instance for caching cacheable tool results. */
  toolCache?: ToolCache;
  /**
   * PLAN-13 Phase B.5: per-turn capability enforcer context. When provided,
   * sensitive tool calls (wallet, shell, process, off-list network) are
   * checked against the union profile of active P2P skills. Absent =
   * enforcer is not applied (today's behavior).
   */
  capabilityEnforcer?: EnforcerContext;
  /** Run id; names the spill files (`<runId>-<n>.txt`). Falls back to the session key. */
  runId?: string;
  /** Heartbeat runs share the main session key; the flag selects the heartbeat lane. */
  isHeartbeat?: boolean;
  /** Explicit hot-set lane override (tests, callers that already know the lane). */
  toolLane?: ToolHotSetLane;
}): AnyAgentTool[] {
  const sandbox = options?.sandbox?.enabled ? options.sandbox : undefined;
  const {
    agentId,
    globalPolicy,
    globalProviderPolicy,
    agentPolicy,
    agentProviderPolicy,
    profile,
    providerProfile,
    profileAlsoAllow,
    providerProfileAlsoAllow,
  } = resolveEffectiveToolPolicy({
    config: options?.config,
    sessionKey: options?.sessionKey,
    modelProvider: options?.modelProvider,
    modelId: options?.modelId,
  });
  const groupPolicy = resolveGroupToolPolicy({
    config: options?.config,
    sessionKey: options?.sessionKey,
    spawnedBy: options?.spawnedBy,
    messageProvider: options?.messageProvider,
    groupId: options?.groupId,
    groupChannel: options?.groupChannel,
    groupSpace: options?.groupSpace,
    accountId: options?.agentAccountId,
    senderId: options?.senderId,
    senderName: options?.senderName,
    senderUsername: options?.senderUsername,
    senderE164: options?.senderE164,
  });
  const profilePolicy = resolveToolProfilePolicy(profile);
  const providerProfilePolicy = resolveToolProfilePolicy(providerProfile);

  const profilePolicyWithAlsoAllow = mergeAlsoAllowPolicy(profilePolicy, profileAlsoAllow);
  const providerProfilePolicyWithAlsoAllow = mergeAlsoAllowPolicy(
    providerProfilePolicy,
    providerProfileAlsoAllow,
  );
  // Prefer sessionKey for process isolation scope to prevent cross-session process visibility/killing.
  // Fallback to agentId if no sessionKey is available (e.g. legacy or global contexts).
  const scopeKey =
    options?.exec?.scopeKey ?? options?.sessionKey ?? (agentId ? `agent:${agentId}` : undefined);
  const subagentPolicy =
    isSubagentSessionKey(options?.sessionKey) && options?.sessionKey
      ? resolveSubagentToolPolicy(
          options.config,
          getSubagentDepthFromSessionStore(options.sessionKey, { cfg: options.config }),
        )
      : undefined;
  // PLAN-43 s3.2b: an inbound A2A task session executes a REMOTE caller's
  // request; it gets the remote floor (default: no tools at all), which no
  // other policy step can widen.
  // PLAN-44 Phase 2 (adversarial C1): the PEER validation flavor runs P2P
  // peer skill text for the attestation sweep and keeps the same floor.
  const a2aRemotePolicy =
    isA2aTaskSessionKey(options?.sessionKey) ||
    isSkillEvolvePeerValidationSessionKey(options?.sessionKey)
      ? resolveA2aRemoteToolPolicy(options?.config)
      : undefined;
  // PLAN-44 Phase 2 (D-4): skill-evolution validation rollouts execute
  // candidate/peer skill text, so they get an explicit workspace-scoped
  // ALLOW list (read/write/edit/exec) instead of the no-tools floor — the
  // runtime pathway needs `read` to open SKILL.md and a fifth of the
  // regression suite needs a shell. Nothing that reaches the network,
  // other sessions, memory, skills or money survives this step.
  const isSkillValidationSession =
    isSkillEvolveValidationSessionKey(options?.sessionKey) &&
    !isSkillEvolvePeerValidationSessionKey(options?.sessionKey);
  const skillValidationPolicy = isSkillValidationSession
    ? resolveSkillValidationToolPolicy(options?.config)
    : undefined;
  // Restrict capabilities before creating any host tools, plugins or shared caches.
  const ceiling = localToolCeiling(options?.config, options?.modelProvider);
  if (options?.project) {
    if (ceiling === "off") return [];
    const policy = resolveSandboxRuntimeStatus({
      cfg: options.config,
      sessionKey: options.sessionKey,
    });
    return createProjectMemoryTools(options.project)
      .filter((tool) =>
        isToolAllowedByPolicies(tool.name, [
          profilePolicyWithAlsoAllow,
          providerProfilePolicyWithAlsoAllow,
          globalPolicy,
          globalProviderPolicy,
          agentPolicy,
          agentProviderPolicy,
          groupPolicy,
          sandbox?.tools,
          policy.sandboxed ? policy.toolPolicy : undefined,
          subagentPolicy,
          a2aRemotePolicy,
          skillValidationPolicy,
        ]),
      )
      .map(normalizeToolParameters);
  }
  const allowBackground = isToolAllowedByPolicies("process", [
    profilePolicyWithAlsoAllow,
    providerProfilePolicyWithAlsoAllow,
    globalPolicy,
    globalProviderPolicy,
    agentPolicy,
    agentProviderPolicy,
    groupPolicy,
    sandbox?.tools,
    subagentPolicy,
    skillValidationPolicy,
  ]);
  const execConfig = resolveExecConfig({ cfg: options?.config, agentId });
  const fsConfig = resolveFsConfig({ cfg: options?.config, agentId });
  if (isSkillValidationSession) {
    // Validation trials run in a scratch workspace; read/write/edit must
    // not leave it (PLAN-44 D-4).
    fsConfig.workspaceOnly = true;
  }
  const sandboxRoot = sandbox?.workspaceDir;
  const sandboxFsBridge = sandbox?.fsBridge;
  const allowWorkspaceWrites = sandbox?.workspaceAccess !== "ro";
  const workspaceRoot = resolveWorkspaceRoot(options?.workspaceDir);
  const workspaceOnly = fsConfig.workspaceOnly === true;
  const applyPatchConfig = execConfig.applyPatch;
  // Secure by default: apply_patch is workspace-contained unless explicitly disabled.
  // (tools.fs.workspaceOnly is a separate umbrella flag for read/write/edit/apply_patch.)
  const applyPatchWorkspaceOnly = workspaceOnly || applyPatchConfig?.workspaceOnly !== false;
  const route = options?.config?.models?.providers?.[options?.modelProvider ?? ""];
  const fullLocal = route?.auth === "none" && route.localTools === "full";
  const applyPatchEnabled =
    !!applyPatchConfig?.enabled &&
    (isOpenAIProvider(options?.modelProvider) || fullLocal) &&
    isApplyPatchAllowedForModel({
      fullLocal,
      modelProvider: options?.modelProvider,
      modelId: options?.modelId,
      allowModels: applyPatchConfig?.allowModels,
    });

  if (sandboxRoot && !sandboxFsBridge) {
    throw new Error("Sandbox filesystem bridge is unavailable.");
  }

  // read/edit/write, rebuilt per workspace, in the order pi's createCodingTools
  // gave them (its bash tool was always dropped here; exec is added below).
  const base = CODING_FILE_TOOL_NAMES.flatMap((toolName): AnyAgentTool[] => {
    if (toolName === "read") {
      if (sandboxRoot) {
        const sandboxed = createSandboxedReadTool({
          root: sandboxRoot,
          bridge: sandboxFsBridge!,
        });
        return [workspaceOnly ? wrapToolWorkspaceRootGuard(sandboxed, sandboxRoot) : sandboxed];
      }
      const freshReadTool = createReadTool(workspaceRoot, {
        skillReadContext: () => captureSkillReadContext(options ?? {}),
      });
      const wrapped = createBitterbotReadTool(freshReadTool);
      return [workspaceOnly ? wrapToolWorkspaceRootGuard(wrapped, workspaceRoot) : wrapped];
    }
    if (toolName === "write") {
      if (sandboxRoot) {
        return [];
      }
      // Wrap with param normalization for Claude Code compatibility
      const wrapped = wrapToolParamNormalization(
        createWriteTool(workspaceRoot),
        CLAUDE_PARAM_GROUPS.write,
      );
      return [workspaceOnly ? wrapToolWorkspaceRootGuard(wrapped, workspaceRoot) : wrapped];
    }
    // edit
    if (sandboxRoot) {
      return [];
    }
    // Wrap with param normalization for Claude Code compatibility
    const wrapped = wrapToolParamNormalization(
      createEditTool(workspaceRoot),
      CLAUDE_PARAM_GROUPS.edit,
    );
    return [workspaceOnly ? wrapToolWorkspaceRootGuard(wrapped, workspaceRoot) : wrapped];
  });
  const { cleanupMs: cleanupMsOverride, ...execDefaults } = options?.exec ?? {};
  // PLAN-44 Phase 2 (adversarial C1/M2): a validation session's shell,
  // when the operator enabled it, never asks for approval (a candidate
  // could social-engineer the operator through the prompt), runs with a
  // scrubbed environment, and cannot leave the scratch workspace.
  const validationExec = isSkillValidationSession
    ? validationExecEnabled(options?.config)
      ? {
          security: "allowlist" as const,
          ask: "off" as const,
          scrubEnv: true,
          confineWorkdir: true,
          // PLAN-45 2.3: the trial's scratch workspace is the shell's home
          // and temp dir, and the allowlist floor covers the tools the
          // canonical tasks need (no network clients).
          scrubEnvOverrides: workspaceRoot
            ? { HOME: workspaceRoot, TMPDIR: workspaceRoot }
            : undefined,
          safeBins: [...SKILL_VALIDATION_SAFE_BINS],
          // PLAN-45 5.5 (adversarial): the allowlist + safeBins floor is
          // only evaluated on the gateway/node hosts. The default host is
          // "sandbox", which, with no sandbox configured, ran the command
          // raw (python3/node/curl all executed in a validation shell). A
          // validation shell always runs on the gateway host so the floor
          // is the path taken, whatever the operator configured for the
          // main agent.
          host: "gateway" as const,
        }
      : { security: "deny" as const, ask: "off" as const }
    : undefined;
  const execTool = createExecTool({
    ...execDefaults,
    host: validationExec?.host ?? options?.exec?.host ?? execConfig.host,
    security: validationExec?.security ?? options?.exec?.security ?? execConfig.security,
    ask: validationExec?.ask ?? options?.exec?.ask ?? execConfig.ask,
    ...(validationExec && "scrubEnv" in validationExec
      ? {
          scrubEnv: true,
          confineWorkdir: true,
          ...(validationExec.scrubEnvOverrides
            ? { scrubEnvOverrides: validationExec.scrubEnvOverrides }
            : {}),
          safeBins: validationExec.safeBins,
        }
      : {}),
    node: options?.exec?.node ?? execConfig.node,
    pathPrepend: options?.exec?.pathPrepend ?? execConfig.pathPrepend,
    // PLAN-45 4.5 (adversarial): the validation floor must not be clobbered
    // by a later key, and the operator's global safeBins must not reach the
    // validation shell.
    safeBins:
      validationExec && "safeBins" in validationExec
        ? validationExec.safeBins
        : (options?.exec?.safeBins ?? execConfig.safeBins),
    // A validation shell resolves approvals under its own identity: the
    // operator's "allow always" entries for the default agent are not the
    // candidate's to use.
    agentId: isSkillValidationSession ? SKILL_VALIDATION_EXEC_AGENT_ID : agentId,
    cwd: workspaceRoot,
    allowBackground,
    scopeKey,
    sessionKey: options?.sessionKey,
    messageProvider: options?.messageProvider,
    backgroundMs: options?.exec?.backgroundMs ?? execConfig.backgroundMs,
    timeoutSec: options?.exec?.timeoutSec ?? execConfig.timeoutSec,
    approvalRunningNoticeMs:
      options?.exec?.approvalRunningNoticeMs ?? execConfig.approvalRunningNoticeMs,
    notifyOnExit: options?.exec?.notifyOnExit ?? execConfig.notifyOnExit,
    notifyOnExitEmptySuccess:
      options?.exec?.notifyOnExitEmptySuccess ?? execConfig.notifyOnExitEmptySuccess,
    commandRulesAllow: options?.exec?.commandRulesAllow ?? execConfig.commandRulesAllow,
    sandbox: sandbox
      ? {
          containerName: sandbox.containerName,
          workspaceDir: sandbox.workspaceDir,
          containerWorkdir: sandbox.containerWorkdir,
          env: sandbox.docker.env,
        }
      : undefined,
  });
  const processTool = createProcessTool({
    cleanupMs: cleanupMsOverride ?? execConfig.cleanupMs,
    scopeKey,
  });
  const applyPatchTool =
    !applyPatchEnabled || (sandboxRoot && !allowWorkspaceWrites)
      ? null
      : createApplyPatchTool({
          cwd: sandboxRoot ?? workspaceRoot,
          sandbox:
            sandboxRoot && allowWorkspaceWrites
              ? { root: sandboxRoot, bridge: sandboxFsBridge! }
              : undefined,
          workspaceOnly: applyPatchWorkspaceOnly,
        });
  // PLAN-53 G2: a non-owner person drives this turn (not a heartbeat or
  // cron run); memory recall is limited to what a guest may see.
  // Same rule as the run's guest turn (agents/guest-face.ts isGuestTurn): an
  // external channel with no owner flag is a guest even without a sender id.
  const guestProvider = options?.messageProvider?.trim().toLowerCase() ?? "";
  const lane = resolveToolLane({
    sessionKey: options?.sessionKey,
    isHeartbeat: options?.isHeartbeat,
    lane: options?.toolLane,
  });
  const memoryGuest =
    options?.senderIsOwner !== true &&
    options?.isHeartbeat !== true &&
    Boolean(
      options?.senderId ||
      options?.spawnedBy ||
      (guestProvider !== "" && guestProvider !== INTERNAL_MESSAGE_CHANNEL),
    );
  const tools: AnyAgentTool[] =
    ceiling === "off"
      ? []
      : ceiling === "read"
        ? createLocalReadTools({
            config: options?.config,
            modelProvider: options?.modelProvider,
            agentSessionKey: options?.sessionKey,
            memoryGuest,
          })
        : [
            ...base,
            ...(sandboxRoot
              ? allowWorkspaceWrites
                ? [
                    workspaceOnly
                      ? wrapToolWorkspaceRootGuard(
                          createSandboxedEditTool({ root: sandboxRoot, bridge: sandboxFsBridge! }),
                          sandboxRoot,
                        )
                      : createSandboxedEditTool({ root: sandboxRoot, bridge: sandboxFsBridge! }),
                    workspaceOnly
                      ? wrapToolWorkspaceRootGuard(
                          createSandboxedWriteTool({ root: sandboxRoot, bridge: sandboxFsBridge! }),
                          sandboxRoot,
                        )
                      : createSandboxedWriteTool({ root: sandboxRoot, bridge: sandboxFsBridge! }),
                  ]
                : []
              : []),
            ...(applyPatchTool ? [applyPatchTool as unknown as AnyAgentTool] : []),
            execTool as unknown as AnyAgentTool,
            processTool as unknown as AnyAgentTool,
            // Channel docking: include channel-defined agent tools (login, etc.).
            ...listChannelAgentTools({ cfg: options?.config }),
            ...createBitterbotTools({
              sandboxBrowserBridgeUrl: sandbox?.browser?.bridgeUrl,
              codeSandbox: sandbox
                ? {
                    containerName: sandbox.containerName,
                    containerWorkdir: sandbox.containerWorkdir,
                  }
                : undefined,
              allowHostBrowserControl: sandbox ? sandbox.browserAllowHostControl : true,
              agentSessionKey: options?.sessionKey,
              agentSessionId: options?.sessionId,
              agentSessionFile: options?.sessionFile,
              senderIsOwner: options?.senderIsOwner === true,
              backgroundRun: lane !== "chat" || options?.isHeartbeat === true,
              memoryGuest,
              guestSender: memoryGuest
                ? {
                    name: options?.senderName,
                    id: options?.senderId,
                    channel: options?.messageProvider,
                  }
                : undefined,
              agentChannel: resolveGatewayMessageChannel(options?.messageProvider),
              agentAccountId: options?.agentAccountId,
              agentTo: options?.messageTo,
              agentThreadId: options?.messageThreadId,
              agentGroupId: options?.groupId ?? null,
              agentGroupChannel: options?.groupChannel ?? null,
              agentGroupSpace: options?.groupSpace ?? null,
              agentDir: options?.agentDir,
              sandboxRoot,
              sandboxFsBridge,
              workspaceDir: workspaceRoot,
              sandboxed: !!sandbox,
              config: options?.config,
              pluginToolAllowlist: collectExplicitAllowlist([
                profilePolicy,
                providerProfilePolicy,
                globalPolicy,
                globalProviderPolicy,
                agentPolicy,
                agentProviderPolicy,
                groupPolicy,
                sandbox?.tools,
                subagentPolicy,
                skillValidationPolicy,
              ]),
              currentChannelId: options?.currentChannelId,
              currentThreadTs: options?.currentThreadTs,
              replyToMode: options?.replyToMode,
              hasRepliedRef: options?.hasRepliedRef,
              modelHasVision: options?.modelHasVision,
              requireExplicitMessageTarget: options?.requireExplicitMessageTarget,
              disableMessageTool: options?.disableMessageTool,
              requesterAgentIdOverride: agentId,
            }),
          ];
  // Security: treat unknown/undefined as unauthorized (opt-in, not opt-out)
  const senderIsOwner = options?.senderIsOwner === true;
  const toolsByAuthorization = applyOwnerOnlyToolPolicy(tools, senderIsOwner);
  const subagentFiltered = applyToolPolicyPipeline({
    tools: toolsByAuthorization,
    toolMeta: (tool) => getPluginToolMeta(tool),
    warn: logWarn,
    steps: [
      ...buildDefaultToolPolicyPipelineSteps({
        profilePolicy: profilePolicyWithAlsoAllow,
        profile,
        providerProfilePolicy: providerProfilePolicyWithAlsoAllow,
        providerProfile,
        globalPolicy,
        globalProviderPolicy,
        agentPolicy,
        agentProviderPolicy,
        groupPolicy,
        agentId,
      }),
      { policy: sandbox?.tools, label: "sandbox tools.allow" },
      { policy: subagentPolicy, label: "subagent tools.allow" },
      { policy: a2aRemotePolicy, label: "a2a remote floor" },
      { policy: skillValidationPolicy, label: "skill-evolve validation tools.allow" },
    ],
  });
  // Always normalize tool JSON Schemas before handing them to pi-agent/pi-ai.
  // Without this, some providers (notably OpenAI) will reject root-level union schemas.
  const normalized = subagentFiltered.map((tool) =>
    normalizeToolParameters(fullLocal ? localFileTool(tool) : tool),
  );
  // GENOME.md is the user's file: no tool call may leave it changed. Inside
  // the hook wrapper, so it sees the params after interceptors rewrote them.
  // The result cache wraps the bare tool, so a hit replaces only the work:
  // every gate below (hooks, interceptors, the capability enforcer, abort)
  // still runs for the call. Its key carries the agent, workspace, session
  // and sandbox state.
  // A group chat shares one session between the owner and guests, so who is
  // asking is part of the key too (PLAN-53 G2).
  const cached = options?.toolCache
    ? wrapToolsWithCache(
        normalized,
        options.toolCache,
        [
          agentId ?? "",
          workspaceRoot,
          options.sessionKey ?? "",
          sandbox ? "sandbox" : "host",
          memoryGuest ? "guest" : "owner",
        ].join("\u0000"),
      )
    : normalized;
  // The tool gets a progress callback that goes quiet once the call has
  // returned (a backgrounded command printing later).
  const updateGuarded = cached.map(wrapToolWithUpdateGuard);
  const otherGenomes = otherAgentGenomeFiles(options?.config);
  const genomeGuarded = updateGuarded.map((tool) =>
    wrapToolWithGenomeGuard(tool, workspaceRoot, otherGenomes),
  );
  // Runs a tool call starts (sub-agents, messages to other sessions, task
  // wakeups) inherit a non-owner sender's status; see run-owner-context.ts.
  // PLAN-55: owner blocks in MEMORY.md survive any tool call unchanged.
  const memoryOwnerGuarded = genomeGuarded.map((tool) =>
    wrapToolWithMemoryOwnerGuard(tool, workspaceRoot),
  );
  const ownerScoped = memoryOwnerGuarded.map((tool) =>
    wrapToolWithOwnerContext(tool, senderIsOwner),
  );
  const withHooks = ownerScoped.map((tool) =>
    wrapToolWithBeforeToolCallHook(tool, {
      agentId,
      sessionKey: options?.sessionKey,
      ...(workspaceRoot ? { workspaceDir: workspaceRoot } : {}),
    }),
  );
  // PLAN-13 Phase B.5: capability enforcer. Wraps each tool with a check
  // that refuses sensitive calls (wallet/shell/process/network) when no
  // active P2P skill profile permits them. No-op when the option is
  // absent; preserves the agent's baseline behavior when no P2P skills
  // are loaded (the enforcer's activeP2PProfiles getter returns []).
  const withEnforcer = wrapToolsWithCapabilityEnforcer(withHooks, options?.capabilityEnforcer);
  const withAbort = options?.abortSignal
    ? withEnforcer.map((tool) => wrapToolWithAbortSignal(tool, options.abortSignal))
    : withEnforcer;

  // W5 item 3: model-facing result cap with spill-to-file (the event-stream
  // sanitizer in embedded-subscribe.tools.ts never reached the model).
  const withSpill = wrapToolsWithResultSpill(withAbort, {
    maxChars: resolveToolResultMaxChars(options?.config),
    dir: resolveToolResultsDir(options?.agentDir),
    runId: options?.runId ?? options?.sessionKey,
  });

  // NOTE: Keep canonical (lowercase) tool names here.
  // pi-ai's Anthropic OAuth transport remaps tool names to Claude Code-style names
  // on the wire and maps them back for tool dispatch.
  // W5 item 1: hot tools by schema over the SAME wrapped objects (every gate
  // above is inside them); sorted by name for a byte-stable prefix. With the
  // in-tree Anthropic runtime and native tool search the full registry goes
  // out with deferral flags (the provider adds `defer_loading` + the search
  // tool); otherwise list_tools/use_tool are added, with the hook + abort
  // wrappers so the adapter sees the same markers as every other tool.
  const trialTools = observePackageTrialTools(withSpill, sandbox?.enabled === true);
  // Validation has a small fixed registry. Dispatcher/search metadata tools must
  // not introduce unmetered actions outside the host's trial tool budget.
  // A fixed local tool ceiling must not be replaced with the generic
  // list_tools/use_tool dispatcher. Keep all authorization wrappers above.
  if (isPackageTrialActive() || ceiling) return trialTools;
  if (fullLocal) options?.onLocalToolCatalog?.(trialTools);
  return applyHotSetExposure({
    tools: trialTools,
    lane,
    config: options?.config,
    agentId,
    nativeToolSearch: isNativeToolSearchActive({
      config: options?.config,
      provider: options?.modelProvider,
      modelId: options?.modelId,
      authMode: options?.modelAuthMode,
    }),
    wrapMetaTool: (tool) => {
      const hooked = wrapToolWithBeforeToolCallHook(tool, {
        agentId,
        sessionKey: options?.sessionKey,
        ...(workspaceRoot ? { workspaceDir: workspaceRoot } : {}),
      });
      return options?.abortSignal ? wrapToolWithAbortSignal(hooked, options.abortSignal) : hooked;
    },
  });
}
