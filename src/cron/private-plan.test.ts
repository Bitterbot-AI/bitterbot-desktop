import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { CronEngine } from "./engine.js";
import { privatePlan } from "./private-plan.js";
const input = {
  requestId: "test-weekly-draft",
  text: "Write a weekly report",
  schedule: "0 9 * * 1",
  tz: "America/New_York",
};
it("keeps Monday 9AM across a DST change and rejects bad zones and schedules", () => {
  const planned = privatePlan(input, false, Date.parse("2026-03-01T18:00:00Z"));
  expect(planned.times.map((ms) => new Date(ms).toISOString())).toEqual([
    "2026-03-02T14:00:00.000Z",
    "2026-03-09T13:00:00.000Z",
    "2026-03-16T13:00:00.000Z",
  ]);
  expect(() => privatePlan({ ...input, tz: "invalid" })).toThrow();
  expect(() => privatePlan({ ...input, schedule: "oops" })).toThrow();
});
it("coalesces a lost acknowledgment, survives a failed run and restart with identical private scope", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "bb-private-"));
  const isolated = vi.fn().mockRejectedValueOnce(Error("offline")).mockResolvedValue(undefined);
  const options = { storePath: path.join(dir, "jobs.json"), runners: { isolated }, tickMs: 600000 };
  const { job } = privatePlan(input);
  let engine = new CronEngine(options);
  try {
    await engine.start();
    await Promise.all([engine.createPrivate(job), engine.createPrivate(job)]);
    expect(engine.listJobs()).toHaveLength(1);
    const failed = await engine.runJob(job.jobId);
    expect(failed).toMatchObject({ status: "error", version: job.privateVersion });
    await engine.stop();
    engine = new CronEngine(options);
    await engine.start();
    const prior = await engine.createPrivate(privatePlan(input).job);
    expect(prior.lastRunStatus).toBe("error");
    await expect(
      engine.createPrivate(privatePlan({ ...input, text: "changed" }).job),
    ).rejects.toThrow(/different job/);
    await expect(engine.upsertJob({ ...prior, delivery: { mode: "announce" } })).rejects.toThrow();
    await expect(engine.upsertJob({ ...prior, privateVersion: undefined })).rejects.toThrow();
    expect(await engine.runJob(job.jobId)).toMatchObject({
      status: "ok",
      version: job.privateVersion,
    });
    expect(isolated).toHaveBeenCalledTimes(2);
    for (const [run] of isolated.mock.calls)
      expect(run).toMatchObject({
        delivery: { mode: "none" },
        notify: false,
        sessionTarget: "isolated",
        privateVersion: job.privateVersion,
      });
  } finally {
    await engine.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
