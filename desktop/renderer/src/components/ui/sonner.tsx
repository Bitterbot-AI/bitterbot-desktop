"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";
import { useUIStore } from "../../stores/ui-store";

const Toaster = ({ ...props }: ToasterProps) => {
  const theme = useUIStore((s) => s.theme);

  return (
    <Sonner
      theme={theme}
      closeButton
      className="toaster group"
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
        } as React.CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };
