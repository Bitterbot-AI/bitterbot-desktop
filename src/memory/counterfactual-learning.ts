/**
 * A small declarative boundary for counterfactual rehearsal. Only the
 * supervisor interprets the pinned rule. The learner sees labeled worlds,
 * builds an adaptive observation policy, and must pass every partial view.
 * No user text is executed or sent to a model.
 */
import { createHash } from "node:crypto";

export const DECISION_PREFIX = "preference.decision.";
export type CounterfactualMode = "off" | "shadow" | "active";
export type Observation = Record<string, boolean | number>;
type Literal = { name: string; positive: boolean };
type Rule = { names: string[]; terms: Literal[][] };
export type Lesson = {
  // One character per ternary state (unobserved, false, true for each input).
  // + and - are certain outcomes. Digits index the next discriminating probe.
  policy: string;
  digest: string;
  flips: number;
  stable: number;
  missing: number;
};
type Outcome = "flag" | "clear" | "unknown";
export type Decision = {
  outcome: Outcome;
  next?: string;
  needs?: string[];
  ifFalse?: Outcome;
  ifTrue?: Outcome;
  sufficientSignals?: string[];
  comparison?: { signal: string; previous: number; current: number; atOrBelow: number };
  reason?: "zero-baseline";
  method: "explicit" | "rehearsed";
};

const drop = /^(completed|total)_drop_([1-9][0-9]?|100)pct$/;
const gap = /^gap_below_([1-9][0-9]{0,3})min$/;
const quantities = [
  "previousTotal",
  "currentTotal",
  "previousCancelled",
  "currentCancelled",
  "freeMinutes",
];
export function validDecisionKey(key: string) {
  return /^preference\.decision\.[a-z][a-z0-9_-]{0,43}$/.test(key);
}

/** Disjunction of conjunctions. All remaining ordinary names are independent
 * boolean observations. One derived signal avoids impossible combinations
 * such as a 20% fall without a 10% fall in the same measurement. */
export function parseDecisionRule(text: string): Rule {
  if (!text || text.length > 240) throw new Error("A decision rule needs 1 to 240 characters");
  const names = new Set<string>();
  let derived = 0;
  const terms = text.split("|").map((part) => {
    const seen = new Set<string>();
    return part.split("&").map((raw) => {
      const match = /^(!?)([a-z][a-z0-9_]{0,39})$/.exec(raw.trim());
      if (!match) throw new Error("Use lowercase signal names, !, & and | only");
      const name = match[2];
      if (seen.has(name)) throw new Error("Repeated signal within one conjunction");
      seen.add(name);
      if (!names.has(name)) {
        if (drop.test(name) || gap.test(name)) derived++;
        else if (
          /^(?:(?:completed|total)_drop|gap_below)|^(?:true|false|constructor|prototype)$/.test(
            name,
          )
        )
          throw new Error("Invalid or reserved signal");
        names.add(name);
      }
      return { name, positive: match[1] !== "!" };
    });
  });
  if (names.size > 6 || terms.length > 8 || derived > 1)
    throw new Error("At most six signals, eight alternatives and one numeric comparison");
  const rule = { names: [...names], terms };
  // Each conjunction is satisfiable. Only a tautology can be constant.
  for (let world = 0; world < 1 << names.size; world++) {
    if (labelWorld(rule, world) === "-") return rule;
  }
  throw new Error("A constant rule cannot discriminate between outcomes");
}

export function decisionFields(name: string) {
  if (gap.test(name)) return ["freeMinutes"];
  const falling = drop.exec(name);
  if (!falling) return [name];
  return quantities.slice(0, falling[1] === "completed" ? 4 : 2);
}

function observe(name: string, facts: Observation): boolean | undefined {
  if (decisionFields(name).some((key) => !Object.hasOwn(facts, key))) return undefined;
  const minutes = gap.exec(name);
  if (minutes) return Number(facts.freeMinutes) < Number(minutes[1]);
  const falling = drop.exec(name);
  if (!falling) return facts[name] as boolean;
  const comparison = compareDrop(name, facts, falling);
  return comparison && comparison.current <= comparison.atOrBelow;
}

