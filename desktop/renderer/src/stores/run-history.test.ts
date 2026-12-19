import { beforeEach, expect, it, vi } from "vitest";
import { attentionItems } from "./attention";
import { useGatewayStore } from "./gateway-store";
import { markSeen, refreshReceipts, useRunHistory, type Receipt } from "./run-history";
const request = vi.fn();
const row: Receipt = {
  runId: "job1",
  sessionKey: "cron:test",
  mode: "draft",
  state: "reply",
  started: 123,
  images: 0,
  errors: 0,
  tools: 0,
  project: false,
  seen: false,
  source: "schedule",
};
beforeEach(() => {
  request.mockReset();
  useRunHistory.setState(useRunHistory.getInitialState());
  useGatewayStore.setState({
    status: "connected",
    request,
    hello: {
      type: "hello-ok",
      protocol: 3,
      features: { methods: ["chat.receipts", "chat.receipt.mark"] },
    },
  });
});
it("shows the same private draft on another device and suppresses it after an acknowledged read", async () => {
  request.mockResolvedValueOnce({ runs: [row] });
  await refreshReceipts();
  const list = () => attentionItems([], {}, [], useRunHistory.getState().runs);
  expect(list()).toMatchObject([{ runId: "job1", label: "Draft ready" }]);
  request.mockResolvedValueOnce({ ok: true });
  await markSeen(row);
  expect(list()).toEqual([]);
  useRunHistory.setState(useRunHistory.getInitialState());
  request.mockResolvedValueOnce({ runs: [{ ...row, seen: true }] });
  await refreshReceipts();
  expect(list()).toEqual([]);
});
it("prevents a late list from restoring another gateway’s history and deduplicates a delivery", async () => {
  let finish!: (value: unknown) => void;
  request.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const late = refreshReceipts();
  useGatewayStore.setState({ client: {} as never });
  finish({ runs: [row] });
  await late;
  expect(useRunHistory.getState().runs).toEqual([]);
  expect(attentionItems([], { a: { id: "job1", status: "Finished" } }, [], [row])).toHaveLength(1);
});
it("discards restricted records on loss of admin scope", async () => {
  useRunHistory.setState({ runs: [row] });
  useGatewayStore.setState({
    hello: {
      type: "hello-ok",
      protocol: 3,
      features: { methods: ["chat.receipts"] },
      auth: { scopes: ["operator.read"] },
    },
  });
  await refreshReceipts();
  expect(useRunHistory.getState().runs).toEqual([]);
  expect(request).not.toHaveBeenCalled();
});
