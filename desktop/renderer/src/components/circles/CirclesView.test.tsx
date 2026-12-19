import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { workspaceLayout } from "../../hooks/useWorkspaceLayout";
import { resetUnsupportedMethodsForTests, useCirclesStore } from "../../stores/circles-store";
import { CIRCLE, requestMock, stubRpcs } from "./circles-view.fixtures";
import { CirclesView } from "./CirclesView";
import { sectionSlot } from "./StudyGuideCard";

// PLAN-36 Phase A: the Circles chat shell renders circles + messages + presence
// from the circles.* RPCs, and the composer sends via circles.send.

const gwState = { request: requestMock, status: "connected", subscribe: () => () => {} };

vi.mock("../../stores/gateway-store", () => ({
  useGatewayStore: Object.assign((selector: (s: unknown) => unknown) => selector(gwState), {
    getState: () => gwState,
  }),
}));

beforeEach(() => {
  resetUnsupportedMethodsForTests();
  requestMock.mockReset();
  useCirclesStore.setState({
    status: null,
    circles: [],
    activeCircleId: null,
    messagesByCircle: {},
    readSyncByCircle: {},
    readFrontierByCircle: {},
    composerByCircle: {},
    privateNotes: {},
    sourceTarget: undefined,
    reviewTarget: undefined,
    focusCardId: null,
    assistantByCircle: {},
    cardsByCircle: {},
    draftsByCircle: {},
    outboundByCircle: {},
    loading: true,
    notice: null,
  });
});

