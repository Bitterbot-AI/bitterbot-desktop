/**
 * Spend-grant operator RPCs (PLAN-48 Phase 0/2). The human sets, lists, and
 * revokes the signed spending budget the agent operates within, and resolves
 * escalation approvals for out-of-scope spends. Grants are signed by the node's
 * owner/device Ed25519 key and stored in the marketplace DB (the same DB the A2A
 * client reads when gating consent emission).
 *
 * These are gateway-authed operator methods (like circles.disclosure.set and
 * marketplace.listForSale): they set money-adjacent policy, so they sit behind
 * the operator surface, never on the public A2A endpoint.
 */

import type { DatabaseSync } from "node:sqlite";
import { resolveDefaultAgentId } from "../../agents/agent-scope.js";
import { loadConfig } from "../../config/config.js";
import { getMemorySearchManager } from "../../memory/index.js";
import { loadNodeCircleSigner, verifyEd25519 } from "../../payments/ap2/ed25519.js";
import { SpendGrantStore } from "../../payments/grants/spend-grant-store.js";
import { buildSpendGrant, usdc } from "../../payments/grants/spend-grant.js";
import { ErrorCodes, errorShape } from "../protocol/index.js";
import type { GatewayRequestHandlers } from "./types.js";

interface EconomicsView {
  getDb?(): DatabaseSync | undefined;
}
interface ManagerView {
  getPaymentsDb?(): DatabaseSync | undefined;
  getMarketplaceEconomics?(): EconomicsView | null;
}

/**
 * Spend grants live in the memory DB and gate `a2a.payment`, not the
 * marketplace. Resolving the handle through `getMarketplaceEconomics()` made
 * the whole Spend Grants page fail with "payments not initialized" on every
 * node running the V1 default (`a2a.marketplace.enabled: false`, PLAN-41 D-D)
 * while the agent-side client kept writing grants to the same DB directly.
 */
export function resolveSpendGrantDb(manager: ManagerView): DatabaseSync | undefined {
  return manager.getPaymentsDb?.() ?? manager.getMarketplaceEconomics?.()?.getDb?.();
}

async function getGrantStore(): Promise<{ store: SpendGrantStore } | { error: string }> {
  const cfg = loadConfig();
  const agentId = resolveDefaultAgentId(cfg);
  const { manager, error } = await getMemorySearchManager({ cfg, agentId });
  if (!manager) return { error: error ?? "memory manager unavailable" };
  const db = resolveSpendGrantDb(manager as unknown as ManagerView);
  if (!db) return { error: "payments db unavailable (memory manager has no database handle)" };
  return { store: new SpendGrantStore(db) };
}

function strList(v: unknown): string[] | undefined {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined;
}

