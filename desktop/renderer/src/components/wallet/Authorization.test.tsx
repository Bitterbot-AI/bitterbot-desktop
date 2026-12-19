import { expect, it } from "vitest";
import { matchCharge } from "./Authorization";
it("matches a unique allowed payment and refuses failed, ambiguous, changed or absent evidence", () => {
  const row = {
    id: "d",
    ts: 3,
    origin: "payout",
    amountUsd: 5,
    verdict: "allow",
    rail: "usdc",
    reason: "standing grant g",
    txHash: "t",
    outcome: "sent",
  };
  expect(matchCharge("t", 5, [row])).toEqual(row);
  for (const rows of [
    [],
    [row, row],
    [{ ...row, amountUsd: 4 }],
    [{ ...row, outcome: "failed" }],
    [{ ...row, txHash: "other" }],
    [{ ...row, verdict: "deny" }],
  ])
    expect(matchCharge("t", 5, rows)).toBeNull();
});