/** The consent surfaces are collapsed behind the quiet tray; expand it. */
async function openTray() {
  await userEvent.click(await screen.findByRole("button", { name: "Open private assistant" }));
}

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
  it("renames a circle from the rail menu (node-local label)", async () => {
    stubRpcs();
    render(<CirclesView />);
    await waitFor(() => expect(screen.getAllByText("Bio 204").length).toBeGreaterThan(0));
    await userEvent.click(screen.getByRole("button", { name: "Bio 204 options" }));
    await userEvent.click(screen.getByRole("button", { name: /Rename/ }));
    const input = screen.getByLabelText("Circle name");
    await userEvent.clear(input);
    await userEvent.type(input, "Roomies{Enter}");
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.rename", {
        circleId: "c1",
        name: "Roomies",
      }),
    );
  });

  it("scoped invite offers known connections and sends through the shared circle", async () => {
    stubRpcs();
    const base = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((method: string, params?: unknown) => {
      if (method === "circles.invite" && (params as { sendToPubkey?: string })?.sendToPubkey) {
        return Promise.resolve({ inviteId: "i1", sentVia: "c2", delivered: ["ed25519:tom"] });
      }
      if (method === "circles.list") {
        return Promise.resolve({
          circles: [
            CIRCLE,
            {
              circleId: "c2",
              name: "Old connection",
              kind: "connection",
              status: "active",
              members: [
                CIRCLE.members[0],
                {
                  memberPubkey: "ed25519:tom",
                  displayName: "Tom",
                  role: "member",
                  isSelf: false,
                  lastSeenAt: Date.now(),
                  lastStatus: "online",
                },
              ],
            },
          ],
        });
      }
      return base(method, params);
    });
    render(<CirclesView />);
    await userEvent.click(await screen.findByRole("button", { name: /^members$/i }));
    // Open the scoped invite on c1; Tom (from c2, not in c1) is offered.
    await userEvent.click(
      await screen.findByRole("button", { name: /Invite someone to this circle/ }),
    );
    const select = await screen.findByLabelText("Choose a connection");
    await userEvent.selectOptions(select, "ed25519:tom");
    await userEvent.click(screen.getByRole("button", { name: /Send invite/ }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.invite", {
        circleId: "c1",
        sendToPubkey: "ed25519:tom",
      }),
    );
    expect(await screen.findByText(/Invite sent/)).toBeTruthy();
  });

  it("shows a one-tap Join button when a message carries an invite code", async () => {
    stubRpcs();
    const CODE = "bbc1." + "A".repeat(40);
    const base = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((method: string, params?: unknown) => {
      if (method === "circles.inviteInfo") {
        // knownAs null = the verified signer is a STRANGER (name is a claim).
        return Promise.resolve({
          circleName: "Trip crew",
          inviterName: "Maya",
          inviterPubkey: "ed25519:" + "b".repeat(64),
          knownAs: null,
        });
      }
      if (method === "circles.messages") {
        return Promise.resolve({
          annotations: { reactions: {}, pins: [] },
          messages: [
            {
              messageId: "mi1",
              envelopeId: "env-mi1",
              authorPubkey: "ed25519:maya",
              direction: "in",
              kind: "message",
              content: `I'd like to add you to my circle "Trip crew". Paste this invite code:\n${CODE}`,
              createdAt: Date.now(),
            },
          ],
        });
      }
      return base(method, params);
    });
    render(<CirclesView />);
    await userEvent.click(await screen.findByRole("button", { name: /Join this circle/ }));
    // The confirm warns that the VERIFIED signer is a stranger — the claimed
    // name must not read as a trusted contact (adversarial review #3).
    expect(await screen.findByText(/signed by someone you don't know/)).toBeTruthy();
    expect(screen.getByText(/is their own claim/)).toBeTruthy();
    expect(requestMock).not.toHaveBeenCalledWith("circles.join", expect.anything());
    await userEvent.click(screen.getByRole("button", { name: /^Join$/ }));
    await waitFor(() => expect(requestMock).toHaveBeenCalledWith("circles.join", { code: CODE }));
  });

  it("invites a friend into the EXISTING circle (scoped invite carries circleId)", async () => {
    stubRpcs();
    render(<CirclesView />);
    await userEvent.click(await screen.findByRole("button", { name: /^members$/i }));
    // Members pane is the default right pane; it offers an invite-to-this-circle.
    await userEvent.click(
      await screen.findByRole("button", { name: /Invite someone to this circle/i }),
    );
    // The scoped panel names the circle and mints an invite bound to it.
    expect(await screen.findByText(/Invite to Bio 204/i)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Create invite/i }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.invite", { circleId: "c1" }),
    );
  });

  it("deletes a circle from the rail's hover menu behind a confirm", async () => {
    stubRpcs();
    render(<CirclesView />);
    await waitFor(() => expect(screen.getAllByText("Bio 204").length).toBeGreaterThan(0));
    // Open the circle's options menu, choose Delete, then confirm.
    await userEvent.click(screen.getByRole("button", { name: /Bio 204 options/i }));
    await userEvent.click(screen.getByRole("button", { name: /^Delete$/ }));
    // Confirm step: nothing sent yet.
    expect(requestMock).not.toHaveBeenCalledWith("circles.delete", expect.anything());
    await userEvent.click(screen.getByRole("button", { name: /^Delete$/ }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.delete", { circleId: "c1" }),
    );
  });

  it("archives a circle from the rail's hover menu behind a confirm", async () => {
    stubRpcs();
    render(<CirclesView />);
    await waitFor(() => expect(screen.getAllByText("Bio 204").length).toBeGreaterThan(0));
    await userEvent.click(screen.getByRole("button", { name: /Bio 204 options/i }));
    await userEvent.click(screen.getByRole("button", { name: /^Archive$/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Archive$/ }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.archive", { circleId: "c1" }),
    );
  });

  it("orders the thread chronologically: newest message at the bottom", async () => {
    // The server returns the recent window newest-first (DESC); the thread must
    // render oldest → newest so the latest lands at the bottom under the scroll.
    const now = Date.now();
    requestMock.mockImplementation((method: string) => {
      switch (method) {
        case "circles.status":
          return Promise.resolve({ enabled: true, pubkey: "ed25519:self" });
        case "circles.list":
          return Promise.resolve({ circles: [CIRCLE] });
        case "circles.messages":
          return Promise.resolve({
            messages: [
              {
                messageId: "m2",
                authorPubkey: "ed25519:maya",
                direction: "in",
                kind: "message",
                content: "the newer one",
                createdAt: now,
              },
              {
                messageId: "m1",
                authorPubkey: "ed25519:maya",
                direction: "in",
                kind: "message",
                content: "the older one",
                createdAt: now - 60_000,
              },
            ],
          });
        default:
          return Promise.resolve({});
      }
    });
    render(<CirclesView />);
    const older = await screen.findByText("the older one");
    const newer = await screen.findByText("the newer one");
    // "older" precedes "newer" in document order (older is higher in the thread).
    expect(older.compareDocumentPosition(newer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("renders the circle, its conversation, and its members", async () => {
    stubRpcs();
    render(<CirclesView />);
    // Circle name appears in the chat header AND presence shows the peer.
    await waitFor(() => expect(screen.getAllByText("Bio 204").length).toBeGreaterThan(0));
    expect(await screen.findByText("hi from Maya")).toBeTruthy();
    // "Maya" appears as both the message author and in the presence roster.
    expect(screen.getAllByText("Maya").length).toBeGreaterThan(0);
    // The security wrap is for agents, not humans: no plumbing on screen,
    // just the screened-shield indicator.
    expect(screen.queryByText(/SECURITY NOTICE/)).toBeNull();
    expect(screen.queryByText(/EXTERNAL_UNTRUSTED_CONTENT/)).toBeNull();
    expect(screen.getByLabelText("screened")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /^members$/i }));
    // Mockup pin 3: each roster row shows the member's agent posture.
    expect(screen.getAllByText(/agent:/).length).toBe(2);
    expect(screen.getAllByText("on request").length).toBeGreaterThan(0);
    // Mockup pin 2: agent-written text is attributed to the AGENT, bound to
    // its owner, with the violet agent treatment — never plain "Maya".
    expect(screen.getByText("Maya's agent")).toBeTruthy();
    expect(screen.getByText("I checked her notes — Thursday 7pm works.")).toBeTruthy();
    expect(screen.getByLabelText("agent message")).toBeTruthy();
  });

  it("does not send while composing or erase the next draft on a late receipt", async () => {
    stubRpcs();
    const handler = requestMock.getMockImplementation()!;
    let finish!: () => void;
    const response = new Promise<void>((resolve) => {
      finish = resolve;
    });
    requestMock.mockImplementation((method: string) =>
      method === "circles.send" ? response : handler(method),
    );
    render(<CirclesView />);
    const box = await screen.findByPlaceholderText(/Message the circle/);
    fireEvent.change(box, { target: { value: "hello" } });
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    fireEvent.keyDown(box, { key: "Enter", keyCode: 229 });
    expect(requestMock).not.toHaveBeenCalledWith("circles.send", expect.anything());
    fireEvent.keyDown(box, { key: "Enter" });
    expect(requestMock).toHaveBeenCalledWith(
      "circles.send",
      expect.objectContaining({ text: "hello" }),
    );
    fireEvent.change(box, { target: { value: "next question" } });
    await act(async () => {
      finish();
      await response;
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Send message" }).hasAttribute("disabled")).toBe(
        false,
      ),
    );
    expect(screen.getByDisplayValue("next question")).toBeTruthy();
  });
  it("sends a message through circles.send", async () => {
    stubRpcs();
    render(<CirclesView />);
    const box = await screen.findByPlaceholderText(/Message the circle/);
    await userEvent.type(box, "hello everyone{Enter}");
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.send", {
        circleId: "c1",
        text: "hello everyone",
      }),
    );
    // A plain message does NOT start the drafting indicator.
    expect(screen.queryByText(/Your agent is drafting/)).toBeNull();
  });

  it("version skew: unknown-method RPCs degrade silently (no notice, no crash)", async () => {
    // An edge node's UI can be newer than its gateway binary: the newer
    // circles.* polls must not spam errors — the feature just stays absent.
    stubRpcs();
    const base = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((method: string, params?: unknown) => {
      if (method === "circles.outbound.list" || method === "circles.drafts.list") {
        return Promise.reject(new Error(`${method}: unknown method: ${method} (INVALID_REQUEST)`));
      }
      return base(method, params);
    });
    render(<CirclesView />);
    await waitFor(() => expect(screen.getAllByText("Bio 204").length).toBeGreaterThan(0));
    expect(await screen.findByText("hi from Maya")).toBeTruthy();
    // No error banner, and the (unsupported) consent tray simply isn't there.
    expect(screen.queryByText(/unknown method/)).toBeNull();
    expect(screen.queryByText(/nothing posted/)).toBeNull();
  });

  it("treats typed agent mentions as ordinary messages", async () => {
    stubRpcs();
    render(<CirclesView />);
    const box = await screen.findByPlaceholderText(/Message the circle/);
    await userEvent.type(box, "@agent when should we meet?{Enter}");
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith(
        "circles.send",
        expect.objectContaining({ text: "@agent when should we meet?" }),
      ),
    );
    expect(requestMock).not.toHaveBeenCalledWith("circles.assistant.request", expect.anything());
  });

  it("opens privately and only sends the chosen scope after confirmation", async () => {
    stubRpcs();
    render(<CirclesView />);
    await userEvent.click(await screen.findByRole("button", { name: "Open private assistant" }));
    await userEvent.type(screen.getByLabelText("Private instructions"), "Draft for Thursday");
    await userEvent.click(screen.getByRole("button", { name: "Ask privately" }));
    expect(requestMock).toHaveBeenCalledWith(
      "circles.assistant.request",
      expect.objectContaining({
        circleId: "c1",
        scope: expect.objectContaining({ guidance: "Draft for Thursday" }),
      }),
    );
    expect(requestMock).not.toHaveBeenCalledWith("circles.send", expect.anything());
  });

  it("never carries private matching preferences into a shareable action", async () => {
    stubRpcs();
    render(<CirclesView />);
    await openTray();
    await userEvent.click(screen.getByRole("button", { name: "More actions" }));
    const menu = screen.getByLabelText("Assistant action");
    await userEvent.selectOptions(menu, "match");
    await userEvent.type(screen.getByLabelText("Private instructions"), "private preference");
    await userEvent.selectOptions(menu, "brief");
    expect((screen.getByLabelText("Private instructions") as HTMLTextAreaElement).value).toBe("");
    await userEvent.click(screen.getByRole("button", { name: "Ask privately" }));
    expect(requestMock).toHaveBeenCalledWith(
      "circles.assistant.request",
      expect.objectContaining({
        scope: expect.objectContaining({ action: "brief", guidance: "" }),
      }),
    );
  });

  it("shows the explainer when circles are disabled", async () => {
    stubRpcs(false);
    render(<CirclesView />);
    expect(await screen.findByText(/Circles are off on this node/i)).toBeTruthy();
  });

  it("keeps unsent text in its own circle when switching", async () => {
    stubRpcs();
    const base = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((method: string, params?: unknown) =>
      method === "circles.list"
        ? Promise.resolve({ circles: [CIRCLE, { ...CIRCLE, circleId: "c2", name: "Trip" }] })
        : base(method, params),
    );
    render(<CirclesView />);
    const composer = () => screen.getByPlaceholderText(/Message the circle/) as HTMLTextAreaElement;
    await userEvent.type(await screen.findByPlaceholderText(/Message the circle/), "For class");
    await userEvent.click(screen.getByRole("button", { name: "Trip" }));
    expect(composer().value).toBe("");
    await userEvent.type(composer(), "For trip");
    await userEvent.click(screen.getByRole("button", { name: "Bio 204" }));
    expect(composer().value).toBe("For class");
    expect(requestMock).not.toHaveBeenCalledWith("circles.send", expect.anything());
  });

  it("only clears unread when chat has messages and the window is focused", async () => {
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    try {
      stubRpcs();
      const base = requestMock.getMockImplementation()!;
      requestMock.mockImplementation((method: string, params?: unknown) =>
        method === "circles.list"
          ? Promise.resolve({
              circles: [CIRCLE, { ...CIRCLE, circleId: "c2", name: "Trip", unread: 3 }],
            })
          : base(method, params),
      );
      render(<CirclesView />);
      await screen.findByText("hi from Maya");
      await userEvent.click(screen.getByRole("button", { name: /^chat$/i }));
      await userEvent.click(screen.getByRole("button", { name: "Bio 204" }));
      expect(requestMock).not.toHaveBeenCalledWith("circles.markRead", expect.anything());
      focus.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() =>
        expect(requestMock).toHaveBeenCalledWith("circles.markRead", { circleId: "c1" }),
      );
      expect(requestMock).not.toHaveBeenCalledWith("circles.markRead", { circleId: "c2" });
      expect(screen.getByRole("button", { name: "Trip, 3 unread" })).toBeTruthy();
    } finally {
      focus.mockRestore();
    }
  });

  it("shows the shared canvas alongside chat in wide windows", async () => {
    stubRpcs();
    render(<CirclesView />);
    // The Canvas panel is open on wide screens.
    expect(await screen.findByText("Study plan")).toBeTruthy();
    expect(screen.getByText("cover Krebs first")).toBeTruthy();
  });

  it("renders a Decision card with ONE vote surface (the live layer)", async () => {
    stubRpcs();
    render(<CirclesView />);
    // The decision renders with its question and its options. (§3.2.8: the
    // question may ALSO appear as a card chip in the chat strip — the card
    // title itself is the non-button occurrence.)
    const questionNodes = await screen.findAllByText("When do we review?");
    expect(questionNodes.some((n) => n.tagName !== "BUTTON")).toBe(true);
    // "Thu" appears as an option row AND inside the agent's pending
    // proposal — both are the same unified surface, so multiple is right.
    expect((await screen.findAllByText("Thu")).length).toBeGreaterThan(0);
    expect(screen.getByText("Fri")).toBeTruthy();
    // Maya's existing vote shows on the tally; there is no second poll UI.
    expect(screen.queryByText(/Publish my vote/i)).toBeNull();
    // One tap votes, through the unified move path.
    const voteButtons = screen.getAllByRole("button", { name: /^Vote$/ });
    await userEvent.click(voteButtons[voteButtons.length - 1] as HTMLElement); // Fri
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith(
        "circles.sandbox.move",
        expect.objectContaining({ cardId: "d1", kind: "vote", optionId: "opt-fri" }),
      ),
    );
  });

  it("assembles the study guide (C3): sections, contributions, gaps — and publishes mine", async () => {
    stubRpcs();
    render(<CirclesView />);
    // The guide renders its coverage, Maya's contribution, and the gap section.
    expect(await screen.findByText("Midterm 2 guide")).toBeTruthy();
    expect(screen.getByText(/1 of 2 sections covered/i)).toBeTruthy();
    expect(screen.getByText("glucose → 2 pyruvate, net 2 ATP + 2 NADH")).toBeTruthy();
    expect(screen.getByText("gap")).toBeTruthy(); // Krebs cycle has no contribution yet
    // Contribute my piece to the gap section and publish it.
    const addButtons = screen.getAllByRole("button", { name: /Add yours/i });
    await userEvent.click(addButtons[addButtons.length - 1]);
    await userEvent.type(screen.getByPlaceholderText(/Krebs cycle/), "8 steps, 2 turns");
    await userEvent.click(screen.getByRole("button", { name: /Publish my contribution/i }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith(
        "circles.canvas.slice",
        expect.objectContaining({
          cardId: "sg1",
          slot: sectionSlot("Krebs cycle"),
          value: "8 steps, 2 turns",
        }),
      ),
    );
  });

  it("Phase B: shows the agent draft privately and publishes the EDITED text on consent", async () => {
    stubRpcs();
    render(<CirclesView />);
    // The consent card sits behind the assistant, marked private.
    await openTray();
    expect(await screen.findByText(/Your agent drafted a reply/i)).toBeTruthy();
    // The chat tray AND the always-visible canvas can each surface the draft.
    expect(screen.getAllByText(/only you can see this/i).length).toBeGreaterThan(0);
    act(() =>
      useCirclesStore.setState((s) => ({
        assistantByCircle: {
          ...s.assistantByCircle,
          c1: { ...s.assistantByCircle.c1, scopedReview: true },
        },
      })),
    );
    const box = screen.getByDisplayValue("Thursday at 6 works for us.");
    // The human edits before approving — what they approved is what ships.
    await userEvent.clear(box);
    await userEvent.type(box, "Thursday at 7 works better.");
    await userEvent.click(screen.getByRole("button", { name: "Review before sharing" }));
    expect(requestMock).not.toHaveBeenCalledWith("circles.drafts.publish", expect.anything());
    await userEvent.click(screen.getByRole("button", { name: /Share with \d+ member/ }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.drafts.publish", {
        draftId: "dr1",
        text: "Thursday at 7 works better.",
        audience: ["ed25519:maya", "ed25519:self"],
      }),
    );
  });

  it("Phase B: discarding the draft never sends anything", async () => {
    stubRpcs();
    render(<CirclesView />);
    await openTray();
    await screen.findByText(/Your agent drafted a reply/i);
    await userEvent.click(screen.getByRole("button", { name: /^Discard$/ }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.drafts.discard", { draftId: "dr1" }),
    );
    expect(requestMock).not.toHaveBeenCalledWith("circles.drafts.publish", expect.anything());
    expect(requestMock).not.toHaveBeenCalledWith("circles.send", expect.anything());
  });

  it("surfaces agreement for a human to lock in once everyone voted the same way", async () => {
    stubRpcs();
    const base = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((method: string, params?: unknown) => {
      if (method !== "circles.sandbox.state") return base(method, params);
      return Promise.resolve({
        generationEnabled: true,
        practicePubkey: null,
        participation: null,
        thinkingCardIds: [],
        sessions: [
          {
            cardId: "d1",
            taskType: "negotiation",
            goal: "When do we review?",
            roundCap: 3,
            framedBy: "ed25519:maya",
            enrollments: [],
            speakers: ["ed25519:maya", "ed25519:self"],
            moves: [],
            options: [{ optionId: "opt-thu", label: "Thu", text: "", proposedBy: "ed25519:maya" }],
            votes: { "opt-thu": ["ed25519:maya", "ed25519:self"] },
            closed: null,
            currentRound: 0,
            status: "live",
            myTurn: false,
            waitingOn: [],
            lapsed: [],
            passesAt: null,
            noProgressAuthors: [],
            agreedOptionId: "opt-thu",
          },
        ],
      });
    });
    render(<CirclesView />);
    // Agreement is announced — and finishing it stays a human act.
    expect(await screen.findByText(/Everyone agrees/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Lock it in/i }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith(
        "circles.sandbox.close",
        expect.objectContaining({ cardId: "d1", reason: "done" }),
      ),
    );
  });

  it("per-line redact: a redacted draft line never publishes (mockup consent card)", async () => {
    stubRpcs();
    const base = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((method: string, params?: unknown) => {
      if (method !== "circles.drafts.list") return base(method, params);
      return Promise.resolve({
        drafts: [
          {
            draftId: "dr9",
            circleId: "c1",
            summonEnvelopeId: "env-summon",
            summonAuthorPubkey: "ed25519:maya",
            kind: "reply",
            targetCardId: null,
            targetSlot: null,
            content: "Thursday 7pm works.\nMy budget is $40 max.",
            createdAt: Date.now(),
          },
        ],
      });
    });
    render(<CirclesView />);
    await openTray();
    // Multi-line drafts get the line review, not the textarea.
    expect(await screen.findByText("My budget is $40 max.")).toBeTruthy();
    const redactButtons = screen.getAllByRole("button", { name: /^redact$/ });
    expect(redactButtons).toHaveLength(2);
    // Redact the budget line; it flips to a "share" (undo) chip.
    await userEvent.click(redactButtons[1] as HTMLElement);
    await userEvent.click(screen.getByRole("button", { name: "Close assistant" }));
    await openTray();
    expect(screen.getByRole("button", { name: /^share$/ })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Review before sharing" }));
    expect(requestMock).not.toHaveBeenCalledWith("circles.drafts.publish", expect.anything());
    await userEvent.click(screen.getByRole("button", { name: /Share with \d+ member/ }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.drafts.publish", {
        draftId: "dr9",
        text: "Thursday 7pm works.",
      }),
    );
  });

  it("shows the agent's proposal in the chat strip (§3.2.8) and adds it on tap", async () => {
    stubRpcs();
    render(<CirclesView />);
    await openTray();
    // §3.2.8: the proposal renders in the chat pane's live strip (chat is the
    // venue), chipped to its card, awaiting the tap…
    expect(await screen.findByText(/Your agent suggests/i)).toBeTruthy();
    // …and NOT as a second chat draft card (only dr1, the reply draft, is in chat).
    expect(screen.getAllByText(/Your agent drafted a reply/i)).toHaveLength(1);
    // The tap ships it through the same consent path as every draft.
    await userEvent.click(screen.getByRole("button", { name: /Add it/i }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.drafts.publish", {
        draftId: "dr2",
        text: "Thu",
      }),
    );
  });

  it("narrates a removal in the chat strip and undoes it by re-putting the body (§3.2.9)", async () => {
    stubRpcs();
    const base = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((method: string, params?: unknown) => {
      if (method !== "circles.canvas.list") return base(method, params);
      return Promise.resolve({
        cards: [],
        removed: [
          {
            cardId: "gone1",
            cardType: "note",
            title: "Venue shortlist",
            text: "Cabin A\nCabin B",
            removedBy: "ed25519:maya",
            removedAt: Date.now() - 60_000,
          },
        ],
      });
    });
    render(<CirclesView />);
    await openTray();
    // The removal is legible — named, attributed, in the chat strip…
    expect(await screen.findByText(/removed “Venue shortlist”/)).toBeTruthy();
    // …and reversible: Undo re-puts the tombstoned body under its original id.
    await userEvent.click(screen.getByRole("button", { name: /^Undo$/ }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith(
        "circles.canvas.put",
        expect.objectContaining({ cardId: "gone1", title: "Venue shortlist" }),
      ),
    );
  });

  it("B2: Ask my agent on a study section requests a slice draft for that slot", async () => {
    stubRpcs();
    render(<CirclesView />);
    await screen.findByText("Midterm 2 guide");
    // Exact-name match: the composer's "Ask my agent to draft a reply" button
    // must not be picked up here — we want the study SECTION's button.
    const askButtons = screen.getAllByRole("button", { name: "Ask my agent" });
    await userEvent.click(askButtons[0] as HTMLElement); // first study section
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.drafts.request", {
        circleId: "c1",
        cardId: "sg1",
        slot: sectionSlot("Glycolysis"),
      }),
    );
  });

  it("§5.6: you can set your OWN name (how friends see you) from the You row", async () => {
    localStorage.clear();
    stubRpcs();
    render(<CirclesView />);
    await userEvent.click(await screen.findByRole("button", { name: /^members$/i }));
    // The You row shows the name friends are introduced to you by.
    await waitFor(() =>
      expect(screen.getByText(/friends see you as Bitterbot agent/i)).toBeTruthy(),
    );
    // Editing yourself calls circles.self.setName (not a petname).
    await userEvent.click(screen.getByRole("button", { name: /Edit your name/i }));
    const input = screen.getByPlaceholderText(/Your name \(friends see this\)/i);
    await userEvent.clear(input);
    await userEvent.type(input, "Vic{Enter}");
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.self.setName", { name: "Vic" }),
    );
  });

  it("§5.6: a petname overrides the member's own name and prompts you to set one", async () => {
    localStorage.clear();
    stubRpcs();
    render(<CirclesView />);
    await userEvent.click(await screen.findByRole("button", { name: /^members$/i }));
    // Maya has no petname → she shows her self-asserted name with the nudge.
    await waitFor(() => expect(screen.getAllByText("Maya").length).toBeGreaterThan(0));
    expect(screen.getByText(/name only you see/i)).toBeTruthy();
    // The prompt's "Name Maya" (first match; the hover pencil shares the label)
    // opens an inline editor; save calls petname.set.
    await userEvent.click(screen.getAllByRole("button", { name: /Name Maya/i })[0] as HTMLElement);
    const input = screen.getByPlaceholderText("Maya");
    await userEvent.type(input, "Maya (lab partner){Enter}");
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.petname.set", {
        memberPubkey: "ed25519:maya",
        petname: "Maya (lab partner)",
      }),
    );
  });

  it("§5.6: renders a set petname over the self-asserted name, with a collision cue", async () => {
    localStorage.clear();
    requestMock.mockImplementation((method: string) => {
      switch (method) {
        case "circles.status":
          return Promise.resolve({ enabled: true, pubkey: "ed25519:self" });
        case "circles.list":
          return Promise.resolve({
            circles: [
              {
                ...CIRCLE,
                members: [
                  CIRCLE.members[0],
                  {
                    memberPubkey: "ed25519:maya",
                    displayName: "Maya",
                    petname: "Lab partner Maya",
                    unverified: false,
                    nameCollision: true,
                    role: "member",
                    isSelf: false,
                    lastSeenAt: Date.now(),
                    lastStatus: "online",
                  },
                ],
              },
            ],
          });
        default:
          return Promise.resolve({ messages: [], cards: [], drafts: [], pending: [] });
      }
    });
    render(<CirclesView />);
    await userEvent.click(await screen.findByRole("button", { name: /^members$/i }));
    // The private label shows as the name; her own name shows underneath.
    expect(await screen.findByText("Lab partner Maya")).toBeTruthy();
    expect(screen.getByText(/they call themselves Maya/i)).toBeTruthy();
    // Same-name collision surfaces the impersonation cue.
    expect(screen.getByLabelText("shared name")).toBeTruthy();
  });

  it("§5.5: a member can be removed node-locally (two-tap) via circles.member.remove", async () => {
    stubRpcs();
    render(<CirclesView />);
    await userEvent.click(await screen.findByRole("button", { name: /^members$/i }));
    // Roster is the right pane's default; there's a remove action on Maya (any
    // member may prune their own node), never on yourself.
    await waitFor(() => expect(screen.getAllByText("Maya").length).toBeGreaterThan(0));
    expect(screen.queryByRole("button", { name: /Remove You/i })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Remove Maya/i }));
    // Two-tap confirm before the RPC fires.
    expect(requestMock).not.toHaveBeenCalledWith("circles.member.remove", expect.anything());
    await userEvent.click(screen.getByRole("button", { name: /^Remove$/ }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.member.remove", {
        circleId: "c1",
        memberPubkey: "ed25519:maya",
      }),
    );
  });

  it("§5.3: shows the agent-write approval card; approve and reject hit the RPCs", async () => {
    stubRpcs();
    render(<CirclesView />);
    // Collapsed by default: the tray counts BOTH consent surfaces (po1 + dr1).
    expect(await screen.findByText(/Assistant · 3/)).toBeTruthy();
    await openTray();
    // The card previews exactly what the server will execute.
    expect(await screen.findByText(/Your agent wants to send/i)).toBeTruthy();
    expect(screen.getByText(/movie night at ours\?/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Approve & send/i }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.outbound.approve", { id: "po1" }),
    );
    // Reject path (card re-rendered from the stub after refresh).
    await userEvent.click(await screen.findByRole("button", { name: /^Reject$/ }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.outbound.reject", { id: "po1" }),
    );
  });

  it("Phase D: renders reaction chips and toggles my reaction via circles.react", async () => {
    stubRpcs();
    render(<CirclesView />);
    // Maya's 🎉 renders as a chip with its count…
    const chip = await screen.findByRole("button", { name: /🎉\s*1/ });
    // …and clicking it adds 🎉 to MY set (Maya's entry stays hers).
    await userEvent.click(chip);
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.react", {
        circleId: "c1",
        envelopeId: "env-m1",
        emojis: ["🎉"],
      }),
    );
  });

  it("Phase D: shows the pinned bar and unpins via circles.pin", async () => {
    stubRpcs();
    render(<CirclesView />);
    // The pinned bar counts the pin; expanding shows the message.
    await userEvent.click(await screen.findByRole("button", { name: /1 pinned message/i }));
    expect(screen.getAllByText(/hi from Maya/).length).toBeGreaterThan(1); // bar + row
    await userEvent.click(screen.getAllByRole("button", { name: /Message actions for Maya/ })[0]);
    await userEvent.click(await screen.findByRole("menuitem", { name: /Unpin message/i }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.pin", {
        circleId: "c1",
        envelopeId: "env-m1",
        pinned: false,
      }),
    );
  });

  it("Phase D: a frozen circle shows the fork evidence and unfreezes on confirm", async () => {
    requestMock.mockImplementation((method: string) => {
      switch (method) {
        case "circles.status":
          return Promise.resolve({ enabled: true, pubkey: "ed25519:self" });
        case "circles.list":
          return Promise.resolve({
            circles: [
              {
                ...CIRCLE,
                status: "frozen",
                freezeReason: JSON.stringify({
                  author_pubkey: "ed25519:maya",
                  seq: 7,
                  held_hash: "aaa",
                  offered_hash: "bbb",
                  detected_at: Date.now(),
                }),
              },
            ],
          });
        case "circles.unfreeze":
          return Promise.resolve({ ok: true });
        default:
          return Promise.resolve({ messages: [], cards: [], drafts: [] });
      }
    });
    render(<CirclesView />);
    // The banner names the forked member and the entry, and asks for review.
    expect(await screen.findByText(/This circle is frozen/i)).toBeTruthy();
    expect(screen.getByText(/entry #7/)).toBeTruthy();
    // Two-tap consent: review → confirm → RPC.
    await userEvent.click(screen.getByRole("button", { name: /Review & unfreeze/i }));
    await userEvent.click(screen.getByRole("button", { name: /Yes, unfreeze/i }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("circles.unfreeze", { circleId: "c1" }),
    );
  });

  it("starts a study guide from the composer via circles.canvas.put", async () => {
    stubRpcs();
    render(<CirclesView />);
    await userEvent.click(await screen.findByRole("button", { name: /Guide/ }));
    await userEvent.type(screen.getByPlaceholderText(/Study guide title/i), "CHEM final");
    await userEvent.type(screen.getByPlaceholderText(/Sections, one per line/i), "Acids\nBases");
    await userEvent.click(screen.getByRole("button", { name: /Start guide/i }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith(
        "circles.canvas.put",
        expect.objectContaining({
          circleId: "c1",
          cardType: "study",
          title: "CHEM final",
          text: "Acids\nBases",
        }),
      ),
    );
  });
});
