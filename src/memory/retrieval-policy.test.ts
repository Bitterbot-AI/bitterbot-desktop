import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MemoryGovernance } from "./governance.js";
import { ensureMemoryIndexSchema } from "./memory-schema.js";
import { activeCandidates, activePolicy, type PolicyRow } from "./retrieval-policy.js";

const active: PolicyRow = {
  lifecycle: "activated",
  lifecycle_state: "active",
  created_at: 100,
  governance_json: null,
};
const ttl = { lifespanPolicy: "ttl", ttlMs: 100 };
describe("retrieval policy", () => {
  it("expires at the boundary and fails closed for invalid clocks", () => {
    const row = { ...active, governance_json: JSON.stringify(ttl) };
    expect(activePolicy(row, 199)).toEqual(ttl);
    expect(activePolicy(row, 200)).toBeNull();
    expect(activePolicy(row, 99)).toBeNull();
    expect(activePolicy({ ...row, created_at: null }, 150)).toBeNull();
    expect(activePolicy(active)).toEqual({});
  });
  it.each([
    "{",
    "null",
    "[]",
    "false",
    JSON.stringify({ ...ttl, ttlMs: 0 }),
    JSON.stringify({ ...ttl, ttlMs: "100" }),
    JSON.stringify({ lifespanPolicy: "unknown" }),
  ])("rejects malformed policy %s", (governance_json) => {
    expect(activePolicy({ ...active, governance_json }, 125)).toBeNull();
  });
  it("filters deleted, forgotten and elapsed rows without reordering live candidates", () => {
    const db = new DatabaseSync(":memory:");
    try {
      ensureMemoryIndexSchema({
        db,
        embeddingCacheTable: "embedding_cache",
        ftsTable: "chunks_fts",
        ftsEnabled: false,
      });
      const insert = db.prepare(
        "INSERT INTO chunks(id,path,start_line,end_line,hash,model,text,embedding,updated_at,created_at,governance_json) VALUES(?, 'a',1,1,'h','m','test','[]',1,1,?)",
      );
      for (const id of ["a", "b", "c", "d", "e"])
        insert.run(
          id,
          JSON.stringify(
            id === "b"
              ? ttl
              : { accessScope: "public", sensitivity: id === "a" ? "personal" : "normal" },
          ),
        );
      db.exec(
        "UPDATE chunks SET lifecycle_state='forgotten' WHERE id='c'; UPDATE chunks SET lifecycle='expired' WHERE id='d'",
      );
      const results = ["e", "b", "c", "missing", "a", "d"].map((id, rank) => ({ id, rank }));
      expect(activeCandidates(db, results)).toEqual([results[0], results[4]]);
      const gov = new MemoryGovernance(db);
      const local = { actor: "local_agent", purpose: "read" };
      const remote = { actor: "peer", purpose: "read" };
      expect(gov.canAccess("a", local)).toBe(true);
      expect(gov.canAccess("a", remote)).toBe(false);
      expect(gov.canAccess("e", remote)).toBe(true);
      for (const id of ["b", "c", "d"]) expect(gov.canAccess(id, local)).toBe(false);
    } finally {
      db.close();
    }
  });
});
