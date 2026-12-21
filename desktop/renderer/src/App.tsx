import { useCallback, useEffect, useState } from "react";
import { FirstRun } from "./components/first-run/FirstRun";
import { AppShell } from "./components/layout/AppShell";
import { SetupWizard } from "./components/setup/SetupWizard";
import { Toaster } from "./components/ui/sonner";
import { initDeepLinkJoin } from "./lib/deep-link";
import { fetchSessionToken, persistGatewayCredentials } from "./lib/gateway-origin";
import { isSetupPath } from "./lib/setup-route";
import {
  readStoredGatewayToken,
  readStoredGatewayUrl,
  useGatewayStore,
} from "./stores/gateway-store";

export function App() {
  // PLAN-56 Phase 4: `<basePath>/setup` is browser-first onboarding, with its
  // own connection (a one-time setup token, wizard scope only).
  if (typeof window !== "undefined" && isSetupPath(window.location.pathname)) {
    return (
      <>
        <SetupWizard />
        <Toaster richColors position="top-right" />
      </>
    );
  }
  return <ControlApp />;
}

function ControlApp() {
  const connect = useGatewayStore((s) => s.connect);

  // Decide at boot whether we already have a token. A stored one (from a prior
  // FirstRun) wins; otherwise ask the gateway that served this page via the
  // same-origin handoff endpoint, which replaces the old build-time
  // VITE_GATEWAY_TOKEN define. Only when both come up empty do we render
  // <FirstRun>, so we never flash a "Disconnected" badge at a new user.
  const [boot, setBoot] = useState<"stored" | "checking" | "manual" | "started">(() =>
    readStoredGatewayToken() !== null ? "stored" : "checking",
  );

  useEffect(() => {
    if (boot === "stored") {
      connect(readStoredGatewayUrl());
      return;
    }
    if (boot !== "checking") return;
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    void (async () => {
      const token = await fetchSessionToken({ signal: controller.signal });
      clearTimeout(timer);
      if (cancelled) return;
      if (token) {
        const url = readStoredGatewayUrl();
        persistGatewayCredentials({ url, token });
        // Private browsing or a full store can prevent persistence. The
        // handoff still authenticated this page for the current session.
        connect(url, readStoredGatewayToken() === token ? undefined : token);
        setBoot("started");
      } else {
        setBoot("manual");
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [boot, connect]);

  // bitterbot:// deep links (Tauri shell only; no-op in the browser).
  // Registered at app boot so a cold-start link (the app was LAUNCHED by
  // the guest page's "Open in Bitterbot") is picked up too.
  useEffect(() => {
    void initDeepLinkJoin();
  }, []);

  const handleFirstRunComplete = useCallback(() => {
    setBoot("started");
  }, []);

  if (boot === "checking") {
    return (
      <div
        role="status"
        className="grid min-h-dvh place-items-center bg-canvas text-sm text-ink-secondary"
      >
        Connecting to Bitterbot…
      </div>
    );
  }

  if (boot === "manual") {
    return (
      <>
        <FirstRun onComplete={handleFirstRunComplete} />
        <Toaster richColors position="top-right" />
      </>
    );
  }

  return (
    <>
      <AppShell />
      <Toaster richColors position="top-right" />
    </>
  );
}
