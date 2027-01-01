import { Type } from "@sinclair/typebox";
import { runDonated } from "../../compute/donated-analysis.js";
import { getAgentMesh } from "../../compute/donated-runtime.js";
import type { ComputeMeshService } from "../../compute/mesh-service.js";
import { features, groupReadingList, normalize, similarity } from "../../compute/reading-list.js";
import {
  solveLocal,
  TRIALS,
  validTask,
  verifyNumeric,
  type NumericTask,
} from "../../compute/workflow-numeric.js";
import type { BitterbotConfig } from "../../config/config.js";
import { automaticWorkflowsEnabled } from "../../config/feature-switches.js";
import { isCronSessionKey, isSubagentSessionKey } from "../../routing/session-key.js";
import { stringEnum } from "../schema/typebox.js";
import { type AnyAgentTool, jsonResult, ToolInputError } from "./common.js";
import { safeExcerpt } from "./donated-compute-tool.js";

const label = Type.String({ minLength: 3, maxLength: 120 });
const schema = Type.Object(
  {
    operation: stringEnum(["allocate", "simulate", "group", "match"] as const),
    rows: Type.Optional(
      Type.Array(
        Type.Array(Type.Integer({ minimum: 0, maximum: 1000000 }), { minItems: 2, maxItems: 2 }),
        {
          minItems: 1,
          maxItems: 64,
          description:
            "Integer pairs in input order. For allocate use [positive cost, value]. For simulate use [minimum, maximum].",
        },
      ),
    ),
    limits: Type.Optional(
      Type.Array(Type.Integer({ minimum: 0, maximum: 64000000 }), {
        minItems: 1,
        maxItems: 4,
        description: "Allocate takes 1 to 4 budgets up to 100000. Simulate takes one threshold.",
      }),
    ),
    items: Type.Optional(
      Type.Array(label, {
        minItems: 1,
        maxItems: 24,
        description:
          "Public task or category labels to group or match. Up to 24 including targets.",
      }),
    ),
    targets: Type.Optional(
      Type.Array(label, {
        minItems: 1,
        maxItems: 24,
        description: "Match only. Candidate labels such as team specialties.",
      }),
    ),
  },
  { additionalProperties: false },
);

type Request =
  | { operation: "allocate" | "simulate"; tasks: NumericTask[] }
  | { operation: "group" | "match"; items: string[]; targets: string[] };
function labels(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 24 &&
    value.every(
      (s) =>
        typeof s === "string" &&
        s.length >= 3 &&
        s.length <= 120 &&
        s === s.trim() &&
        /^[\p{L}\p{M}][\p{L}\p{M}0-9 ,&()-]+$/u.test(s) &&
        !/(?:\d{4}|\b(?:token|password|passphrase|private|confidential|secret|credential|bearer|api key|address|phone|email)\b)/i.test(
          s,
        ) &&
        safeExcerpt(s),
    )
  );
}
function parse(params: unknown): Request {
  if (!params || typeof params !== "object" || Array.isArray(params))
    throw new ToolInputError("Choose one operation.");
  const p = params as Record<string, unknown>;
  const operation = p.operation;
  const keys = Object.keys(p);
  if (operation === "allocate" || operation === "simulate") {
    const { rows, limits } = p;
    if (
      keys.length !== 3 ||
      !Array.isArray(limits) ||
      !limits.length ||
      limits.length > (operation === "simulate" ? 1 : 4)
    )
      throw new ToolInputError("Provide only operation, rows and limits.");
    const tasks: unknown[] =
      operation === "allocate"
        ? limits.map((limit) => ({ op: operation, rows, limit }))
        : Array.from({ length: 4 }, (_, part) => ({ op: operation, rows, limit: limits[0], part }));
    if (!tasks.every(validTask))
      throw new ToolInputError(
        "Use up to 64 integer pairs. Check range order, nonnegative values and positive item costs and budgets up to 100000.",
      );
    return { operation, tasks };
  }
  if ((operation === "group" || operation === "match") && labels(p.items)) {
    if (operation === "group" && keys.length === 2)
      return { operation, items: p.items, targets: [] };
    if (
      keys.length === 3 &&
      keys.includes("targets") &&
      labels(p.targets) &&
      p.items.length + p.targets.length <= 24
    ) {
      // Models sometimes suggest teams when grouping a backlog. Only matching
      // needs target embeddings. Never send these extra labels for grouping.
      return { operation, items: p.items, targets: operation === "match" ? p.targets : [] };
    }
  }
  throw new ToolInputError(
    "Use group with items or match with items and targets. Provide at most 24 short public labels without identifiers, links, secrets or code.",
  );
}

