import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { expect, it, vi } from "vitest";
import { addSuppression, chunkTextHash } from "./memory-suppressions.js";
import { withSessionEvidence } from "./session-evidence.js";

const embedQuery = vi.hoisted(() => vi.fn(async () => [1, 0, 0]));
const embedBatch = vi.hoisted(() => vi.fn(async (texts: string[]) => texts.map(() => [1, 0, 0])));
vi.mock("./embeddings.js", () => ({
  createEmbeddingProvider: async () => ({
    requestedProvider: "openai",
    provider: {
      id: "openai",
      model: "fixture",
      embedQuery,
      embedBatch,
    },
  }),
}));

it("selects dated evidence through the real index and checks authority, overlap and lifecycle", async () => {
  const root = await mkdtemp(join(tmpdir(), "bb-turns-"));
  vi.stubEnv("BITTERBOT_STATE_DIR", join(root, "state"));
  vi.stubEnv("BITTERBOT_CONFIG_PATH", join(root, "none.json"));
  const agentId = "test-" + randomUUID();
  const key = "agent:" + agentId + ":main";
  const { resolveSessionTranscriptsDirForAgent } = await import("../config/sessions/paths.js");
  const { MemoryIndexManager } = await import("./manager.js");
  const sessions = resolveSessionTranscriptsDirForAgent(agentId);
  const workspace = join(root, "work");
  let manager: Awaited<ReturnType<typeof MemoryIndexManager.get>> | undefined;
  try {
    expect(sessions.startsWith(join(root, "state"))).toBe(true);
    for (const dir of [sessions, workspace]) await mkdir(dir, { recursive: true });
    await writeFile(
      join(sessions, "sessions.json"),
      JSON.stringify({ [key]: { sessionId: "one", origin: { provider: "webchat" } } }),
    );
    const writeSession = async (timestamp: string) =>
      writeFile(
        join(sessions, "one.jsonl"),
        [
          {
            type: "message",
            timestamp,
            message: { role: "user", content: "My violin lesson is Monday." },
          },
          { type: "metadata" },
          {
            type: "message",
            message: { role: "assistant", content: "Tuesday violin lesson? ".repeat(105) },
          },
          {
            type: "message",
            message: {
              role: "user",
              timestamp: 1735689600000,
              content: "My violin lesson changed to Thursday.",
            },
          },
          {
            type: "message",
            message: { role: "user", timestamp: 1735689600, content: "I love the violin." },
          },
        ]
          .map((r) => JSON.stringify(r))
          .join("\n"),
      );
    await writeSession("2024-12-29T20:00:00-04:00");
    manager = await MemoryIndexManager.get({
      agentId,
      cfg: {
        agents: {
          defaults: {
            workspace,
            memorySearch: {
              sources: ["memory", "sessions"],
              provider: "openai",
              model: "fixture",
              store: { path: join(workspace, "memory.sqlite"), vector: { enabled: false } },
              sync: { watch: false, onSearch: false, onSessionStart: false, intervalMinutes: 0 },
            },
          },
          list: [{ id: agentId, default: true, workspace }],
        },
        memory: {
          healthSweep: { enabled: false },
          consolidation: { intervalMinutes: 0 },
          curiosity: { enabled: false },
          dream: { intervalMinutes: 0 },
        },
      },
    });
    if (!manager) throw Error("Manager unavailable");
    await manager.sync({ force: true });
    const db = (manager as unknown as { db: DatabaseSync }).db;
    const query = "When is my violin lesson?";
    const options = { minScore: 0, sessionKey: key, maxResults: 1 };
    const defaults = await manager.search(query, options);
    expect(defaults[0].turnLines).toBeUndefined();
    const result = await manager.search(query, { ...options, caller: "memory_search" });
    expect(result).toHaveLength(1);
    expect(result[0].turnLines).toEqual([1, 4, 5]);
    expect(result[0].snippet).toBe(
      "[2024-12-30T00:00:00.000Z] User: My violin lesson is Monday.\n" +
        "[2025-01-01T00:00:00.000Z] User: My violin lesson changed to Thursday.\n" +
        "User: I love the violin.",
    );
    expect(result[0]).not.toHaveProperty("id");
    const anchor = (
      db
        .prepare("SELECT id FROM chunks WHERE path=? AND origin='session' LIMIT 1")
        .get(defaults[0].path) as { id: string }
    ).id;
    const select = (caller: string | undefined, storePath = join(sessions, "sessions.json")) =>
      withSessionEvidence(db, agentId, storePath, caller, query, defaults, 700, () => anchor);
    // Separate searches apply time decay. Compare the exact same scored input.
    expect(select(key)[0].score).toBe(defaults[0].score);
    expect(select(key)[0].snippet).toBe(result[0].snippet);
    for (const caller of [
      undefined,
      "agent:other:main",
      key + ":guest",
      "agent:" + agentId + ":telegram:dm:99",
    ]) {
      expect(select(caller)).toEqual(defaults);
    }
    // A second key can point at the same transcript after a guest turn or
    // a project move. One privileged alias must never override that boundary.
    for (const [index, entry] of [
      { sessionId: "one", projectId: "work" },
      { sessionId: "another", sessionFile: "one.jsonl", excludeFromPersonalMemory: true },
      { sessionId: "one", origin: { provider: "telegram" } },
    ].entries()) {
      const file = join(sessions, "alias-" + index + ".json");
      await writeFile(
        file,
        JSON.stringify({
          [key]: { sessionId: "one" },
          ["agent:" + agentId + ":chat-alias"]: entry,
        }),
      );
      expect(select(key, file)).toEqual(defaults);
    }
    embedQuery.mockRejectedValueOnce(new Error("offline"));
    const lexical = await manager.search(query, { ...options, caller: "memory_search" });
    expect(lexical[0].snippet).toBe(result[0].snippet);
    const snapshot = () => select(key)[0].snippet;
    // Simulate a legacy content-only file digest at the next startup scan.
    db.exec(
      "UPDATE files SET hash=substr(hash,1,64); UPDATE chunks SET session_turns=NULL; DELETE FROM embedding_cache",
    );
    expect(embedBatch).toHaveBeenCalled();
    embedBatch.mockClear();
    const vectors = () => db.prepare("SELECT id, model, embedding FROM chunks ORDER BY id").all();
    const prior = vectors();
    await writeSession("2024-12-31T00:00:00Z");
    Object.assign(manager, { sessionInitialSyncDone: false });
    await manager.sync({ reason: "startup" });
    expect(embedBatch).not.toHaveBeenCalled();
    expect(vectors()).toEqual(prior);
    expect(snapshot()).toContain("2024-12-31T00:00:00.000Z");
    const checkDenied = (sql: string) => {
      db.exec("SAVEPOINT test_policy");
      try {
        db.exec(sql);
        expect(select(key)).toEqual(defaults);
      } finally {
        db.exec("ROLLBACK TO test_policy; RELEASE test_policy");
      }
    };
    checkDenied("UPDATE chunks SET session_turns=NULL WHERE end_line=5");
    checkDenied("UPDATE chunks SET lifecycle='archived' WHERE end_line=5");
    checkDenied("UPDATE chunks SET lifecycle='expired' WHERE end_line=5");
    checkDenied("UPDATE chunks SET governance_json='broken' WHERE end_line=5");
    checkDenied(
      'UPDATE chunks SET governance_json=\'{"lifespanPolicy":"ttl","ttlMs":1}\',created_at=1 WHERE end_line=5',
    );
    checkDenied(
      "INSERT INTO chunk_supersessions (chunk_id,fact_key,stale_value,created_at) SELECT id,'music','Monday',0 FROM chunks WHERE end_line=5",
    );
    const affected = db.prepare("SELECT text FROM chunks WHERE end_line=5").get() as {
      text: string;
    };
    addSuppression(db, { kind: "chunk_hash", hash: chunkTextHash(affected.text) });
    expect(select(key)).toEqual(defaults);
  } finally {
    await manager?.close();
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  }
}, 90000);
