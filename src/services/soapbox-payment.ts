import { createHash } from "node:crypto";
import { createPublicClient, encodeFunctionData, http, parseAbi, type Hex } from "viem";
import { base, baseSepolia } from "viem/chains";
import {
  BASE_LIMITS,
  checkSoapboxFundingChain,
  requireAuditedBase,
} from "../infra/soapbox-base.js";
import type { SoapboxPaymentQuote } from "../infra/soapbox-client.js";
import { SOAPBOX_PAYMENT_POLICY } from "../infra/soapbox-payment-policy.js";
import { contractAddress, contractEscrowJob } from "./contract-read-result.js";
export type { SoapboxPaymentQuote } from "../infra/soapbox-client.js";

export const soapboxEscrowAbi = parseAbi([
  "function coordinator() view returns (address)",
  "function guardian() view returns (address)",
  "function paused() view returns (bool)",
  "function token() view returns (address)",
  "function jobs(bytes32) view returns (address buyer,address operator,uint256 amount,uint256 expires,uint256 state,bytes32 result)",
  "function fund(bytes32,address,uint256,uint256)",
]);
const approveAbi = parseAbi(["function approve(address,uint256) returns (bool)"]);
const usdc = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

export function assertApprovedSoapboxQuote(approved: unknown, quote: SoapboxPaymentQuote): void {
  if (!approved || typeof approved !== "object" || Array.isArray(approved))
    throw new Error("Review and approve this payment quote in Compute");
  for (const field of [
    "chain_id",
    "token",
    "escrow",
    "key",
    "buyer",
    "operator",
    "amount_microusdc",
    "expires",
  ] as const)
    if ((approved as Record<string, unknown>)[field] !== quote[field])
      throw new Error("Payment quote changed; review it again before funding");
}
export function validateSoapboxQuote(quote: SoapboxPaymentQuote, buyer: string, network: string) {
  checkSoapboxFundingChain(quote.chain_id);
  const main = quote.chain_id === BASE_LIMITS.chain_id;
  if (network !== (main ? "base" : "base-sepolia"))
    throw new Error("Soapbox payments currently require Base Sepolia");
  for (const value of [quote.token, quote.escrow, quote.buyer, quote.operator]) {
    if (!/^0x[\da-f]{40}$/i.test(value) || /^0x0{40}$/i.test(value))
      throw new Error("Invalid payment address");
  }
  if (
    quote.token.toLowerCase() !== (main ? BASE_LIMITS.token : usdc.toLowerCase()) ||
    quote.operator.toLowerCase() === quote.buyer.toLowerCase() ||
    quote.buyer.toLowerCase() !== buyer.toLowerCase()
  )
    throw new Error("Quote token or buyer does not match this wallet");
  if (
    !/^0x[\da-f]{64}$/i.test(quote.key) ||
    !Number.isSafeInteger(quote.amount_microusdc) ||
    quote.amount_microusdc <= 0 ||
    quote.amount_microusdc > (main ? BASE_LIMITS.max_job_microusdc : 100_000_000) ||
    !Number.isSafeInteger(quote.expires) ||
    quote.expires < Date.now() / 1000 + 120 ||
    quote.expires > Date.now() / 1000 + (main ? 3600 : 86400)
  )
    throw new Error("Invalid or expired payment quote");
}

