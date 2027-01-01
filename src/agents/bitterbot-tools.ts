import type { BitterbotConfig } from "../config/config.js";
import { resolvePluginTools } from "../plugins/tools.js";
import type { GatewayMessageChannel } from "../utils/message-channel.js";
import { resolveSessionAgentId } from "./agent-scope.js";
import type { SandboxFsBridge } from "./sandbox/fs-bridge.js";
import { createA2aClientTool } from "./tools/a2a-client-tool.js";
import { createA2aStatusTool } from "./tools/a2a-status-tool.js";
import { createAgentsListTool } from "./tools/agents-list-tool.js";
import { createArtifactTool } from "./tools/artifact-tool.js";
import { createBrowserTool } from "./tools/browser-tool.js";
import { createCanvasTool } from "./tools/canvas-tool.js";
import { createCirclesTool } from "./tools/circles-tool.js";
import { createCodeInterpreterTool } from "./tools/code-interpreter-tool.js";
import { type AnyAgentTool, jsonResult } from "./tools/common.js";
import { createComputeTool } from "./tools/compute-tool.js";
import { createComputerUseTool } from "./tools/computer-use-tool.js";
import { createCronTool } from "./tools/cron-tool.js";
import { createCuriosityResolveTool, createCuriosityStateTool } from "./tools/curiosity-tool.js";
import { createDeepRecallTool } from "./tools/deep-recall-tool.js";
import { createDonatedResearch } from "./tools/donated-compute-tool.js";
import { createDreamSearchTool, createDreamStatusTool } from "./tools/dream-tool.js";
import {
  createEmotionalAnchorTool,
  createRecallEmotionalAnchorTool,
} from "./tools/emotional-anchor-tool.js";
import { createExpandMessageTool } from "./tools/expand-message-tool.js";
import { createForageTool } from "./tools/forage-tool.js";
import { createGatewayTool } from "./tools/gateway-tool.js";
import { createImageTool } from "./tools/image-tool.js";
import { createMemoryStatusTool } from "./tools/memory-status-tool.js";
import {
  createMemoryExpandTool,
  createMemoryGetTool,
  createMemoryPinTool,
  createMemorySearchTool,
} from "./tools/memory-tool.js";
import { createMessageOwnerTool } from "./tools/message-owner-tool.js";
import { createMessageTool } from "./tools/message-tool.js";
import { createMonitorTool } from "./tools/monitor-tool.js";
import { createNetworkStatusTool } from "./tools/network-status-tool.js";
import { createNodesTool } from "./tools/nodes-tool.js";
import { createPurchaseTool } from "./tools/purchase-tool.js";
import { createRecallRangeTool } from "./tools/recall-range-tool.js";
import { createSelfStateTool } from "./tools/self-state-tool.js";
import { createSessionStatusTool } from "./tools/session-status-tool.js";
import { createSessionsHistoryTool } from "./tools/sessions-history-tool.js";
import { createSessionsListTool } from "./tools/sessions-list-tool.js";
import { createSessionsSendTool } from "./tools/sessions-send-tool.js";
import { createSessionsSpawnTool } from "./tools/sessions-spawn-tool.js";
import { createShopTool } from "./tools/shop-tool.js";
import { createSkillManageTool } from "./tools/skill-manage-tool.js";
import { createSkillPackageTool } from "./tools/skill-package-tool.js";
import { createSkillPipelineDigestTool } from "./tools/skill-pipeline-digest-tool.js";
import { createSkillSeekersIngestTool } from "./tools/skill-seekers-tool.js";
import { createSubagentsTool } from "./tools/subagents-tool.js";
import {
  createTaskCreateTool,
  createTaskGetTool,
  createTaskJudgeTool,
  createTaskListTool,
  createTaskMonitorTool,
  createTaskOutputTool,
  createTaskReadHandoffTool,
  createTaskResumeInlineTool,
  createTaskScheduleWakeupTool,
  createTaskStopTool,
  createTaskUpdateTool,
  createTaskWorkspaceGetTool,
  createTaskWorkspaceMergeTool,
  createTaskWriteHandoffTool,
} from "./tools/task-tool.js";
import { createTtsTool } from "./tools/tts-tool.js";
import { createWalletTool } from "./tools/wallet-tool.js";
import { createWebFetchTool, createWebSearchTool } from "./tools/web-tools.js";
import { createWorkflowCompute } from "./tools/workflow-compute-tool.js";
import { createCompleteTool, createPlanTool } from "./tools/workflow-tools.js";
import { resolveWorkspaceRoot } from "./workspace-dir.js";

