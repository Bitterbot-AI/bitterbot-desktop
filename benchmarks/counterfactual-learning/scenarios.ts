import type { Observation } from "../../src/memory/counterfactual-learning.js";

export type Scenario = {
  scope: string;
  before: string;
  rule: string;
  expected: (f: Record<string, boolean>) => boolean;
};
export const cases: Scenario[] = [
  {
    scope: "weekly",
    before: "total_drop_10pct",
    rule: "completed_drop_10pct & !paused",
    expected: (f) => !f.paused && f.completed_drop_10pct,
  },
  {
    scope: "agenda",
    before: "gap_below_30min",
    rule: "gap_below_45min & !cancelled & !ask_flexible",
    expected: (f) => !(f.cancelled || f.ask_flexible || !f.gap_below_45min),
  },
  {
    scope: "release",
    before: "incompatible",
    rule: "incompatible & pinned | critical & exposed",
    expected: (f) => (f.exposed && f.critical) || (f.pinned && f.incompatible),
  },
  {
    scope: "delivery",
    before: "late",
    rule: "ask_expedite & late & !resolved | lost & !resolved",
    expected: (f) => !f.resolved && (f.lost || (f.late && f.ask_expedite)),
  },
  {
    scope: "routing",
    before: "urgent",
    rule: "regional & local & ask_priority | !regional & upstream & urgent",
    expected: (f) => (f.regional ? f.local && f.ask_priority : f.upstream && f.urgent),
  },
  {
    scope: "travel",
    before: "abroad & offline",
    rule: "abroad & offline & !device | abroad & offline & !account | abroad & offline & exhausted",
    expected: (f) => f.abroad && f.offline && !(f.device && f.account && !f.exhausted),
  },
  {
    scope: "readiness",
    before: "!ready",
    rule: "!ready & deployed | !ready & planned | blocked & planned",
    expected: (f) => ((f.deployed || f.planned) && !f.ready) || (f.planned && f.blocked),
  },
  {
    scope: "triage",
    before: "urgent",
    rule: "ask_priority & assigned & !closed | urgent & !closed | blocked & assigned & !snoozed",
    expected: (f) =>
      (!f.closed && (f.urgent || (f.assigned && f.ask_priority))) ||
      (f.assigned && f.blocked && !f.snoozed),
  },
];

export function* orders(list: string[]): Generator<string[]> {
  if (!list.length) yield [];
  for (const k of list) {
    for (const rest of orders(list.filter((x) => x !== k))) yield [k, ...rest];
  }
}

export function bundle(name: string, value: boolean): Observation {
  if (name === "completed_drop_10pct")
    return {
      previousTotal: 140,
      previousCancelled: 20,
      currentTotal: 140,
      currentCancelled: value ? 32 : 31,
    };
  if (name === "gap_below_45min") return { freeMinutes: value ? 44 : 45 };
  return { [name]: value };
}

export function generatedCases() {
  let seed = 271828;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const names = ["ask_priority", "b", "c", "d", "e"];
  const signatures = new Set<string>();
  const generated: Scenario[] = [];
  while (generated.length < 128) {
    const terms = Array.from({ length: 3 + Number(random() < 0.5) }, () => {
      const pool = [...names];
      return Array.from({ length: 2 + Number(random() < 0.5) }, () => ({
        name: pool.splice(Math.floor(random() * pool.length), 1)[0],
        positive: random() < 0.5,
      }));
    });
    if (new Set(terms.flat().map((x) => x.name)).size !== 5) continue;
    const expected = (f: Record<string, boolean>) =>
      terms.some((term) => term.every((t) => f[t.name] === t.positive));
    const signature = Array.from({ length: 32 }, (_, w) =>
      Number(expected(Object.fromEntries(names.map((k, i) => [k, Boolean(w & (1 << i))])))),
    ).join("");
    if (!signature.includes("0") || !signature.includes("1") || signatures.has(signature)) continue;
    signatures.add(signature);
    generated.push({
      scope: "generated" + (generated.length % 4),
      before: "urgent",
      expected,
      rule: terms
        .map((t) => t.map((x) => (x.positive ? "" : "!") + x.name).join(" & "))
        .join(" | "),
    });
  }
  return generated;
}
