import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { formatDuration, formatStamp } from "./BatchRecords";
import { MeshPanel } from "./MeshPanel";
const fake = vi.hoisted(() => ({ status: "connected", request: vi.fn() }));
vi.mock("../../stores/gateway-store", () => ({
  useGatewayStore: (select: (s: typeof fake) => unknown) => select(fake),
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});
function openMesh(section = "Batches") {
  render(
    <MeshPanel>
      <p>Overview content</p>
    </MeshPanel>,
  );
  fireEvent.mouseDown(screen.getByRole("tab", { name: section }), { button: 0 });
}
const peer = "12D3KooW" + "A".repeat(44);
const snapshot = {
  ready: true,
  hosting: true,
  pools: ["circle"],
  projects: ["science"],
  peers: [
    {
      peerId: peer,
      accepting: true,
      cpuSlots: 1,
      gpuSlots: 0,
      memoryMib: 256,
      models: [],
      admitted: false,
    },
  ],
  batches: [],
  activity: [],
};
it("clears a failed status poll after discovery reconnects", async () => {
  vi.useFakeTimers();
  fake.request
    .mockReset()
    .mockRejectedValueOnce(Error("gateway restarting"))
    .mockResolvedValue(snapshot);
  openMesh();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByRole("alert").textContent).toContain("connected gateway");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5000);
  });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("Discovery active")).toBeTruthy();
});
it("keeps an action failure visible when background polling succeeds", async () => {
  vi.useFakeTimers();
  fake.request.mockReset().mockImplementation(async (method: string) => {
    if (method === "soapbox.mesh.grant") throw Error("grant denied");
    return snapshot;
  });
  openMesh();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Peer access" }), { button: 0 });
  fireEvent.change(screen.getByLabelText("Scope to share"), {
    target: { value: "private:circle" },
  });
  await act(async () => {
    fireEvent.click(screen.getByText("Grant selected scope"));
  });
  expect(screen.getByRole("alert").textContent).toContain("Action failed");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5000);
  });
  expect(screen.getByRole("alert").textContent).toContain("Action failed");
});
it("keeps approvals explicit and retries the same batch without accessing a wallet", async () => {
  fake.request.mockImplementation(async (method: string) => {
    if (method === "soapbox.mesh.submit") throw Error("response lost");
    return snapshot;
  });
  openMesh();
  await screen.findByText("Discovery active");
  expect(fake.request.mock.calls.every(([method]) => method === "soapbox.mesh.status")).toBe(true);
  fireEvent.click(screen.getByText("Run a distributed batch"));
  fireEvent.click(screen.getByRole("checkbox"));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Check access" }));
  });
  expect(fake.request).toHaveBeenCalledWith("soapbox.mesh.access", { peerId: peer });
  fireEvent.change(screen.getByLabelText("Pool or project"), { target: { value: "circle" } });
  fireEvent.change(screen.getByLabelText("Batch inputs, one per line"), {
    target: { value: "one\ntwo" },
  });
  const button = screen.getByRole("button", { name: "Run distributed batch" });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByLabelText(/I approve sending/));
  fireEvent.click(button);
  await screen.findByRole("alert");
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(button);
  await waitFor(() =>
    expect(
      fake.request.mock.calls.filter(([method]) => method === "soapbox.mesh.submit"),
    ).toHaveLength(2),
  );
  const calls = fake.request.mock.calls.filter(([method]) => method === "soapbox.mesh.submit");
  expect(calls[0][1]).toEqual(calls[1][1]);
  expect(calls[0][1]).toMatchObject({
    mode: "private",
    scope: "circle",
    inputs: ["one", "two"],
    peers: [peer],
  });
  expect(
    fake.request.mock.calls.some(
      ([method]) => method.includes("wallet") || method.includes("payment"),
    ),
  ).toBe(false);
});
it("grants only the selected operator scope and shows incoming work", async () => {
  fake.request.mockResolvedValue({
    ...snapshot,
    activity: [{ at: Date.now(), peer, kind: "incoming_succeeded", items: 2 }],
  });
  openMesh("Peer access");
  await screen.findByText("Discovery active");
  fireEvent.change(screen.getByLabelText("Scope to share"), {
    target: { value: "collective:science" },
  });
  fireEvent.click(screen.getByText("Grant selected scope"));
  await waitFor(() =>
    expect(fake.request).toHaveBeenCalledWith("soapbox.mesh.grant", {
      peerId: peer,
      pools: [],
      projects: ["science"],
    }),
  );
  fireEvent.click(screen.getByText("Recent mesh activity"));
  expect(screen.getByText(/incoming succeeded/)).toBeTruthy();
});

