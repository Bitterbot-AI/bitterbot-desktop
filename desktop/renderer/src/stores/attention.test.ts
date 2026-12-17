import { it, expect, vi, beforeEach } from "vitest";
import { attentionItems, watchJobFailures } from "./attention";
import { useCronStore } from "./cron-store";
import { useGatewayStore } from "./gateway-store";
const job = {
  id: "job",
  schedule: "0",
  text: "report",
  enabled: true,
  lastRunStatus: "error" as const,
};
beforeEach(() => {
  useCronStore.setState(useCronStore.getInitialState());
  useGatewayStore.setState({
    ...useGatewayStore.getInitialState(),
    status: "connected",
    hello: { type: "hello-ok", protocol: 3, features: { methods: ["cron.list"] } },
  });
});
it("groups interrupted work without counting the same lost send twice", () => {
  const visible = attentionItems(
    [
      {
        id: "r",
        session: "one",
        text: "secret",
        status: "unknown",
        project: null,
        model: "",
        attachments: [],
      },
    ],
    {
      one: { id: "r", status: "Check history" },
      two: { id: "done", status: "Finished" },
      three: { id: "busy", status: "Working" },
      four: { id: "err", status: "Failed" },
      five: { id: "stop", status: "Stopped" },
    },
    [job, { ...job, id: "healthy", lastRunStatus: "ok" }],
  );
  expect(visible.map((x) => x.id)).toEqual(["delivery:r", "run:done", "run:err", "job:job"]);
  expect(JSON.stringify(visible)).not.toContain("secret");
});
it("keeps a newer successful event when the initial list arrives late", async () => {
  const request = vi.fn().mockResolvedValue({ jobs: [job] });
  useGatewayStore.setState({ request });
  const stop = watchJobFailures();
  for (const listener of useGatewayStore.getState().eventListeners)
    listener({ type: "event", event: "cron", payload: { job: { ...job, lastRunStatus: "ok" } } });
  await Promise.resolve();
  expect(useCronStore.getState().jobs[0].lastRunStatus).toBe("ok");
  stop?.();
});
it("does not repopulate the scheduler after leaving a gateway", async () => {
  useGatewayStore.setState({ request: vi.fn().mockResolvedValue({ jobs: [job] }) });
  watchJobFailures()?.();
  await Promise.resolve();
  expect(useCronStore.getState().jobs).toEqual([]);
});
