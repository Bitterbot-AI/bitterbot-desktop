import { describe, expect, it } from "vitest";
import {
  evaluateDecision,
  parseDecisionRule,
  rehearseDecision,
  type Observation,
} from "./counterfactual-learning.js";

describe("counterfactual decision boundaries", () => {
  it("asks for the cheap discriminating observation, not the first literal", () => {
    const rule = "ask_priority & available | cancelled";
    const lesson = rehearseDecision(rule);
    expect(lesson.flips + lesson.stable).toBe(12);
    expect(lesson.missing).toBeGreaterThan(0);
    expect(evaluateDecision(rule, {})).toMatchObject({ next: "ask_priority" });
    expect(evaluateDecision(rule, {}, lesson)).toMatchObject({ next: "cancelled" });
    expect(evaluateDecision(rule, { cancelled: true }, lesson)).toEqual({
      method: "rehearsed",
      outcome: "flag",
      sufficientSignals: ["cancelled"],
    });
    expect(evaluateDecision(rule, { cancelled: false, available: false }, lesson).outcome).toBe(
      "clear",
    );
    expect(evaluateDecision(rule, { cancelled: false, available: true }, lesson)).toMatchObject({
      needs: ["ask_priority"],
      ifFalse: "clear",
      ifTrue: "flag",
    });
  });

  it("proves an apparently missing signal cannot matter", () => {
    const text = "ask_owner & ready | !ask_owner & ready";
    const learned = rehearseDecision(text);
    expect(evaluateDecision(text, { ready: true }).outcome).toBe("unknown");
    expect(evaluateDecision(text, { ready: true }, learned).outcome).toBe("flag");
    expect(evaluateDecision(text, {}, learned).next).toBe("ready");
  });

  it("matches a separate six-input oracle over all 729 partial views", () => {
    const names = ["a", "b", "c", "d", "e", "f"];
    const text = "a & !b | c & d & !e | !a & f";
    const learned = rehearseDecision(text);
    const worlds = Array.from({ length: 64 }, (_, w) => ({
      bits: names.map((_, i) => Boolean(w & (1 << i))),
      flag: (w & 3) === 1 || (w & 28) === 12 || (w & 33) === 32,
    }));
    for (let n = 0; n < 729; n++) {
      const facts: Observation = {};
      for (const [i, key] of names.entries()) {
        const digit = Math.floor(n / 3 ** i) % 3;
        if (digit) facts[key] = digit === 2;
      }
      const compatible = worlds.filter(({ bits }) =>
        names.every((k, i) => !(k in facts) || facts[k] === bits[i]),
      );
      const expected = compatible.every((w) => w.flag)
        ? "flag"
        : compatible.every((w) => !w.flag)
          ? "clear"
          : "unknown";
      const result = evaluateDecision(text, facts, learned);
      expect(result.outcome).toBe(expected);
      if (expected === "unknown") {
        expect(names).toContain(result.next);
        expect(facts).not.toHaveProperty(result.next!);
        const bit = names.indexOf(result.next!);
        expect(
          compatible.some((w) =>
            compatible.some(
              (v) =>
                w.flag !== v.flag && names.every((_, i) => i === bit || w.bits[i] === v.bits[i]),
            ),
          ),
        ).toBe(true);
      } else {
        expect(result.next).toBeUndefined();
        const proof = result.sufficientSignals!;
        const sufficient = (keys: string[]) =>
          worlds.every(
            (w) =>
              keys.some((k) => facts[k] !== w.bits[names.indexOf(k)]) ||
              w.flag === (expected === "flag"),
          );
        expect(proof.every((k) => Object.hasOwn(facts, k))).toBe(true);
        expect(sufficient(proof)).toBe(true);
        for (let mask = 0; mask < 64; mask++) {
          const subset = names.filter((k, i) => Object.hasOwn(facts, k) && mask & (1 << i));
          if (subset.length < proof.length && sufficient(subset))
            throw new Error("Non-minimal proof");
        }
      }
    }
  });

  it("checks integer boundaries exactly and distinguishes missing evidence and zero baselines", () => {
    const rule = "completed_drop_10pct";
    const learned = rehearseDecision(rule);
    const counts = { previousTotal: 140, previousCancelled: 20, currentTotal: 140 };
    expect(evaluateDecision(rule, { ...counts, currentCancelled: 33 }, learned)).toMatchObject({
      comparison: { signal: rule, previous: 120, current: 107, atOrBelow: 108 },
    });
    expect(evaluateDecision(rule, counts, learned).needs).toEqual(["currentCancelled"]);
    expect(evaluateDecision(rule, { previousTotal: 3, previousCancelled: 3 }, learned)).toEqual({
      outcome: "unknown",
      method: "rehearsed",
      reason: "zero-baseline",
    });
    for (const [cancelled, expected] of [
      [31, "clear"],
      [32, "flag"],
      [33, "flag"],
    ] as const)
      expect(
        evaluateDecision(rule, { ...counts, currentCancelled: cancelled }, learned).outcome,
      ).toBe(expected);
    expect(
      evaluateDecision(rule, { ...counts, previousCancelled: 140, currentCancelled: 0 }, learned),
    ).toMatchObject({
      outcome: "unknown",
      reason: "zero-baseline",
    });
    expect(
      evaluateDecision("total_drop_10pct", {
        previousTotal: 9_000_000_000_000_000,
        currentTotal: 8_100_000_000_000_001,
      }).outcome,
    ).toBe("clear");
    expect(evaluateDecision("gap_below_45min", { freeMinutes: 45 }).outcome).toBe("clear");
    expect(evaluateDecision("gap_below_45min", { freeMinutes: 44 }).outcome).toBe("flag");
    expect(() => evaluateDecision(rule, { ...counts, currentCancelled: 141 }, learned)).toThrow();
    expect(() => evaluateDecision(rule, { completed_drop_10pct: true }, learned)).toThrow();
    expect(() => evaluateDecision(rule, { currentTotal: 0.1 }, learned)).toThrow();
    expect(() =>
      evaluateDecision(rule, { previousTotal: Number.MAX_SAFE_INTEGER + 1 }, learned),
    ).toThrow();
  });

  it("transfers to new counts around every integer percentage boundary", () => {
    for (let pct = 1; pct <= 100; pct++) {
      const rule = "completed_drop_" + pct + "pct";
      const lesson = rehearseDecision(rule);
      for (const previous of [1, 7, 89, 109, 1001]) {
        const threshold = Math.floor((previous * (100 - pct)) / 100);
        for (const current of [threshold, threshold + 1]) {
          const counts = {
            previousTotal: previous + 12,
            previousCancelled: 12,
            currentTotal: current + 9,
            currentCancelled: 9,
          };
          const expected = 100 * (previous - current) >= pct * previous ? "flag" : "clear";
          expect(evaluateDecision(rule, counts, lesson).outcome).toBe(expected);
          expect(evaluateDecision(rule, counts).outcome).toBe(expected);
        }
      }
    }
  });

  it("ignores altered policies and policies for another rule", () => {
    const lesson = rehearseDecision("ready");
    expect(evaluateDecision("!ready", { ready: true }, lesson)).toMatchObject({
      outcome: "clear",
      method: "explicit",
    });
    expect(evaluateDecision("ready", {}, { ...lesson, policy: "+++" })).toMatchObject({
      outcome: "unknown",
      method: "explicit",
    });
    expect(() => evaluateDecision("ready", { ready: 1 })).toThrow();
    expect(() => evaluateDecision("ready", { irrelevant: false })).toThrow();
  });

  it.each([
    "",
    "a && b",
    "x()",
    "constructor",
    "abc; run()",
    "A",
    "a | !a",
    "a & !a",
    "a & b & c & d & e & f & g",
    "completed_drop_101pct",
    "gap_below_0min",
    "completed_drop_10pct | total_drop_10pct",
    "a|a|a|a|a|a|a|a|a",
    "a".repeat(241),
  ])("rejects unsupported input %s", (input) => {
    expect(() => parseDecisionRule(input)).toThrow();
  });
});