it("shows remote cancellation pending without promising resubmission or requesting approval", async () => {
  fake.request.mockResolvedValue({
    ...snapshot,
    batches: [
      {
        id: "cancel",
        kind: "sha256",
        items: 1,
        status: "cancelling",
        shards: [{ status: "queued", peerId: peer, error: "offline" }],
      },
    ],
  });
  openMesh();
  await screen.findByText(/Waiting for the operator to confirm/);
  expect(screen.queryByText(/Retrying the same shard safely/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Cancel batch" })).toBeNull();
  expect(
    fake.request.mock.calls.every(([method]) =>
      ["soapbox.mesh.status", "soapbox.mesh.access"].includes(method),
    ),
  ).toBe(true);
});

it("does not display a stale retry hint on a cancelled batch and discloses completed work", async () => {
  fake.request.mockResolvedValue({
    ...snapshot,
    batches: [
      {
        id: "cancel",
        kind: "sha256",
        items: 1,
        status: "cancelled",
        shards: [
          {
            status: "cancelled",
            cancelledRemoteStatus: "succeeded",
            peerId: peer,
            error: "old error",
          },
        ],
      },
    ],
  });
  openMesh();
  await screen.findByText(/Some work completed before cancellation/);
  expect(screen.queryByText(/Retrying the same shard safely/)).toBeNull();
  expect(screen.queryByText(/Waiting for the operator to confirm/)).toBeNull();
});
it("shows when each batch was submitted and finished, and how long it took", async () => {
  const createdAt = Date.UTC(2026, 11, 15, 10, 0, 0);
  const finishedAt = createdAt + 95_000;
  fake.request.mockReset().mockResolvedValue({
    ...snapshot,
    batches: [
      {
        id: "done",
        kind: "sha256",
        items: 2,
        status: "succeeded",
        createdAt,
        finishedAt,
        shards: [{ status: "succeeded", peerId: peer }],
      },
      {
        id: "live",
        kind: "sha256",
        items: 1,
        status: "running",
        createdAt: Date.now() - 30_000,
        shards: [{ status: "queued", peerId: peer }],
      },
      // A batch from a gateway that predates the timestamps renders without them.
      { id: "old", kind: "sha256", items: 1, status: "failed", shards: [] },
    ],
    activity: [{ at: createdAt, peer: "", kind: "batch_submitted", items: 2 }],
  });
  openMesh();
  const done = (await screen.findByLabelText("Progress done")).parentElement!;
  expect(done.textContent).toContain(`Submitted ${formatStamp(createdAt)}`);
  expect(done.textContent).toContain(`Completed ${formatStamp(finishedAt)}`);
  expect(done.textContent).toContain("took 1m 35s");
  expect(done.querySelector("time")?.getAttribute("dateTime")).toBe(
    new Date(createdAt).toISOString(),
  );
  const live = screen.getByLabelText("Progress live").parentElement!;
  expect(live.textContent).toMatch(/running for 3\ds/);
  expect(live.textContent).not.toContain("took");
  const old = screen.getByLabelText("Progress old").parentElement!;
  expect(old.textContent).not.toContain("Submitted");
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Peer access" }), { button: 0 });
  fireEvent.click(screen.getByText("Recent mesh activity"));
  expect(screen.getByText(/batch submitted/).textContent).toContain(formatStamp(createdAt));
});
it("formats durations compactly", () => {
  expect(formatDuration(-5)).toBe("0s");
  expect(formatDuration(59_400)).toBe("59s");
  expect(formatDuration(95_000)).toBe("1m 35s");
  expect(formatDuration(3_725_000)).toBe("1h 2m");
});

it("binds grants to one peer and warns when the scope replaces existing permissions", async () => {
  const second = "12D3KooW" + "B".repeat(44);
  fake.request.mockReset().mockResolvedValue({
    ...snapshot,
    peers: [
      { ...snapshot.peers[0], admitted: true },
      { ...snapshot.peers[0], peerId: second },
    ],
    permissions: [{ peerId: peer, enabled: true, pools: ["circle"], projects: [] }],
  });
  openMesh("Peer access");
  const choices = await screen.findAllByLabelText("Scope to share");
  fireEvent.change(choices[0]!, { target: { value: "collective:science" } });
  expect(screen.getByText(/Replacing access removes/)).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: "Grant selected scope" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Replace access" }));
  await waitFor(() =>
    expect(fake.request).toHaveBeenCalledWith("soapbox.mesh.grant", {
      peerId: peer,
      pools: [],
      projects: ["science"],
    }),
  );
  expect(
    fake.request.mock.calls.filter(([method]) => method === "soapbox.mesh.grant"),
  ).toHaveLength(1);
});

it("blocks oversized batches and peers that stop accepting work", async () => {
  vi.useFakeTimers();
  fake.request.mockReset().mockResolvedValue(snapshot);
  openMesh();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  fireEvent.click(screen.getByText("Run a distributed batch"));
  fireEvent.click(screen.getByRole("checkbox"));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Check access" }));
  });
  expect(fake.request).toHaveBeenCalledWith("soapbox.mesh.access", { peerId: peer });
  fireEvent.change(screen.getByLabelText("Pool or project"), { target: { value: "circle" } });
  const input = screen.getByLabelText("Batch inputs, one per line");
  const submit = screen.getByRole("button", { name: "Run distributed batch" }) as HTMLButtonElement;
  for (const value of ["a\n".repeat(513), "é".repeat(16384)]) {
    fireEvent.change(input, { target: { value } });
    expect(submit.disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/32 KiB/);
  }
  fireEvent.change(input, { target: { value: "one\ntwo" } });
  fireEvent.click(screen.getByLabelText(/I approve sending/));
  expect(submit.disabled).toBe(false);
  fake.request.mockResolvedValue({
    ...snapshot,
    peers: [{ ...snapshot.peers[0], accepting: false }],
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5000);
  });
  expect(submit.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: /Remove unavailable peers/ }));
  expect(screen.queryByText(/Remove unavailable peers/)).toBeNull();
  expect(
    fake.request.mock.calls.every(([method]) =>
      ["soapbox.mesh.status", "soapbox.mesh.access"].includes(method),
    ),
  ).toBe(true);
});

