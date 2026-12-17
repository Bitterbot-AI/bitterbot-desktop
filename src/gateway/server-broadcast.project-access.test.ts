import { beforeEach, expect, it, vi } from "vitest";
import { createGatewayBroadcaster } from "./server-broadcast.js";
import { createNodeSubscriptionManager } from "./server-node-subscriptions.js";
import type { GatewayWsClient } from "./server/ws-types.js";

const lookup = vi.hoisted(() =>
  vi.fn(() => ({ entry: { projectId: undefined as string | undefined } })),
);
vi.mock("./session-utils.js", () => ({ loadSessionEntry: lookup }));
beforeEach(() => {
  lookup.mockReset();
});
function client(connId: string, scope: string, role = "operator") {
  const send = vi.fn();
  const ws = {
    connId,
    socket: { send, bufferedAmount: 0 },
    connect: { scopes: [scope], role },
  } as unknown as GatewayWsClient;
  return { ws, send };
}
it.each(["chat", "agent"])(
  "protects %s events on every delivery, including targeted frames and prior node subscriptions",
  (event) => {
    const admin = client("admin", "operator.admin");
    const reader = client("reader", "operator.read");
    const node = client("node", "operator.admin", "node");
    const { broadcast, broadcastToConnIds } = createGatewayBroadcaster({
      clients: new Set([admin.ws, reader.ws, node.ws]),
    });
    const nodes = createNodeSubscriptionManager();
    const send = vi.fn();
    const payload = { sessionKey: "main", data: { text: "test" } };
    nodes.subscribe("node", "main");
    broadcast(event, payload);
    nodes.sendToSession("main", event, payload, send);
    expect(reader.send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    lookup.mockReturnValue({ entry: { projectId: "alpha" } });
    broadcast(event, payload);
    broadcastToConnIds(event, payload, new Set(["admin", "node", "reader"]));
    nodes.sendToSession("main", event, payload, send);
    expect(admin.send).toHaveBeenCalledTimes(3);
    expect(reader.send).toHaveBeenCalledTimes(1);
    expect(node.send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
    lookup.mockImplementation(() => {
      throw new Error("store unavailable");
    });
    broadcast(event, payload);
    expect(reader.send).toHaveBeenCalledTimes(1);
    expect(admin.send).toHaveBeenCalledTimes(4);
  },
);
