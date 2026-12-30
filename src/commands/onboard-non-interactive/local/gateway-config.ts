import type { BitterbotConfig } from "../../../config/config.js";
import type { RuntimeEnv } from "../../../runtime.js";
import { randomToken } from "../../onboard-helpers.js";
import type { OnboardOptions } from "../../onboard-types.js";

export function applyNonInteractiveGatewayConfig(params: {
  nextConfig: BitterbotConfig;
  opts: OnboardOptions;
  runtime: RuntimeEnv;
  defaultPort: number;
}): {
  nextConfig: BitterbotConfig;
  port: number;
  bind: string;
  authMode: string;
  tailscaleMode: string;
  tailscaleResetOnExit: boolean;
  gatewayToken?: string;
} | null {
  const { opts, runtime } = params;

  const hasGatewayPort = opts.gatewayPort !== undefined;
  if (hasGatewayPort && (!Number.isFinite(opts.gatewayPort) || (opts.gatewayPort ?? 0) <= 0)) {
    runtime.error("Invalid --gateway-port");
    runtime.exit(1);
    return null;
  }

  const port = hasGatewayPort ? (opts.gatewayPort as number) : params.defaultPort;
  const saved = opts.localModel ? params.nextConfig.gateway : undefined;
  const savedAuth = saved?.auth;
  // Selecting another model must not invalidate paired clients, rotate the
  // initial container token or change gateway exposure.
  if (
    saved &&
    savedAuth &&
    (savedAuth.mode || savedAuth.token || savedAuth.password) &&
    !opts.gatewayAuth &&
    !opts.gatewayToken &&
    !opts.gatewayPassword &&
    !opts.gatewayBind &&
    !opts.tailscale &&
    !opts.tailscaleResetOnExit
  ) {
    const authMode = savedAuth.mode ?? (savedAuth.password ? "password" : "token");
    return {
      nextConfig: hasGatewayPort
        ? { ...params.nextConfig, gateway: { ...saved, port } }
        : params.nextConfig,
      port,
      bind: saved.bind ?? "loopback",
      authMode,
      tailscaleMode: saved.tailscale?.mode ?? "off",
      tailscaleResetOnExit: saved.tailscale?.resetOnExit ?? false,
      gatewayToken: authMode === "token" ? savedAuth.token : undefined,
    };
  }
  let bind = opts.gatewayBind ?? saved?.bind ?? "loopback";
  const authModeRaw =
    opts.gatewayAuth ?? savedAuth?.mode ?? (savedAuth?.password ? "password" : "token");
  if (authModeRaw !== "token" && authModeRaw !== "password") {
    runtime.error("Invalid --gateway-auth (use token|password).");
    runtime.exit(1);
    return null;
  }
  let authMode = authModeRaw;
  const tailscaleMode = opts.tailscale ?? saved?.tailscale?.mode ?? "off";
  const tailscaleResetOnExit = Boolean(opts.tailscaleResetOnExit || saved?.tailscale?.resetOnExit);

  // Tighten config to safe combos:
  // - If Tailscale is on, force loopback bind (the tunnel handles external access).
  // - If using Tailscale Funnel, require password auth.
  if (tailscaleMode !== "off" && bind !== "loopback") {
    bind = "loopback";
  }
  if (tailscaleMode === "funnel" && authMode !== "password") {
    authMode = "password";
  }

  let nextConfig = params.nextConfig;
  let gatewayToken = opts.gatewayToken?.trim() || savedAuth?.token || undefined;

  if (authMode === "token") {
    if (!gatewayToken) {
      gatewayToken = randomToken();
    }
    nextConfig = {
      ...nextConfig,
      gateway: {
        ...nextConfig.gateway,
        auth: {
          ...nextConfig.gateway?.auth,
          mode: "token",
          token: gatewayToken,
        },
      },
    };
  }

  if (authMode === "password") {
    const password = opts.gatewayPassword?.trim() || savedAuth?.password;
    if (!password) {
      runtime.error("Missing --gateway-password for password auth.");
      runtime.exit(1);
      return null;
    }
    nextConfig = {
      ...nextConfig,
      gateway: {
        ...nextConfig.gateway,
        auth: {
          ...nextConfig.gateway?.auth,
          mode: "password",
          password,
        },
      },
    };
  }

  nextConfig = {
    ...nextConfig,
    gateway: {
      ...nextConfig.gateway,
      port,
      bind,
      tailscale: {
        ...nextConfig.gateway?.tailscale,
        mode: tailscaleMode,
        resetOnExit: tailscaleResetOnExit,
      },
    },
  };

  return {
    nextConfig,
    port,
    bind,
    authMode,
    tailscaleMode,
    tailscaleResetOnExit,
    gatewayToken,
  };
}
