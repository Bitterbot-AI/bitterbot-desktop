import type { GatewayRequestHandlerOptions } from "./types.js";

/** Input disclosure is independent of permission to sign or fund a quote. */
export function reviewedInputs(
  client: GatewayRequestHandlerOptions["client"],
  params: Record<string, unknown>,
) {
  const { inputConsent, ...spec } = params;
  if (
    inputConsent !== true ||
    client?.connect.role !== "operator" ||
    !client.connect.scopes?.includes("operator.admin") ||
    client.connect.client?.mode !== "ui" ||
    params.via !== undefined
  )
    throw Error("Review input sharing in Compute before submitting this work.");
  // This is a gateway control, never part of the coordinator's idempotent spec.
  return spec;
}
