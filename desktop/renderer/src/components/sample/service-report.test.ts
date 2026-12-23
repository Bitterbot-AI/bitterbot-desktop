import { expect, it } from "vitest";
import { compareWeeks, weeks } from "./service-report";

it("compares the same rows before and after excluding cancelled units", () => {
  const result = compareWeeks();
  if (!result.valid) throw Error("Bad fixture");
  expect(result.original).toMatchObject({ previous: 140, current: 140, delta: 0, percent: 0 });
  expect(result.corrected).toMatchObject({ previous: 120, current: 132, delta: 12, percent: 10 });
  expect(result.pair.map((w) => w.cancelled)).toEqual([20, 8]);
  expect(result.pair[1].rows[1]).toEqual({ line: 3, id: "B2", status: "cancelled", units: 8 });
});
it.each([
  ["B1,completed,80", "B3,completed,10", "repeats B3"],
  ["id,status,units", "id,status,total", "needs columns"],
  ["B3,completed,52", "", "missing B3"],
  ["B3,completed,52", "B3,completed,-1", "invalid"],
  ["B3,completed,52", "B3,completed,9007199254740991", "safe total"],
  ["cancelled", "unknown", "invalid"],
])("withholds totals when %s changes to %s", (from, to, why) => {
  const result = compareWeeks([weeks[0], { ...weeks[1], csv: weeks[1].csv.replace(from, to) }]);
  expect(result.valid).toBe(false);
  expect(result).not.toHaveProperty("corrected");
  if (!result.valid) expect(result.issues.join(" ")).toContain(why);
});
it("calculates unseen reordered rows and does not divide by zero", () => {
  const first = { ...weeks[0], csv: weeks[0].csv.replaceAll(/completed,\d+/g, "completed,0") };
  const second = {
    ...weeks[1],
    csv: "id,status,units\r\nB3,completed,7\r\nB2,cancelled,92\r\nB1,completed,10\r\n",
  };
  const result = compareWeeks([first, second]);
  expect(result).toMatchObject({
    valid: true,
    corrected: { current: 17, delta: 17, percent: null },
    original: { current: 109 },
  });
  if (result.valid) expect(result.pair[1].rows[0]).toMatchObject({ line: 2, id: "B3" });
});
