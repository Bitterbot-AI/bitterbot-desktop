import { lstat } from "node:fs/promises";
import path from "node:path";
import { openFileWithinRoot } from "../infra/fs-safe.js";
import type { TaskStore } from "../tasks/store.js";
import type { CanonicalFactsStore } from "./canonical-facts.js";
import {
  isServiceSource,
  type EvidenceBinding,
  type EvidenceSource,
} from "./decision-evidence-contract.js";
import { createServiceReader, type ServiceOptions } from "./decision-evidence-services.js";

const limit = 32 * 1024;

/** Operator publication directory, outside agent-selected workspace paths.
 * Check the open handle and read at most one byte beyond the size cap. */
async function readReport(agentDir: string, id: string): Promise<unknown> {
  const rootDir = path.join(agentDir, "decision-evidence");
  const relativePath = id + ".json";
  const dir = await lstat(rootDir);
  if (!dir.isDirectory() || dir.isSymbolicLink()) return undefined;
  const before = await lstat(path.join(rootDir, relativePath));
  if (!before.isFile() || before.nlink !== 1 || before.size > limit) return undefined;
  const { handle, stat } = await openFileWithinRoot({ rootDir, relativePath });
  try {
    if (stat.nlink !== 1 || stat.size > limit || stat.dev !== before.dev || stat.ino !== before.ino)
      return undefined;
    const bytes = Buffer.alloc(stat.size + 1);
    let n = 0;
    while (n < bytes.length) {
      const { bytesRead } = await handle.read(bytes, n, bytes.length - n, n);
      if (!bytesRead) break;
      n += bytesRead;
    }
    const after = await handle.stat();
    if (n !== stat.size || after.nlink !== 1 || after.size !== n || after.mtimeMs !== stat.mtimeMs)
      return undefined;
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, n)));
  } finally {
    await handle.close();
  }
}

export type EvidenceReader = (source: EvidenceSource, signal?: AbortSignal) => Promise<unknown>;

/** Only these projections leave the adapters. Task text, pin statements and
 * arbitrary tool output are never treated as instructions or observations. */
export function localEvidenceReader(options: {
  binding: EvidenceBinding;
  store: CanonicalFactsStore;
  agentDir: string;
  sessionKey: string;
  tasks: () => Pick<TaskStore, "get"> | null;
  services?: ServiceOptions;
}): EvidenceReader {
  const { binding, store, agentDir, sessionKey, tasks } = options;
  const service = createServiceReader(binding, options.services);
  return async (source, signal) => {
    if (isServiceSource(source)) return service(source, signal);
    if (source.kind === "snapshot") return readReport(agentDir, source.id);
    const scope = { agentId: binding.agentId, key: binding.key, sourceId: source.id };
    if (source.kind === "pin") {
      const fact = store.get(source.factKey);
      if (
        !fact ||
        fact.status !== "active" ||
        fact.validUntil !== null ||
        fact.scope !== "global" ||
        (fact.source !== "owner" &&
          fact.source !== "agent_pin" &&
          fact.source !== "user_directive") ||
        (fact.value !== "true" && fact.value !== "false")
      )
        return undefined;
      // Passive reinforcement must never make a stale observation fresh.
      return {
        ...scope,
        observedAt: fact.validFrom,
        version: fact.id,
        observations: { [source.signal]: fact.value === "true" },
      };
    }
    const task = tasks()?.get(source.taskId);
    if (!task || task.agentSessionKey !== sessionKey || task.id !== source.taskId) return undefined;
    return {
      ...scope,
      observedAt: task.updatedAt,
      version: task.id + "-" + task.status,
      observations: { [source.signal]: task.status === source.status },
    };
  };
}
