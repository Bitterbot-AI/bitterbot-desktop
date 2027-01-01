import { readFileSync } from "node:fs";
import path from "node:path";
import { createSoapboxHandlers } from "../gateway/server-methods/soapbox.js";
import { SoapboxClient } from "../infra/soapbox-client.js";
import type { BitterbotPluginApi } from "../plugins/types.js";
import {
  LOCAL_OPERATOR_WORKER_ID,
  LocalOperatorService,
} from "../services/soapbox-local-operator.js";
import { attachComputeAwareness } from "./soapbox-backend.js";

export function registerLocalOperator(
  api: BitterbotPluginApi,
  directory: string,
  archive?: string,
) {
  const binary = api.pluginConfig?.binary;
  if (typeof binary !== "string" || !path.isAbsolute(binary))
    throw new Error("Absolute operator binary required");
  const settings = JSON.parse(readFileSync(path.join(directory, "mesh-operator.json"), "utf8"));
  if (
    settings.chain_id !== 84532 ||
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(settings.url) ||
    !/^[a-f0-9]{64}$/.test(settings.admin)
  )
    throw new Error("Invalid local operator");
  const client = new SoapboxClient(settings.url, settings.admin);
  const service = new LocalOperatorService(
    directory,
    binary,
    (message) => api.logger.warn(message),
    api.config.compute?.enabled !== false,
    archive,
  );
  for (const [method, handler] of Object.entries(
    createSoapboxHandlers(
      undefined,
      { client, role: "operator", setIdleOnly: (enabled) => service.setIdleOnly(enabled) },
      api.config.compute?.enabled !== false,
    ),
  )) {
    if (method !== "soapbox.status") api.registerGatewayMethod(method, handler);
  }
  api.registerGatewayMethod("soapbox.status", async ({ respond }) => {
    try {
      respond(true, {
        ...(await client.status()),
        local_operator: true,
        work_disabled: api.config.compute?.enabled === false,
      });
    } catch {
      respond(true, {
        enabled: true,
        local_operator: true,
        work_disabled: api.config.compute?.enabled === false,
        nodes: [],
        jobs: [],
      });
    }
  });
  // The managed principal can submit free local jobs. Operators cannot fund purchases.
  // The pools only this box's worker serves are `local`: embeddings of every
  // governance class may use the owner's own GPU.
  attachComputeAwareness(api, {
    client,
    role: "operator",
    localWorkerIds: [LOCAL_OPERATOR_WORKER_ID],
  });
  api.registerService({
    id: "soapbox-local-operator",
    start: () => service.start(),
    stop: () => service.stop(),
  });
}
