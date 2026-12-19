import { expect, it } from "vitest";
import { clearChecks, observe, checkOutcome, supportSummary, useChecks } from "./operator-checks";
it("tracks fresh evidence without exporting errors, unknown methods, or credentials", () => {
  clearChecks();
  observe("channels.status", "accepted", 1, 14, 10);
  observe("channels.status", "timeout", 3, 2000, 33);
  observe("channels.status", "accepted", 2, 100, 40);
  observe("token-secret", "accepted", 4, 2);
  expect(Object.keys(useChecks.getState().records)).toEqual(["channels.status"]);
  const text = supportSummary("channels", useChecks.getState().records, false, false);
  expect(JSON.parse(text).checks[0]).toEqual({
    method: "channels.status",
    at: 33,
    lastSuccess: 10,
    state: "timeout",
    durationMs: 2000,
  });
  expect(checkOutcome({ valid: false, token: "secret" })).toBe("invalid");
  expect(checkOutcome(null, { kind: "disconnect" })).toBe("disconnected");
  expect(checkOutcome(null, { code: "DENIED" })).toBe("refused");
  expect(text).not.toContain("secret");
  clearChecks();
  expect(useChecks.getState().records).toEqual({});
});
