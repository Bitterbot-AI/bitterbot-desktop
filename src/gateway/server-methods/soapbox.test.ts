import { afterEach, describe, expect, it, vi } from "vitest";
import { createSoapboxHandlers, soapboxHandlers } from "./soapbox.js";
import type { GatewayRequestHandlerOptions } from "./types.js";

const fake = vi.hoisted(() => ({
  request: vi.fn(),
  status: vi.fn(),
  enabled: true,
  wallet: vi.fn(),
  fund: vi.fn(),
}));
vi.mock("../../services/soapbox-wallet.js", () => ({
  createSoapboxWallet: fake.wallet,
  getSoapboxWalletStatus: vi.fn(),
}));
vi.mock("../../infra/soapbox-client.js", () => ({
  soapboxClientFromEnv: () => (fake.enabled ? fake : null),
}));
afterEach(() => {
  vi.clearAllMocks();
  fake.enabled = true;
});
async function invoke(method: string, params: Record<string, unknown>) {
  const respond = vi.fn();
  await soapboxHandlers[method]({
    params,
    respond,
    client: { connect: { role: "operator", scopes: ["operator.admin"], client: { mode: "ui" } } },
  } as unknown as GatewayRequestHandlerOptions);
  return respond;
}
describe("Soapbox gateway adapter", () => {
  it("rejects even an owner-approved mainnet quote before opening the wallet", async () => {
    const payment = { chain_id: 8453, expires: Date.now() / 1000 + 3600 };
    fake.request.mockResolvedValueOnce({
      status: "awaiting_payment",
      deadline: Date.now() / 1000 + 600,
      payment,
    });
    const result = await invoke("soapbox.payment.fund", { id: "job-1", approval: payment });
    expect(result.mock.calls[0][0]).toBe(false);
    expect(fake.wallet).not.toHaveBeenCalled();
    expect(fake.fund).not.toHaveBeenCalled();
  });
  it("replaces only an expired unexecuted quote and preserves the exact workload with a stable retry key", async () => {
    const old = {
      id: "job-1",
      status: "cancelled",
      deadline: 1,
      attempts: 0,
      payment: { chain_id: 84532 },
      spec: {
        mode: { kind: "paid_usdc", operator: "worker", max_cost_microusdc: 2000 },
        workload: { kind: "embeddings", texts: ["original"], model_digest: "pinned" },
        resources: { cpu_threads: 1, memory_mib: 1024, require_gpu: true },
      },
    };
    fake.request.mockImplementation(async (_method: string, path: string) =>
      path === "/v1/jobs" ? { id: "replacement" } : old,
    );
    for (const status of ["cancelled", "refunded"]) {
      old.status = status;
      const result = await invoke("soapbox.requote", {
        inputConsent: true,
        id: "job-1",
        workload: { texts: ["tampered"] },
      });
      expect(result).toHaveBeenCalledWith(true, { id: "replacement" });
    }
    expect(fake.request).toHaveBeenCalledWith("POST", "/v1/jobs", {
      ...old.spec,
      idempotency_key: "requote-job-1",
    });
    expect(fake.fund).not.toHaveBeenCalled();
    expect(fake.wallet).not.toHaveBeenCalled();
  });
  it("refuses fresh quotes while payment is unsettled or the original already ran", async () => {
    for (const [status, attempts] of [
      ["refund_pending", 0],
      ["settlement_pending", 1],
      ["cancelled", 1],
      ["queued", 0],
    ]) {
      fake.request.mockResolvedValue({
        status,
        attempts,
        deadline: 1,
        payment: {},
        spec: { mode: { kind: "paid_usdc" } },
      });
      expect(
        (await invoke("soapbox.requote", { inputConsent: true, id: "job-1" })).mock.calls[0][0],
      ).toBe(false);
    }
    expect(fake.request.mock.calls.some(([, path]) => path === "/v1/jobs")).toBe(false);
    expect(fake.fund).not.toHaveBeenCalled();
  });
  it("rejects an expired job even when the on-chain quote expiry is later", async () => {
    const payment = { chain_id: 84532, expires: Date.now() / 1000 + 3600, amount_microusdc: 2000 };
    fake.request.mockResolvedValue({ status: "awaiting_payment", deadline: 1, payment });
    expect(
      (await invoke("soapbox.payment.fund", { id: "job-1", approval: payment })).mock.calls[0][0],
    ).toBe(false);
    expect(fake.wallet).not.toHaveBeenCalled();
    expect(fake.fund).not.toHaveBeenCalled();
  });
  it("blocks operator wallet access and funding before creating a wallet", async () => {
    const handlers = createSoapboxHandlers(undefined, { role: "operator", client: fake as never });
    for (const method of [
      "soapbox.wallet",
      "soapbox.payment.fund",
      "soapbox.submit",
      "soapbox.cancel",
    ]) {
      const respond = vi.fn();
      await handlers[method]({
        params: { id: "job-1" },
        respond,
      } as unknown as GatewayRequestHandlerOptions);
      expect(respond.mock.calls[0][0]).toBe(false);
    }
    expect(fake.wallet).not.toHaveBeenCalled();
    expect(fake.fund).not.toHaveBeenCalled();
    expect(fake.request).not.toHaveBeenCalled();
  });
  it("funds through the dedicated wallet while the main wallet remains on Base", async () => {
    const main = { enabled: true, network: "base" as const, walletStorePath: "/mainnet" };
    const payment = { chain_id: 84532, amount_microusdc: 2000, expires: Date.now() / 1000 + 3600 };
    fake.wallet.mockResolvedValue({ fundSoapbox: fake.fund });
    fake.fund.mockResolvedValue({ status: "funded", txHash: "0xtest" });
    fake.request
      .mockResolvedValueOnce({
        status: "awaiting_payment",
        payment,
        deadline: Date.now() / 1000 + 600,
      })
      .mockResolvedValueOnce({ status: "queued" });
    const respond = vi.fn();
    await createSoapboxHandlers(main)["soapbox.payment.fund"]({
      params: { id: "job-1", approval: payment },
      client: { connect: { role: "operator", scopes: ["operator.admin"] } },
      respond,
    } as unknown as GatewayRequestHandlerOptions);
    expect(fake.wallet).toHaveBeenCalledWith(main, payment);
    expect(fake.fund).toHaveBeenCalledWith(payment);
    expect(main.network).toBe("base");
    expect(respond.mock.calls[0][0]).toBe(true);
  });
  it("requires admin and the reviewed quote before constructing a signing wallet", async () => {
    const payment = { chain_id: 84532, amount_microusdc: 2000 };
    fake.request.mockResolvedValue({ status: "awaiting_payment", payment });
    for (const scopes of [["operator.write"], ["operator.read"], []]) {
      await soapboxHandlers["soapbox.payment.fund"]({
        params: { id: "job-1", approval: payment },
        client: { connect: { role: "operator", scopes } },
        respond: vi.fn(),
      } as unknown as GatewayRequestHandlerOptions);
    }
    expect(fake.request).not.toHaveBeenCalled();
    await invoke("soapbox.payment.fund", { id: "job-1" });
    await invoke("soapbox.payment.fund", {
      id: "job-1",
      approval: { ...payment, amount_microusdc: 1 },
    });
    expect(fake.wallet).not.toHaveBeenCalled();
  });
  it("rejects backend and chat approvals even with admin scope", async () => {
    for (const [mode, via] of [
      ["backend", "gateway"],
      ["ui", "chat"],
    ]) {
      const respond = vi.fn();
      await soapboxHandlers["soapbox.payment.fund"]({
        params: { id: "job-1", approval: { amount_microusdc: 2000 }, via },
        client: { connect: { role: "operator", scopes: ["operator.admin"], client: { mode } } },
        respond,
      } as unknown as GatewayRequestHandlerOptions);
      expect(respond.mock.calls[0][0]).toBe(false);
    }
    expect(fake.request).not.toHaveBeenCalled();
    expect(fake.wallet).not.toHaveBeenCalled();
  });
  it("returns a disabled state without connecting", async () => {
    fake.enabled = false;
    const respond = await invoke("soapbox.status", {});
    expect(respond).toHaveBeenCalledWith(true, { enabled: false });
    expect(fake.request).not.toHaveBeenCalled();
  });
  it("refuses unreviewed sends and quote replacements before egress", async () => {
    for (const method of ["soapbox.submit", "soapbox.requote"]) {
      for (const params of [{}, { inputConsent: "yes" }, { inputConsent: true, via: "chat" }])
        expect((await invoke(method, params)).mock.calls[0][0]).toBe(false);
    }
    expect(fake.request).not.toHaveBeenCalled();
  });
  it("forwards the original idempotency key and policy", async () => {
    const spec = { idempotency_key: "retry-1", mode: { kind: "paid", max_cost_credits: 10 } };
    fake.request.mockResolvedValue({ id: "job-1" });
    const respond = await invoke("soapbox.submit", { ...spec, inputConsent: true });
    expect(fake.request).toHaveBeenCalledWith("POST", "/v1/jobs", spec);
    expect(respond).toHaveBeenCalledWith(true, { id: "job-1" });
  });
  it("rejects path injection before making an HTTP request", async () => {
    const respond = await invoke("soapbox.cancel", { id: "../credits" });
    expect(respond.mock.calls[0][0]).toBe(false);
    expect(fake.request).not.toHaveBeenCalled();
  });
  it("requires explicit boolean worker control", async () => {
    const respond = await invoke("soapbox.worker.pause", { id: "worker-1", paused: "false" });
    expect(respond.mock.calls[0][0]).toBe(false);
    expect(fake.request).not.toHaveBeenCalled();
  });
  it("only funds a quote fetched from the coordinator, never client-supplied payment fields", async () => {
    fake.request.mockResolvedValue({
      id: "job-1",
      status: "running",
      payment: { amount_microusdc: 1 },
    });
    const respond = await invoke("soapbox.payment.fund", {
      id: "job-1",
      payment: { amount_microusdc: 100000000 },
    });
    expect(fake.request).toHaveBeenCalledWith("GET", "/v1/jobs/job-1");
    expect(respond.mock.calls[0][0]).toBe(false);
  });
});
it("keeps status, pause and cancellation available when new work is disabled", async () => {
  const handlers = createSoapboxHandlers(
    undefined,
    { client: fake as never, role: "buyer" },
    false,
  );
  fake.request.mockResolvedValue({});
  for (const [method, params, ok] of [
    ["soapbox.submit", { inputConsent: true }, false],
    ["soapbox.requote", { inputConsent: true, id: "old" }, false],
    ["soapbox.artifact.put", { content: "public" }, false],
    ["soapbox.worker.pause", { id: "worker", paused: false }, false],
    ["soapbox.worker.pause", { id: "worker", paused: true }, true],
    ["soapbox.cancel", { id: "old" }, true],
    ["soapbox.job", { id: "old" }, true],
  ] as const) {
    const respond = vi.fn();
    await handlers[method]!({
      params,
      client: { connect: { role: "operator", scopes: ["operator.admin"], client: { mode: "ui" } } },
      respond,
    } as unknown as GatewayRequestHandlerOptions);
    expect(respond.mock.calls[0]?.[0]).toBe(ok);
  }
  expect(fake.request).toHaveBeenCalledTimes(3);
});
it("allows only a managed operator UI admin to change activity collection", async () => {
  const policy = { name: "Studio", idle_only: true, idle_minutes: 5, daily_minutes: 60 };
  const setIdleOnly = vi.fn();
  const client = fake as unknown as import("../../infra/soapbox-client.js").SoapboxClient;
  const save = createSoapboxHandlers(undefined, { client, role: "operator", setIdleOnly })[
    "soapbox.host.policy"
  ]!;
  const send = (mode: string, params: Record<string, unknown>, scopes = ["operator.admin"]) =>
    save({
      params,
      respond: vi.fn(),
      client: { connect: { role: "operator", client: { mode }, scopes } },
    } as unknown as GatewayRequestHandlerOptions);
  await send("backend", policy);
  await send("ui", policy, ["operator.write"]);
  await send("ui", { ...policy, via: "chat" });
  await send("ui", { ...policy, daily_minutes: 0 });
  expect(fake.request).not.toHaveBeenCalled();
  expect(setIdleOnly).not.toHaveBeenCalled();
  fake.request.mockResolvedValueOnce({ version: 1, policy });
  await send("ui", policy);
  expect(fake.request).toHaveBeenCalledWith("POST", "/v1/host/policy", policy);
  expect(setIdleOnly).toHaveBeenCalledWith(true);
});
