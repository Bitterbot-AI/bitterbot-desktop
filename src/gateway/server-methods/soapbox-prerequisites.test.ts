import { it, expect, vi } from "vitest";
import type { SoapboxSetup } from "../../services/soapbox-setup.js";
import { createSoapboxSetupHandlers } from "./soapbox-setup.js";
import type { GatewayRequestHandlerOptions } from "./types.js";
const open = vi.hoisted(() => vi.fn(async () => ({ opened: true })));
vi.mock("../../services/soapbox-readiness.js", () => ({
  openComputeInstaller: open,
  computeReadiness: async () => ({ installer: "terminal" }),
}));
const setup = { mutate: (run: () => Promise<unknown>) => run() } as unknown as SoapboxSetup;
async function call(
  params: Record<string, unknown>,
  local = true,
  admin = true,
  enabled = true,
  method = "prerequisites",
) {
  const respond = vi.fn();
  await createSoapboxSetupHandlers(setup, enabled)["soapbox.setup." + method]({
    respond,
    params,
    client: {
      localControlUi: local,
      connect: {
        client: { mode: "ui" },
        role: "operator",
        scopes: admin ? ["operator.admin"] : [],
      },
    },
  } as unknown as GatewayRequestHandlerOptions);
  return respond.mock.calls[0];
}
it("allows only confirmed requests from a local owner UI and accepts no executable or arguments", async () => {
  expect((await call({}))[0]).toBe(false);
  expect((await call({ confirm: true }, false))[0]).toBe(false);
  expect((await call({ confirm: true }, true, false))[0]).toBe(false);
  expect((await call({ confirm: true }, true, true, false))[0]).toBe(false);
  expect((await call({ confirm: true, path: "other" }))[0]).toBe(false);
  expect(open).not.toHaveBeenCalled();
  expect((await call({ confirm: true }))[0]).toBe(true);
  expect(open).toHaveBeenCalledTimes(1);
});
it("offers remote administrators only local terminal instructions", async () => {
  expect((await call({}, false, true, true, "readiness"))[1]).toEqual({ installer: "manual" });
});
