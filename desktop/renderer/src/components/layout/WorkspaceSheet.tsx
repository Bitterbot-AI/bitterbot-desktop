import * as Dialog from "@radix-ui/react-dialog";
import { useRef, type ReactNode } from "react";

/** Drawers trap focus, share one dismissal path and return to their opener. */
export function WorkspaceSheet({
  side,
  close,
  children,
}: {
  side: "left" | "right";
  close: () => void;
  children: ReactNode;
}) {
  const opener = useRef(document.activeElement);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/30" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const previous = opener.current;
            if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
          }}
          className={`fixed inset-y-0 z-40 max-w-full bg-canvas shadow-menu ${side === "left" ? "left-0" : "right-0"}`}
        >
          <Dialog.Title className="sr-only">
            {side === "left" ? "Navigation" : "Computer"}
          </Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