it("hides expired peer offers and distinguishes partial results from confirmed work", async () => {
  fake.request.mockReset().mockResolvedValue({
    ...snapshot,
    peers: [{ ...snapshot.peers[0], expiresAt: Date.now() - 1000 }],
    batches: [
      {
        id: "partial",
        kind: "sha256",
        items: 2,
        status: "failed",
        shards: [
          { status: "succeeded", peerId: peer, count: 1, jobId: "receipt-one" },
          { status: "failed", peerId: "second", count: 1 },
        ],
      },
    ],
  });
  openMesh();
  expect(await screen.findByText(/expired peer offers hidden/)).toBeTruthy();
  expect(screen.getByText(/Partial work/)).toBeTruthy();
  expect(screen.getByText(/Job receipt-one/)).toBeTruthy();
  expect(screen.getByText(/Job unconfirmed/)).toBeTruthy();
  expect(fake.request.mock.calls.every(([m]) => m === "soapbox.mesh.status")).toBe(true);
});
it.each(["auto", "named"])(
  "pins the reviewed %s device only after checking access",
  async (option) => {
    const device = {
      device: crypto.randomUUID(),
      name: "Studio",
      epoch: 3,
      worker: "local-worker",
      busy: false,
      cpuThreads: 4,
      memoryMib: 512,
    };
    fake.request
      .mockReset()
      .mockImplementation(async (method: string) =>
        method === "soapbox.mesh.access"
          ? { ...snapshot, device }
          : { ...snapshot, peers: [{ ...snapshot.peers[0], expiresAt: Date.now() + 60000 }] },
      );
    openMesh();
    await screen.findByText("Discovery active");
    fireEvent.click(screen.getByText("Run a distributed batch"));
    fireEvent.click(screen.getByRole("checkbox"));
    await act(
      async () => void fireEvent.click(screen.getByRole("button", { name: "Check access" })),
    );
    fireEvent.change(screen.getByLabelText("Execution destination"), {
      target: { value: option === "auto" ? "auto" : peer + ":" + device.device },
    });
    fireEvent.change(screen.getByLabelText("Pool or project"), { target: { value: "circle" } });
    fireEvent.change(screen.getByLabelText("Batch inputs, one per line"), {
      target: { value: "one" },
    });
    expect(screen.getByText("Device " + device.device)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/I approve sending/));
    await act(
      async () =>
        void fireEvent.click(screen.getByRole("button", { name: "Run distributed batch" })),
    );
    expect(fake.request).toHaveBeenCalledWith(
      "soapbox.mesh.submit",
      expect.objectContaining({
        peers: [peer],
        inputConsent: true,
        placement: {
          candidates: [peer],
          kind: option === "auto" ? "automatic" : "named",
          name: "Studio",
          target: {
            device: device.device,
            worker: "local-worker",
            epoch: 3,
            expires: expect.any(Number),
          },
        },
      }),
    );
  },
);

