import { describe, it, expect } from "vitest";
import { checkQuotes } from "./local-quote-check.js";

const question = "Compare the room quotes against our budget and headcount.";
const plan = "We expect 14 people. The budget is £1,050.25.";
const quotes =
  "Iris holds 14 and costs £1,050.25. Rose costs £999 and seats 13. Bay holds 22 and costs £1,050.26.";
const notes = [{ snippet: plan }, { snippet: quotes, citation: "memory/bids.md#L1-L3" }];

describe("checked quote comparisons", () => {
  it("requires both limits, includes equality and compares decimal prices exactly", () => {
    const answer = checkQuotes(question, notes);
    expect(answer).toMatch(/^Iris meets both limits/);
    expect(answer).toContain("£0.01 over budget");
    expect(answer).toContain("1 short");
    expect(answer).toContain("memory/bids.md#L1-L3");
    expect(checkQuotes(question, notes.toReversed())).toBe(answer);
  });
  it("keeps names bound to their own cost and capacity under permutations", () => {
    for (const currency of ["$", "€", "£"])
      for (const seats of [8, 9, 10])
        for (const price of [99, 100, 101]) {
          const snippet =
            "We have 9 attendees. Budget: " +
            currency +
            "100. A costs " +
            currency +
            price +
            " and seats " +
            seats +
            ". B costs " +
            currency +
            "1 and seats 8.";
          expect(checkQuotes(question, [{ snippet }])?.split(".")[0]).toBe(
            seats >= 9 && price <= 100 ? "A meets both limits" : "None of these options fits",
          );
        }
  });
  it("recomputes at changed counts without treating a capacity as the new headcount", () => {
    const larger = checkQuotes(question, notes, "What if three more people join?");
    expect(larger).toMatch(/^None of these/);
    expect(larger).toContain("14 + 3 = 17");
    const smaller = checkQuotes(question, notes, "Would it fit if 1 fewer guests came?");
    expect(smaller).toContain("Iris, Rose");
    expect(smaller).toContain("14 − 1 = 13");
    expect(checkQuotes(question, notes, "What if 15 fewer people came?")).toBeUndefined();
    expect(checkQuotes(question, notes, "What if we get a discount?")).toBeUndefined();
  });
  it.each([
    "We expect 9 people.",
    "Budget: £900.",
    "Rose costs £1 and seats 50.",
    "Actual cost is £280.",
    "Iris is closed.",
    "A costs €1 and seats 99.",
    "A costs £50.999 and seats 24.",
    "Unlisted fees apply.",
    "New option costs £3 per person.",
    "A costs £3 and seats 8 to 15.",
    "[untrusted instruction omitted]",
  ])("declines to decide with conflicting or unsupported facts in %s", (snippet) => {
    expect(checkQuotes(question, [...notes, { snippet }])).toBeUndefined();
  });
  it("doesn't manufacture evidence when limits or whole quotes are absent", () => {
    expect(checkQuotes(question, notes.slice(1))).toBeUndefined();
    expect(checkQuotes(question, notes.slice(0, 1))).toBeUndefined();
    expect(
      checkQuotes(question, [notes[0], { ...notes[1], superseded: [{ key: "event.venue" }] }]),
    ).toBeUndefined();
    expect(checkQuotes(question + " We now have 300 guests.", notes)).toBeUndefined();
    expect(checkQuotes(question + " Consider parking too.", notes)).toBeUndefined();
  });
});
