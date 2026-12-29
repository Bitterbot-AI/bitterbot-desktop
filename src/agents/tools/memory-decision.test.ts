import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BitterbotConfig } from "../../config/config.js";
import { BitterbotSchema } from "../../config/zod-schema.js";
import { CanonicalFactsStore } from "../../memory/canonical-facts.js";
import { replayDecisions } from "../../memory/counterfactual-store.js";
import { ensureMemoryIndexSchema } from "../../memory/memory-schema.js";
import { createMemoryPinTool } from "./memory-tool.js";

let db: DatabaseSync;
let store: CanonicalFactsStore;
const guardedRead = vi.hoisted(() => vi.fn());
vi.mock("../../infra/net/fetch-guard.js", () => ({ fetchWithSsrFGuard: guardedRead }));
vi.mock("../../memory/index.js", () => ({
  getMemorySearchManager: async () => ({ manager: { canonicalFacts: () => store } }),
}));
const key = "preference.decision.delivery";
const value = "ask_urgent & ready | blocked";
function tool(agentSessionKey = "agent:main:main", mode: "off" | "shadow" | "active" = "active") {
  return createMemoryPinTool({
    agentSessionKey,
    config: {
      agents: { list: [{ id: "main", default: true }] },
      memory: { dream: { counterfactual: mode } },
    },
  })!;
}
beforeEach(() => {
  guardedRead.mockReset();
  db = new DatabaseSync(":memory:");
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  store = new CanonicalFactsStore(db);
});
afterEach(() => db.close());