/**
 * Tools that read or change what the agent has made of the owner's life:
 * dream insights, emotional anchors, curiosity about their knowledge. A
 * guest turn (PLAN-53 G2) gets a refusal instead. The memory_* tools filter
 * rather than refuse, and recall_range scopes by sender. deep_recall is
 * owner-only (tool-policy.ts) and scopes by sender as a second layer.
 */
const GUEST_REFUSED_TOOLS = new Set([
  "dream_search",
  "create_emotional_anchor",
  "recall_emotional_anchor",
  "curiosity_state",
  "curiosity_resolve",
]);

export function refuseForGuest(tool: AnyAgentTool): AnyAgentTool {
  if (!GUEST_REFUSED_TOOLS.has(tool.name)) {
    return tool;
  }
  return {
    ...tool,
    execute: async () =>
      jsonResult({
        ok: false,
        error:
          "Not available in this conversation: the person messaging is not the owner, and this would show or change the owner's private memory.",
      }),
  };
}

/** Build only the built-in read tools. Never initialize plugins or permit a
 * same-named plugin to substitute for a built-in tool on a restricted route. */
export function createLocalReadTools(options: {
  modelProvider?: string;
  config?: BitterbotConfig;
  agentSessionKey?: string;
  memoryGuest: boolean;
}): AnyAgentTool[] {
  const tools: AnyAgentTool[] = [];
  for (const tool of [
    createMemorySearchTool(options),
    createMemoryGetTool(options),
    createMemoryStatusTool(options),
    createSelfStateTool({ ...options, guest: options.memoryGuest }),
  ]) {
    if (tool) tools.push(options.memoryGuest ? refuseForGuest(tool) : tool);
  }
  return tools;
}

