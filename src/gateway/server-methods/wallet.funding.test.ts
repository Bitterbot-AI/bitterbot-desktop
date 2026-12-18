import { beforeEach, expect, it, vi } from "vitest";
const wallet = vi.hoisted(() => ({
  enabled: true,
  network: "base",
  stripe: { secretKey: "fake", publishableKey: "fake" },
}));
const service = vi.hoisted(() => ({
  getAddress: vi.fn(async () => "example"),
  getNetwork: vi.fn(() => "base"),
}));
const start = vi.hoisted(() => vi.fn(async () => ({ clientSecret: "fake", sessionId: "fake" })));
vi.mock("../../config/config.js", () => ({ loadConfig: () => ({ tools: { wallet } }) }));
vi.mock("../../services/wallet-service.js", () => ({ createWalletService: () => service }));
vi.mock("../../services/stripe-onramp.js", () => ({ createOnrampSession: start }));
vi.mock("../../review/spend.js", () => ({ gatedWallet: vi.fn() }));
const { walletHandlers } = await import("./wallet.js");
beforeEach(() => {
  wallet.enabled = true;
  wallet.network = "base";
  service.getNetwork.mockReturnValue("base");
  start.mockClear();
});
async function fund(params: Record<string, unknown>) {
  const respond = vi.fn();
  await walletHandlers["wallet.stripeOnramp"]({ params, respond } as never);
  return respond.mock.calls[0][0];
}
it("blocks test funds, disabled wallets and changed network or address before creating a card session", async () => {
  expect(await fund({ expectedAddress: "old" })).toBe(false);
  expect(await fund({ expectedNetwork: "base-sepolia" })).toBe(false);
  service.getNetwork.mockReturnValue("base-sepolia");
  expect(await fund({})).toBe(false);
  wallet.network = "base-sepolia";
  expect(await fund({})).toBe(false);
  wallet.enabled = false;
  wallet.network = "base";
  service.getNetwork.mockReturnValue("base");
  expect(await fund({})).toBe(false);
  expect(start).not.toHaveBeenCalled();
});
it("accepts a matching live wallet through a stubbed payment provider", async () => {
  expect(await fund({ expectedAddress: "example", expectedNetwork: "base" })).toBe(true);
  expect(start).toHaveBeenCalledTimes(1);
});