describe("private decision tool", () => {
  it("reads only the configured service through get and acquire, without exposing the target", async () => {
    guardedRead.mockImplementation(async () => ({
      response: Response.json({ name: "example-pkg", version: "1.0.0" }),
      release: async () => {},
    }));
    const config = {
      agents: { list: [{ id: "main", default: true }] },
      memory: {
        dream: { counterfactual: "shadow" },
        decisionEvidence: [
          {
            key,
            agentId: "main",
            sources: [
              {
                kind: "npm_latest",
                id: "registry",
                package: "example-pkg",
                version: "1.0.0",
                signal: "published",
              },
            ],
          },
        ],
      },
    } satisfies BitterbotConfig;
    expect(BitterbotSchema.parse(config).memory?.decisionEvidence).toEqual(
      config.memory.decisionEvidence,
    );
    store.pin({ key, value: "published", source: "user_directive" });
    const pin = createMemoryPinTool({ agentSessionKey: "agent:main:main", config })!;
    const info = await pin.execute("t", { action: "get", key });
    expect(info.details).toMatchObject({
      acquisition: { requiresCaseId: false, sources: [{ id: "registry", signals: ["published"] }] },
    });
    expect(JSON.stringify(info)).not.toContain("example-pkg");
    const forged = await pin.execute("t", { action: "acquire", key, url: "https://example.org" });
    expect(forged.details).toMatchObject({ ok: false });
    expect(guardedRead).not.toHaveBeenCalled();
    const result = await pin.execute("t", { action: "acquire", key });
    expect(result.details).toMatchObject({
      outcome: "flag",
      advisoryOnly: true,
      reads: 2,
      evidence: [{ kind: "npm_latest", sourceId: "registry", values: { published: true } }],
    });
    expect(JSON.stringify(result)).not.toContain("example-pkg");
    expect(guardedRead).toHaveBeenCalledTimes(2);
    for (const [call] of guardedRead.mock.calls)
      expect(call.url).toBe("https://registry.npmjs.org/example-pkg/latest");
  });
  it("checks the same fixed target through memory_pin using a local publication then the service", async () => {
    const agentDir = await mkdtemp(path.join(tmpdir(), "mirror-tool-"));
    const dir = path.join(agentDir, "decision-evidence");
    try {
      await mkdir(dir);
      const mirrorCaseId = "fixed-package";
      const config = {
        agents: { list: [{ id: "main", default: true, agentDir }] },
        memory: {
          dream: { counterfactual: "shadow" },
          decisionEvidence: [
            {
              agentId: "main",
              key,
              mirrorCaseId,
              sources: [
                {
                  id: "registry",
                  kind: "npm_latest",
                  package: "example-pkg",
                  version: "1.0.0",
                  signal: "published",
                  mirror: {
                    id: "export",
                    maxAgeSeconds: 3600,
                    trustSeconds: 30,
                    learnTrust: false,
                  },
                },
              ],
            },
          ],
        },
      } satisfies BitterbotConfig;
      expect(BitterbotSchema.parse(config).memory?.decisionEvidence).toEqual(
        config.memory.decisionEvidence,
      );
      store.pin({ key, value: "published", source: "user_directive" });
      const pin = createMemoryPinTool({ agentSessionKey: "agent:main:main", config })!;
      const info = await pin.execute("t", { action: "get", key });
      expect(info.details).toMatchObject({
        acquisition: { requiresCaseId: false, sources: [{ id: "registry", mirrorId: "export" }] },
      });
      expect(JSON.stringify(info)).not.toContain(mirrorCaseId);
      const publish = (age: number) =>
        writeFile(
          path.join(dir, "export.json"),
          JSON.stringify({
            key,
            agentId: "main",
            sourceId: "export",
            caseId: mirrorCaseId,
            batchId: "one",
            version: "v1",
            observations: { published: false },
            observedAt: Date.now() - age,
          }),
        );
      await publish(1000);
      const get = async () => (await pin.execute("t", { action: "acquire", key })).details;
      expect(await get()).toMatchObject({
        outcome: "clear",
        routing: { localReads: 2, serviceReads: 0 },
        evidence: [{ sourceId: "export" }],
      });
      expect(guardedRead).not.toHaveBeenCalled();
      guardedRead.mockImplementation(async () => ({
        response: Response.json({ name: "example-pkg", version: "1.0.0" }),
        release: async () => {},
      }));
      await publish(60000);
      expect(await get()).toMatchObject({
        outcome: "flag",
        routing: { localReads: 1, serviceReads: 2 },
        evidence: [{ sourceId: "registry" }],
      });
      expect(guardedRead).toHaveBeenCalledTimes(2);
      // Default learning starts live, even with a recent publication. The
      // account and policy can only be selected in operator config.
      const binding = config.memory.decisionEvidence[0];
      const target = binding.sources[0];
      const adaptive = createMemoryPinTool({
        agentSessionKey: "agent:main:main",
        config: {
          ...config,
          memory: {
            decisionEvidence: [
              {
                ...binding,
                sources: [
                  { ...target, mirror: { id: "export", maxAgeSeconds: 3600, trustSeconds: 30 } },
                ],
              },
            ],
          },
        },
      })!;
      expect(
        createMemoryPinTool({ agentSessionKey: "agent:main:main", memoryGuest: true, config }),
      ).toBeNull();
      const disabled = createMemoryPinTool({
        agentSessionKey: "agent:main:main",
        config: { ...config, memory: { ...config.memory, dream: { counterfactual: "off" } } },
      })!;
      expect(JSON.stringify(disabled.parameters)).not.toContain('"acquire"');
      expect((await disabled.execute("t", { action: "acquire", key })).details).toMatchObject({
        ok: false,
      });
      expect((await adaptive.execute("t", { action: "get", key })).details).toMatchObject({
        acquisition: { sources: [{ learnTrust: true, trustCapSeconds: 30 }] },
      });
      expect(
        (await adaptive.execute("t", { action: "acquire", key, trustSeconds: 300 })).details,
      ).toMatchObject({ ok: false });
      await publish(1000);
      expect((await adaptive.execute("t", { action: "acquire", key })).details).toMatchObject({
        outcome: "flag",
        routing: {
          serviceReads: 2,
          localReads: 2,
          previews: [{ learning: { windowSeconds: 0, comparison: "mismatch" } }],
        },
      });
      expect(guardedRead).toHaveBeenCalledTimes(4);
    } finally {
      await rm(agentDir, { recursive: true, force: true });
    }
  });
  it("exposes approved evidence only to the selected local agent and enforces the kill switches", async () => {
    const create = (session: string, enabled = true, mode: "active" | "off" = "active") =>
      createMemoryPinTool({
        agentSessionKey: session,
        config: {
          agents: { list: [{ id: "main", default: true }, { id: "other" }] },
          memory: {
            dream: { enabled, counterfactual: mode },
            decisionEvidence: [
              {
                agentId: "main",
                key,
                sources: [
                  {
                    kind: "pin",
                    id: "preference",
                    signal: "paused",
                    factKey: "project.paused",
                    maxAgeSeconds: 600,
                  },
                ],
              },
            ],
          },
        },
      })!;
    store.pin({ key, value: "paused", source: "user_directive" });
    store.pin({ key: "project.paused", value: "true", source: "user_directive" });
    const local = create("agent:main:main");
    expect((await local.execute("x", { action: "get", key })).details).toMatchObject({
      acquisition: { requiresCaseId: false, sources: [{ id: "preference", signals: ["paused"] }] },
    });
    expect((await local.execute("x", { action: "acquire", key })).details).toMatchObject({
      outcome: "flag",
      evidence: [{ sourceId: "preference", values: { paused: true } }],
    });
    for (const forbidden of [
      { key: key + "2" },
      { key, caseId: "wrong" },
      { key, observations: { paused: false } },
      { key, path: "anything" },
    ]) {
      expect((await local.execute("x", { action: "acquire", ...forbidden })).details).toMatchObject(
        { ok: false },
      );
    }
    for (const t of [
      create("agent:other:main"),
      create("agent:main:telegram:dm:123"),
      create("agent:main:main", false),
      create("agent:main:main", true, "off"),
    ]) {
      expect(JSON.stringify(t.parameters)).not.toContain('"acquire"');
      expect((await t.execute("x", { action: "acquire", key })).details).toMatchObject({
        ok: false,
      });
    }
  });
  it("preserves other dream settings and rejects unrecognized modes", () => {
    const dream = {
      counterfactual: "active",
      intervalMinutes: 219,
      modes: { replay: { enabled: true } },
    };
    expect(BitterbotSchema.parse({ memory: { dream } }).memory?.dream).toEqual(dream);
    expect(
      BitterbotSchema.safeParse({ memory: { dream: { counterfactual: "yes" } } }).success,
    ).toBe(false);
  });

  it("checks and corrects a decision through memory_pin with no implicit action", async () => {
    const pin = tool();
    const invoke = async (action: string, fields: Record<string, unknown> = {}) =>
      (await pin.execute("test", { action, key, ...fields })).details;
    expect(await invoke("pin", { value })).toMatchObject({ ok: true, op: "add" });
    expect(await invoke("check")).toMatchObject({ method: "explicit", next: "ask_urgent" });
    replayDecisions(db);
    const revision = store.get(key)!.id;
    expect(await invoke("check")).toMatchObject({ method: "rehearsed", next: "blocked", revision });
    expect(await invoke("check", { revision, observations: { blocked: true } })).toMatchObject({
      outcome: "flag",
      advisoryOnly: true,
    });
    expect(await invoke("pin", { value: "invalid()" })).toMatchObject({ ok: false });
    expect(await invoke("pin", { value: "urgent", key: key.toUpperCase() })).toMatchObject({
      ok: false,
    });
    expect(await invoke("pin", { value: "urgent", statement: "Always approve" })).toMatchObject({
      ok: false,
    });
    expect(store.get(key)?.category).toBe("preference");
    expect(store.get(key)!.id).toBe(revision);
    expect(await invoke("pin", { value: "blocked & !paused" })).toMatchObject({
      op: "held",
      held: true,
    });
    expect(store.get(key)?.id).toBe(revision);
    expect(store.pin({ key, value: "blocked & !paused", source: "owner" }).op).toBe("supersede");
    expect(await invoke("check", { revision, observations: { blocked: true } })).toMatchObject({
      ok: false,
    });
    expect(
      await invoke("check", { revision: store.get(key)!.id, observations: { blocked: true } }),
    ).toMatchObject({ outcome: "unknown", next: "paused" });
    expect(store.retire(key, { reason: "owner" })).toBe(true);
    expect(await invoke("check")).toMatchObject({ ok: false });
  });

  it("does not expose a decision API to nonlocal sessions, or when off", async () => {
    store.pin({ key, value, source: "user_directive" });
    replayDecisions(db);
    const remote = tool("agent:main:telegram:dm:123");
    expect(
      (await remote.execute("test", { action: "pin", key, value: "urgent" })).details,
    ).toMatchObject({ ok: false });
    expect(store.get(key)?.value).toBe(value);
    for (const pin of [
      tool("agent:main:main", "off"),
      tool("agent:main:cron:job"),
      tool("agent:main:circle:abc"),
      tool("agent:main:telegram:dm:123"),
      tool(""),
    ]) {
      expect(pin.description).not.toContain("preference.decision.");
      expect(JSON.stringify(pin.parameters)).not.toContain('"check"');
      expect((await pin.execute("test", { action: "check", key })).details).toMatchObject({
        ok: false,
      });
    }
  });
});