/** Exact-amount approval to an operator-pinned escrow. No arbitrary contract calls reach the wallet. */
export async function fundSoapboxEscrow(options: {
  quote: SoapboxPaymentQuote;
  buyer: string;
  network: string;
  reserve: () => Promise<void>;
  send: (transaction: { to: Hex; data: Hex; value: bigint }) => Promise<Hex>;
  env?: NodeJS.ProcessEnv;
}) {
  const { buyer, network, send, reserve, env = process.env } = options;
  const quote = structuredClone(options.quote);
  validateSoapboxQuote(quote, buyer, network);
  const main = network === "base" ? requireAuditedBase() : null;
  const pin = main
    ? { escrow: main.escrow, codeSha256: main.escrow_code_sha256 }
    : SOAPBOX_PAYMENT_POLICY;
  const tokenAddress = main ? BASE_LIMITS.token : usdc;
  const confirmations = main ? BASE_LIMITS.confirmations : 2;
  const checkPause = () => {
    if (env.BITTERBOT_SOAPBOX_PAUSE_FUNDING && env.BITTERBOT_SOAPBOX_PAUSE_FUNDING !== "0")
      throw Error("New Soapbox funding is paused");
  };
  checkPause();
  if (
    quote.escrow.toLowerCase() !== pin.escrow ||
    (env.BITTERBOT_SOAPBOX_ESCROW && env.BITTERBOT_SOAPBOX_ESCROW.toLowerCase() !== pin.escrow) ||
    (env.BITTERBOT_SOAPBOX_ESCROW_CODE_SHA256 &&
      env.BITTERBOT_SOAPBOX_ESCROW_CODE_SHA256 !== pin.codeSha256)
  )
    throw new Error("Payment escrow is not the approved private pilot deployment");
  const rpcUrl = main
    ? env.BITTERBOT_SOAPBOX_BASE_RPC_URL
    : (env.BITTERBOT_SOAPBOX_RPC_URL ?? "https://sepolia.base.org");
  if (!rpcUrl) throw Error("Missing dedicated Compute RPC");
  const rpc = new URL(rpcUrl);
  if (
    rpc.protocol !== "https:" ||
    rpc.username ||
    rpc.password ||
    rpc.hash ||
    (main && (rpc.search || rpc.hostname.endsWith(".base.org")))
  )
    throw new Error("Invalid payment RPC");
  const client = createPublicClient({
    chain: main ? base : baseSepolia,
    transport: http(rpcUrl, { timeout: 8000, retryCount: 1, fetchOptions: { redirect: "error" } }),
  });
  if ((await client.getChainId()) !== quote.chain_id) throw new Error("Wrong payment chain");
  const address = quote.escrow as Hex;
  const code = await client.getCode({ address });
  if (
    !code ||
    createHash("sha256")
      .update(Buffer.from(code.slice(2), "hex"))
      .digest("hex") !== pin.codeSha256
  )
    throw new Error("Escrow bytecode does not match the operator's pin");
  const token = contractAddress(
    await client.readContract({
      address,
      abi: soapboxEscrowAbi,
      functionName: "token",
    }),
  );
  if (token.toLowerCase() !== tokenAddress.toLowerCase()) throw new Error("Escrow token mismatch");
  if (main) {
    for (const functionName of ["coordinator", "guardian"] as const) {
      const role = contractAddress(
        await client.readContract({ address, abi: soapboxEscrowAbi, functionName }),
      );
      if (role.toLowerCase() !== main[functionName]) throw Error("Escrow role mismatch");
    }
  }
  const key = quote.key as Hex;
  const existing = contractEscrowJob(
    await client.readContract({
      address,
      abi: soapboxEscrowAbi,
      functionName: "jobs",
      args: [key],
    }),
  );
  if (existing[4] !== 0n) {
    if (existing[4] !== 1n && existing[4] !== 2n) throw Error("Escrow was refunded or voided");
    if (
      existing[0].toLowerCase() !== buyer.toLowerCase() ||
      existing[1].toLowerCase() !== quote.operator.toLowerCase() ||
      existing[2] !== BigInt(quote.amount_microusdc) ||
      existing[3] !== BigInt(quote.expires)
    )
      throw new Error("Existing escrow does not match quote");
    return { status: "already_funded", txHash: null };
  }
  // Persist a spend reservation before signing. Ambiguous broadcasts keep the reservation.
  const beforeSend = async () => {
    checkPause();
    if (quote.expires < Date.now() / 1000 + 120) throw Error("Funding window expired");
    if (
      main &&
      ((await client.getChainId()) !== quote.chain_id ||
        !Object.is(
          await client.readContract({ address, abi: soapboxEscrowAbi, functionName: "paused" }),
          false,
        ))
    )
      throw Error("Base funding unavailable");
  };
  await beforeSend();
  await reserve();
  checkPause();
  const approval = await send({
    to: tokenAddress,
    value: 0n,
    data: encodeFunctionData({
      abi: approveAbi,
      functionName: "approve",
      args: [address, BigInt(quote.amount_microusdc)],
    }),
  });
  const approved = await client.waitForTransactionReceipt({
    hash: approval,
    confirmations,
    timeout: 45000,
  });
  if (approved.status !== "success") throw new Error("USDC approval reverted");
  await beforeSend();
  const txHash = await send({
    to: address,
    value: 0n,
    data: encodeFunctionData({
      abi: soapboxEscrowAbi,
      functionName: "fund",
      args: [key, quote.operator as Hex, BigInt(quote.amount_microusdc), BigInt(quote.expires)],
    }),
  });
  const funded = await client.waitForTransactionReceipt({
    hash: txHash,
    confirmations,
    timeout: 45000,
  });
  if (funded.status !== "success") throw new Error("Escrow funding reverted");
  return { status: "funded", txHash };
}