async function numeric(
  mesh: ComputeMeshService,
  request: Extract<Request, { tasks: NumericTask[] }>,
  signal?: AbortSignal,
) {
  const { operation, tasks } = request;
  const first = tasks[0]!;
  const useful =
    operation === "simulate"
      ? first.rows.length >= 4 && first.rows.some(([a, b]) => a !== b)
      : first.rows.length >= 8 &&
        (tasks.length > 1 || first.rows.length * Math.max(...tasks.map((t) => t.limit)) >= 100000);
  const remote: Awaited<ReturnType<typeof runDonated>> = useful
    ? await runDonated(
        mesh,
        tasks.map((t) => JSON.stringify(t)),
        signal,
        operation,
      )
    : { reason: "Small workload" };
  let rows: number[][] = [];
  if (remote.rows) {
    try {
      rows = verifyNumeric(tasks, remote.rows);
    } catch {
      remote.reason = "Rejected donor output";
    }
  }
  const donated = rows.length > 0;
  if (!donated) for (const task of tasks) rows.push(await solveLocal(task, signal));
  const base = {
    operation,
    method: donated ? "donated_cpu" : "local_cpu",
    batch_id: remote.id,
    reason: remote.reason,
    verification: donated ? "range_and_feasibility_only" : "local",
  };
  if (operation === "allocate")
    return {
      ...base,
      scenarios: rows.map(([value, cost, ...selected], i) => ({
        limit: tasks[i]!.limit,
        value,
        cost,
        selected,
      })),
    };
  const trials = tasks.length * TRIALS;
  const hits = rows.reduce((n, r) => n + r[0]!, 0);
  return {
    ...base,
    threshold: first.limit,
    assumption: "Sum of independent discrete uniform ranges, inclusive",
    trials,
    hits,
    probability_at_or_below: hits / trials,
    probability_above: (trials - hits) / trials,
    summary: `${((100 * hits) / trials).toFixed(2)}% at or below ${first.limit}. ${((100 * (trials - hits)) / trials).toFixed(2)}% above ${first.limit}.`,
  };
}

async function semantic(
  mesh: ComputeMeshService,
  request: Extract<Request, { items: string[] }>,
  signal?: AbortSignal,
) {
  const { operation, items, targets } = request;
  const texts = [...items, ...targets];
  const unique = [...new Set(texts)];
  const remote: Awaited<ReturnType<typeof runDonated>> =
    unique.length >= 6 && unique.join("").length >= 80
      ? await runDonated(mesh, unique, signal, operation)
      : { reason: "Small or repetitive workload" };
  const vectors = remote.rows ? texts.map((t) => remote.rows![unique.indexOf(t)]!) : undefined;
  const base = {
    operation,
    method: vectors ? "donated_gpu" : "local_keywords",
    batch_id: remote.id,
    reason: remote.reason,
    verification: vectors ? "shape_and_reported_runtime_only" : "local",
  };
  if (operation === "group") {
    const list = await groupReadingList(
      items.map((text, i) => ({ text, name: String(i + 1) })),
      vectors,
    );
    const ids = new Map(list.documents.map((d) => [d.id, [d.name, ...d.copies].map(Number)]));
    return { ...base, groups: list.groups.map((g) => g.ids.flatMap((id) => ids.get(id)!)) };
  }
  const points = texts.map((s, i) =>
    normalize(vectors ? new Map(vectors[i]!.map((x, k) => [String(k), x])) : features(s)),
  );
  const matches = items.map((_, i) => {
    const scores = targets.map((_, j) => similarity(points[i]!, points[items.length + j]!));
    const best = Math.max(...scores);
    return {
      item: i + 1,
      target: best > 0 ? scores.indexOf(best) + 1 : null,
      similarity: Number(best.toFixed(4)),
    };
  });
  return { ...base, matches };
}

export function createWorkflowCompute(options: {
  config?: BitterbotConfig;
  senderIsOwner?: boolean;
  memoryGuest?: boolean;
  agentSessionKey?: string;
}): AnyAgentTool | undefined {
  const key = options.agentSessionKey ?? "";
  if (
    !automaticWorkflowsEnabled(options.config?.compute) ||
    options.senderIsOwner !== true ||
    options.memoryGuest ||
    isCronSessionKey(key) ||
    isSubagentSessionKey(key)
  )
    return;
  const mesh = getAgentMesh();
  if (!mesh?.permitsAutomaticWork("group")) return;
  let count = 0;
  return {
    name: "workflow_compute",
    label: "Plan and analyze workflows",
    description:
      "Call to calculate deadline probabilities, maximize value under a budget or organize task lists using shareable data. Allocate maximizes total value of unique items under budgets. Simulate estimates the probability that a sum of independent integer ranges meets a threshold. Group clusters task labels. Match assigns each item to its closest target. All indices start at 1. Free community donors can read inputs. Skip private data. Up to three calls per run. Falls back locally.",
    parameters: schema,
    execute: async (_id, params, signal) => {
      signal?.throwIfAborted();
      const request = parse(params);
      if (count >= 3) throw new ToolInputError("This run already analyzed three workflow steps.");
      count++;
      const result =
        "tasks" in request
          ? await numeric(mesh, request, signal)
          : await semantic(mesh, request, signal);
      return jsonResult(result);
    },
  };
}
