import {
  observationCost,
  parseDecisionRule,
  readView,
  type Observation,
} from "./counterfactual-learning.js";
import {
  isServiceSource,
  sourceSignals,
  type EvidenceSource,
} from "./decision-evidence-contract.js";

type Outcome = "flag" | "clear" | "unknown";
type Score = {
  resolved: number;
  remaining: number;
  network: number;
  reads: number;
  source?: EvidenceSource;
};
export type Routing = {
  previewed: Set<string>;
  hints: Map<string, boolean>;
};
type State = { worlds: number[]; pivotal: number; outcome: Outcome };

/** Plan over possible evidence, never over hidden source contents. A report
 * can answer multiple questions at once. Replan after every actual response,
 * including partial reports and failed sources. Six bits cap the state space. */
export function evidencePlanner(text: string) {
  const rule = parseDecisionRule(text);
  const { names } = rule;
  const bit = (name: string) => 1 << names.indexOf(name);
  const worlds = Array.from({ length: 1 << names.length }, (_, i) => i);
  const flags = worlds.map((w) =>
    rule.terms.some((term) => term.every((l) => Boolean(w & bit(l.name)) === l.positive)),
  );
  const states = new Map<number, State>();
  function inspect(mask: number, value: number): State {
    const key = mask * 64 + value;
    const cached = states.get(key);
    if (cached) return cached;
    const matching = worlds.filter((w) => (w & mask) === value);
    let pivotal = 0;
    for (let i = 0; i < names.length; i++) {
      const b = 1 << i;
      if (!(b & mask) && matching.some((w) => flags[w] !== flags[w ^ b])) pivotal |= b;
    }
    const state: State = {
      worlds: matching,
      pivotal,
      outcome: pivotal ? "unknown" : flags[matching[0]] ? "flag" : "clear",
    };
    states.set(key, state);
    return state;
  }
  const signals = (mask: number) => names.filter((_, i) => mask & (1 << i));
  function plan(facts: Observation, sources: EvidenceSource[], budget: number, routing?: Routing) {
    const view = readView(rule, facts);
    const known = view.reduce<number>((a, v, i) => (v === undefined ? a : a | (1 << i)), 0);
    const truth = view.reduce<number>((a, v, i) => (v ? a | (1 << i) : a), 0);
    const options = sources.map((source) => ({
      source,
      network:
        routing && isServiceSource(source) && (!source.mirror || routing.previewed.has(source.id))
          ? 1
          : 0,
      mask: sourceSignals(source).reduce((m, s) => (names.includes(s) ? m | bit(s) : m), 0),
    }));
    // A hint gives matching worlds three votes to one for ordering only.
    // All worlds remain possible. With a tight budget keep the original
    // uniform coverage objective so a poor hint cannot crowd out a source.
    const weights =
      routing?.hints.size && budget >= sources.length
        ? worlds.map((w) => {
            let weight = 1;
            for (const [name, guess] of routing.hints)
              if (!(known & bit(name)) && Boolean(w & bit(name)) === guess) weight *= 3;
            return weight;
          })
        : undefined;
    const scores = new Map<number, Score>();
    // Sum over compatible complete assignments. Prefer a proven answer by
    // the read limit, then less outstanding evidence, then fewer probes.
    function solve(mask: number, value: number, left: number): Score {
      const key = (mask * 64 + value) * 8 + left;
      const cached = scores.get(key);
      if (cached) return cached;
      const current = inspect(mask, value);
      const size = weights
        ? current.worlds.reduce((n, w) => n + weights[w], 0)
        : current.worlds.length;
      if (!current.pivotal) return { resolved: size, remaining: 0, network: 0, reads: 0 };
      let best: Score = {
        resolved: 0,
        remaining: size * signals(current.pivotal).reduce((s, n) => s + observationCost(n), 0),
        network: 0,
        reads: 0,
      };
      if (left > 0)
        for (const entry of options) {
          if (!(entry.mask & current.pivotal)) continue;
          const candidate: Score = {
            resolved: 0,
            remaining: 0,
            network: size * entry.network,
            reads: size,
            source: entry.source,
          };
          for (const reply of new Set(current.worlds.map((w) => w & entry.mask))) {
            const branch = solve(mask | entry.mask, value | reply, left - 1);
            candidate.resolved += branch.resolved;
            candidate.remaining += branch.remaining;
            candidate.network += branch.network;
            candidate.reads += branch.reads;
          }
          if (
            candidate.resolved > best.resolved ||
            (candidate.resolved === best.resolved &&
              (candidate.remaining < best.remaining ||
                (candidate.remaining === best.remaining &&
                  (candidate.network < best.network ||
                    (candidate.network === best.network && candidate.reads < best.reads)))))
          )
            best = candidate;
        }
      scores.set(key, best);
      return best;
    }
    const current = inspect(known, truth);
    const missing = signals(current.pivotal);
    const source = solve(known, truth, budget).source;
    // No speculative owner request when neither answer can settle it.
    const question = source
      ? undefined
      : missing
          .filter((n) => n.startsWith("ask_"))
          .map((signal) => ({
            signal,
            ifFalse: inspect(known | bit(signal), truth).outcome,
            ifTrue: inspect(known | bit(signal), truth | bit(signal)).outcome,
          }))
          .find((q) => q.ifTrue !== "unknown" || q.ifFalse !== "unknown");
    // A minimal certificate also exists before the first dream. Use it to
    // avoid echoing unrelated values from multi-field reports.
    let proof = signals(known);
    if (!current.pivotal) {
      for (let subset = known; subset; subset = (subset - 1) & known) {
        const keys = signals(subset);
        if (
          keys.length < proof.length &&
          inspect(subset, truth & subset).outcome === current.outcome
        )
          proof = keys;
      }
    }
    return { outcome: current.outcome, missing, source, question, proof };
  }
  return { rule, plan };
}