export function createBitterbotTools(options?: {
  sandboxBrowserBridgeUrl?: string;
  /** The run's sandbox container: code_interpreter's Python runs there (PLAN-53 A5). */
  codeSandbox?: { containerName: string; containerWorkdir: string };
  allowHostBrowserControl?: boolean;
  agentSessionKey?: string;
  /** Transcript session id (file stem); lets transcript readers target the exact file. */
  agentSessionId?: string;
  /** Transcript file of this run; wins over a lookup by id for the current session. */
  agentSessionFile?: string;
  /** Same semantics as applyOwnerOnlyToolPolicy: only `true` is an owner. */
  senderIsOwner?: boolean;
  /** Automatic community compute is only for interactive owner requests. */
  backgroundRun?: boolean;
  /**
   * PLAN-53 G2: a non-owner person is driving this turn (not a heartbeat or
   * cron run). Memory recall is limited to what a guest may see.
   */
  memoryGuest?: boolean;
  /** On a guest turn: who is talking, for message_owner. */
  guestSender?: { name?: string | null; id?: string | null; channel?: string | null };
  agentChannel?: GatewayMessageChannel;
  agentAccountId?: string;
  /** Delivery target (e.g. telegram:group:123:topic:456) for topic/thread routing. */
  agentTo?: string;
  /** Thread/topic identifier for routing replies to the originating thread. */
  agentThreadId?: string | number;
  /** Group id for channel-level tool policy inheritance. */
  agentGroupId?: string | null;
  /** Group channel label for channel-level tool policy inheritance. */
  agentGroupChannel?: string | null;
  /** Group space label for channel-level tool policy inheritance. */
  agentGroupSpace?: string | null;
  agentDir?: string;
  sandboxRoot?: string;
  sandboxFsBridge?: SandboxFsBridge;
  workspaceDir?: string;
  sandboxed?: boolean;
  config?: BitterbotConfig;
  pluginToolAllowlist?: string[];
  /** Current channel ID for auto-threading (Slack). */
  currentChannelId?: string;
  /** Current thread timestamp for auto-threading (Slack). */
  currentThreadTs?: string;
  /** Reply-to mode for Slack auto-threading. */
  replyToMode?: "off" | "first" | "all";
  /** Mutable ref to track if a reply was sent (for "first" mode). */
  hasRepliedRef?: { value: boolean };
  /** If true, the model has native vision capability */
  modelHasVision?: boolean;
  /** Explicit agent ID override for cron/hook sessions. */
  requesterAgentIdOverride?: string;
  /** Require explicit message targets (no implicit last-route sends). */
  requireExplicitMessageTarget?: boolean;
  /** If true, omit the message tool from the tool list. */
  disableMessageTool?: boolean;
}): AnyAgentTool[] {
  const workspaceDir = resolveWorkspaceRoot(options?.workspaceDir);
  const imageTool = options?.agentDir?.trim()
    ? createImageTool({
        config: options?.config,
        agentDir: options.agentDir,
        workspaceDir,
        sandbox:
          options?.sandboxRoot && options?.sandboxFsBridge
            ? { root: options.sandboxRoot, bridge: options.sandboxFsBridge }
            : undefined,
        modelHasVision: options?.modelHasVision,
      })
    : null;
  const webSearchTool = createWebSearchTool({
    config: options?.config,
    sandboxed: options?.sandboxed,
  });
  const workflow = options?.backgroundRun ? undefined : createWorkflowCompute(options ?? {});
  const research = options?.backgroundRun
    ? undefined
    : createDonatedResearch(options ?? {}, webSearchTool);
  const webFetchTool = createWebFetchTool({
    config: options?.config,
    sandboxed: options?.sandboxed,
  });
  const messageTool = options?.disableMessageTool
    ? null
    : createMessageTool({
        agentAccountId: options?.agentAccountId,
        agentSessionKey: options?.agentSessionKey,
        config: options?.config,
        currentChannelId: options?.currentChannelId,
        currentChannelProvider: options?.agentChannel,
        currentThreadTs: options?.currentThreadTs,
        replyToMode: options?.replyToMode,
        hasRepliedRef: options?.hasRepliedRef,
        sandboxRoot: options?.sandboxRoot,
        requireExplicitTarget: options?.requireExplicitMessageTarget,
      });
  const tools: AnyAgentTool[] = [
    createBrowserTool({
      sandboxBridgeUrl: options?.sandboxBrowserBridgeUrl,
      allowHostControl: options?.allowHostBrowserControl,
      agentSessionKey: options?.agentSessionKey,
    }),
    createComputerUseTool(),
    createNetworkStatusTool(),
    createA2aStatusTool(),
    createCanvasTool(),
    createArtifactTool(),
    createCodeInterpreterTool({ sandbox: options?.codeSandbox }),
    createNodesTool({
      agentSessionKey: options?.agentSessionKey,
      config: options?.config,
    }),
    ...(messageTool ? [messageTool] : []),
    createTtsTool({
      agentChannel: options?.agentChannel,
      config: options?.config,
    }),
    createGatewayTool({
      agentSessionKey: options?.agentSessionKey,
      config: options?.config,
    }),
    createCronTool({ agentSessionKey: options?.agentSessionKey }),
    createMonitorTool(),
    createAgentsListTool({
      agentSessionKey: options?.agentSessionKey,
      requesterAgentIdOverride: options?.requesterAgentIdOverride,
    }),
    createSessionsListTool({
      agentSessionKey: options?.agentSessionKey,
      sandboxed: options?.sandboxed,
    }),
    createSessionsHistoryTool({
      agentSessionKey: options?.agentSessionKey,
      sandboxed: options?.sandboxed,
    }),
    createSessionsSendTool({
      agentSessionKey: options?.agentSessionKey,
      agentChannel: options?.agentChannel,
      sandboxed: options?.sandboxed,
    }),
    createSessionsSpawnTool({
      agentSessionKey: options?.agentSessionKey,
      agentChannel: options?.agentChannel,
      agentAccountId: options?.agentAccountId,
      agentTo: options?.agentTo,
      agentThreadId: options?.agentThreadId,
      agentGroupId: options?.agentGroupId,
      agentGroupChannel: options?.agentGroupChannel,
      agentGroupSpace: options?.agentGroupSpace,
      sandboxed: options?.sandboxed,
      requesterAgentIdOverride: options?.requesterAgentIdOverride,
    }),
    createSubagentsTool({
      agentSessionKey: options?.agentSessionKey,
    }),
    createSessionStatusTool({
      agentSessionKey: options?.agentSessionKey,
      config: options?.config,
    }),
    ...(workflow ? [workflow] : []),
    ...(research ? [research.webSearch, research.tool] : webSearchTool ? [webSearchTool] : []),
    ...(webFetchTool ? [webFetchTool] : []),
    ...(imageTool ? [imageTool] : []),
    createExpandMessageTool(),
    createCompleteTool(),
    createPlanTool(),
    createTaskCreateTool({ agentSessionKey: options?.agentSessionKey }),
    createTaskUpdateTool(),
    createTaskGetTool(),
    createTaskListTool(),
    createTaskMonitorTool(),
    createTaskStopTool(),
    createTaskOutputTool(),
    createTaskWriteHandoffTool(),
    createTaskReadHandoffTool(),
    createTaskWorkspaceGetTool(),
    createTaskWorkspaceMergeTool(),
    createTaskScheduleWakeupTool(),
    createTaskResumeInlineTool({ agentSessionKey: options?.agentSessionKey }),
    createTaskJudgeTool(),
  ];

  // Memory tools — hardwired (no plugin indirection)
  const memoryOpts = {
    config: options?.config,
    agentSessionKey: options?.agentSessionKey,
    memoryGuest: options?.memoryGuest === true,
  };
  for (const tool of [
    createMemorySearchTool(memoryOpts),
    createMemoryGetTool(memoryOpts),
    createMemoryExpandTool(memoryOpts),
    createMemoryPinTool({ ...memoryOpts, workspaceDir: options?.workspaceDir }),
    createMemoryStatusTool(memoryOpts),
    // Not gated on memory search: the agent's on/off state is always readable.
    createSelfStateTool({
      config: options?.config,
      agentSessionKey: options?.agentSessionKey,
      guest: options?.memoryGuest === true,
    }),
    createDreamSearchTool(memoryOpts),
    createDreamStatusTool(memoryOpts),
    createCuriosityStateTool(memoryOpts),
    createCuriosityResolveTool(memoryOpts),
    createEmotionalAnchorTool(memoryOpts),
    createRecallEmotionalAnchorTool(memoryOpts),
    createDeepRecallTool({
      ...memoryOpts,
      agentSessionId: options?.agentSessionId,
      senderIsOwner: options?.senderIsOwner === true,
    }),
    createRecallRangeTool({
      ...memoryOpts,
      agentSessionId: options?.agentSessionId,
      agentSessionFile: options?.agentSessionFile,
      senderIsOwner: options?.senderIsOwner === true,
    }),
    createSkillSeekersIngestTool(memoryOpts),
    createSkillPipelineDigestTool(memoryOpts),
    createSkillManageTool(memoryOpts),
    createSkillPackageTool({ config: options?.config, agentSessionKey: options?.agentSessionKey }),
    createForageTool(memoryOpts),
    createCirclesTool(memoryOpts),
  ]) {
    if (tool) {
      tools.push(memoryOpts.memoryGuest ? refuseForGuest(tool) : tool);
    }
  }

  // A guest can ask the agent to pass something on to its owner.
  if (options?.memoryGuest === true) {
    tools.push(
      createMessageOwnerTool({
        senderName: options.guestSender?.name,
        senderId: options.guestSender?.id,
        channel: options.guestSender?.channel ?? options.agentChannel,
      }),
    );
  }

  const walletTool = createWalletTool({
    config: options?.config,
    agentSessionKey: options?.agentSessionKey,
  });
  if (walletTool) {
    tools.push(walletTool);
  }

  const purchaseTool = createPurchaseTool({
    config: options?.config,
    agentSessionKey: options?.agentSessionKey,
  });
  if (purchaseTool) {
    tools.push(purchaseTool);
  }
  // PLAN-57: present only when a compute backend (the Soapbox plugin) is loaded.
  const computeTool = createComputeTool({
    config: options?.config,
    senderIsOwner: options?.senderIsOwner === true,
    agentSessionKey: options?.agentSessionKey,
    workspaceDir,
  });
  if (computeTool) {
    tools.push(computeTool);
  }
  const shopTool = createShopTool({ config: options?.config });
  if (shopTool) {
    tools.push(shopTool);
  }
  const a2aClientTool = createA2aClientTool({
    config: options?.config,
    agentSessionKey: options?.agentSessionKey,
  });
  if (a2aClientTool) {
    tools.push(a2aClientTool);
  }

  const pluginTools = resolvePluginTools({
    context: {
      config: options?.config,
      workspaceDir,
      agentDir: options?.agentDir,
      agentId: resolveSessionAgentId({
        sessionKey: options?.agentSessionKey,
        config: options?.config,
      }),
      sessionKey: options?.agentSessionKey,
      messageChannel: options?.agentChannel,
      agentAccountId: options?.agentAccountId,
      sandboxed: options?.sandboxed,
    },
    existingToolNames: new Set(tools.map((tool) => tool.name)),
    toolAllowlist: options?.pluginToolAllowlist,
  });

  return [...tools, ...pluginTools];
}
