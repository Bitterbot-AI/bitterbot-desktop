import type { ComputeMeshService } from "./mesh-service.js";

// The desktop and the agent must use the same discovery cache and durable batch journal.
let active: ComputeMeshService | undefined;

export function registerAgentMesh(mesh: ComputeMeshService) {
  active = mesh;
}
export function unregisterAgentMesh(mesh: ComputeMeshService) {
  if (active === mesh) active = undefined;
}
export function getAgentMesh() {
  return active;
}

/** Budget for serial isolated worker launches. Keep it below the normal agent turn limit. */
export function automaticDeadline(batch: {
  createdAt: number;
  shards: unknown[];
  peers: string[];
}) {
  const waves = Math.ceil(batch.shards.length / Math.max(1, batch.peers.length));
  return batch.createdAt + Math.min(360_000, 120_000 * Math.max(1, waves));
}
export const DONATED_MODEL = {
  model: "all-minilm:latest",
  digest: "1b226e2802dbb772b5fc32a58f103ca1804ef7501331012de126ab22f67475ef",
} as const;
