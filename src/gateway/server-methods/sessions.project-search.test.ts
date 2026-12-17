import { beforeEach, expect, it, vi } from "vitest";
import { sessionsHandlers } from "./sessions.js";

const mocks = vi.hoisted(() => ({
  store: {
    mine: { sessionId: "m", projectId: "alpha" },
    other: { sessionId: "o", projectId: "beta" },
    plain: { sessionId: "p" },
  },
  list: vi.fn(({ store }: { store: Record<string, unknown> }) => ({
    sessions: Object.keys(store).map((key) => ({ key })),
  })),
  paths: vi.fn((_id: string) => []),
  preview: vi.fn(() => []),
}));
vi.mock("../../config/config.js", async (original) => ({
  ...(await original<typeof import("../../config/config.js")>()),
  loadConfig: () => ({}),
}));
vi.mock("../../agents/projects.js", () => ({
  getProject: (id: string) => (id === "alpha" ? { id } : undefined),
}));
vi.mock("../session-utils.js", async (original) => ({
  ...(await original<typeof import("../session-utils.js")>()),
  loadCombinedSessionStoreForGateway: () => ({ store: mocks.store, storePath: "test" }),
  listSessionsFromStore: mocks.list,
  resolveGatewaySessionStoreTarget: ({ key }: { key: string }) => ({
    storePath: "test",
    storeKeys: [key],
  }),
  resolveSessionTranscriptCandidates: mocks.paths,
  readSessionPreviewItemsFromTranscript: mocks.preview,
}));
vi.mock("../../config/sessions.js", async (original) => ({
  ...(await original<typeof import("../../config/sessions.js")>()),
  loadSessionStore: () => mocks.store,
}));
beforeEach(() => {
  vi.clearAllMocks();
});
async function call(method: string, params: Record<string, unknown>, scope = "operator.admin") {
  const respond = vi.fn();
  await sessionsHandlers[method]({
    params,
    respond,
    client: { connect: { scopes: [scope] } },
  } as never);
  return respond.mock.calls[0];
}
it("scopes before deriving titles or resolving transcript paths", async () => {
  const [ok, result] = await call("sessions.search", { query: "test", projectId: "alpha" });
  expect(ok).toBe(true);
  expect(result.projectId).toBe("alpha");
  expect(mocks.list.mock.calls[0][0].store).toEqual({ mine: mocks.store.mine });
  expect(mocks.paths).toHaveBeenCalledTimes(1);
  expect(mocks.paths.mock.calls[0]?.[0]).toBe("m");
});
it.each(["missing", "", null, 7])(
  "refuses unknown or invalid scope %s without falling back to global search",
  async (projectId) => {
    const [ok] = await call("sessions.search", { query: "test", projectId });
    expect(ok).toBe(false);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.paths).not.toHaveBeenCalled();
  },
);
it("keeps the owner's global search when no project was supplied", async () => {
  const [ok, result] = await call("sessions.search", { query: "test" });
  expect(ok).toBe(true);
  expect(result.projectId).toBeUndefined();
  expect(mocks.paths).toHaveBeenCalledTimes(3);
});
it("excludes project titles and previews from ordinary read access", async () => {
  const [, list] = await call("sessions.list", {}, "operator.read");
  expect(list.sessions).toEqual([{ key: "plain" }]);
  const [, result] = await call(
    "sessions.preview",
    { keys: ["mine", "other", "plain"] },
    "operator.read",
  );
  expect(result.previews.map((p: { status: string }) => p.status)).toEqual([
    "missing",
    "missing",
    "empty",
  ]);
  expect(mocks.preview).toHaveBeenCalledTimes(1);
});
