import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPair, type KeyPair } from "../commerce/envelope.js";
import {
  handleCircleMethod,
  resetCircleRateLimits,
  type CircleOutcome,
} from "../gateway/a2a/circles.js";
import { DEFAULT_MEMBER_SCOPES } from "../memory/circles-store.js";
import { ensureMemoryIndexSchema } from "../memory/memory-schema.js";
import { runMigrations } from "../memory/migrations.js";
import { generateBoxKeyPair } from "./box-crypto.js";
import {
  claimHistory,
  finishHistory,
  HISTORY_PAGE_BYTES,
  HISTORY_PAGE_SIZE,
  historyHeads,
  parseHistoryHeads,
  queueHistory,
  readHistoryPage,
} from "./history.js";
import { createInvite } from "./invites.js";
import { CirclesService, type FetchLike } from "./service.js";

describe("resumable Circle history", () => {
  let ana: CirclesService;
  let bob: CirclesService;
  let circle: string;
  let anaDb: DatabaseSync;
  let anaKey: KeyPair;
  let bobDb: DatabaseSync;
  let dropDeliveries = false;
  let beforeReadReply: (() => Promise<void> | void) | undefined;
  let changeReply: ((outcome: CircleOutcome<unknown>) => CircleOutcome<unknown>) | undefined;
  const databases = new Map<string, DatabaseSync>();

  const fetchImpl: FetchLike = async (url, init) => {
    const db = databases.get(new URL(url).hostname);
    if (!db) throw new Error("Unknown test destination");
    const request = JSON.parse(init?.body ?? "{}") as { method: string; params: unknown };
    if (dropDeliveries && request.method === "circle/event.append")
      return { ok: false, status: 503, text: async () => "offline" };
    let outcome = handleCircleMethod(request.method, request.params, db);
    if (request.method === "circle/events.since") {
      await beforeReadReply?.();
      if (changeReply) outcome = changeReply(outcome);
    }
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify(outcome.ok ? { result: outcome.result } : { error: outcome.error }),
    };
  };

  function node(name: string) {
    const db = new DatabaseSync(":memory:");
    ensureMemoryIndexSchema({
      db,
      embeddingCacheTable: "embedding_cache",
      ftsTable: "chunks_fts",
      ftsEnabled: false,
    });
    runMigrations(db);
    databases.set(`${name}.test`, db);
    const keyPair = generateKeyPair();
    return {
      db,
      keyPair,
      service: new CirclesService({
        db,
        fetchImpl,
        keyPair,
        boxKeys: generateBoxKeyPair(),
        practiceKeys: generateKeyPair(),
        topicBus: null,
        config: {
          circles: {
            enabled: true,
            a2aPublicUrl: `https://${name}.test`,
            mailbox: { enabled: false },
            p2pDial: { enabled: false },
            meshTopic: { enabled: false },
            sandbox: { enabled: false },
            practicePartner: { enabled: false },
          },
        },
      }),
    };
  }

  beforeEach(async () => {
    resetCircleRateLimits();
    dropDeliveries = false;
    beforeReadReply = undefined;
    changeReply = undefined;
    const a = node("ana"),
      b = node("bob");
    ana = a.service;
    anaDb = a.db;
    anaKey = a.keyPair;
    bob = b.service;
    bobDb = b.db;
    const invite = ana.createInviteCode({ name: "History trial" });
    circle = invite.circleId;
    await bob.redeemInviteCode(invite.code);
    dropDeliveries = true;
    await ana.putCanvasCard({
      circleId: circle,
      cardId: "brief",
      cardType: "note",
      title: "A missed brief",
      text: "Shared evidence",
    });
    expect(bob.canvasCards(circle)).toHaveLength(0);
  });
  it("resumes signed chat pages across a gap without duplicating or restoring deleted messages", async () => {
    databases.delete("bob.test");
    const ids: string[] = [];
    for (let i = 0; i < 19; i++)
      ids.push((await ana.sendMessage({ circleId: circle, text: "line " + i })).envelopeId);
    expect(bob.messages(circle)).toHaveLength(0);
    await bob.syncEvents(circle);
    expect(bob.messages(circle)).toHaveLength(16);
    await bob.syncEvents(circle);
    expect(bob.messages(circle)).toHaveLength(19);
    await bob.syncEvents(circle);
    expect(bob.messages(circle)).toHaveLength(19);
    expect(new Set(bob.messages(circle).map((m) => m.envelopeId))).toEqual(new Set(ids));
    anaDb
      .prepare("UPDATE circle_messages SET deleted_at=1,content='' WHERE envelope_id=?")
      .run(ids[0]!);
    expect(
      anaDb.prepare("SELECT seq FROM circle_chat_archive WHERE envelope_id=?").get(ids[0]!),
    ).toBeUndefined();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const db of databases.values()) db.close();
    databases.clear();
  });

  it("keeps progress in verified chain heads and discovers missed changes in existing circles", async () => {
    const prior = bob.historyStatus(circle)!;
    vi.spyOn(Date, "now").mockReturnValue(prior.updatedAt + 300_001);
    expect(await bob.recoverHistory()).toEqual({ applied: 1, changed: true });
    expect(historyHeads(bobDb, circle)).toEqual(historyHeads(anaDb, circle));
    expect(readHistoryPage(anaDb, circle, historyHeads(bobDb, circle))).toMatchObject({
      events: [],
      hasMore: false,
    });
  });

  it("does not apply an in-flight page after membership is revoked locally", async () => {
    beforeReadReply = () => {
      bob.store.removeMember(circle, ana.pubkey);
    };
    await bob.syncEvents(circle);
    expect(bob.canvasCards(circle)).toHaveLength(0);
    expect(bob.historyStatus(circle)).toMatchObject({ state: "limited", reason: "membership" });
  });

  it("does not restore a circle deleted during the fetch", async () => {
    beforeReadReply = () => {
      bob.store.deleteCircle(circle);
    };
    await bob.syncEvents(circle);
    expect(bob.historyStatus(circle)).toBeNull();
    expect(bob.canvasCards(circle)).toHaveLength(0);
    expect(bob.store.getCircle(circle)).toBeNull();
  });

  it("refuses valid signed history belonging to another circle", async () => {
    const invite = ana.createInviteCode({ name: "Another circle" });
    await bob.redeemInviteCode(invite.code);
    await ana.putCanvasCard({
      circleId: invite.circleId,
      cardId: "foreign",
      cardType: "note",
      title: "Other group's source",
      text: "Foreign evidence",
    });
    const foreign = readHistoryPage(anaDb, invite.circleId, {});
    changeReply = () => ({ ok: true, result: foreign });
    await bob.syncEvents(circle);
    expect(bob.canvasCards(circle)).toHaveLength(0);
    expect(bob.canvasCards(invite.circleId)).toHaveLength(0);
    expect(bob.historyStatus(circle)).toMatchObject({ state: "limited", reason: "invalid" });
  });

  it("checks signed chat separately from canvas history and rejects edited content", async () => {
    databases.delete("bob.test");
    await ana.sendMessage({ circleId: circle, text: "Original" });
    changeReply = (outcome) => {
      if (outcome.ok) {
        const page = outcome.result as {
          chat: { items: { envelope: { body: { text: string } } }[] };
        };
        page.chat.items[0]!.envelope.body.text = "Changed";
      }
      return outcome;
    };
    await bob.syncEvents(circle);
    expect(bob.historyStatus(circle)).toMatchObject({ state: "limited", reason: "invalid" });
    expect(bob.messages(circle)).toHaveLength(0);
    changeReply = undefined;
    await bob.syncEvents(circle);
    expect(bob.messages(circle)[0]?.content).toContain("Original");
  });

  it("allows the original author to re-share old messages without accepting expired ledger events", async () => {
    databases.delete("bob.test");
    await ana.sendMessage({ circleId: circle, text: "Original" });
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31 * 86400000);
    expect(ana.sharePreviousChat(circle, [bob.pubkey]).shared).toBe(1);
    await bob.syncEvents(circle);
    expect(bob.messages(circle)[0]?.content).toContain("Original");
    expect(bob.historyStatus(circle)).toMatchObject({ state: "limited", reason: "expired" });
  });

  it("reports old envelopes as incomplete without relaxing the replay window", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31 * 86_400_000);
    await bob.syncEvents(circle);
    expect(bob.canvasCards(circle)).toHaveLength(0);
    expect(bob.historyStatus(circle)).toMatchObject({ state: "limited", reason: "expired" });
  });

  it("preserves signature validation for requested history", async () => {
    const page = readHistoryPage(anaDb, circle, {});
    page.events[0]!.envelope.signature = "invalid";
    changeReply = () => ({ ok: true, result: page });
    await bob.syncEvents(circle);
    expect(bob.canvasCards(circle)).toHaveLength(0);
    expect(bob.historyStatus(circle)).toMatchObject({ state: "limited", reason: "invalid" });
  });

  it("backs off a receive limit, then resumes without a new manual request", async () => {
    changeReply = () => ({
      ok: false,
      error: { code: -32600, message: "rate limited; slow down" },
    });
    await bob.syncEvents(circle);
    expect(bob.historyStatus(circle)).toMatchObject({ state: "waiting", reason: "rate_limited" });
    changeReply = undefined;
    expect(await bob.recoverHistory()).toEqual({ applied: 0, changed: false });
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31_000);
    expect(await bob.recoverHistory()).toEqual({ applied: 1, changed: true });
  });

  it("does not declare an older peer's truncated response complete", async () => {
    changeReply = () => ({ ok: true, result: { events: [] } });
    await bob.syncEvents(circle);
    expect(bob.historyStatus(circle)).toMatchObject({ state: "limited", reason: "outdated_peer" });
    expect(await bob.recoverHistory()).toEqual({ applied: 0, changed: false });
  });

  it("leases survive a stalled worker and reject its late finish after another worker takes over", () => {
    const now = Date.now();
    queueHistory(bobDb, circle, ana.pubkey, now);
    const first = claimHistory(bobDb, now)!;
    expect(claimHistory(bobDb, now)).toBeNull();
    queueHistory(bobDb, circle, ana.pubkey, now + 1);
    expect(claimHistory(bobDb, now + 1)).toBeNull();
    const second = claimHistory(bobDb, now + 30_001)!;
    expect(second).not.toBeNull();
    finishHistory(bobDb, first, { state: "checked", applied: 500 }, now + 30_002);
    expect(bob.historyStatus(circle)?.applied).toBe(0);
    finishHistory(
      bobDb,
      second,
      { state: "waiting", reason: "unreachable", applied: 0 },
      now + 30_003,
    );
    expect(bob.historyStatus(circle)).toMatchObject({ state: "waiting", applied: 0 });
  });

  it("rejects malformed or unbounded peer cursors", () => {
    for (const value of [
      null,
      [],
      { bad: { seq: 0, hash: "a".repeat(64) } },
      { [ana.pubkey]: { seq: -1, hash: "a".repeat(64) } },
      { [ana.pubkey]: { seq: 0, hash: "bad" } },
    ])
      expect(parseHistoryHeads(value)).toBeNull();
    expect(parseHistoryHeads(historyHeads(anaDb, circle))).toEqual(historyHeads(anaDb, circle));
  });

  it("bounds pages by encoded bytes even when fewer than 32 large changes fit", async () => {
    for (let i = 0; i < HISTORY_PAGE_SIZE; i++) {
      await ana.putCanvasCard({
        circleId: circle,
        cardId: "brief",
        cardType: "note",
        title: "Large shared brief",
        text: "界".repeat(3900),
      });
    }
    const page = readHistoryPage(anaDb, circle, {});
    expect(page.events.length).toBeGreaterThan(0);
    expect(page.events.length).toBeLessThan(HISTORY_PAGE_SIZE);
    expect(Buffer.byteLength(JSON.stringify(page), "utf8")).toBeLessThanOrEqual(HISTORY_PAGE_BYTES);
    expect(page.hasMore).toBe(true);
  });

  it("returns signed evidence when a peer claims the same sequence with a conflicting hash", () => {
    const heads = historyHeads(anaDb, circle);
    heads[ana.pubkey]!.hash = "0".repeat(64);
    const page = readHistoryPage(anaDb, circle, heads);
    expect(page.events).toHaveLength(1);
    const stored = anaDb
      .prepare(
        "SELECT envelope_json FROM circle_events WHERE circle_id = ? AND author_pubkey = ? ORDER BY seq DESC LIMIT 1",
      )
      .get(circle, ana.pubkey) as { envelope_json: string };
    expect(page.events[0]!.envelope).toEqual(JSON.parse(stored.envelope_json));
    expect(page.hasMore).toBe(false);
  });

  it("retains the inviter's self-signed mesh address for recovery after joining", async () => {
    const peerId = "12D3" + "A".repeat(48);
    const invite = createInvite(anaDb, {
      circleId: circle,
      circleName: "History trial",
      circleKind: "connection",
      inviterKey: anaKey,
      inviterA2aUrl: "https://ana.test",
      inviterPeerId: peerId,
      scopes: DEFAULT_MEMBER_SCOPES,
    });
    await bob.redeemInviteCode(invite.code);
    expect(bob.store.getMember(circle, ana.pubkey)?.peerId).toBe(peerId);
  });
});
