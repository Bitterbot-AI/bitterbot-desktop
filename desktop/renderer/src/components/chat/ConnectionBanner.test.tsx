import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useGatewayStore } from "../../stores/gateway-store";
import { ConnectionBanner } from "./ConnectionBanner";

describe("connection banner", () => {
  it("reports a slow initial handshake without claiming a lost connection", () => {
    vi.useFakeTimers();
    try {
      useGatewayStore.setState({ status: "connecting" });
      render(<ConnectionBanner />);
      act(() => {
        vi.advanceTimersByTime(2500);
      });
      expect(screen.getByRole("status").textContent).toContain("Connecting to the gateway");
      act(() => {
        useGatewayStore.setState({ status: "connected" });
      });
      expect(screen.queryByRole("status")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it("stays quiet on first connect and speaks up when a live connection drops", () => {
    useGatewayStore.setState({ status: "connecting" } as never);
    render(<ConnectionBanner />);
    expect(screen.queryByRole("status")).toBeNull();

    act(() => useGatewayStore.setState({ status: "connected" } as never));
    expect(screen.queryByRole("status")).toBeNull();

    act(() => useGatewayStore.setState({ status: "connecting" } as never));
    expect(screen.getByRole("status").textContent).toBe("Connection lost. Reconnecting…");

    act(() => useGatewayStore.setState({ status: "connected" } as never));
    expect(screen.queryByRole("status")).toBeNull();
  });
});