function compareDrop(signal: string, facts: Observation, falling: RegExpExecArray) {
  const completed = falling[1] === "completed";
  const previous = Number(facts.previousTotal) - (completed ? Number(facts.previousCancelled) : 0);
  const current = Number(facts.currentTotal) - (completed ? Number(facts.currentCancelled) : 0);
  if (!previous) return undefined;
  // The last whole count meeting the inclusive threshold. Widen the product
  // before dividing. The result cannot exceed the input safe integer.
  const atOrBelow = Number((BigInt(previous) * BigInt(100 - Number(falling[2]))) / 100n);
  return { signal, previous, current, atOrBelow };
}

export function readView(rule: Rule, facts: Observation) {
  const allowed = new Set(rule.names.flatMap(decisionFields));
  for (const [key, value] of Object.entries(facts)) {
    if (!allowed.has(key)) throw new Error("Evidence does not belong to this rule");
    if (quantities.includes(key)) {
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
        throw new Error("Counts and minutes must be nonnegative safe integers");
    } else if (typeof value !== "boolean") throw new Error("Signals must be true or false");
  }
  for (const period of ["previous", "current"]) {
    const total = facts[period + "Total"];
    const cancelled = facts[period + "Cancelled"];
    if (typeof total === "number" && typeof cancelled === "number" && cancelled > total)
      throw new Error("Cancelled units exceed total");
  }
  return rule.names.map((name) => observe(name, facts));
}

/** Strong static fallback. Short-circuit clauses in the owner's order. */
function explicit(rule: Rule, values: (boolean | undefined)[]): string {
  let next: number | undefined;
  for (const term of rule.terms) {
    let unknown: number | undefined;
    let failed = false;
    for (const lit of term) {
      const i = rule.names.indexOf(lit.name);
      if (values[i] === undefined) unknown ??= i;
      else if (values[i] !== lit.positive) {
        failed = true;
        break;
      }
    }
    if (failed) continue;
    if (unknown === undefined) return "+";
    next ??= unknown;
  }
  return next === undefined ? "-" : String(next);
}

function stateOf(values: (boolean | undefined)[]) {
  return values.reduce<number>((s, v, i) => s + (v === undefined ? 0 : v ? 2 : 1) * 3 ** i, 0);
}

function labelWorld(rule: Rule, world: number) {
  return explicit(
    rule,
    rule.names.map((_, i) => Boolean(world & (1 << i))),
  );
}

export function observationCost(signal: string) {
  // An explicit preference to consult the owner is expensive. This is a
  // design prior, never a measured value or permission to interrupt.
  return signal.startsWith("ask_") ? 4 : 1;
}

function fingerprint(text: string, policy: string) {
  return createHash("sha256")
    .update(JSON.stringify([1, text, policy]))
    .digest("hex");
}

/** Learn the minimum expected observation cost under uniform synthetic
 * completions. Costs are summed over worlds, avoiding any floating ties.
 * Every subset of known inputs is solved, even off the optimal path. */
function learn(labels: string[], costs: number[]) {
  const size = 3 ** costs.length;
  const policy = Array<string>(size);
  const effort = new Float64Array(size);
  for (let state = size - 1; state >= 0; state--) {
    let world = 0;
    const absent: number[] = [];
    for (let i = 0; i < costs.length; i++) {
      const digit = Math.floor(state / 3 ** i) % 3;
      if (!digit) absent.push(i);
      if (digit === 2) world |= 1 << i;
    }
    if (!absent.length) {
      policy[state] = labels[world];
      continue;
    }
    let best = Infinity;
    for (const i of absent) {
      const left = state + 3 ** i;
      const right = left + 3 ** i;
      if (policy[left] === policy[right] && (policy[left] === "+" || policy[left] === "-")) {
        policy[state] = policy[left];
        best = 0;
        break;
      }
      const cost = costs[i] * 2 ** absent.length + effort[left] + effort[right];
      if (cost < best) {
        best = cost;
        policy[state] = String(i);
      }
    }
    effort[state] = best;
  }
  return policy.join("");
}

export function rehearseDecision(text: string): Lesson {
  const rule = parseDecisionRule(text);
  const n = rule.names.length;
  const labels = Array.from({ length: 1 << n }, (_, world) => labelWorld(rule, world));
  const policy = learn(labels, rule.names.map(observationCost));
  // Independent representation of the supervisor. For each partial view,
  // accumulate both possible outcomes over all consistent complete worlds.
  const possible = new Uint8Array(3 ** n);
  const pivotal = new Uint8Array(3 ** n);
  let flips = 0;
  let stable = 0;
  for (let world = 0; world < 1 << n; world++) {
    const present = new Set(rule.names.filter((_, i) => world & (1 << i)));
    const flag = rule.terms.some((t) => t.every((l) => present.has(l.name) === l.positive));
    let changes = 0;
    for (let i = 0; i < n; i++) {
      if (world & (1 << i)) continue;
      if (labels[world] !== labels[world | (1 << i)]) {
        flips++;
        changes |= 1 << i;
      } else stable++;
    }
    for (let mask = 0; mask < 1 << n; mask++) {
      const view = rule.names.map((name, i) => (mask & (1 << i) ? present.has(name) : undefined));
      const state = stateOf(view);
      possible[state] |= flag ? 2 : 1;
      // An eligible probe needs a pair of compatible worlds where changing
      // this signal alone changes the outcome. A known bit cannot qualify.
      pivotal[state] |= changes & ~mask;
    }
  }
  let missing = 0;
  for (const [state, outcomes] of possible.entries()) {
    const action = policy[state];
    if (outcomes === 3) {
      missing++;
      const index = Number(action);
      if (!Number.isInteger(index) || index >= n || !(pivotal[state] & (1 << index)))
        throw new Error("Rehearsal chose an invalid observation");
    } else if (action !== (outcomes === 2 ? "+" : "-")) {
      throw new Error("Rehearsal contradicted the pinned decision");
    }
  }
  if (!flips) throw new Error("A constant rule cannot discriminate between outcomes");
  return { policy, digest: fingerprint(text, policy), flips, stable, missing };
}

function outcomeOf(action: string): Outcome {
  return action === "+" ? "flag" : action === "-" ? "clear" : "unknown";
}

/** The shortest subset that still forces the answer for every assignment
 * of everything else. The omitted signals can change together. */
function explain(rule: Rule, view: (boolean | undefined)[], policy: string, action: string) {
  const known = rule.names.flatMap((_, i) => (view[i] === undefined ? [] : [i]));
  let proof = known;
  for (let subset = 1; subset < 1 << known.length; subset++) {
    const selected = known.filter((_, i) => subset & (1 << i));
    if (selected.length >= proof.length) continue;
    const state = selected.reduce((s, i) => s + (view[i] ? 2 : 1) * 3 ** i, 0);
    if (policy[state] === action) proof = selected;
  }
  return proof.map((i) => rule.names[i]);
}

export function evaluateDecision(
  text: string,
  facts: Observation,
  lesson?: Pick<Lesson, "policy" | "digest">,
): Decision {
  const rule = parseDecisionRule(text);
  const view = readView(rule, facts);
  const valid =
    lesson &&
    lesson.policy.length === 3 ** rule.names.length &&
    fingerprint(text, lesson.policy) === lesson.digest;
  const state = stateOf(view);
  const action = valid ? lesson.policy[state] : explicit(rule, view);
  const method = valid ? "rehearsed" : "explicit";
  if (action === "+" || action === "-") {
    const result: Decision = { outcome: outcomeOf(action), method };
    if (valid) result.sufficientSignals = explain(rule, view, lesson.policy, action);
    for (const name of result.sufficientSignals ?? rule.names) {
      const falling = drop.exec(name);
      if (falling && view[rule.names.indexOf(name)] !== undefined)
        result.comparison = compareDrop(name, facts, falling);
    }
    return result;
  }
  const next = rule.names[Number(action)];
  const needs = decisionFields(next).filter((key) => !Object.hasOwn(facts, key));
  // A zero denominator cannot be resolved by asking for the same count again.
  const zeroBaseline =
    drop.test(next) &&
    (facts.previousTotal === 0 ||
      (next.startsWith("completed_") &&
        typeof facts.previousTotal === "number" &&
        facts.previousTotal === facts.previousCancelled));
  if (!needs.length || zeroBaseline) return { outcome: "unknown", method, reason: "zero-baseline" };
  const result: Decision = { outcome: "unknown", method, next, needs };
  if (valid) {
    const offset = 3 ** Number(action);
    result.ifFalse = outcomeOf(lesson.policy[state + offset]);
    result.ifTrue = outcomeOf(lesson.policy[state + 2 * offset]);
  }
  return result;
}

/** Contrast two revisions on the SAME observations. A removed signal must
 * never be requested again just to complete this optional explanation. */
export function previousDecision(text: string, facts: Observation) {
  const rule = parseDecisionRule(text);
  const relevant = new Set(rule.names.flatMap(decisionFields));
  const available = Object.fromEntries(Object.entries(facts).filter(([key]) => relevant.has(key)));
  return evaluateDecision(text, available).outcome;
}
