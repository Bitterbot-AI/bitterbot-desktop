import { toast } from "sonner";
import { create } from "zustand";
import type { createDraftBackup } from "../lib/draft-backup";
import { useDraftStore } from "./draft-store";
import { useGatewayStore } from "./gateway-store";

type Vault = NonNullable<Awaited<ReturnType<typeof createDraftBackup>>>;
export const useDraftRecovery = create<{ vault: Vault | null; enabled: boolean }>(() => ({
  vault: null,
  enabled: false,
}));

function unavailable() {
  toast.warning("Draft recovery is unavailable. Keep this window open.", { id: "draft-recovery" });
}

export function setDraftRecovery(enabled: boolean) {
  const { vault } = useDraftRecovery.getState();
  if (!vault) return;
  try {
    vault.setEnabled(enabled);
    useDraftRecovery.setState({ enabled });
    if (enabled) {
      for (const [session, text] of Object.entries(useDraftStore.getState().drafts))
        void vault
          .save(session, text, useDraftStore.getState().draftOnly[session])
          .catch(unavailable);
    }
  } catch {
    unavailable();
  }
}

// Registered once, outside React. Never restore until the gateway has
// authenticated this client, and never overwrite newer typing.
export function watchDraftRecovery() {
  let owner = useGatewayStore.getState().client;
  const offGateway = useGatewayStore.subscribe((next, prev) => {
    if (next.client !== owner) {
      const old = useDraftRecovery.getState().vault;
      if (old) {
        try {
          old.setEnabled(false);
        } catch {
          unavailable();
        }
      }
      owner = next.client;
      useDraftRecovery.setState({ vault: null, enabled: false });
    }
    if (
      !next.client ||
      next.status !== "connected" ||
      (prev.status === "connected" && prev.client === next.client) ||
      useDraftRecovery.getState().vault
    )
      return;
    const client = next.client;
    void client
      .openDraftBackup()
      .then(async (vault) => {
        if (!vault || owner !== client || useGatewayStore.getState().status !== "connected") return;
        const enabled = vault.enabled();
        useDraftRecovery.setState({ vault, enabled });
        if (!enabled) return;
        const recovered = await vault.load();
        if (owner !== client || !vault.enabled()) return;
        let count = 0;
        for (const [, session, text, draftOnly] of recovered) {
          const state = useDraftStore.getState();
          if (Object.hasOwn(state.drafts, session)) continue;
          restoring = true;
          try {
            if (draftOnly) state.setDraftOnly(session, true);
            state.setDraft(session, text);
          } finally {
            restoring = false;
          }
          count++;
        }
        if (count)
          toast.info(
            `Recovered ${count} text draft${count === 1 ? "" : "s"}. Reattach any files before sending.`,
          );
      })
      .catch(unavailable);
  });
  let restoring = false;
  const offDraft = useDraftStore.subscribe((next, prev) => {
    const { vault, enabled } = useDraftRecovery.getState();
    if (
      !enabled ||
      !vault ||
      restoring ||
      owner !== useGatewayStore.getState().client ||
      (next.drafts === prev.drafts && next.draftOnly === prev.draftOnly)
    )
      return;
    for (const session of new Set([...Object.keys(prev.drafts), ...Object.keys(next.drafts)])) {
      if (
        next.drafts[session] !== prev.drafts[session] ||
        next.draftOnly[session] !== prev.draftOnly[session]
      )
        void vault
          .save(session, next.drafts[session] ?? "", next.draftOnly[session])
          .catch(unavailable);
    }
  });
  const onStorage = (event: StorageEvent) => {
    const { vault } = useDraftRecovery.getState();
    if (vault && (event.key === null || event.key === vault.scope))
      useDraftRecovery.setState({ enabled: vault.enabled() });
  };
  window.addEventListener("storage", onStorage);
  return () => {
    offGateway();
    offDraft();
    owner = null;
    window.removeEventListener("storage", onStorage);
  };
}
