import { setImmediate as yieldTurn } from "node:timers/promises";

export const TRIALS = 250_000;
type Pair = [number, number];
export type NumericTask =
  | { op: "allocate"; rows: Pair[]; limit: number }
  | { op: "simulate"; rows: Pair[]; limit: number; part: number };

function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && min <= value && value <= max;
}

export function validTask(value: unknown): value is NumericTask {
  if (!value || typeof value !== "object") return false;
  const t = value as Partial<NumericTask>;
  const keys = Object.keys(t);
  if (
    !Array.isArray(t.rows) ||
    !t.rows.length ||
    t.rows.length > 64 ||
    !t.rows.every((r) => Array.isArray(r) && r.length === 2)
  )
    return false;
  if (t.op === "simulate")
    return (
      keys.length === 4 &&
      integer(t.part, 0, 3) &&
      integer(t.limit, 0, 64000000) &&
      t.rows.every(([a, b]) => integer(a, 0, 1000000) && integer(b, a, 1000000))
    );
  return (
    t.op === "allocate" &&
    keys.length === 3 &&
    integer(t.limit, 1, 100000) &&
    t.rows.every(([a, b]) => integer(a, 1, 100000) && integer(b, 0, 1000000))
  );
}
export function decodeTasks(inputs: unknown): NumericTask[] {
  if (!Array.isArray(inputs) || !inputs.length || inputs.length > 4)
    throw Error("Invalid workflow batch");
  return inputs.map((s) => {
    if (typeof s !== "string" || Buffer.byteLength(s) > 4096) throw Error("Invalid workflow input");
    const t: unknown = JSON.parse(s);
    if (!validTask(t) || JSON.stringify(t) !== s) throw Error("Invalid numerical workflow");
    return t;
  });
}

export function verifyNumeric(tasks: NumericTask[], rows: unknown): number[][] {
  if (!Array.isArray(rows) || rows.length !== tasks.length) throw Error("Invalid workflow count");
  return tasks.map((t, i) => {
    const row: unknown = rows[i];
    if (!Array.isArray(row) || row.length > 66 || !row.every(Number.isSafeInteger))
      throw Error("Invalid workflow result");
    if (t.op === "simulate") {
      if (row.length !== 1 || !integer(row[0], 0, TRIALS)) throw Error("Invalid hit count");
    } else {
      let value = 0,
        cost = 0,
        previous = 0;
      for (const index of row.slice(2)) {
        if (!integer(index, previous + 1, t.rows.length)) throw Error("Invalid selection");
        const [c, v] = t.rows[index - 1]!;
        cost += c;
        value += v;
        previous = index;
      }
      if (row[0] !== value || row[1] !== cost || cost > t.limit)
        throw Error("Infeasible selection");
    }
    return row as number[];
  });
}

// Same integer operations and tie breaking as the isolated worker. Yield
// periodically so cancellation and other gateway traffic can make progress.
export async function solveLocal(t: NumericTask, signal?: AbortSignal): Promise<number[]> {
  signal?.throwIfAborted();
  if (t.op === "simulate") {
    let state = (0x518b671d + Math.imul(t.part, 0x9e3779b9)) >>> 0,
      hits = 0;
    for (let n = 0; n < TRIALS; n++) {
      if (n % 8192 === 0) await yieldTurn(undefined, { signal });
      let total = 0;
      for (const [lo, hi] of t.rows) {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        total += lo + Math.floor(((state >>> 0) * (hi - lo + 1)) / 4294967296);
      }
      if (total <= t.limit) hits++;
    }
    return [hits];
  }
  const best = new Int32Array(t.limit + 1);
  const take = new Uint8Array((t.limit + 1) * t.rows.length);
  for (const [i, [weight, value]] of t.rows.entries()) {
    if (i % 4 === 0) await yieldTurn(undefined, { signal });
    for (let b = t.limit; b >= weight; b--) {
      const score = best[b - weight]! + value;
      if (score > best[b]!) {
        best[b] = score;
        take[i * (t.limit + 1) + b] = 1;
      }
    }
  }
  let budget = t.limit;
  const selected: number[] = [];
  for (let i = t.rows.length - 1; i >= 0; i--) {
    if (take[i * (t.limit + 1) + budget]) {
      budget -= t.rows[i]![0];
      selected.push(i + 1);
    }
  }
  return [best[t.limit]!, t.limit - budget, ...selected.toReversed()];
}
