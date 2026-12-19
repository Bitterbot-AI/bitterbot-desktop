import { describe, expect, it } from "vitest";
import { listGatewayMethods } from "./server-methods-list.js";
import { authorizeGatewayMethod, coreGatewayHandlers } from "./server-methods.js";
import type { GatewayRequestOptions } from "./server-methods/types.js";

// The live view shows whatever the agent's browser shows, logged-in pages
// included. It must be reachable with operator.write (the scope browser.request
// already needs) and must not be reachable with operator.read alone.

type Client = GatewayRequestOptions["client"];

const operatorWith = (scopes: string[]): Client =>
  ({ connect: { role: "operator", scopes } }) as Client;

const METHODS = [
  "browser.live.start",
  "browser.live.stop",
  "browser.live.control",
  "browser.live.input",
  // Recordings show the same pages as the live view (PLAN-53 A6).
  "browser.replay.list",
  "browser.replay.frames",
  "browser.replay.frame",
  "browser.replay.delete",
];

describe("browser live view RPC scope gating", () => {
  it("is registered and advertised", () => {
    for (const method of METHODS) {
      expect(coreGatewayHandlers[method], `${method} has a handler`).toBeTypeOf("function");
      expect(listGatewayMethods()).toContain(method);
    }
  });

  it.each(METHODS)("%s is allowed with operator.write", (method) => {
    expect(authorizeGatewayMethod(method, operatorWith(["operator.write"]))).toBeNull();
    expect(authorizeGatewayMethod(method, operatorWith(["operator.admin"]))).toBeNull();
  });

  it.each(METHODS)("%s is refused with operator.read alone", (method) => {
    const denied = authorizeGatewayMethod(method, operatorWith(["operator.read"]));
    expect(denied?.message).toContain("operator.write");
  });

  it.each(METHODS)("%s is refused for a node connection", (method) => {
    const denied = authorizeGatewayMethod(method, {
      connect: { role: "node", scopes: ["operator.write"] },
    } as Client);
    expect(denied?.message).toContain("unauthorized role");
  });
});

describe("project scope gating", () => {
  it.each([
    "projects.list",
    "projects.get",
    "projects.context",
    "projects.create",
    "projects.update",
    "projects.delete",
    "projects.files.list",
    "projects.files.upload",
    "projects.files.delete",
    "sessions.search",
    "sessions.patch",
    "sessions.usage",
    "sessions.usage.logs",
    "sessions.usage.timeseries",
  ])("%s requires owner access", (method) => {
    expect(
      authorizeGatewayMethod(method, operatorWith(["operator.read", "operator.write"]))?.message,
    ).toContain("operator.admin");
    expect(authorizeGatewayMethod(method, operatorWith(["operator.admin"]))).toBeNull();
  });
});

describe("tool output RPC scope gating", () => {
  // Tool output is command output and file contents: the gate 866c6891 closed.
  // The lease that reopens it for the owner's pane must not be reachable with
  // less than operator.admin.
  const OUTPUT_METHODS = ["tools.output.subscribe", "tools.output.unsubscribe"];

  it("is registered and advertised", () => {
    for (const method of OUTPUT_METHODS) {
      expect(coreGatewayHandlers[method], `${method} has a handler`).toBeTypeOf("function");
      expect(listGatewayMethods()).toContain(method);
    }
  });

  it.each(OUTPUT_METHODS)("%s is allowed with operator.admin", (method) => {
    expect(authorizeGatewayMethod(method, operatorWith(["operator.admin"]))).toBeNull();
  });

  it.each(OUTPUT_METHODS)("%s is refused with read and write scope", (method) => {
    const denied = authorizeGatewayMethod(
      method,
      operatorWith(["operator.read", "operator.write"]),
    );
    expect(denied?.message).toContain("operator.admin");
  });
});

describe("review RPC scope gating", () => {
  // Deciding what the agent may spend or publish is an approvals power.
  const REVIEW_METHODS = ["review.list", "review.get", "review.resolve"];

  it("is registered and advertised", () => {
    for (const method of REVIEW_METHODS) {
      expect(coreGatewayHandlers[method], `${method} has a handler`).toBeTypeOf("function");
      expect(listGatewayMethods()).toContain(method);
    }
  });

  it.each(REVIEW_METHODS)("%s is allowed with operator.approvals or admin", (method) => {
    expect(authorizeGatewayMethod(method, operatorWith(["operator.approvals"]))).toBeNull();
    expect(authorizeGatewayMethod(method, operatorWith(["operator.admin"]))).toBeNull();
  });

  it.each(REVIEW_METHODS)("%s is refused with read and write scope only", (method) => {
    const denied = authorizeGatewayMethod(
      method,
      operatorWith(["operator.read", "operator.write"]),
    );
    expect(denied?.message).toContain("operator.approvals");
  });
});

describe("memory control scopes (PLAN-53 G1)", () => {
  it("requires the owner to inspect, change or export personal data", () => {
    for (const method of [
      "memory.list",
      "memory.get",
      "memory.facts",
      "memory.preferences",
      "memory.audit",
      // PLAN-64 Phase 1.
      "memory.practices",
      "memory.quietResult",
    ]) {
      expect(coreGatewayHandlers[method], `${method} has a handler`).toBeTypeOf("function");
      expect(authorizeGatewayMethod(method, operatorWith(["operator.read"]))).not.toBeNull();
      expect(authorizeGatewayMethod(method, operatorWith(["operator.write"]))).not.toBeNull();
      expect(authorizeGatewayMethod(method, operatorWith(["operator.admin"]))).toBeNull();
    }
    for (const method of [
      "memory.edit",
      "memory.forget",
      "memory.forgetPreference",
      "memory.retireFact",
      "memory.unretireFact",
      "memory.pinFact",
      "memory.export",
      // PLAN-55 Phase 3.
      "memory.exportDownload",
      "memory.import",
      // PLAN-64 Phase 1.
      "memory.savePractice",
      "memory.editPractice",
      "memory.setPracticeScope",
      "memory.retirePractice",
      "memory.unretirePractice",
      "memory.answerPracticeOffer",
      // PLAN-64 Phase 1b.
      "memory.mergeTaskTypes",
    ]) {
      expect(coreGatewayHandlers[method], `${method} has a handler`).toBeTypeOf("function");
      expect(authorizeGatewayMethod(method, operatorWith(["operator.write"]))).not.toBeNull();
      expect(
        authorizeGatewayMethod(method, operatorWith(["operator.read", "operator.write"])),
      ).not.toBeNull();
      expect(authorizeGatewayMethod(method, operatorWith(["operator.admin"]))).toBeNull();
    }
  });

  it("protects cascade previews from readers and nodes", () => {
    expect(coreGatewayHandlers["memory.forgetPreview"]).toBeTypeOf("function");
    expect(
      authorizeGatewayMethod("memory.forgetPreview", operatorWith(["operator.read"])),
    ).not.toBeNull();
    const node = { connect: { role: "node", scopes: ["operator.admin"] } } as Parameters<
      typeof authorizeGatewayMethod
    >[1];
    for (const method of [
      "memory.forgetPreview",
      "memory.forget",
      "memory.edit",
      "memory.exportDownload",
      "memory.import",
    ]) {
      expect(authorizeGatewayMethod(method, operatorWith([])), method).not.toBeNull();
      expect(authorizeGatewayMethod(method, node), method).not.toBeNull();
    }
  });
});