export const spendGrantHandlers: GatewayRequestHandlers = {
  "spendGrant.set": async ({ params, respond }) => {
    const r = await getGrantStore();
    if ("error" in r) {
      respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, r.error));
      return;
    }
    try {
      const allowanceUsd = typeof params.allowanceUsd === "number" ? params.allowanceUsd : NaN;
      if (!(allowanceUsd > 0) || !Number.isFinite(allowanceUsd)) {
        respond(
          false,
          undefined,
          errorShape(ErrorCodes.INVALID_REQUEST, "allowanceUsd (> 0) required"),
        );
        return;
      }
      const payees = strList(params.payees);
      if (
        !payees?.length ||
        !Array.isArray(params.payees) ||
        payees.length !== params.payees.length ||
        payees.some(
          (p) => !p || p.trim() !== p || (p.includes("*") && (p !== "*" || payees.length !== 1)),
        )
      ) {
        throw new Error("Specify payees or a single explicit wildcard");
      }
      for (const [key, min] of [
        ["periodSeconds", 1],
        ["ttlMs", 1000],
      ] as const) {
        const value = params[key];
        if (
          value !== undefined &&
          (typeof value !== "number" || !Number.isSafeInteger(value) || value < min)
        ) {
          throw new Error("Invalid " + key);
        }
      }
      if (
        params.perTxUsd !== undefined &&
        (typeof params.perTxUsd !== "number" ||
          !(params.perTxUsd > 0 && params.perTxUsd <= allowanceUsd))
      ) {
        throw new Error("Invalid transaction limit");
      }
      if (
        params.categories !== undefined &&
        (!Array.isArray(params.categories) ||
          !params.categories.length ||
          params.categories.some((c) => typeof c !== "string" || !c.trim()))
      )
        throw new Error("Invalid grant categories");
      const perTxUsd = typeof params.perTxUsd === "number" ? params.perTxUsd : undefined;
      const signer = await loadNodeCircleSigner();
      const grant = buildSpendGrant({
        ownerPubkey: signer.pubkey,
        scope: { allowed_payees: payees, categories: strList(params.categories) },
        allowance: usdc(allowanceUsd),
        periodSeconds: typeof params.periodSeconds === "number" ? params.periodSeconds : 86_400,
        perTxMax: perTxUsd !== undefined ? usdc(perTxUsd) : undefined,
        ttlMs: typeof params.ttlMs === "number" ? params.ttlMs : 30 * 86_400 * 1000,
        signOwner: signer.signEd25519,
      });
      r.store.setGrant(grant, verifyEd25519);
      respond(true, { grantId: grant.claims.grant_id, grant: grant.claims }, undefined);
    } catch (err) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, String(err)));
    }
  },

  "spendGrant.list": async ({ params, respond }) => {
    const r = await getGrantStore();
    if ("error" in r) {
      respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, r.error));
      return;
    }
    const measuredAt = Date.now();
    const grants = r.store
      .listGrants({ includeInactive: params.includeInactive === true })
      .map((s) => ({
        ...s.grant.claims,
        revokedAt: s.revokedAt,
        measuredAt,
        consumedUsd: r.store.consumedInPeriodUsd(s.grant, measuredAt),
      }));
    respond(true, { grants }, undefined);
  },

  "spendGrant.revoke": async ({ params, respond }) => {
    const r = await getGrantStore();
    if ("error" in r) {
      respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, r.error));
      return;
    }
    const grantId = typeof params.grantId === "string" ? params.grantId : "";
    if (!grantId) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "grantId required"));
      return;
    }
    r.store.revokeGrant(grantId);
    respond(true, { grantId, revoked: true }, undefined);
  },

  "spendGrant.approvals": async ({ params, respond }) => {
    const r = await getGrantStore();
    if ("error" in r) {
      respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, r.error));
      return;
    }
    const status =
      params.status === "approved" || params.status === "denied" ? params.status : "pending";
    respond(true, { approvals: r.store.listApprovals(status) }, undefined);
  },

  "spendGrant.approve": async ({ params, respond }) => {
    const r = await getGrantStore();
    if ("error" in r) {
      respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, r.error));
      return;
    }
    const approvalId = typeof params.approvalId === "string" ? params.approvalId : "";
    if (!approvalId) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "approvalId required"));
      return;
    }
    try {
      const signer = await loadNodeCircleSigner();
      // Optional step-up confirmation method recorded for the audit trail
      // (PLAN-48 Phase 2): "passkey" | "typed" from the Control UI, else null.
      const confirmation =
        params.confirmation === "passkey" || params.confirmation === "typed"
          ? params.confirmation
          : undefined;
      const pending = r.store.getApproval(approvalId);
      if (!pending || pending.status !== "pending")
        throw new Error("Spend request is no longer pending");
      const threshold = loadConfig().a2a?.payment?.escalation?.stepUpThresholdUsd;
      if (threshold && threshold > 0 && pending.amountUsd >= threshold && !confirmation) {
        throw new Error("The current policy requires confirmation. Refresh the spend request.");
      }
      if (
        (params.expectedPayee !== undefined && params.expectedPayee !== pending.payee) ||
        (params.expectedAmountUsd !== undefined && params.expectedAmountUsd !== pending.amountUsd)
      ) {
        throw new Error("Spend terms changed. Review the request again.");
      }
      if (
        params.ttlMs !== undefined &&
        (typeof params.ttlMs !== "number" ||
          !Number.isSafeInteger(params.ttlMs) ||
          params.ttlMs < 1000 ||
          params.ttlMs > 600000)
      ) {
        throw new Error("Invalid one-time approval lifetime");
      }
      const grant = r.store.approve(
        approvalId,
        { ownerPubkey: signer.pubkey, signOwner: signer.signEd25519, verifyEd25519 },
        {
          ...(typeof params.ttlMs === "number" ? { ttlMs: params.ttlMs } : {}),
          ...(confirmation ? { confirmation } : {}),
        },
      );
      respond(true, { approvalId, grantId: grant.claims.grant_id }, undefined);
    } catch (err) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, String(err)));
    }
  },

  "spendGrant.deny": async ({ params, respond }) => {
    const r = await getGrantStore();
    if ("error" in r) {
      respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, r.error));
      return;
    }
    const approvalId = typeof params.approvalId === "string" ? params.approvalId : "";
    if (!approvalId) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "approvalId required"));
      return;
    }
    r.store.deny(approvalId);
    respond(true, { approvalId, denied: true }, undefined);
  },
};
