export type DeviceTarget = {
  device: string;
  worker: "local-worker";
  epoch: number;
  expires: number;
};
export type DevicePlacement = {
  kind: "named" | "automatic";
  name: string;
  candidates: string[];
  target: DeviceTarget;
};
export type MeshDevice = Omit<DeviceTarget, "expires"> & {
  name: string;
  busy: boolean;
  memoryMib: number;
  cpuThreads: number;
  model?: { model: string; digest: string };
};
export type WorkflowOperation = "allocate" | "simulate" | "group" | "match";
export type MeshAccess = {
  workflowV1?: true;
  pools: string[];
  projects: string[];
  device?: MeshDevice;
  donated?: true;
  maxEmbeddingItems?: 16;
};
/** Browser-safe wire types. Keep runtime/SQLite dependencies out of the desktop bundle. */
export type ComputeMeshSnapshot = {
  networkDonation?: boolean;
  enabled: boolean;
  ready: boolean;
  error: string | null;
  peerId?: string;
  hosting: boolean;
  pools: string[];
  projects: string[];
  localWorkers: number;
  peers: Array<{
    peerId: string;
    pubkey: string;
    issuedAt: number;
    expiresAt: number;
    accepting: boolean;
    cpuSlots: number;
    gpuSlots: number;
    memoryMib: number;
    models: Array<{ model: string; digest: string }>;
    admitted: boolean;
    reliability: number;
  }>;
  batches: Array<{
    id: string;
    kind: string;
    status: string;
    items: number;
    cleared?: { at: number; items: number };
    policyVersion?: number;
    agentDonation?: true;
    workflow?: WorkflowOperation;
    placement?: DevicePlacement;
    mode?: "private" | "collective";
    scope?: string;
    model?: string;
    digest?: string;
    /** Epoch ms when the batch was submitted. Optional: older gateways omit it. */
    createdAt?: number;
    /** Epoch ms when the batch reached a terminal status. Absent while running and on batches finished before this field existed. */
    finishedAt?: number;
    shards: Array<{
      status: string;
      peerId: string;
      error?: string;
      jobId?: string;
      attempts?: number;
      lastTriedAt?: number;
      count?: number;
      cancelledRemoteStatus?: string;
    }>;
  }>;
  activity: Array<{ at: number; peer: string; kind: string; items: number }>;
  permissions: Array<{ peerId: string; enabled: boolean; pools: string[]; projects: string[] }>;
  payments: string;
  verification: string;
};
