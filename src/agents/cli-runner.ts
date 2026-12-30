import type { ImageContent } from "@mariozechner/pi-ai";
import { resolveHeartbeatPrompt } from "../auto-reply/heartbeat.js";
import type { ThinkLevel } from "../auto-reply/thinking.js";
import type { BitterbotConfig } from "../config/config.js";
import { shouldLogVerbose } from "../globals.js";
import { isTruthyEnvValue } from "../infra/env.js";
import { USAGE_FEATURES } from "../infra/usage-features.js";
import { recordUsage } from "../infra/usage-ledger.js";
import { createSubsystemLogger } from "../logging/subsystem.js";
import { getProcessSupervisor } from "../process/supervisor/index.js";
import { resolveSessionAgentIds } from "./agent-scope.js";
import { makeBootstrapWarn, resolveBootstrapContextForRun } from "./bootstrap-files.js";
import { resolveCanonicalFactsBlock } from "./canonical-facts-block.js";
import { resolveCliBackendConfig } from "./cli-backends.js";
import {
  appendImagePathsToPrompt,
  buildCliSupervisorScopeKey,
  buildCliArgs,
  buildSystemPrompt,
  enqueueCliRun,
  normalizeCliModel,
  parseCliJson,
  parseCliJsonl,
  resolveCliNoOutputTimeoutMs,
  resolvePromptInput,
  resolveSessionIdToSend,
  resolveSystemPromptUsage,
  writeCliImages,
} from "./cli-runner/helpers.js";
import { resolveBitterbotDocsPath } from "./docs-path.js";
import { classifyFailoverReason, isFailoverErrorMessage } from "./embedded-helpers.js";
import type { EmbeddedPiRunResult } from "./embedded-runner.js";
import { resolveEndocrineState } from "./endocrine-state.js";
import { FailoverError, resolveFailoverStatus } from "./failover-error.js";
import { genomeFileOf, otherAgentGenomeFiles, withGenomeGuard } from "./genome-guard.js";
import { resolvePracticesBlock } from "./practices-block.js";
import { redactRunIdentifier, resolveRunWorkspaceDir } from "./workspace-run.js";

const log = createSubsystemLogger("agent/claude-cli");

