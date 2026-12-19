import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it, vi } from "vitest";
import { ComputeMeshService } from "./mesh-service.js";
import { ComputeMeshStore, type MeshBatch } from "./mesh-store.js";
import { advanceBatch } from "./mesh-work.js";
// Isolate two worker fixtures on different loopback ports. Mock the wire adapter only.
async function operator() {
  const id = randomUUID();
  const inputs: string[] = [];
  let available = true;
  const server = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/compute/v1/access")
      return res.end(JSON.stringify({ pools: ["team"], projects: [] }));
    let body = "";
    for await (const chunk of req) body += String(chunk);
    const data = JSON.parse(body);
    if (req.url === "/compute/v1/submit") {
      inputs.push(...data.spec.workload.texts);
      return res.end(JSON.stringify({ id }));
    }
    if (!available || req.url !== "/compute/v1/job" || data.id !== id) {
      res.statusCode = 503;
      return res.end("{}");
    }
    res.end(
      JSON.stringify({
        id,
        status: "succeeded",
        result: { hashes: inputs.map((x) => createHash("sha256").update(x).digest("hex")) },
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    id,
    inputs,
    setAvailable(v: boolean) {
      available = v;
    },
    close() {
      server.closeAllConnections();
      server.close();
    },
    origin: "http://127.0.0.1:" + (server.address() as AddressInfo).port,
  };
}
it("resumes partial work with distinct operator receipts without resending completed inputs", async () => {
  const first = await operator(),
    second = await operator();
  const store = new ComputeMeshStore(":memory:");
  const bridge = {} as ConstructorParameters<typeof ComputeMeshService>[0];
  const create = () => {
    const mesh = new ComputeMeshService(bridge, store, () => null);
    vi.spyOn(mesh, "call").mockImplementation(async (peer, method, params) => {
      const response = await fetch((peer === "one" ? first : second).origin + "/" + method, {
        method: "POST",
        body: JSON.stringify(params),
      });
      if (!response.ok) throw new Error("worker disconnected");
      return response.json();
    });
    return mesh;
  };
  try {
    const peers = ["one", "two"];
    const b: MeshBatch = {
      id: randomUUID(),
      intent: randomUUID(),
      createdAt: Date.now(),
      mode: "private",
      scope: "team",
      kind: "sha256",
      status: "running",
      inputs: ["red", "blue"],
      peers,
      result: null,
      shards: peers.map((peerId, index) => ({
        index,
        offset: index,
        count: 1,
        peerId,
        status: "pending",
        attempts: 0,
      })),
    };
    store.saveBatch(b);
    second.setAvailable(false);
    await advanceBatch(create(), b);
    expect(store.batch(b.id)?.status).toBe("running");
    expect(store.batch(b.id)?.shards.map((s) => s.jobId)).toEqual([first.id, second.id]);
    expect(store.batch(b.id)?.shards[0]?.status).toBe("succeeded");
    second.setAvailable(true);
    await advanceBatch(create(), store.batch(b.id)!);
    expect(store.batch(b.id)?.status).toBe("succeeded");
    expect(first.inputs).toEqual(["red"]);
    expect(second.inputs).toEqual(["blue"]);
  } finally {
    first.close();
    second.close();
    store.close();
  }
});