it("finds community donors without sending inputs or selecting other operators", async () => {
  const other = "12D3KooW" + "B".repeat(44);
  fake.request.mockImplementation(async (method: string, params?: { peerId: string }) => {
    if (method === "soapbox.mesh.access") {
      if (params?.peerId === other) throw Error("private");
      return { donated: true, pools: [], projects: ["community"] };
    }
    return { ...snapshot, peers: [...snapshot.peers, { ...snapshot.peers[0], peerId: other }] };
  });
  openMesh();
  await screen.findByText("Discovery active");
  fireEvent.click(screen.getByText("Run a distributed batch"));
  fireEvent.change(screen.getByLabelText("Batch inputs, one per line"), {
    target: { value: "public data" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Find donated compute" }));
  await waitFor(() =>
    expect((screen.getByLabelText("Pool or project") as HTMLSelectElement).value).toBe("community"),
  );
  expect(JSON.stringify(fake.request.mock.calls)).not.toContain("public data");
  const button = screen.getByRole("button", { name: "Run distributed batch" });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByLabelText(/I approve sending/));
  fireEvent.click(button);
  await waitFor(() =>
    expect(fake.request).toHaveBeenCalledWith(
      "soapbox.mesh.submit",
      expect.objectContaining({
        mode: "collective",
        scope: "community",
        peers: [peer],
        inputs: ["public data"],
        inputConsent: true,
      }),
    ),
  );
});
it("lets an existing local operator start and stop donations", async () => {
  let networkDonation = false;
  fake.request.mockImplementation(async (method: string, p?: { enabled: boolean }) => {
    if (method === "soapbox.mesh.donate") networkDonation = Boolean(p?.enabled);
    return { ...snapshot, networkDonation };
  });
  render(
    <MeshPanel>
      <p>Overview</p>
    </MeshPanel>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Donate to the network" }));
  fireEvent.click(await screen.findByRole("button", { name: "Stop donating" }));
  await screen.findByRole("button", { name: "Donate to the network" });
  expect(fake.request.mock.calls.filter(([m]) => m === "soapbox.mesh.donate")).toEqual([
    ["soapbox.mesh.donate", { enabled: true }],
    ["soapbox.mesh.donate", { enabled: false }],
  ]);
});