export async function runCliAgent(params: {
  sessionId: string;
  sessionKey?: string;
  agentId?: string;
  sessionFile: string;
  workspaceDir: string;
  config?: BitterbotConfig;
  prompt: string;
  provider: string;
  model?: string;
  thinkLevel?: ThinkLevel;
  timeoutMs: number;
  runId: string;
  extraSystemPrompt?: string;
  streamParams?: import("../commands/agent/types.js").AgentStreamParams;
  ownerNumbers?: string[];
  cliSessionId?: string;
  images?: ImageContent[];
  /**
   * Messaging channel that carried this turn, when any. Empty/absent means a
   * local drive (terminal/Control UI). Feeds the Lane 3 owner gate: a CLI
   * BACKEND does not imply a local operator — a channel session can be routed
   * to a CLI provider, and that transcript must not receive briefs.
   */
  messageProvider?: string | null;
  senderIsOwner?: boolean;
}): Promise<EmbeddedPiRunResult> {
  if (params.config?.models?.localOnly)
    throw new Error("External model commands are disabled for local inference.");
  const started = Date.now();
  const workspaceResolution = resolveRunWorkspaceDir({
    workspaceDir: params.workspaceDir,
    sessionKey: params.sessionKey,
    agentId: params.agentId,
    config: params.config,
  });
  const resolvedWorkspace = workspaceResolution.workspaceDir;
  const redactedSessionId = redactRunIdentifier(params.sessionId);
  const redactedSessionKey = redactRunIdentifier(params.sessionKey);
  const redactedWorkspace = redactRunIdentifier(resolvedWorkspace);
  if (workspaceResolution.usedFallback) {
    log.warn(
      `[workspace-fallback] caller=runCliAgent reason=${workspaceResolution.fallbackReason} run=${params.runId} session=${redactedSessionId} sessionKey=${redactedSessionKey} agent=${workspaceResolution.agentId} workspace=${redactedWorkspace}`,
    );
  }
  const workspaceDir = resolvedWorkspace;

  const backendResolved = resolveCliBackendConfig(params.provider, params.config);
  if (!backendResolved) {
    throw new Error(`Unknown CLI backend: ${params.provider}`);
  }
  const backend = backendResolved.config;
  const modelId = (params.model ?? "default").trim() || "default";
  const normalizedModel = normalizeCliModel(modelId, backend);
  const modelDisplay = `${params.provider}/${modelId}`;

  const extraSystemPrompt = [
    params.extraSystemPrompt?.trim(),
    "Tools are disabled in this session. Do not call tools.",
  ]
    .filter(Boolean)
    .join("\n");

  const sessionLabel = params.sessionKey ?? params.sessionId;
  const { contextFiles } = await resolveBootstrapContextForRun({
    workspaceDir,
    config: params.config,
    sessionKey: params.sessionKey,
    sessionId: params.sessionId,
    warn: makeBootstrapWarn({ sessionLabel, warn: (message) => log.warn(message) }),
  });
  const { defaultAgentId, sessionAgentId } = resolveSessionAgentIds({
    sessionKey: params.sessionKey,
    config: params.config,
  });
  const heartbeatPrompt =
    sessionAgentId === defaultAgentId
      ? resolveHeartbeatPrompt(params.config?.agents?.defaults?.heartbeat?.prompt)
      : undefined;
  const docsPath = await resolveBitterbotDocsPath({
    workspaceDir,
    argv1: process.argv[1],
    cwd: process.cwd(),
    moduleUrl: import.meta.url,
  });
  // Resolve endocrine state for personality modulation in system prompt
  const endocrineState = await resolveEndocrineState({
    config: params.config,
    agentId: sessionAgentId,
    workspaceDir,
    // Surface what we already know about this message's topic before answering.
    userMessage: params.prompt,
    // Scopes the recall cooldown to this conversation (see recallForUserTurn).
    sessionKey: params.sessionKey,
    // PLAN-40 funnel: CLI turns are owner-driven full prompts.
    promptMode: "full",
    deliveryId: params.runId,
  }).catch(() => undefined);

  // PLAN-33: canonical facts resolve independently of endocrine state.
  const canonicalFacts = await resolveCanonicalFactsBlock({
    config: params.config,
    agentId: sessionAgentId,
    promptMode: "full",
    workspaceDir,
  }).catch(() => undefined);

  // PLAN-64 Phase 1: standing practices for this kind of turn (owner
  // first-party turns, or a cron job's own session; the resolver decides).
  const practices = await resolvePracticesBlock({
    config: params.config,
    agentId: sessionAgentId,
    promptMode: "full",
    workspaceDir,
    sessionKey: params.sessionKey,
    senderIsOwner: params.senderIsOwner,
    prompt: params.prompt,
    runId: params.runId,
    sessionFile: params.sessionFile,
  }).catch(() => undefined);

  // PLAN-34 Phase 2b: idle-research findings surface on the next live turn.
  // Phase 2 adversarial fix: gate consumption to a genuine first-party live
  // turn so a subagent/cron/hook session routed to a CLI provider cannot
  // drain (and leak) the owner's brief into a child transcript.
  const { classifySessionKeyTrust } = await import("../memory/session-trust.js");
  const cliLiveUserTurn =
    Boolean(params.prompt) &&
    classifySessionKeyTrust(params.sessionKey ?? params.sessionId ?? "") === "first_party";
  const { resolveResearchFindingsBlock, resolveBriefOwnerTurn } =
    await import("./research-findings-block.js");
  const researchFindings = await resolveResearchFindingsBlock({
    config: params.config,
    agentId: sessionAgentId,
    promptMode: "full",
    liveUserTurn: cliLiveUserTurn,
    // PLAN-40 Lane 3: same owner gate the embedded runner uses.
    ownerTurn: resolveBriefOwnerTurn({
      liveUserTurn: cliLiveUserTurn,
      senderIsOwner: params.senderIsOwner,
      messageProvider: params.messageProvider,
    }),
  }).catch(() => undefined);

  // PLAN-57 §4.3: the compute state block, from the watcher's snapshot store.
  // Undefined at steady state or when nothing has published a snapshot.
  const { resolveComputeStateBlockFromConfig } = await import("../compute/awareness/state.js");
  const computeState = resolveComputeStateBlockFromConfig(params.config);
  // The owner's setup, so only on a turn known to be the owner's: a CLI turn
  // that does not say who is speaking gets none (fail closed).
  const { resolveSelfStateBlock } = await import("./self-state/render.js");
  const selfState =
    params.senderIsOwner === true
      ? resolveSelfStateBlock(params.config, { agentId: sessionAgentId })
      : undefined;

  const systemPrompt = buildSystemPrompt({
    workspaceDir,
    config: params.config,
    defaultThinkLevel: params.thinkLevel,
    extraSystemPrompt,
    ownerNumbers: params.ownerNumbers,
    heartbeatPrompt,
    docsPath: docsPath ?? undefined,
    tools: [],
    contextFiles,
    modelDisplay,
    agentId: sessionAgentId,
    endocrineState,
    canonicalFacts,
    practices,
    researchFindings,
    computeState,
    selfState,
  });

  const { sessionId: cliSessionIdToSend, isNew } = resolveSessionIdToSend({
    backend,
    cliSessionId: params.cliSessionId,
  });
  const useResume = Boolean(
    params.cliSessionId &&
    cliSessionIdToSend &&
    backend.resumeArgs &&
    backend.resumeArgs.length > 0,
  );
  const sessionIdSent = cliSessionIdToSend
    ? useResume || Boolean(backend.sessionArg) || Boolean(backend.sessionArgs?.length)
      ? cliSessionIdToSend
      : undefined
    : undefined;
  const systemPromptArg = resolveSystemPromptUsage({
    backend,
    isNewSession: isNew,
    systemPrompt,
  });

  let imagePaths: string[] | undefined;
  let cleanupImages: (() => Promise<void>) | undefined;
  let prompt = params.prompt;
  if (params.images && params.images.length > 0) {
    const imagePayload = await writeCliImages(params.images);
    imagePaths = imagePayload.paths;
    cleanupImages = imagePayload.cleanup;
    if (!backend.imageArg) {
      prompt = appendImagePathsToPrompt(prompt, imagePaths);
    }
  }

  const { argsPrompt, stdin } = resolvePromptInput({
    backend,
    prompt,
  });
  const stdinPayload = stdin ?? "";
  const baseArgs = useResume ? (backend.resumeArgs ?? backend.args ?? []) : (backend.args ?? []);
  const resolvedArgs = useResume
    ? baseArgs.map((entry) => entry.replaceAll("{sessionId}", cliSessionIdToSend ?? ""))
    : baseArgs;
  const args = buildCliArgs({
    backend,
    baseArgs: resolvedArgs,
    modelId: normalizedModel,
    sessionId: cliSessionIdToSend,
    systemPrompt: systemPromptArg,
    imagePaths,
    promptArg: argsPrompt,
    useResume,
  });

  const serialize = backend.serialize ?? true;
  const queueKey = serialize ? backendResolved.id : `${backendResolved.id}:${params.runId}`;

  try {
    const output = await enqueueCliRun(queueKey, async () => {
      log.info(
        `cli exec: provider=${params.provider} model=${normalizedModel} promptChars=${params.prompt.length}`,
      );
      const logOutputText = isTruthyEnvValue(process.env.BITTERBOT_CLAUDE_CLI_LOG_OUTPUT);
      if (logOutputText) {
        const logArgs: string[] = [];
        for (let i = 0; i < args.length; i += 1) {
          const arg = args[i] ?? "";
          if (arg === backend.systemPromptArg) {
            const systemPromptValue = args[i + 1] ?? "";
            logArgs.push(arg, `<systemPrompt:${systemPromptValue.length} chars>`);
            i += 1;
            continue;
          }
          if (arg === backend.sessionArg) {
            logArgs.push(arg, args[i + 1] ?? "");
            i += 1;
            continue;
          }
          if (arg === backend.modelArg) {
            logArgs.push(arg, args[i + 1] ?? "");
            i += 1;
            continue;
          }
          if (arg === backend.imageArg) {
            logArgs.push(arg, "<image>");
            i += 1;
            continue;
          }
          logArgs.push(arg);
        }
        if (argsPrompt) {
          const promptIndex = logArgs.indexOf(argsPrompt);
          if (promptIndex >= 0) {
            logArgs[promptIndex] = `<prompt:${argsPrompt.length} chars>`;
          }
        }
        log.info(`cli argv: ${backend.command} ${logArgs.join(" ")}`);
      }

      const env = (() => {
        const next = { ...process.env, ...backend.env };
        for (const key of backend.clearEnv ?? []) {
          delete next[key];
        }
        return next;
      })();
      const noOutputTimeoutMs = resolveCliNoOutputTimeoutMs({
        backend,
        timeoutMs: params.timeoutMs,
        useResume,
      });
      const supervisor = getProcessSupervisor();
      const scopeKey = buildCliSupervisorScopeKey({
        backend,
        backendId: backendResolved.id,
        cliSessionId: useResume ? cliSessionIdToSend : undefined,
      });

      // A CLI backend brings its own file tools, so none of ours is there to
      // refuse a write to GENOME.md. The whole run is bracketed instead.
      let cliPid: number | undefined;
      const { result } = await withGenomeGuard(
        [...new Set([genomeFileOf(workspaceDir), ...otherAgentGenomeFiles(params.config)])],
        `cli backend "${backendResolved.id}"`,
        async () => {
          const managedRun = await supervisor.spawn({
            sessionId: params.sessionId,
            backendId: backendResolved.id,
            scopeKey,
            replaceExistingScope: Boolean(useResume && scopeKey),
            mode: "child",
            argv: [backend.command, ...args],
            timeoutMs: params.timeoutMs,
            noOutputTimeoutMs,
            cwd: workspaceDir,
            env,
            input: stdinPayload,
          });
          cliPid = managedRun.pid;
          return await managedRun.wait();
        },
      );

      const stdout = result.stdout.trim();
      const stderr = result.stderr.trim();
      if (logOutputText) {
        if (stdout) {
          log.info(`cli stdout:\n${stdout}`);
        }
        if (stderr) {
          log.info(`cli stderr:\n${stderr}`);
        }
      }
      if (shouldLogVerbose()) {
        if (stdout) {
          log.debug(`cli stdout:\n${stdout}`);
        }
        if (stderr) {
          log.debug(`cli stderr:\n${stderr}`);
        }
      }

      if (result.exitCode !== 0 || result.reason !== "exit") {
        if (result.reason === "no-output-timeout" || result.noOutputTimedOut) {
          const timeoutReason = `CLI produced no output for ${Math.round(noOutputTimeoutMs / 1000)}s and was terminated.`;
          log.warn(
            `cli watchdog timeout: provider=${params.provider} model=${modelId} session=${cliSessionIdToSend ?? params.sessionId} noOutputTimeoutMs=${noOutputTimeoutMs} pid=${cliPid ?? "unknown"}`,
          );
          throw new FailoverError(timeoutReason, {
            reason: "timeout",
            provider: params.provider,
            model: modelId,
            status: resolveFailoverStatus("timeout"),
          });
        }
        if (result.reason === "overall-timeout") {
          const timeoutReason = `CLI exceeded timeout (${Math.round(params.timeoutMs / 1000)}s) and was terminated.`;
          throw new FailoverError(timeoutReason, {
            reason: "timeout",
            provider: params.provider,
            model: modelId,
            status: resolveFailoverStatus("timeout"),
          });
        }
        const err = stderr || stdout || "CLI failed.";
        const reason = classifyFailoverReason(err) ?? "unknown";
        const status = resolveFailoverStatus(reason);
        throw new FailoverError(err, {
          reason,
          provider: params.provider,
          model: modelId,
          status,
        });
      }

      const outputMode = useResume ? (backend.resumeOutput ?? backend.output) : backend.output;

      if (outputMode === "text") {
        return { text: stdout, sessionId: undefined };
      }
      if (outputMode === "jsonl") {
        const parsed = parseCliJsonl(stdout, backend);
        return parsed ?? { text: stdout };
      }

      const parsed = parseCliJson(stdout, backend);
      return parsed ?? { text: stdout };
    });

    const text = output.text?.trim();
    const payloads = text ? [{ text }] : undefined;

    // PLAN-50: CLI-backed providers never write a pi transcript, so this is the only place
    // their tokens can enter the ledger. Cost is resolved from the catalog (no library cost here).
    recordUsage({
      kind: "chat",
      feature: USAGE_FEATURES.agentCliBackend,
      provider: params.provider,
      model: modelId,
      agentId: params.agentId,
      sessionKey: params.sessionKey,
      sessionId: output.sessionId ?? sessionIdSent ?? params.sessionId,
      runId: params.runId,
      usage: output.usage,
      durationMs: Date.now() - started,
      config: params.config,
    });

    return {
      payloads,
      meta: {
        durationMs: Date.now() - started,
        agentMeta: {
          sessionId: output.sessionId ?? sessionIdSent ?? params.sessionId ?? "",
          provider: params.provider,
          model: modelId,
          usage: output.usage,
        },
      },
    };
  } catch (err) {
    if (err instanceof FailoverError) {
      throw err;
    }
    const message = err instanceof Error ? err.message : String(err);
    if (isFailoverErrorMessage(message)) {
      const reason = classifyFailoverReason(message) ?? "unknown";
      const status = resolveFailoverStatus(reason);
      throw new FailoverError(message, {
        reason,
        provider: params.provider,
        model: modelId,
        status,
      });
    }
    throw err;
  } finally {
    if (cleanupImages) {
      await cleanupImages();
    }
  }
}

export async function runClaudeCliAgent(params: {
  sessionId: string;
  sessionKey?: string;
  agentId?: string;
  sessionFile: string;
  workspaceDir: string;
  config?: BitterbotConfig;
  prompt: string;
  provider?: string;
  model?: string;
  thinkLevel?: ThinkLevel;
  timeoutMs: number;
  runId: string;
  extraSystemPrompt?: string;
  ownerNumbers?: string[];
  claudeSessionId?: string;
  images?: ImageContent[];
}): Promise<EmbeddedPiRunResult> {
  return runCliAgent({
    sessionId: params.sessionId,
    sessionKey: params.sessionKey,
    agentId: params.agentId,
    sessionFile: params.sessionFile,
    workspaceDir: params.workspaceDir,
    config: params.config,
    prompt: params.prompt,
    provider: params.provider ?? "claude-cli",
    model: params.model ?? "opus",
    thinkLevel: params.thinkLevel,
    timeoutMs: params.timeoutMs,
    runId: params.runId,
    extraSystemPrompt: params.extraSystemPrompt,
    ownerNumbers: params.ownerNumbers,
    cliSessionId: params.claudeSessionId,
    images: params.images,
  });
}
