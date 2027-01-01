import { computeReadiness, openComputeInstaller } from "../../services/soapbox-readiness.js";
import type { SoapboxSetup } from "../../services/soapbox-setup.js";
import { ErrorCodes, errorShape } from "../protocol/index.js";
import type { GatewayRequestHandlers } from "./types.js";

/** Setup changes local configuration and provisions credentials: all endpoints require admin. */
export function createSoapboxSetupHandlers(
  setup: SoapboxSetup,
  computeEnabled = true,
): GatewayRequestHandlers {
  const actions: Record<string, (params: Record<string, unknown>) => Promise<unknown>> = {
    status: () => setup.status(),
    readiness: computeReadiness,
    prerequisites: openComputeInstaller,
    "profile.new": async () => {
      await setup.newProfile();
      return setup.status();
    },
    "profile.cancel": async () => {
      await setup.cancelProfile();
      return setup.status();
    },
    "profile.switch": (p) => setup.switchProfile(p.id),
    "operator.enable": async (p) => {
      if (p.donate === true) await setup.enableLocalOperator(true);
      else await setup.enableLocalOperator();
      return setup.status();
    },
    wallet: (p) => setup.wallet(p.credentials),
    import: async (p) => {
      await setup.import(p.enrollment, p.role);
      return setup.status();
    },
    "runtime.begin": async () => {
      setup.requireOperator();
      return setup.runtime.begin();
    },
    "runtime.chunk": async (p) => {
      setup.requireOperator();
      return setup.runtime.chunk(p.id, p.offset, p.data);
    },
    "runtime.prepare": async (p) => {
      setup.requireOperator();
      await setup.runtime.prepare(p.id);
      return setup.status();
    },
    "runtime.bundled": async () => {
      await setup.prepareBundledRuntime();
      return setup.status();
    },
    activate: () => setup.activate(),
  };
  return Object.fromEntries(
    Object.entries(actions).map(([action, run]) => [
      `soapbox.setup.${action}`,
      async ({ client, params, respond }) => {
        if (
          client?.connect.role !== "operator" ||
          !client.connect.scopes?.includes("operator.admin")
        ) {
          respond(
            false,
            undefined,
            errorShape(ErrorCodes.INVALID_REQUEST, "Compute setup requires operator.admin"),
          );
          return;
        }
        try {
          if (action === "readiness") {
            const status = await computeReadiness();
            respond(
              true,
              client.localControlUi || !status.installer
                ? status
                : { ...status, installer: "manual" },
            );
            return;
          }
          if (
            action === "prerequisites" &&
            (!client.localControlUi ||
              client.connect.client.mode !== "ui" ||
              params.confirm !== true ||
              Object.keys(params).length !== 1)
          )
            throw Error("Confirm installation in the local Control UI on the gateway computer.");
          if (
            action === "operator.enable" &&
            Object.keys(params).length &&
            (client.connect.client?.mode !== "ui" ||
              params.donate !== true ||
              Object.keys(params).length !== 1)
          )
            throw Error("Confirm donation in Compute.");
          if (!computeEnabled && action !== "status" && action !== "profile.cancel")
            throw Error("Enable Compute in gateway settings before setup.");
          respond(
            true,
            await (action === "status"
              ? run(params)
              : setup.mutate(() => run(params), action.startsWith("profile."))),
          );
        } catch (error) {
          respond(
            false,
            undefined,
            errorShape(
              ErrorCodes.INVALID_REQUEST,
              error instanceof Error ? error.message : "Compute setup failed",
            ),
          );
        }
      },
    ]),
  );
}
