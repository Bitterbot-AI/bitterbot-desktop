import { describe, expect, it } from "vitest";
import { defaultRuntime } from "../../../runtime.js";
import { applyNonInteractiveGatewayConfig } from "./gateway-config.js";

describe("non-interactive model selection", () => {
  it.each([
    { mode: "token" as const, token: "existing-token" },
    { mode: "password" as const, password: "existing-password" },
    { mode: "trusted-proxy" as const, trustedProxy: { userHeader: "X-User" } },
  ])("keeps existing $mode access, network and Tailscale settings", (auth) => {
    const gateway = {
      mode: "local" as const,
      bind: "lan" as const,
      port: 19103,
      auth,
      tailscale: { mode: "off" as const, resetOnExit: true },
    };
    const result = applyNonInteractiveGatewayConfig({
      nextConfig: { gateway },
      opts: { localModel: "lmstudio/example" },
      runtime: defaultRuntime,
      defaultPort: gateway.port,
    });
    expect(result?.nextConfig.gateway).toEqual(gateway);
    expect(result?.authMode).toBe(auth.mode);
  });
  it("keeps the first-boot token even when only the port is changed", () => {
    const auth = { token: "first-boot" };
    const result = applyNonInteractiveGatewayConfig({
      nextConfig: { gateway: { auth } },
      opts: { localModel: "ollama/example", gatewayPort: 19200 },
      runtime: defaultRuntime,
      defaultPort: 19001,
    });
    expect(result?.nextConfig.gateway).toEqual({ auth, port: 19200 });
    expect(result?.gatewayToken).toBe(auth.token);
  });
  it("honors an explicit token replacement", () => {
    const saved = { mode: "token" as const, token: "old" };
    const result = applyNonInteractiveGatewayConfig({
      nextConfig: { gateway: { auth: saved } },
      opts: { localModel: "ollama/example", gatewayToken: "new" },
      runtime: defaultRuntime,
      defaultPort: 19001,
    });
    expect(result?.gatewayToken).toBe("new");
    expect(result?.nextConfig.gateway?.auth?.token).toBe("new");
  });
});
