import { afterEach, expect, it, vi } from "vitest";
import { ComputeMeshStore, type MeshBatch } from "./mesh-store.js";

afterEach(() => vi.useRealTimers());

const batch = (over: Partial<MeshBatch> = {}): MeshBatch => ({
  id: "b1",
  intent: "i1",
  createdAt: 1_000,
  status: "running",
  mode: "private",
  scope: "circle",
  kind: "sha256",
  inputs: ["a"],
  result: null,
  peers: [],
  shards: [],
  ...over,
});

it("stamps finishedAt once, when a batch first reaches a terminal status", () => {
  vi.useFakeTimers();
  const db = new ComputeMeshStore(":memory:");
  vi.setSystemTime(5_000);
  db.saveBatch(batch());
  expect(db.batch("b1")?.finishedAt).toBeUndefined();

  vi.setSystemTime(6_000);
  db.saveBatch(batch({ status: "cancelling" }));
  expect(db.batch("b1")?.finishedAt).toBeUndefined();

  vi.setSystemTime(9_000);
  const done = { ...db.batch("b1")!, status: "succeeded" as const };
  db.saveBatch(done);
  expect(db.batch("b1")?.finishedAt).toBe(9_000);

  // Later saves of the stored batch keep the original end time.
  vi.setSystemTime(20_000);
  db.saveBatch(db.batch("b1")!);
  expect(db.batch("b1")?.finishedAt).toBe(9_000);
});

it.each(["failed", "cancelled"] as const)("stamps finishedAt for %s batches", (status) => {
  vi.useFakeTimers();
  vi.setSystemTime(7_000);
  const db = new ComputeMeshStore(":memory:");
  db.saveBatch(batch({ status }));
  expect(db.batch("b1")?.finishedAt).toBe(7_000);
});
