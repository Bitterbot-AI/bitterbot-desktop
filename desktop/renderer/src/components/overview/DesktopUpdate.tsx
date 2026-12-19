import { useState, useEffect } from "react";
import { checkForUpdate, getStatus, isTauriRuntime, subscribe } from "../../lib/updater";
import { Button } from "../ui/button";
import { useConfirm } from "../ui/confirm-dialog";
export function DesktopUpdate() {
  const [state, setState] = useState(getStatus);
  const [confirm, modal] = useConfirm();
  const [checked, setChecked] = useState(false);
  useEffect(() => subscribe(setState), []);
  if (!isTauriRuntime()) return null;
  return (
    <section className="rounded-xl border p-4 text-sm space-y-2">
      <h2 className="font-medium">Desktop app</h2>
      <p>
        Closing the window keeps Bitterbot in the tray. Use Show Bitterbot to return or Quit to
        exit.
      </p>
      <p role="status">
        {state.state === "checking"
          ? "Checking the desktop release feed…"
          : state.state === "error"
            ? state.message
            : state.state === "available"
              ? "Desktop version " + state.version + " available"
              : state.state === "downloading"
                ? Math.ceil(state.downloadedBytes / 1024) +
                  " KiB received · Waiting for installation"
                : state.state === "ready"
                  ? "Installed. Restart the desktop app to finish."
                  : checked
                    ? "No newer release found."
                    : "Desktop updates are separate from gateway updates."}
      </p>
      {state.state === "available" ? (
        <Button
          onClick={async () => {
            const version = state.version;
            if (
              await confirm({
                title: "Install desktop " + version + "?",
                description:
                  "Save your work first. The native installer checks the package signature. Installation can close and restart the app.",
                actionLabel: "Install and restart",
              })
            )
              await checkForUpdate({ install: true, expectedVersion: version });
          }}
        >
          Review desktop update
        </Button>
      ) : (
        <Button
          variant="outline"
          disabled={["checking", "downloading", "ready"].includes(state.state)}
          onClick={async () => {
            await checkForUpdate();
            setChecked(true);
          }}
        >
          Check desktop version
        </Button>
      )}
      {modal}
    </section>
  );
}
