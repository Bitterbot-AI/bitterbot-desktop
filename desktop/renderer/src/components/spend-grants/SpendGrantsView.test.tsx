import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSpendGrantsStore } from "../../stores/spend-grants-store";
import { SpendGrantsView } from "./SpendGrantsView";

const requestMock = vi.fn();
const { passkeyCeremony } = vi.hoisted(() => ({ passkeyCeremony: vi.fn(async () => true) }));

vi.mock("../../stores/gateway-store", () => ({
  useGatewayStore: (selector: (state: unknown) => unknown) =>
    selector({ request: requestMock, status: "connected" }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../../lib/step-up", () => ({ passkeyCeremony }));

/** Configure the gateway RPC mock with a given approval + step-up threshold. */
function setupGateway(opts: { approvals?: (typeof approval)[]; stepUpThresholdUsd?: number }) {
  requestMock.mockImplementation((method: string) => {
    if (method === "spendGrant.list") return Promise.resolve({ grants: [grantRow] });
    if (method === "spendGrant.approvals")
      return Promise.resolve({ approvals: opts.approvals ?? [approval] });
    if (method === "config.get") {
      return Promise.resolve({
        config: {
          a2a: {
            payment: {
              consent: { grantsRequired: true },
              ...(opts.stepUpThresholdUsd !== undefined
                ? { escalation: { stepUpThresholdUsd: opts.stepUpThresholdUsd } }
                : {}),
            },
          },
        },
      });
    }
    return Promise.resolve({ ok: true });
  });
}

const PAYEE = "0x00000000000000000000000000000000000000aa";
const grantRow = {
  grant_id: "grant:abc",
  owner_pubkey: "ed25519:00",
  scope: { allowed_payees: [PAYEE] },
  allowance: { amount: "5", currency: "USDC" },
  period_seconds: 86_400,
  iat: 1,
  exp: 9_999_999_999,
  revokedAt: null,
};
const approval = {
  approvalId: "approval:xyz",
  payee: PAYEE,
  amountUsd: 0.5,
  reason: "A2A task at https://peer.example",
  status: "pending" as const,
  createdAt: Date.now(),
  resolvedAt: null,
  grantId: null,
};

const bigApproval = { ...approval, approvalId: "approval:big", amountUsd: 2.0 };

beforeEach(() => {
  requestMock.mockReset();
  passkeyCeremony.mockReset();
  passkeyCeremony.mockResolvedValue(true);
  try {
    localStorage.clear();
  } catch {
    /* jsdom localStorage */
  }
  useSpendGrantsStore.setState({
    grants: [],
    approvals: [],
    grantsRequired: false,
    stepUpThresholdUsd: null,
    loading: false,
    error: null,
  });
  requestMock.mockImplementation((method: string) => {
    if (method === "spendGrant.list") return Promise.resolve({ grants: [grantRow] });
    if (method === "spendGrant.approvals") return Promise.resolve({ approvals: [approval] });
    if (method === "config.get") {
      return Promise.resolve({
        config: { a2a: { payment: { consent: { grantsRequired: true } } } },
      });
    }
    return Promise.resolve({ ok: true });
  });
});

describe("SpendGrantsView", () => {
  it("shows pending approvals and one-tap approve calls spendGrant.approve", async () => {
    const user = userEvent.setup();
    render(<SpendGrantsView />);
    await waitFor(() => expect(screen.getByText(/Awaiting your approval/i)).toBeTruthy());
    expect(screen.getByText("$0.50")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /approve/i }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("spendGrant.approve", {
        approvalId: "approval:xyz",
        expectedAmountUsd: approval.amountUsd,
        expectedPayee: approval.payee,
      }),
    );
  });

  it("lists active grants and revoke calls spendGrant.revoke", async () => {
    const user = userEvent.setup();
    render(<SpendGrantsView />);
    await waitFor(() => expect(screen.getByText(/\$5\.00/)).toBeTruthy());
    await user.click(screen.getByRole("button", { name: /revoke/i }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("spendGrant.revoke", { grantId: "grant:abc" }),
    );
  });

  it("reflects the grantsRequired flag from config", async () => {
    render(<SpendGrantsView />);
    await waitFor(() => expect(screen.getByText(/Grants required/i)).toBeTruthy());
  });

  it("requires a passkey step-up for an approval at/above the threshold", async () => {
    const user = userEvent.setup();
    setupGateway({ approvals: [bigApproval], stepUpThresholdUsd: 1 });
    passkeyCeremony.mockResolvedValue(true);
    render(<SpendGrantsView />);
    await waitFor(() => expect(screen.getByText("$2.00")).toBeTruthy());

    await user.click(screen.getByRole("button", { name: /approve/i }));
    // The passkey ceremony runs, then approve fires with the recorded method.
    await waitFor(() => expect(passkeyCeremony).toHaveBeenCalled());
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("spendGrant.approve", {
        approvalId: "approval:big",
        expectedAmountUsd: bigApproval.amountUsd,
        expectedPayee: bigApproval.payee,
        confirmation: "passkey",
      }),
    );
  });

  it("falls back to a typed confirmation when no passkey is available", async () => {
    const user = userEvent.setup();
    setupGateway({ approvals: [bigApproval], stepUpThresholdUsd: 1 });
    passkeyCeremony.mockResolvedValue(false);
    render(<SpendGrantsView />);
    await waitFor(() => expect(screen.getByText("$2.00")).toBeTruthy());

    await user.click(screen.getByRole("button", { name: /approve/i }));
    // Passkey failed => typed fallback appears.
    const input = await screen.findByPlaceholderText("APPROVE");
    await user.type(input, "APPROVE");
    await user.click(screen.getByRole("button", { name: /confirm/i }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("spendGrant.approve", {
        approvalId: "approval:big",
        expectedAmountUsd: bigApproval.amountUsd,
        expectedPayee: bigApproval.payee,
        confirmation: "typed",
      }),
    );
  });

  it("does not require step-up below the threshold (one-tap)", async () => {
    const user = userEvent.setup();
    setupGateway({ approvals: [approval], stepUpThresholdUsd: 1 }); // amount 0.5 < 1
    render(<SpendGrantsView />);
    await waitFor(() => expect(screen.getByText("$0.50")).toBeTruthy());

    await user.click(screen.getByRole("button", { name: /approve/i }));
    await waitFor(() =>
      expect(requestMock).toHaveBeenCalledWith("spendGrant.approve", {
        approvalId: "approval:xyz",
        expectedAmountUsd: approval.amountUsd,
        expectedPayee: approval.payee,
      }),
    );
    expect(passkeyCeremony).not.toHaveBeenCalled();
  });

  it("cancelling the step-up does not approve", async () => {
    const user = userEvent.setup();
    setupGateway({ approvals: [bigApproval], stepUpThresholdUsd: 1 });
    passkeyCeremony.mockResolvedValue(false);
    render(<SpendGrantsView />);
    await waitFor(() => expect(screen.getByText("$2.00")).toBeTruthy());

    await user.click(screen.getByRole("button", { name: /approve/i }));
    await screen.findByPlaceholderText("APPROVE"); // modal open (typed phase)
    await user.click(screen.getByRole("button", { name: /cancel/i }));
    // No approve RPC was sent.
    expect(requestMock.mock.calls.find((c) => c[0] === "spendGrant.approve")).toBeUndefined();
  });

  it("offers first-run safe defaults and applies both flags in one click (D-4)", async () => {
    const user = userEvent.setup();
    requestMock.mockImplementation((method: string) => {
      if (method === "spendGrant.list") return Promise.resolve({ grants: [] });
      if (method === "spendGrant.approvals") return Promise.resolve({ approvals: [] });
      if (method === "config.get") return Promise.resolve({ config: {}, baseHash: "h1" });
      return Promise.resolve({ ok: true });
    });
    render(<SpendGrantsView />);
    await waitFor(() => expect(screen.getByText(/Start safe/i)).toBeTruthy());

    await user.click(screen.getByRole("button", { name: /apply safe defaults/i }));
    await waitFor(() => {
      const call = requestMock.mock.calls.find((c) => c[0] === "config.patch");
      expect(call).toBeTruthy();
      const patch = JSON.parse((call![1] as { raw: string }).raw);
      expect(patch.a2a.payment.consent.grantsRequired).toBe(true);
      expect(patch.a2a.payment.escalation.stepUpThresholdUsd).toBe(5);
    });
  });

  it("does not show first-run defaults once policy is configured", async () => {
    // Default beforeEach mock: a grant exists and grantsRequired is on.
    render(<SpendGrantsView />);
    await waitFor(() => expect(screen.getByText(/Grants required/i)).toBeTruthy());
    expect(screen.queryByText(/Start safe/i)).toBeNull();
  });

  it("retains an unconfirmed grant with one inline warning", async () => {
    const handler = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((method: string) =>
      method === "spendGrant.set" ? Promise.reject(new Error("no reply")) : handler(method),
    );
    vi.mocked(toast.error).mockClear();
    render(<SpendGrantsView />);
    const input = await screen.findByPlaceholderText(/5\.00/);
    fireEvent.change(input, { target: { value: "4" } });
    fireEvent.click(screen.getByLabelText(/allow any payee/i));
    fireEvent.submit(input.closest("form")!);
    fireEvent.click(screen.getByRole("button", { name: /Create Grant/i }));
    expect((await screen.findByRole("alert")).textContent).toContain("Check active grants");
    expect((input as HTMLInputElement).value).toBe("4");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("requires an explicit wildcard and review before signing", async () => {
    render(<SpendGrantsView />);
    const input = await screen.findByPlaceholderText(/5\.00/);
    fireEvent.change(input, { target: { value: "10" } });
    fireEvent.submit(input.closest("form")!);
    expect(requestMock.mock.calls.some(([m]) => m === "spendGrant.set")).toBe(false);
    fireEvent.click(screen.getByLabelText(/allow any payee/i));
    expect(
      (screen.getByRole("button", { name: /Review grant/i }) as HTMLButtonElement).disabled,
    ).toBe(false);
    fireEvent.submit(input.closest("form")!);
    expect(screen.getByText(/Any current or future payee/i)).toBeTruthy();
    fireEvent.change(input, { target: { value: "11" } });
    expect(screen.queryByRole("button", { name: /Create Grant/i })).toBeNull();
    expect(
      (screen.getByRole("button", { name: /Review grant/i }) as HTMLButtonElement).disabled,
    ).toBe(false);
    fireEvent.submit(input.closest("form")!);
    fireEvent.click(screen.getByRole("button", { name: /Create Grant/i }));

    await waitFor(() => {
      const call = requestMock.mock.calls.find((c) => c[0] === "spendGrant.set");
      expect(call).toBeTruthy();
      const params = call![1] as { allowanceUsd: number; payees: string[]; periodSeconds: number };
      expect(params.allowanceUsd).toBe(11);
      expect(params.payees).toEqual(["*"]);
      expect(params.periodSeconds).toBe(86_400);
    });
  });
});

it.each(["spendGrant.list", "spendGrant.approvals", "config.get"])(
  "requires complete data when %s is unavailable and recovers on retry",
  async (missing) => {
    const handler = requestMock.getMockImplementation()!;
    requestMock.mockImplementation((method: string) =>
      method === missing ? Promise.reject(new Error("unavailable")) : handler(method),
    );
    render(<SpendGrantsView />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("Start safe")).toBeNull();
    expect(screen.queryByRole("button", { name: /approve/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /create grant/i })).toBeNull();
    setupGateway({});
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: /approve/i })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  },
);

it("ignores passkey completion after the confirmation has closed", async () => {
  setupGateway({ approvals: [bigApproval], stepUpThresholdUsd: 1 });
  let finish!: (answer: boolean) => void;
  const response = new Promise<boolean>((resolve) => {
    finish = resolve;
  });
  passkeyCeremony.mockReturnValueOnce(response);
  render(<SpendGrantsView />);
  await userEvent.click(await screen.findByRole("button", { name: /approve/i }));
  expect(await screen.findByRole("dialog")).toBeTruthy();
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await act(async () => {
    finish(true);
    await response;
  });
  expect(requestMock).not.toHaveBeenCalledWith("spendGrant.approve", expect.anything());
});
