import { expect, it, vi } from "vitest";
import { computeMeshHandlers } from "./compute-mesh.js";
import type { GatewayRequestHandlerOptions } from "./types.js";
it("requires local admin scope before exposing inputs or changing peer access", async () => {
  const grant = vi.fn();
  for (const method of Object.keys(computeMeshHandlers)) {
    const respond = vi.fn();
    await computeMeshHandlers[method]!({
      client: { connect: { role: "operator", scopes: ["operator.read"] } },
      context: { computeMesh: { grant } },
      params: {},
      respond,
    } as unknown as GatewayRequestHandlerOptions);
    expect(respond.mock.calls[0]?.[0]).toBe(false);
  }
  expect(grant).not.toHaveBeenCalled();
});
it("accepts metadata alone for access and strips UI consent from approved batch specs", async () => {
  const mesh = {
    setDonation: vi.fn(),
    status: vi.fn(),
    checkAccess: vi.fn(),
    submit: vi.fn(),
    store: { clearPayload: vi.fn() },
  };
  async function call(action: string, params: Record<string, unknown>, mode = "ui") {
    const respond = vi.fn();
    await computeMeshHandlers["soapbox.mesh." + action]!({
      client: { connect: { role: "operator", scopes: ["operator.admin"], client: { mode } } },
      context: { computeMesh: mesh },
      params,
      respond,
    } as unknown as GatewayRequestHandlerOptions);
    return respond.mock.calls[0]![0];
  }
  expect(await call("donate", { enabled: true }, "backend")).toBe(false);
  expect(await call("donate", { enabled: true, via: "agent" })).toBe(false);
  expect(await call("donate", { enabled: "true" })).toBe(false);
  expect(mesh.setDonation).not.toHaveBeenCalled();
  expect(await call("donate", { enabled: true })).toBe(true);
  expect(mesh.setDonation).toHaveBeenCalledWith(true);
  expect(await call("access", { peerId: "peer", inputs: ["sensitive"] })).toBe(false);
  expect(mesh.checkAccess).not.toHaveBeenCalled();
  expect(await call("access", { peerId: "peer" })).toBe(true);
  expect(mesh.checkAccess).toHaveBeenCalledWith("peer");
  expect(await call("submit", { inputs: ["x"] })).toBe(false);
  expect(await call("submit", { inputs: ["x"], inputConsent: true }, "backend")).toBe(false);
  expect(mesh.submit).not.toHaveBeenCalled();
  expect(await call("submit", { inputs: ["x"], inputConsent: true })).toBe(true);
  expect(mesh.submit).toHaveBeenCalledWith({ inputs: ["x"] });
  expect(await call("clear", { id: "old" })).toBe(false);
  expect(await call("clear", { id: "old", confirm: true }, "backend")).toBe(false);
  expect(mesh.store.clearPayload).not.toHaveBeenCalled();
  expect(await call("clear", { id: "old", confirm: true })).toBe(true);
  expect(mesh.store.clearPayload).toHaveBeenCalledWith("old");
});
