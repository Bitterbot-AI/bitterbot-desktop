import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BitterbotConfig } from "../../config/config.js";
import { CanonicalFactsStore } from "../../memory/canonical-facts.js";
import { observeDecisionUse, recordDecisionUse } from "../../memory/decision-observation.js";
import { ensureMemoryIndexSchema } from "../../memory/memory-schema.js";
import { decisionTurn, allowDecisionTurn } from "./decision-turn.js";
const guarded = vi.hoisted(() => vi.fn());
vi.mock("../../infra/net/fetch-guard.js", () => ({ fetchWithSsrFGuard: guarded }));
vi.mock("../../memory/index.js", () => ({
  getMemorySearchManager: async () => ({ manager: { canonicalFacts: () => ledger } }),
}));
const key = "preference.decision.published";
const agentId = "main",
  sessionKey = "agent:main:chat-owner";
const cfg: BitterbotConfig = {
  memory: {
    decisionEvidence: [
      {
        key,
        agentId,
        sources: [
          {
            kind: "npm_latest",
            package: "demo",
            version: "1.2.3",
            signal: "at_target",
            id: "registry",
          },
        ],
      },
    ],
  },
};
let db: DatabaseSync, ledger: CanonicalFactsStore;
beforeEach(() => {
  db = new DatabaseSync(":memory:");
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsEnabled: false,
    ftsTable: "chunks_fts",
  });
  ledger = new CanonicalFactsStore(db);
  ledger.pin({ key, source: "owner", value: "at_target" });
  guarded.mockReset().mockImplementation(async () => ({
    response: Response.json({ name: "demo", version: "1.2.3" }),
    release: async () => {},
  }));
});
afterEach(() => db.close());
function turn(text: string, session = sessionKey) {
  return decisionTurn({
    text,
    agentId,
    cfg,
    sessionKey: session,
    runId: session,
    signal: new AbortController().signal,
  });
}
it("offers recurring checks and publishes verified evidence by default, only after approval", async () => {
  const ask = (text: string, session = sessionKey) =>
    decisionTurn({
      text,
      agentId,
      cfg: {},
      sessionKey: session,
      runId: session,
      signal: new AbortController().signal,
    });
  const question = "Is npm demo@1.2.3 latest?";
  expect(await ask(question, "agent:main:chat-first")).toEqual({});
  expect(await ask(question, "agent:main:chat-second")).toEqual({});
  const offer = await ask(question);
  const code = offer.note?.match(/approve check ([a-f0-9]{10})/)?.[1];
  expect(code).toBeTruthy();
  expect((await ask(question)).reply).toBeUndefined();
  expect((await ask("approve check " + code)).reply).toMatch(/^Saved/);
  expect(guarded).not.toHaveBeenCalled();
  expect((await ask(question)).reply).toMatch(/^Yes\..*npm \(live\)/);
  expect(guarded).toHaveBeenCalledTimes(2);
  expect(db.prepare("SELECT count(*) AS n FROM decision_publications").get()?.n).toBe(1);
});
it("learns an exact question only after a verified configured tool was used across independent chats", async () => {
  const question = "Is my release available to everyone?";
  const session = ["agent:main:chat-a", "agent:main:chat-b", sessionKey];
  const rev = ledger.get(key)!.id;
  let note;
  for (const owner of session) {
    const a = await turn(question, owner);
    expect(a.reply).toBeUndefined();
    note = await a.observe!(async () => recordDecisionUse(agentId, owner, key, rev));
    if (owner !== sessionKey) expect(note).toBeUndefined();
  }
  expect(note).toContain("this result");
  expect(JSON.stringify(db.prepare("SELECT * FROM decision_workflows").all())).not.toContain(
    "everyone",
  );
  expect(guarded).not.toHaveBeenCalled();
  const code = note!.match(/approve check ([a-f0-9]+)/)![1];
  expect((await turn("approve check " + code)).reply).toContain("Saved");
  expect((await turn("Is my other release available to everyone?")).reply).toBeUndefined();
  const reply = (await turn(question)).reply;
  expect(reply).toContain("returned flag");
  expect(reply).toContain("npm (live)");
  expect(guarded).toHaveBeenCalledTimes(2);
  expect((await turn("remove check " + code)).reply).toContain("Removed");
  expect(ledger.get(key)?.status).toBe("active");
});
it("keeps concurrent sessions isolated and skips ambiguous use or failed dispatch", async () => {
  const observations = await Promise.all(
    ["one", "two"].map((k) =>
      observeDecisionUse(agentId, k, async () => {
        await Promise.resolve();
        recordDecisionUse(agentId, "other", "no", "no");
        recordDecisionUse(agentId, k, k, "revision");
      }),
    ),
  );
  expect(observations).toEqual([
    ["one", "revision"],
    ["two", "revision"],
  ]);
  expect(
    await observeDecisionUse(agentId, sessionKey, async () => {
      recordDecisionUse(agentId, sessionKey, "k1", "rev");
      recordDecisionUse(agentId, sessionKey, "k2", "rev");
    }),
  ).toBeUndefined();
  await expect(
    observeDecisionUse(agentId, sessionKey, async () => {
      throw Error("failed");
    }),
  ).rejects.toThrow();
  expect(
    await observeDecisionUse(agentId, sessionKey, async () => {
      recordDecisionUse(agentId, sessionKey, "key", "old");
      recordDecisionUse(agentId, sessionKey, "key", "new");
    }),
  ).toBeUndefined();
});
it("honors kill switches, profile restrictions and session provenance", () => {
  for (const config of [
    { memory: { decisionWorkflows: false } },
    { memory: { canonicalLedger: { enabled: false } } },
    { memory: { dream: { enabled: false } } },
    { memory: { dream: { counterfactual: "off" } } },
    { session: { memory: "off" } },
    { tools: { deny: ["memory_pin"] } },
    { gateway: { tools: { deny: ["memory_pin"] } } },
    { agents: { defaults: { memorySearch: { enabled: false } } } },
  ] satisfies BitterbotConfig[])
    expect(allowDecisionTurn({ cfg: config, agentId, sessionKey })).toBe(false);
  for (const s of [
    "agent:main:telegram:direct:1",
    "agent:other:main",
    "agent:main:cron:one",
    "agent:main:subagent:one",
  ])
    expect(allowDecisionTurn({ cfg, agentId, sessionKey: s })).toBe(false);
});
it("does not fabricate a decision when the provider fails", async () => {
  const q = "Is npm demo@1.2.3 latest?";
  const code = (await turn("Remember check " + q)).reply!.match(/approve check ([a-f0-9]+)/)![1];
  await turn("approve check " + code);
  guarded.mockRejectedValue(Error("secret"));
  const reply = (await turn(q)).reply;
  expect(reply).toContain("unknown");
  expect(reply).not.toContain("secret");
});
