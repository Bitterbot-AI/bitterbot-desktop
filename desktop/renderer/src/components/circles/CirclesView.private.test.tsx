import "./circles-view.setup";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { workspaceLayout } from "../../hooks/useWorkspaceLayout";
import { CIRCLE, requestMock, stubRpcs, openTray } from "./circles-view.fixtures";
import { CirclesView } from "./CirclesView";

describe("CirclesView", () => {
  it.each([320, 390, 620, 760, 980, 1024, 1440])(
    "selects the correct initial tab at %ipx with either sidebar preference",
    async (width) => {
      const measure = vi.spyOn(HTMLElement.prototype, "clientWidth", "get");
      try {
        for (const sidebar of [false, true]) {
          const shell = workspaceLayout(width, sidebar, false, 420);
          const available = width - (shell.rail ? 260 : 0);
          const panel = available - (available >= 1000 ? 192 : available >= 760 ? 60 : 0);
          measure.mockReturnValue(panel);
          stubRpcs();
          const view = render(<CirclesView />);
          const initial = await screen.findByRole("button", {
            name: panel < 980 ? "Chat" : "Work",
          });
          await waitFor(() => expect(initial.getAttribute("aria-pressed")).toBe("true"));
          expect(screen.getByLabelText("Message the circle")).toBeTruthy();
          await openTray();
          expect(screen.getByLabelText("Private instructions")).toBe(document.activeElement);
          expect(screen.queryByRole("button", { name: "Send message" })).toBeNull();
          view.unmount();
        }
      } finally {
        measure.mockRestore();
      }
    },
  );

  it("requires a deliberate preview and separate consent to create a forwardable guest link", async () => {
    stubRpcs();
    const base = requestMock.getMockImplementation()!;
    const view = {
      host: true,
      paused: false,
      binding: "v1",
      inviter: "Maya",
      question: "Review?",
      options: ["Thu", "Fri"],
      count: 2,
      answers: [],
      tickets: [],
    };
    requestMock.mockImplementation((method: string, params?: { action?: string }) => {
      if (method === "circles.status")
        return Promise.resolve({
          enabled: true,
          workVersion: 1,
          guestLinks: true,
          pubkey: "ed25519:self",
        });
      if (method === "circles.guests")
        return Promise.resolve(
          params?.action === "issue"
            ? {
                local: true,
                link: "http://127.0.0.1:19009/#example",
                issuedId: "ticket",
                view: {
                  ...view,
                  tickets: [{ id: "ticket", expires: Date.now() + 10000, state: "open" }],
                },
              }
            : { view, local: true },
        );
      return base(method, params);
    });
    render(<CirclesView />);
    await userEvent.click(await screen.findByRole("button", { name: "Ask a guest" }));
    const permit = await screen.findByLabelText(/Approve this guest/);
    expect((permit as HTMLInputElement).checked).toBe(true);
    expect(requestMock).not.toHaveBeenCalledWith(
      "circles.guests",
      expect.objectContaining({ action: "issue" }),
    );
    await userEvent.click(permit);
    const create = screen.getByRole("button", { name: "Create single-use link" });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByLabelText(/safe to forward/));
    await userEvent.click(create);
    expect(await screen.findByLabelText("Single-use guest link")).toBeTruthy();
    expect(requestMock).toHaveBeenCalledWith("circles.guests", {
      circleId: "c1",
      cardId: "d1",
      action: "issue",
      binding: "v1",
      approval: false,
      forwardable: true,
    });
    expect(requestMock).not.toHaveBeenCalledWith("circles.send", expect.anything());
    await userEvent.click(screen.getByRole("button", { name: "Revoke" }));
    await waitFor(() => expect(screen.queryByLabelText("Single-use guest link")).toBeNull());
  });
  it("keeps a linked offer local when the gateway lacks support", async () => {
    stubRpcs();
    const base = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((method: string, params: unknown) =>
      method === "circles.status"
        ? Promise.resolve({ enabled: true, pubkey: "ed25519:self" })
        : base(method, params),
    );
    render(<CirclesView />);
    await userEvent.click(
      (await screen.findAllByRole("button", { name: /Message actions for Maya/ }))[0],
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "Create task" }));
    await userEvent.selectOptions(screen.getByLabelText("Offer to"), "ed25519:maya");
    await userEvent.click(screen.getByRole("button", { name: "Offer task" }));
    expect(await screen.findByText(/Update the connected gateway/)).toBeTruthy();
    expect(screen.getByLabelText("Task title")).toBeTruthy();
    expect(requestMock).not.toHaveBeenCalledWith("circles.canvas.put", expect.anything());
  });

  it("keeps the public composer out of the private focus order and restores its draft", async () => {
    stubRpcs();
    render(<CirclesView />);
    await userEvent.type(await screen.findByLabelText("Message the circle"), "Unsent");
    await openTray();
    expect(screen.queryByRole("button", { name: "Send message" })).toBeNull();
    await userEvent.type(screen.getByLabelText("Private instructions"), "Only me");
    await userEvent.keyboard("{Escape}");
    expect(screen.getByDisplayValue("Unsent")).toBeTruthy();
    await openTray();
    expect(screen.getByDisplayValue("Only me")).toBeTruthy();
    expect(requestMock).not.toHaveBeenCalledWith("circles.send", expect.anything());
  });
  it.each(["task", "decision"])(
    "creates a source-linked %s directly from the message menu",
    async (kind) => {
      stubRpcs();
      render(<CirclesView />);
      await userEvent.click(
        (await screen.findAllByRole("button", { name: /Message actions for Maya/ }))[0],
      );
      await userEvent.click(
        await screen.findByRole("menuitem", {
          name: kind === "task" ? "Create task" : "Start decision",
        }),
      );
      if (kind === "task")
        await userEvent.selectOptions(screen.getByLabelText("Offer to"), "ed25519:maya");
      await userEvent.click(
        screen.getByRole("button", { name: kind === "task" ? "Offer task" : "Start vote" }),
      );
      expect(requestMock).toHaveBeenCalledWith(
        "circles.canvas.put",
        expect.objectContaining({
          circleId: "c1",
          cardType: kind,
          sourceEnvelopeId: "env-m1",
          title: "hi from Maya",
          ...(kind === "task"
            ? { task: expect.objectContaining({ offer: true, owner: "ed25519:maya" }) }
            : { text: "Yes\nNo" }),
        }),
      );
      expect(requestMock).not.toHaveBeenCalledWith("circles.assistant.request", expect.anything());
    },
  );
  it("returns a departed owner's task to its author for reassignment", async () => {
    stubRpcs();
    const base = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((method: string, params: unknown) =>
      method === "circles.canvas.list"
        ? Promise.resolve({
            cards: [
              {
                cardId: "old",
                revision: "term",
                cardType: "task",
                title: "Welcome guest",
                text: "",
                authorPubkey: "ed25519:self",
                updatedAt: 100,
                slices: [],
                task: { owner: "ed25519:left", due: null, done: false, remind: false, offer: true },
                response: { status: "accepted", note: "", updatedAt: 200 },
              },
            ],
          })
        : base(method, params),
    );
    render(<CirclesView />);
    await userEvent.click(await screen.findByRole("button", { name: "For you" }));
    const mine = await screen.findByRole("region", { name: "Your work" });
    expect(mine.textContent).toContain("Needs a new owner");
    expect(mine.textContent).not.toContain("Accepted");
  });
  it("collects offers across circles without marking other chat read, and snoozes just one", async () => {
    stubRpcs();
    const base = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((method: string, params?: { circleId?: string }) => {
      if (method === "circles.list")
        return Promise.resolve({
          circles: [CIRCLE, { ...CIRCLE, circleId: "c2", name: "Library", unread: 8 }],
        });
      if (method === "circles.canvas.list" && params?.circleId === "c2")
        return Promise.resolve({
          cards: ["Room", "Tools"].map((title) => ({
            cardId: title,
            revision: title,
            cardType: "task",
            title,
            text: "",
            authorPubkey: "ed25519:maya",
            updatedAt: 100,
            slices: [],
            task: { owner: "ed25519:self", due: null, done: false, remind: false, offer: true },
          })),
        });
      return base(method, params);
    });
    render(<CirclesView />);
    await userEvent.click(await screen.findByRole("button", { name: "For you" }));
    expect(await screen.findByText("Room")).toBeTruthy();
    await userEvent.click(screen.getAllByRole("button", { name: "Snooze until tomorrow" })[0]);
    expect(screen.queryByText("Room")).toBeNull();
    expect(screen.getByText("Tools")).toBeTruthy();
    expect(requestMock).not.toHaveBeenCalledWith("circles.markRead", { circleId: "c2" });
    await userEvent.click(screen.getByLabelText("Include snoozed"));
    await userEvent.click(screen.getByRole("button", { name: "Unsnooze" }));
    await userEvent.click(screen.getByText("Tools"));
    const accept = await screen.findAllByRole("button", { name: "Accept task" });
    await userEvent.click(accept[1]);
    expect(requestMock).toHaveBeenCalledWith(
      "circles.canvas.slice",
      expect.objectContaining({ circleId: "c2", cardId: "Tools", value: "accepted:Tools" }),
    );
  });
  it("reports the local catch-up window without calling a model", async () => {
    stubRpcs();
    render(<CirclesView />);
    await userEvent.click(await screen.findByRole("button", { name: "Catch up" }));
    expect(await screen.findByText(/No assistant request/)).toBeTruthy();
    const recap = screen.getByRole("region", { name: "Catch up" });
    expect(recap.textContent).toContain("hi from Maya");
    expect(recap.textContent).not.toContain("SECURITY NOTICE");
    await userEvent.click(screen.getByRole("button", { name: /Maya.*hi from Maya/ }));
    expect(screen.getByLabelText("Message the circle")).toBeTruthy();
    expect(requestMock).not.toHaveBeenCalledWith("circles.assistant.request", expect.anything());
  });
});
