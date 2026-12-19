import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SpendGrantStore } from "../../payments/grants/spend-grant-store.js";

const fixture = vi.hoisted(() => ({
  threshold: 0,
  db: null as DatabaseSync | null,
  sign: vi.fn((message: string) => "fake:" + message),
}));
vi.mock("../../config/config.js", () => ({
  loadConfig: () => ({
    a2a: { payment: { escalation: { stepUpThresholdUsd: fixture.threshold } } },
  }),
}));
vi.mock("../../agents/agent-scope.js", () => ({ resolveDefaultAgentId: () => "main" }));
vi.mock("../../memory/index.js", () => ({
  getMemorySearchManager: async () => ({ manager: { getPaymentsDb: () => fixture.db } }),
}));
vi.mock("../../payments/ap2/ed25519.js", () => ({
  shortId: (name: string) => name + ":fixture",
  loadNodeCircleSigner: async () => ({
    pubkey: "ed25519:" + "ab".repeat(32),
    signEd25519: fixture.sign,
  }),
  verifyEd25519: (message: string, signature: string) => signature === "fake:" + message,
}));
const { spendGrantHandlers } = await import("./spend-grants.js");
beforeEach(() => {
  fixture.db = new DatabaseSync(":memory:");
  fixture.threshold = 0;
  fixture.sign.mockClear();
});
afterEach(() => {
  fixture.db?.close();
});
async function call(method: string, params: Record<string, unknown>) {
  const respond = vi.fn();
  await spendGrantHandlers[method]({ params, respond } as never);
  return respond.mock.calls[0];
}
it("never infers wildcard, drops malformed restrictions or signs expired terms", async () => {
  for (const params of [
    {},
    { payees: [] },
    { payees: [""] },
    { payees: ["*", "merchant"] },
    { payees: ["merchant", null] },
    { payees: ["*"], categories: [false] },
    { payees: ["merchant"], ttlMs: 0 },
    { payees: ["merchant"], perTxUsd: 6 },
  ]) {
    expect((await call("spendGrant.set", { allowanceUsd: 5, ...params }))[0]).toBe(false);
  }
  expect(fixture.sign).not.toHaveBeenCalled();
});
it("signs the exact reviewed terms", async () => {
  const [ok, result] = await call("spendGrant.set", {
    payees: ["merchant"],
    allowanceUsd: 5,
    perTxUsd: 2,
    periodSeconds: 43200,
    ttlMs: 86400000,
  });
  expect(ok).toBe(true);
  expect(result.grant.scope.allowed_payees).toEqual(["merchant"]);
  expect(result.grant.allowance.amount).toBe("5");
  expect(result.grant.per_tx_max.amount).toBe("2");
  expect(result.grant.period_seconds).toBe(43200);
  expect(result.grant.exp - result.grant.iat).toBe(86400);
  expect(fixture.sign).toHaveBeenCalledTimes(1);
});
it("checks stale terms, a tightened threshold and a duplicate approval before signing", async () => {
  const store = new SpendGrantStore(fixture.db!);
  const { approvalId } = store.requestApproval({ payee: "merchant", amountUsd: 5 });
  const approve = (extra: Record<string, unknown>) =>
    call("spendGrant.approve", {
      approvalId,
      expectedPayee: "merchant",
      expectedAmountUsd: 5,
      ...extra,
    });
  expect((await approve({ expectedPayee: "someone-else" }))[0]).toBe(false);
  expect((await approve({ expectedAmountUsd: 4 }))[0]).toBe(false);
  fixture.threshold = 5;
  expect((await approve({}))[0]).toBe(false);
  expect(fixture.sign).not.toHaveBeenCalled();
  expect((await approve({ confirmation: "typed" }))[0]).toBe(true);
  expect((await approve({ confirmation: "typed" }))[0]).toBe(false);
  expect(fixture.sign).toHaveBeenCalledTimes(1);
});
