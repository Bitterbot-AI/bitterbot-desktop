import { describe, expect, it } from "vitest";
import { BASE_LIMITS, checkBasePlan, checkSoapboxFundingChain } from "./soapbox-base.js";

const plan = {
  ...BASE_LIMITS,
  deployer: "0x" + "1".repeat(40),
  nonce: 0,
  escrow: "0x8f7a45ebde059392e46a46dcc14ab24681a961ea",
  coordinator: "0x" + "2".repeat(40),
  guardian: "0x" + "3".repeat(40),
  compiler: "0.8.30+commit.73712a01.Emscripten.clang",
  init_code_sha256: "a".repeat(64),
  escrow_code_sha256: "b".repeat(64),
};

describe("Base release boundary", () => {
  it("inspects an unsigned deployment plan without granting signing permission", () => {
    expect(checkBasePlan(plan)).toEqual(plan);
    expect(() => checkSoapboxFundingChain(plan.chain_id)).toThrow(/audit/);
    expect(() => checkSoapboxFundingChain(31337)).toThrow();
    expect(() => checkSoapboxFundingChain(84532)).not.toThrow();
  });
  it.each([
    { status: "approved" },
    { mainnet_enabled: true },
    { chain_id: 84532 },
    { token: plan.escrow },
    { coordinator: plan.guardian },
    { nonce: 1 },
    { escrow: plan.deployer },
    { escrow_code_sha256: "0".repeat(64) },
    { confirmations: 1 },
    { finality: "latest" },
    { max_job_microusdc: 1_000_001 },
    { max_buyer_day_microusdc: 0 },
    { max_outstanding_microusdc: 0 },
  ])("rejects a changed plan %j", (change) => {
    expect(() => checkBasePlan({ ...plan, ...change })).toThrow(/policy/);
  });
});
