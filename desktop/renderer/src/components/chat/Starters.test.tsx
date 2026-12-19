import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useDraftStore } from "../../stores/draft-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useModelsStore } from "../../stores/models-store";
import { Starters } from "./Starters";
it("prefills a private starter without submitting or overwriting a draft and shows the provider", () => {
  const request = vi.fn();
  useGatewayStore.setState({
    request,
    hello: { type: "hello-ok", protocol: 3, features: { methods: ["chat.draft"] } },
  });
  useModelsStore.setState({
    sessionModels: { chat: { model: "m", provider: "Local test", overridden: false } },
  });
  render(<Starters sessionKey="chat" />);
  expect(screen.getByText(/Local test/)).toBeTruthy();
  expect(screen.getByText("Compare two files")).toBeTruthy();
  expect(screen.getByText("Diagnose a problem")).toBeTruthy();
  fireEvent.click(screen.getByText("Draft a weekly brief"));
  expect(useDraftStore.getState().drafts.chat).toMatch(/weekly brief/);
  expect(useDraftStore.getState().draftOnly.chat).toBe(true);
  expect(screen.queryByText("Compare two files")).toBeNull();
  expect(request).not.toHaveBeenCalled();
});
