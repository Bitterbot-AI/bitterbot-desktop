import { getContractAddress, type Address } from "viem";

// This describes an unsigned rehearsal. It never grants authority to sign.
export const BASE_LIMITS = Object.freeze({
  schema: "soapbox-base-plan-v1",
  status: "audit_pending",
  chain_id: 8453,
  token: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  max_job_microusdc: 1_000_000,
  max_buyer_day_microusdc: 10_000_000,
  max_outstanding_microusdc: 25_000_000,
  confirmations: 12,
  finality: "safe",
} as const);

type BasePlan = typeof BASE_LIMITS & {
  escrow: Address;
  deployer: Address;
  nonce: number;
  coordinator: Address;
  guardian: Address;
  escrow_code_sha256: string;
  init_code_sha256: string;
  compiler: string;
};

export function checkBasePlan(input: unknown): BasePlan {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw Error("Expected an offline Base plan");
  const p = input as BasePlan;
  const roles = [p.deployer, p.coordinator, p.guardian, p.escrow, p.token];
  if (
    Object.keys(p).length !== Object.keys(BASE_LIMITS).length + 8 ||
    Object.entries(BASE_LIMITS).some(
      ([field, value]) => (input as Record<string, unknown>)[field] !== value,
    ) ||
    !roles.every((a) => typeof a === "string" && /^0x[a-f0-9]{40}$/.test(a) && !/^0x0+$/.test(a)) ||
    new Set(roles).size !== roles.length ||
    !Number.isSafeInteger(p.nonce) ||
    p.nonce < 0 ||
    p.escrow !== getContractAddress({ from: p.deployer, nonce: BigInt(p.nonce) }).toLowerCase() ||
    typeof p.compiler !== "string" ||
    !p.compiler.startsWith("0.8.30+commit.73712a01.") ||
    ![p.init_code_sha256, p.escrow_code_sha256].every(
      (v) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v) && !/^0+$/.test(v),
    )
  ) {
    throw Error("Base plan does not match the Phase 5B deployment policy");
  }
  return Object.freeze({ ...p });
}

// Only a reviewed release may supply these pins. A plan, settings or an
// environment variable must never substitute for the independent review.
type BaseRelease = Pick<BasePlan, "escrow" | "coordinator" | "guardian" | "escrow_code_sha256"> & {
  auditReportSha256: string;
};
const auditedRelease: BaseRelease | null = null;
export function requireAuditedBase(): BaseRelease {
  if (!auditedRelease)
    throw Error("Soapbox Base mainnet disabled pending independent audit. Use Base Sepolia.");
  return auditedRelease;
}

export function checkSoapboxFundingChain(chainId: number) {
  if (chainId === BASE_LIMITS.chain_id) requireAuditedBase();
  else if (chainId !== 84532) throw Error("Soapbox funding requires Base Sepolia");
}
