import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPair, pubkeyId, type KeyPair } from "../commerce/envelope.js";
import type { BitterbotConfig } from "../config/types.bitterbot.js";
import { handleCircleMethod, resetCircleRateLimits } from "../gateway/a2a/circles.js";
import { blobDigest, buildMailboxProof, handleMailboxMethod } from "../gateway/a2a/mailbox.js";
import { startGuestServer } from "../gateway/circles-guest-server.js";
import { DEFAULT_MEMBER_SCOPES, MAX_CIRCLE_MEMBERS } from "../memory/circles-store.js";
import { ensureMemoryIndexSchema } from "../memory/memory-schema.js";
import { runMigrations } from "../memory/migrations.js";
import { generateBoxKeyPair, sealToBox, type BoxKeyPair } from "./box-crypto.js";
import { resolveTopicCircle } from "./circle-topic.js";
import { setDisclosureGrant } from "./disclosure.js";
import { makeCircleEnvelope } from "./envelope.js";
import { checkEvidence, saveSource } from "./evidence.js";
import { guestBrowser } from "./guest-test-helpers.js";
import { createInvite, parseInviteCode } from "./invites.js";
import { pendingJoinBackoffMs } from "./pending-join.js";
import { decryptTopicFrame, parseEncryptedTopicFrame } from "./sender-keys.js";
import { CirclesService, type FetchLike } from "./service.js";
import { observeWorkVersion } from "./task.js";

// PLAN-31 C1 end-to-end: two nodes (two DBs, two keys), a fake fetch that
// routes each dial to the OTHER node's real A2A handlers. Exercises the full
// ceremony: invite -> join -> roster mirror -> message -> presence ->
// reciprocity, with no HTTP server involved.

function openDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  ensureMemoryIndexSchema({
    db,
    embeddingCacheTable: "embedding_cache",
    ftsTable: "chunks_fts",
    ftsEnabled: false,
  });
  runMigrations(db);
  return db;
}

/**
 * Routes https://<host>.test/a2a to that host's DB via the real handlers.
 * mailbox/* verbs are served even when a host is marked offline — the
 * asymmetric-window case: the relay stays up while the friend's laptop is
 * closed, so circle/* dials fail but deposited mail persists.
 */
function meshFetch(
  nodes: Record<string, DatabaseSync>,
  opts: { offline?: Set<string>; boxKeys?: Record<string, BoxKeyPair> } = {},
): FetchLike {
  return async (url, init) => {
    const host = /https:\/\/([a-z]+)\.test\//.exec(url)?.[1];
    const db = host ? nodes[host] : undefined;
    if (!db) {
      return { ok: false, status: 502, text: async () => "no such node" };
    }
    const rpc = JSON.parse(init?.body ?? "{}") as {
      id: string;
      method: string;
      params: unknown;
    };
    const isMailbox = rpc.method.startsWith("mailbox/");
    if (!isMailbox && opts.offline?.has(host as string)) {
      return { ok: false, status: 502, text: async () => "node offline" };
    }
    const outcome = isMailbox
      ? handleMailboxMethod(rpc.method, rpc.params, db, Date.now())
      : handleCircleMethod(rpc.method, rpc.params, db, Date.now(), {
          boxKeys: host ? opts.boxKeys?.[host] : undefined,
        });
    const body = outcome.ok
      ? { jsonrpc: "2.0", result: outcome.result, id: rpc.id }
      : { jsonrpc: "2.0", error: outcome.error, id: rpc.id };
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  };
}

function makeConfig(name: string, host: string, mailboxHost?: string): BitterbotConfig {
  return {
    circles: {
      enabled: true,
      a2aPublicUrl: `https://${host}.test`,
      displayName: name,
      ...(mailboxHost ? { mailbox: { url: `https://${mailboxHost}.test`, serve: false } } : {}),
    },
  };
}

describe("CirclesService end-to-end (two nodes)", () => {
  let anaDb: DatabaseSync;
  let bobDb: DatabaseSync;
  let ana: CirclesService;
  let bob: CirclesService;
  let anaKey: KeyPair;
  let bobKey: KeyPair;

  beforeEach(() => {
    resetCircleRateLimits();
    anaDb = openDb();
    bobDb = openDb();
    anaKey = generateKeyPair();
    bobKey = generateKeyPair();
    const fetchImpl = meshFetch({ ana: anaDb, bob: bobDb });
    ana = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl,
      keyPair: anaKey,
    });
    bob = new CirclesService({
      db: bobDb,
      config: makeConfig("Bob's agent", "bob"),
      fetchImpl,
      keyPair: bobKey,
    });
  });

  const decision = {
    cardId: "venue",
    cardType: "decision",
    title: "Where should we meet?",
    text: "Hall\nGarden",
  };
  const origin = "http://127.0.0.1:19009";
  async function setupGuest() {
    const circleId = ana.createCircle({ name: "Secret name" });
    await ana.putCanvasCard({ ...decision, circleId });
    const g = ana.guests;
    const view = g.inspect(circleId, "venue");
    const issue = (approval = true) =>
      g.manage(
        circleId,
        "venue",
        { binding: view.binding, action: "issue", approval, forwardable: true },
        origin,
      ).link!;
    return { g, circleId, view, issue };
  }
  it("claims once, waits for approval, validates the session and records one pass even across retries", async () => {
    const { g, circleId, view, issue } = await setupGuest();
    const link = issue();
    const session = guestBrowser(link);
    const claim = session("claim");
    const waiting = await g.browser("claim", claim);
    const reference = g.inspect(circleId, "venue").tickets[0]?.reference;
    expect(waiting).toEqual({ state: "waiting", reference });
    expect(() =>
      g.manage(
        circleId,
        "venue",
        { action: "approve", id: claim.id, binding: view.binding, reference: "wrong" },
        origin,
      ),
    ).toThrow(/Review/);
    await expect(g.browser("claim", guestBrowser(link)("claim"))).rejects.toThrow();
    await expect(g.browser("answer", session("answer", view.binding, -1))).resolves.toMatchObject({
      state: "waiting",
    });
    g.manage(
      circleId,
      "venue",
      { action: "approve", id: claim.id, binding: view.binding, reference },
      origin,
    );
    const ready = await ana.guests.browser("status", session("status"));
    expect(ready).toMatchObject({ state: "ready", question: decision.title });
    expect(JSON.stringify(ready)).not.toContain("Secret name");
    expect(JSON.stringify(ready)).not.toContain(ana.pubkey);
    const answer = session("answer", view.binding, -1, "Alex");
    await expect(g.browser("answer", { ...answer, choice: 0 })).rejects.toThrow();
    const [a, b] = await Promise.all([g.browser("answer", answer), g.browser("answer", answer)]);
    expect(a).toMatchObject({ state: "received" });
    expect(b).toEqual(a);
    expect(await ana.guests.browser("status", session("status"))).toEqual(a);
    expect(g.inspect(circleId, "venue").answers).toEqual([
      expect.objectContaining({ name: "Alex", choice: -1 }),
    ]);
    expect(
      g.manage(circleId, "venue", { action: "report", id: claim.id }, origin).view.answers[0],
    ).toMatchObject({ hidden: true, reported: true, name: "" });
    expect(ana.store.getMembers(circleId)).toHaveLength(1);
    expect(ana.messages(circleId)).toHaveLength(0);
    expect(ana.agentDrafts(circleId)).toHaveLength(0);
  });
  it("blocks unknown peers and delivers an encrypted guest response outside member votes", async () => {
    const { circleId, code } = ana.createInviteCode({ name: "Secret meeting" });
    await bob.redeemInviteCode(code);
    await ana.putCanvasCard({ ...decision, circleId });
    const guest = ana.guests;
    expect(guest.inspect(circleId, "venue").reason).toMatch(/compatible/);
    await bob.heartbeat();
    const view = guest.inspect(circleId, "venue");
    expect(view.reason).toBeNull();
    const args = { action: "issue", approval: false, forwardable: true, binding: view.binding };
    expect(() => bob.guests.manage(circleId, "venue", args, origin)).toThrow(/creator/);
    const session = guestBrowser(guest.manage(circleId, "venue", args, origin).link!);
    await guest.browser("claim", session("claim"));
    await guest.browser("answer", session("answer", view.binding, 0, "Guest Alex"));
    expect(bob.guests.inspect(circleId, "venue").answers).toMatchObject([
      { choice: 0, name: "Guest Alex" },
    ]);
    expect(bob.guests.counts(circleId).get(viewCardRevision())).toBe(1);
    function viewCardRevision() {
      return bob.canvasCards(circleId)[0]!.revision;
    }
    expect(bob.canvasCards(circleId)[0]?.slices).toHaveLength(0);
    const row = bobDb
      .prepare("SELECT body_json FROM circle_events WHERE event_type='guest.answer'")
      .get();
    expect(String(row?.body_json)).not.toContain("Guest Alex");
  });
  it("rejects forwarding without confirmation, expired, revoked and superseded questions", async () => {
    const { g, circleId, view, issue } = await setupGuest();
    expect(() =>
      g.manage(
        circleId,
        "venue",
        { action: "issue", approval: false, binding: view.binding },
        origin,
      ),
    ).toThrow(/forward/);
    const expired = guestBrowser(issue())("claim");
    anaDb.prepare("UPDATE circle_guest_tickets SET expires=0 WHERE id=?").run(expired.id);
    await expect(g.browser("claim", expired)).rejects.toThrow();
    const revoked = guestBrowser(issue(false));
    await g.browser("claim", revoked("claim"));
    g.manage(circleId, "venue", { action: "revoke", id: revoked("claim").id }, origin);
    await expect(g.browser("answer", revoked("answer", view.binding, 1))).rejects.toThrow();
    const pending = guestBrowser(issue(false));
    await g.browser("claim", pending("claim"));
    await ana.putCanvasCard({ ...decision, circleId, title: "New question" });
    await expect(g.browser("answer", pending("answer", view.binding, 0))).rejects.toThrow();
    expect(() => issue()).toThrow(/updated/);
  });
  it("invalidates claims on a roster change and preserves revocation through a pause", async () => {
    const { g, circleId, view, issue } = await setupGuest();
    const killed = guestBrowser(issue(false));
    g.pause(true);
    g.pause(false);
    await expect(g.browser("claim", killed("claim"))).rejects.toThrow();
    const session = guestBrowser(issue(false));
    await g.browser("claim", session("claim"));
    const invite = ana.createInviteCode({ circleId });
    await bob.redeemInviteCode(invite.code);
    await expect(g.browser("answer", session("answer", view.binding, 0))).rejects.toThrow();
  });
  it("isolates the guest HTTP origin and does not redeem on GET", async () => {
    const { g, circleId, view } = await setupGuest();
    const server = await startGuestServer(0, async () => g);
    try {
      const link = g.manage(
        circleId,
        "venue",
        { action: "issue", approval: false, forwardable: true, binding: view.binding },
        server.origin,
      ).link!;
      const browser = guestBrowser(link);
      const page = await fetch(link);
      expect(page.status).toBe(200);
      expect(page.headers.get("referrer-policy")).toBe("no-referrer");
      expect(await page.text()).not.toContain(decision.title);
      expect(g.inspect(circleId, "venue").tickets[0]?.state).toBe("open");
      const post = (path: string, source: string) =>
        fetch(server.origin + "/" + path, {
          method: "POST",
          headers: { "Content-Type": "application/json", origin: source },
          body: JSON.stringify(browser("claim")),
        });
      expect((await post("claim", "https://invalid.example")).status).toBe(403);
      expect((await post("circles.send", server.origin)).status).toBe(404);
      expect(await (await post("claim", server.origin)).json()).toMatchObject({ state: "ready" });
    } finally {
      server.close();
    }
  });
  it("protects an older owner from a silent assignment until their node supports offers", async () => {
    const { circleId, code } = ana.createInviteCode({ name: "Project" });
    await bob.redeemInviteCode(code);
    observeWorkVersion(anaDb, bob.pubkey, undefined, Date.now());
    const work = {
      circleId,
      cardId: "work",
      title: "Report",
      text: "Monday",
      cardType: "task",
      task: { owner: bob.pubkey, offer: true, done: false, remind: false, due: null },
    };
    await expect(ana.putCanvasCard(work)).rejects.toThrow(/update Bitterbot/);
    expect(bob.canvasCards(circleId)).toHaveLength(0);
    await bob.heartbeat();
    await ana.putCanvasCard(work);
    expect(bob.canvasCards(circleId)[0]?.task?.offer).toBe(true);
  });

  it("links a task to the chat and binds the response to the proposed owner and revision", async () => {
    const { circleId, code } = ana.createInviteCode({ name: "Repairs" });
    await bob.redeemInviteCode(code);
    const { envelopeId } = await ana.sendMessage({ circleId, text: "Book the library" });
    const work = {
      circleId,
      cardId: "booking",
      title: "Book the room",
      text: "Saturday",
      cardType: "task",
      sourceEnvelopeId: envelopeId,
      task: { owner: bob.pubkey, due: "2027-02-28", offer: true, remind: true, done: false },
    };
    await expect(ana.putCanvasCard({ ...work, sourceEnvelopeId: "unknown" })).rejects.toThrow(
      /no longer available/,
    );
    await ana.putCanvasCard(work);
    const current = () => ana.canvasCards(circleId).find((c) => c.cardId === "booking")!;
    const first = current();
    expect(first.sourceEnvelopeId).toBe(envelopeId);
    expect(first.response).toBeUndefined();
    expect(bob.canvasCards(circleId)[0]?.revision).toBe(first.revision);
    const answer = (status: string, note = "") => ({
      circleId,
      cardId: work.cardId,
      slot: "task-response",
      value: status + ":" + first.revision,
      note,
    });
    await expect(ana.putCanvasSlice(answer("accepted"))).rejects.toThrow(/proposed owner/);
    await expect(bob.putCanvasSlice(answer("done"))).rejects.toThrow(/proposed owner/);
    await bob.putCanvasSlice(answer("change", "Can we move it to Sunday?"));
    expect(current().response?.status).toBe("change");
    await bob.putCanvasSlice(answer("declined"));
    expect(current().response?.status).toBe("declined");
    await bob.putCanvasSlice(answer("accepted"));
    await bob.putCanvasSlice(answer("done", "Receipt 42"));
    expect(current().response?.note).toBe("Receipt 42");
    expect(current().task?.done).toBe(true);
    await bob.putCanvasSlice(answer("reopened"));
    expect(current().task?.done).toBe(false);
    await ana.putCanvasCard({ ...work, text: "Revised terms", expectedRevision: first.revision });
    expect(current().response).toBeUndefined();
    await expect(bob.putCanvasSlice(answer("accepted"))).rejects.toThrow(/proposed owner/);
    await expect(ana.putCanvasCard({ ...work, expectedRevision: first.revision })).rejects.toThrow(
      /changed/,
    );
  });

  it("requires approval, isolates the helper budget and answers a signed question on its actual thread", async () => {
    const { circleId, code } = ana.createInviteCode({ name: "Workshop" });
    await bob.redeemInviteCode(code);
    const ask = await bob.askPeople({
      circleId,
      category: "plans",
      question: "How do we verify this?",
    });
    const q = ana.messages(circleId).find((m) => m.threadId === ask.threadId)!;
    expect(q.kind).toBe("ask");
    const calls: number[] = [];
    const svc = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana", "ana"),
      keyPair: anaKey,
      fetchImpl: meshFetch({ ana: anaDb, bob: bobDb }),
      draftLlm: async (prompt, _signal, budget) => {
        expect(prompt).toContain("You are Skeptic");
        calls.push(budget!);
        return "Check a second source.";
      },
    });
    const scope = {
      action: "reply",
      helper: "Skeptic",
      messageIds: [q.envelopeId],
      answerTo: q.envelopeId,
      maxTokens: 200,
    };
    expect(() => svc.requestAgentReplyDraft({ circleId, scope })).toThrow(/approve/);
    expect(() =>
      svc.requestAgentReplyDraft({ circleId, scope: { ...scope, maxTokens: 900, approved: true } }),
    ).toThrow(/budget/);
    expect(() =>
      svc.requestAgentReplyDraft({
        circleId,
        scope: { ...scope, helper: "@boss", approved: true },
      }),
    ).toThrow();
    svc.requestAgentReplyDraft({ circleId, scope: { ...scope, approved: true } });
    await svc.generateAgentDrafts();
    expect(calls).toEqual([200]);
    expect(bob.messages(circleId)).toHaveLength(1);
    const draft = svc.agentDrafts(circleId)[0]!;
    expect(draft.scope?.answerTo).toBe(q.envelopeId);
    await expect(
      ana.sendMessage({
        circleId,
        text: "oops",
        kind: "answer",
        replyTo: q.envelopeId!,
        threadId: "wrong",
      }),
    ).rejects.toThrow(/question/);
    const review = { circleId, draftId: draft.draftId, text: draft.content };
    await svc.publishReviewed(review, svc.reviewAgentDraft(review).token);
    expect(bob.messages(circleId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "answer",
          threadId: ask.threadId,
          replyTo: q.envelopeId,
          agentAuthored: true,
        }),
      ]),
    );
    expect(await ana.answerPendingAsks()).toMatchObject({ awaitingHuman: 0 });
  });

  it("keeps independent evidence and passes separate from member votes, even across revisions", async () => {
    const { circleId, code } = ana.createInviteCode({ name: "Views" });
    await bob.redeemInviteCode(code);
    const card = {
      circleId,
      cardId: "open",
      cardType: "perspectives",
      title: "Which option?",
      text: "",
    };
    await ana.putCanvasCard(card);
    const rev = ana.canvasCards(circleId)[0]!.revision;
    const response = {
      circleId,
      cardId: "open",
      slot: "perspective",
      value: rev + "\nanswer\nTry Friday",
      note: "Survey 3".repeat(100),
    };
    await ana.putCanvasSlice(response);
    await expect(ana.putCanvasSlice(response)).rejects.toThrow(/once/);
    await bob.putCanvasSlice({ ...response, value: rev + "\npass", note: "" });
    expect(
      ana
        .canvasCards(circleId)[0]
        ?.slices.map((s) => s.note)
        .toSorted(),
    ).toEqual(["", "Survey 3".repeat(100)]);
    await ana.putCanvasCard({ ...card, title: "New question", expectedRevision: rev });
    await expect(bob.putCanvasSlice(response)).rejects.toThrow(/current/);
  });

  it("rejects stale sources before a model call and a changed audience before release", async () => {
    const { circleId, code } = ana.createInviteCode({ name: "Workshop" });
    const prompts: string[] = [];
    const svc = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana", "ana"),
      keyPair: anaKey,
      draftLlm: async (prompt) => {
        prompts.push(prompt);
        return "Shared draft";
      },
    });
    const card = { circleId, cardId: "choice", title: "Day", text: "Saturday", cardType: "note" };
    await ana.putCanvasCard(card);
    const scope = { action: "reply", cardIds: [card.cardId] };
    expect(() =>
      svc.requestAgentReplyDraft({ circleId, scope: { ...scope, revisions: ["outdated"] } }),
    ).toThrow(/changed/);
    const earlier = ana.canvasCards(circleId)[0]!.contextRevision;
    await ana.putCanvasSlice({
      circleId,
      cardId: card.cardId,
      slot: "review",
      value: "Friday",
      note: "",
    });
    expect(() =>
      svc.requestAgentReplyDraft({ circleId, scope: { ...scope, revisions: [earlier] } }),
    ).toThrow(/changed/);
    svc.requestAgentReplyDraft({ circleId, scope });
    await ana.putCanvasCard({ ...card, text: "Sunday" });
    await svc.generateAgentDrafts();
    expect(prompts).toHaveLength(0);
    svc.requestAgentReplyDraft({ circleId, scope });
    await svc.generateAgentDrafts();
    const draft = svc.agentDrafts(circleId)[0]!;
    await expect(
      svc.publishAgentDraft({ draftId: draft.draftId, audience: [bob.pubkey] }),
    ).rejects.toThrow(/membership/);
    await bob.redeemInviteCode(code);
    await expect(svc.publishAgentDraft({ draftId: draft.draftId })).rejects.toThrow(/membership/);
    expect(bob.messages(circleId)).toHaveLength(0);
  });

  it("distinguishes two peer speakers and a reply without passing their raw keys", async () => {
    const circleId = ana.createCircle({ name: "Schedule" });
    const m1 = await ana.sendMessage({ circleId, text: "I can do it" });
    const m2 = await ana.sendMessage({ circleId, text: "Me too" });
    const m3 = await ana.sendMessage({ circleId, text: "Which day?" });
    const peer = pubkeyId(generateKeyPair());
    const setAuthor = anaDb.prepare(
      "UPDATE circle_messages SET author_pubkey=?,direction='in',reply_to=? WHERE envelope_id=?",
    );
    setAuthor.run(bob.pubkey, null, m1.envelopeId);
    setAuthor.run(peer, m1.envelopeId, m2.envelopeId);
    setAuthor.run(bob.pubkey, m2.envelopeId, m3.envelopeId);
    let received = "";
    const svc = new CirclesService({
      db: anaDb,
      keyPair: anaKey,
      config: makeConfig("Ana", "ana"),
      draftLlm: async (prompt) => {
        received = prompt;
        return "Needs an owner.";
      },
    });
    svc.requestAgentReplyDraft({
      circleId,
      scope: { action: "tasks", messageIds: [m1.envelopeId, m2.envelopeId, m3.envelopeId] },
    });
    await svc.generateAgentDrafts();
    expect(received.match(/"by":"P1"/g)).toHaveLength(2);
    expect(received).toContain('"by":"P2"');
    expect(received).toContain('"replyTo":"M1"');
    expect(received).not.toContain(peer);
    expect(received).not.toContain(bob.pubkey);
  });

  it("converges concurrent joins at the 15-person cap and delivers in both directions", async () => {
    const nodes: Record<string, DatabaseSync> = { ana: anaDb };
    const fetchImpl = meshFetch(nodes);
    const host = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana", "ana"),
      keyPair: anaKey,
      fetchImpl,
    });
    const circleId = host.createCircle({ name: "Club" });
    const others = Array.from({ length: MAX_CIRCLE_MEMBERS - 1 }, (_, i) => {
      const name = "person" + String.fromCharCode(97 + i);
      const db = openDb();
      nodes[name] = db;
      return new CirclesService({
        db,
        fetchImpl,
        config: makeConfig(name, name),
        keyPair: generateKeyPair(),
        boxKeys: generateBoxKeyPair(),
      });
    });
    try {
      const invites = others.map(() => host.createInviteCode({ circleId }));
      await Promise.all(others.map((member, i) => member.redeemInviteCode(invites[i]!.code)));
      await vi.waitFor(
        () => expect(others[0]!.store.getMembers(circleId)).toHaveLength(MAX_CIRCLE_MEMBERS),
        { timeout: 5000 },
      );
      for (const peer of others)
        expect(peer.store.getMembers(circleId)).toHaveLength(MAX_CIRCLE_MEMBERS);
      await Promise.all([
        others[0]!.sendMessage({ circleId, text: "first" }),
        others.at(-1)!.sendMessage({ circleId, text: "last" }),
      ]);
      for (const peer of [host, ...others]) expect(peer.messages(circleId)).toHaveLength(2);
    } finally {
      for (const peer of others) peer.dbHandle.close();
    }
  }, 60000);

  it("keeps the selected message across newer topics, scrubs invite codes and honors cancellation", async () => {
    const { circleId, code } = ana.createInviteCode({ name: "Project" });
    const source = await ana.sendMessage({ circleId, text: "Original question " + code });
    const prompts: string[] = [];
    const service = new CirclesService({
      db: anaDb,
      keyPair: anaKey,
      config: makeConfig("Ana", "ana"),
      draftLlm: async (prompt) => {
        prompts.push(prompt);
        return "Reviewed";
      },
    });
    const scope = { action: "reply", messageIds: [source.envelopeId] };
    expect(service.requestAgentReplyDraft({ circleId, scope }).queued).toBe(true);
    for (let i = 0; i < 11; i++)
      await ana.sendMessage({ circleId, text: "irrelevant discussion " + i });
    await service.generateAgentDrafts();
    expect(prompts[0]).toContain("Original question");
    expect(prompts[0]).not.toContain("irrelevant discussion");
    expect(prompts[0]).not.toContain(code);
    service.requestAgentReplyDraft({ circleId, scope });
    service.setAssistantMode(circleId, "off");
    expect(ana.requestAgentReplyDraft({ circleId, scope }).queued).toBe(false);
    service.setAssistantMode(circleId, "request");
    await service.generateAgentDrafts();
    expect(prompts).toHaveLength(1);
    expect(service.agentDrafts(circleId)).toEqual([]);
  });

  it("cannot restore a canceled in-flight draft or disclose another circle's selected source", async () => {
    const circleId = ana.createCircle({ name: "Work" });
    const other = ana.createCircle({ name: "Elsewhere" });
    const source = await ana.sendMessage({ circleId: other, text: "separate discussion" });
    let calls = 0;
    let canceled: AbortSignal | undefined;
    const service = new CirclesService({
      db: anaDb,
      keyPair: anaKey,
      config: makeConfig("Ana", "ana"),
      draftLlm: async (_prompt, signal) => {
        canceled = signal;
        calls++;
        ana.setAssistantMode(circleId, "off");
        return "withdrawn";
      },
    });
    service.requestAgentReplyDraft({
      circleId,
      scope: { action: "reply", messageIds: [source.envelopeId] },
    });
    await service.generateAgentDrafts();
    expect(calls).toBe(0);
    service.requestAgentReplyDraft({ circleId, scope: { action: "reply", guidance: "Help" } });
    await service.generateAgentDrafts();
    expect(calls).toBe(1);
    expect(canceled?.aborted).toBe(true);
    expect(service.agentDrafts(circleId)).toEqual([]);
  });

  it("keeps Unicode and colliding poll options distinct, and counts people independently of participation", async () => {
    const { circleId, code } = ana.createInviteCode({ name: "Poll" });
    await bob.redeemInviteCode("https://join.bitterbot.ai/i#" + code);
    const cardId = "poll";
    const labels = [
      "東京",
      "大阪",
      "Option with a very long prefix A",
      "Option with a very long prefix B",
      "A",
      "B",
    ];
    await ana.putCanvasCard({
      circleId,
      cardId,
      title: "Choose",
      cardType: "decision",
      text: labels.join("\n"),
    });
    const poll = () => ana.sandboxState(circleId).sessions[0]!;
    expect(new Set(poll().options.map((o) => o.label))).toEqual(new Set(labels));
    const vote = (svc: CirclesService, n: number) =>
      svc.postSandboxMove({
        circleId,
        cardId,
        kind: "vote",
        optionId: poll().options[n]!.optionId,
      });
    await vote(ana, 0);
    expect(poll().agreedOptionId).toBeNull();
    await vote(bob, 0);
    expect(poll().agreedOptionId).toBe(poll().options[0]!.optionId);
    await vote(ana, 1);
    expect(poll().agreedOptionId).toBeNull();
    expect(Object.values(poll().votes).flat()).toHaveLength(2);
    await ana.closeSandboxSession({ circleId, cardId, reason: "done" });
    await expect(vote(bob, 1)).rejects.toThrow(/finished/);
  });

  it("keeps private matches off the wire and excludes other opinions in independent reviews", async () => {
    const { circleId, code } = ana.createInviteCode({ name: "Research" });
    await bob.redeemInviteCode(code);
    const cardId = "review";
    await bob.putCanvasCard({
      circleId,
      cardId,
      title: "Evidence",
      text: "Source A",
      cardType: "commission",
    });
    await bob.putCanvasSlice({ circleId, cardId, slot: "review", value: "peer opinion", note: "" });
    const prompts: string[] = [];
    const svc = new CirclesService({
      db: anaDb,
      keyPair: anaKey,
      config: makeConfig("Ana", "ana"),
      draftLlm: async (prompt) => {
        prompts.push(prompt);
        return "Analysis";
      },
    });
    for (const action of ["research", "compare", "match"]) {
      svc.requestAgentReplyDraft({ circleId, scope: { action, cardIds: [cardId] } });
      await svc.generateAgentDrafts();
    }
    expect(prompts[0]).toContain("Source A");
    expect(prompts[0]).not.toContain("peer opinion");
    expect(prompts[1]).toContain("peer opinion");
    const match = svc.agentDrafts(circleId).find((d) => d.scope?.action === "match")!;
    await expect(svc.publishAgentDraft({ draftId: match.draftId })).rejects.toThrow(/Private/);
    expect(bob.messages(circleId)).toHaveLength(0);
  });

  it("paginates literal full-history matches across ties, excluding deletions and other circles", async () => {
    const circleId = ana.createCircle({ name: "Notes" });
    const other = ana.createCircle({ name: "Away" });
    await ana.sendMessage({ circleId: other, text: "50% Complete" });
    for (const text of [
      "50% Complete",
      "50% complete again",
      "501 complete",
      "50% complete deleted",
      "latest",
    ])
      await ana.sendMessage({ circleId, text });
    anaDb.prepare("UPDATE circle_messages SET created_at=42 WHERE circle_id=?").run(circleId);
    anaDb.prepare("UPDATE circle_messages SET deleted_at=43 WHERE content LIKE '%deleted'").run();
    const first = ana.messages(circleId, 1, undefined, undefined, "50% complete")[0]!;
    const next = ana.messages(circleId, 10, first.createdAt, first.messageId, "50% complete");
    expect([first, ...next].map((m) => m.content).toSorted()).toEqual([
      "50% Complete",
      "50% complete again",
    ]);
  });
  it("carries task assignments, due dates, reminders and completion across two signed ledgers", async () => {
    const { circleId, code } = ana.createInviteCode({ name: "Work" });
    await bob.redeemInviteCode(code);
    const args = {
      circleId,
      cardId: "one",
      cardType: "task",
      title: "Plan",
      text: "Gather inputs",
    };
    const task = { owner: pubkeyId(bobKey), due: "2028-02-29", done: false, remind: true };
    await expect(
      ana.putCanvasCard({ ...args, task: { ...task, due: "2027-02-29" } }),
    ).rejects.toThrow(/date/);
    await expect(
      ana.putCanvasCard({ ...args, task: { ...task, owner: pubkeyId(generateKeyPair()) } }),
    ).rejects.toThrow(/member/);
    await ana.putCanvasCard({ ...args, task });
    expect(bob.canvasCards(circleId)[0]?.task).toEqual(task);
    await bob.putCanvasCard({ ...args, task: { ...task, done: true } });
    expect(ana.canvasCards(circleId)[0]?.task?.done).toBe(true);
    expect(ana.messages(circleId)).toHaveLength(0);
  });
  it("claims a private draft once across procedure, canvas and chat destinations", async () => {
    const { circleId, code } = ana.createInviteCode({ name: "Work" });
    await bob.redeemInviteCode(code);
    const svc = new CirclesService({
      db: anaDb,
      keyPair: anaKey,
      config: makeConfig("Ana", "ana"),
      fetchImpl: meshFetch({ ana: anaDb, bob: bobDb }),
      draftLlm: async () => "Do these steps",
    });
    svc.requestAgentReplyDraft({ circleId, scope: { action: "brief", guidance: "Draft steps" } });
    await svc.generateAgentDrafts();
    const draftId = svc.agentDrafts(circleId)[0]!.draftId;
    const attempts = await Promise.allSettled([
      svc.publishAgentDraft({ draftId, destination: "procedure", text: "Edited steps" }),
      svc.publishAgentDraft({ draftId, destination: "canvas" }),
      svc.publishAgentDraft({ draftId }),
    ]);
    expect(attempts.map((x) => x.status)).toEqual(["fulfilled", "rejected", "rejected"]);
    expect(bob.canvasCards(circleId)).toMatchObject([
      { cardType: "procedure", text: "Edited steps" },
    ]);
    expect(bob.messages(circleId)).toHaveLength(0);
  });
  it("runs an opted-in weekly routine once, skips empty rooms and suppresses repeat automatic suggestions", async () => {
    const circleId = ana.createCircle({ name: "Project" });
    const calls: string[] = [];
    const svc = new CirclesService({
      db: anaDb,
      keyPair: anaKey,
      config: makeConfig("Ana", "ana"),
      draftLlm: async (prompt) => {
        calls.push(prompt);
        return "Send the agenda.";
      },
    });
    const due = () => anaDb.prepare("UPDATE circle_routines SET next_at=?").run(Date.now() - 1);
    expect(svc.assistantState(circleId).routine).toBeNull();
    svc.scheduleRoutine(circleId, {
      action: "tasks",
      nextAt: Date.now() + 60000,
      guidance: "Agenda",
    });
    due();
    await svc.generateAgentDrafts();
    expect(calls).toHaveLength(0);
    await ana.sendMessage({ circleId, text: "Check with the team" });
    due();
    await Promise.all([svc.generateAgentDrafts(), svc.generateAgentDrafts()]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("Check with the team");
    expect(svc.agentDrafts(circleId)[0]?.scope?.weekly).toBe(true);
    svc.rateDraft(circleId, svc.agentDrafts(circleId)[0]!.draftId, "irrelevant");
    due();
    await svc.generateAgentDrafts();
    expect(calls).toHaveLength(2);
    expect(svc.agentDrafts(circleId)).toHaveLength(1);
    expect(svc.messages(circleId)).toHaveLength(1);
    svc.setAssistantMode(circleId, "off");
    svc.setAssistantMode(circleId, "request");
    expect(svc.assistantState(circleId).routine).toBeNull();
    expect(svc.agentDrafts(circleId)).toHaveLength(0);
  });
  it("binds public quotes to checked same-circle pages and rejects invented or expired evidence", async () => {
    const circleId = ana.createCircle({ name: "Sources" });
    const { sourceId } = saveSource(
      anaDb,
      circleId,
      "https://example.org/page",
      "A report on transportation. The route was closed for three days.",
    );
    const scope = { action: "compare" as const, sourceIds: [sourceId] };
    const text = '"The route was closed for three days." [W1]';
    expect(() =>
      checkEvidence(anaDb, circleId, scope, '"The route was closed indefinitely." [W1]'),
    ).toThrow();
    expect(() => checkEvidence(anaDb, circleId, scope, text + " [M7]")).toThrow();
    expect(() => checkEvidence(anaDb, "elsewhere", scope, text)).toThrow();
    const svc = new CirclesService({
      db: anaDb,
      keyPair: anaKey,
      config: makeConfig("Ana", "ana"),
      draftLlm: async () => text,
    });
    svc.requestAgentReplyDraft({ circleId, scope });
    await svc.generateAgentDrafts();
    expect(svc.agentDrafts(circleId)[0]?.content).toContain("[W1] https://example.org/page");
    anaDb.exec("UPDATE circle_sources SET expires_at=0");
    expect(() => checkEvidence(anaDb, circleId, scope, text)).toThrow(/expired/);
  });

  it("connects two nodes: invite -> join -> mirrored rosters on both sides", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    const joined = await bob.redeemInviteCode(invite.code);
    expect(joined.circleId).toBe(invite.circleId);
    expect(joined.members).toBe(2);

    // Ana's node (the server side) has Bob as an active member.
    const anaView = ana.store.getMembers(invite.circleId).map((m) => m.memberPubkey);
    expect(anaView.toSorted()).toEqual([pubkeyId(anaKey), pubkeyId(bobKey)].toSorted());

    // Bob's node mirrored the same circle id + roster.
    const bobView = bob.store.getMembers(invite.circleId).map((m) => m.memberPubkey);
    expect(bobView.toSorted()).toEqual(anaView.toSorted());

    // Both count exactly one connection (the friend-node count).
    expect(ana.connectionCount()).toBe(1);
    expect(bob.connectionCount()).toBe(1);
  });

  it("refuses to mint invites for a circle at the member cap", () => {
    const invite = ana.createInviteCode({ name: "Tahoe Crew" });
    let filler = 0;
    while (ana.store.activeMemberCount(invite.circleId) < MAX_CIRCLE_MEMBERS) {
      ana.store.addMember({
        circleId: invite.circleId,
        memberPubkey: `ed25519:${String(filler++).padStart(64, "0")}`,
      });
    }
    expect(() => ana.createInviteCode({ circleId: invite.circleId })).toThrow(/invites refused/);
    // A different (un-full) circle still mints fine.
    expect(ana.createInviteCode({ name: "Another" }).circleId).not.toBe(invite.circleId);
  });

  it("carries a conversation both ways and computes reciprocity", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;

    const bobSend = await bob.sendMessage({
      circleId,
      text: "my human wants to plan Tahoe",
    });
    expect(bobSend.delivered).toEqual([pubkeyId(anaKey)]);
    expect(bobSend.failed).toEqual([]);
    // B5: the outbound row records the delivery truth.
    expect(bob.messages(circleId).find((m) => m.direction === "out")?.deliveryStatus).toBe(
      "delivered",
    );

    // Ana's inbound buffer holds Bob's message, wrapped.
    const anaInbox = ana.messages(circleId).filter((m) => m.direction === "in");
    expect(anaInbox).toHaveLength(1);
    expect(anaInbox[0]?.content).toContain("plan Tahoe");
    expect(anaInbox[0]?.content.toLowerCase()).toContain("untrusted");

    const anaSend = await ana.sendMessage({ circleId, text: "the 14th works for us" });
    expect(anaSend.delivered).toEqual([pubkeyId(bobKey)]);

    // Reciprocity: each side has one reciprocated peer this week.
    expect(ana.reciprocity()).toEqual({ reciprocatedPeers: 1, activePeers: 1 });
    expect(bob.reciprocity()).toEqual({ reciprocatedPeers: 1, activePeers: 1 });
  });

  it("threads a reply to the parent's envelope id across nodes (A3)", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;

    // Ana sends; the envelope id is the reference every node shares.
    const sent = await ana.sendMessage({ circleId, text: "who's got the notes?" });
    const bobInbox = bob.messages(circleId).filter((m) => m.direction === "in");
    expect(bobInbox[0]?.envelopeId).toBe(sent.envelopeId);

    // Bob replies to it; Ana receives the reply carrying the same reference…
    await bob.sendMessage({ circleId, text: "i do!", replyTo: sent.envelopeId });
    const anaReply = ana.messages(circleId).find((m) => m.direction === "in" && m.replyTo);
    expect(anaReply?.replyTo).toBe(sent.envelopeId);
    // …and Ana holds the parent under that envelope id, so it resolves locally.
    expect(ana.messages(circleId).some((m) => m.envelopeId === sent.envelopeId)).toBe(true);
    await ana.sendMessage({ circleId, text: "Unrelated" });
    expect(
      ana
        .messages(circleId, 100, undefined, undefined, undefined, sent.envelopeId)
        .map((m) => m.envelopeId),
    ).toHaveLength(2);
  });

  it("shares earlier chat only with the exact reviewed peers, in any order", async () => {
    const circleId = ana.createCircle({ name: "Crew", kind: "trip" });
    await ana.sendMessage({ circleId, text: "before the join" });
    await bob.redeemInviteCode(ana.createInviteCode({ circleId }).code);
    const carol = pubkeyId(generateKeyPair());
    ana.store.addMember({
      circleId,
      memberPubkey: carol,
      displayName: "Carol",
      a2aUrl: "https://carol.test",
    });
    for (const invalid of [null, [bob.pubkey], [bob.pubkey, bob.pubkey], [bob.pubkey, {}]]) {
      expect(() => ana.sharePreviousChat(circleId, invalid)).toThrow(/Membership/);
    }
    expect(ana.sharePreviousChat(circleId, [carol, bob.pubkey]).shared).toBe(1);
  });

  it("pages history with `before` and exposes read markers (Phase A timeline)", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;

    await bob.sendMessage({ circleId, text: "one" });
    await bob.sendMessage({ circleId, text: "two" });
    await bob.sendMessage({ circleId, text: "three" });
    // Pin deterministic timestamps — real traffic lands in the same ms, and
    // the pager cuts strictly-older-than.
    for (const [word, t] of [
      ["one", 1000],
      ["two", 2000],
      ["three", 3000],
    ] as const) {
      anaDb
        .prepare(`UPDATE circle_messages SET created_at = ? WHERE circle_id = ? AND content LIKE ?`)
        .run(t, circleId, `%${word}%`);
    }

    // Recent window, newest-first.
    expect(ana.messages(circleId, 2).map((m) => m.createdAt)).toEqual([3000, 2000]);
    // The next page: strictly older than the caller's oldest loaded message.
    expect(ana.messages(circleId, 2, 2000).map((m) => m.createdAt)).toEqual([1000]);
    // Past the top of history: empty (the UI reads a short page as "done").
    expect(ana.messages(circleId, 100, 1000)).toEqual([]);

    // Tied-millisecond burst (mailbox drains stamp many rows in one ms): the
    // keyset cursor (before + beforeId) reaches the rows a bare timestamp
    // cursor would skip forever.
    anaDb
      .prepare(
        `UPDATE circle_messages SET created_at = 2000 WHERE circle_id = ? AND created_at = ?`,
      )
      .run(circleId, 1000); // now: three@3000, two@2000, one@2000
    const win = ana.messages(circleId, 2); // [3000, tied-higher-id@2000]
    expect(win.map((m) => m.createdAt)).toEqual([3000, 2000]);
    const cursor = win[1] as { createdAt: number; messageId: string };
    const next = ana.messages(circleId, 2, cursor.createdAt, cursor.messageId);
    expect(next.map((m) => m.createdAt)).toEqual([2000]); // the tied sibling
    expect((next[0] as { messageId: string }).messageId < cursor.messageId).toBe(true);
    // Without the tiebreak the tied sibling is unreachable — the old bug.
    expect(ana.messages(circleId, 2, 2000)).toEqual([]);

    // Read markers: absent until the human opens the circle, then the divider
    // frontier the UI freezes; unread clears with it.
    expect(ana.lastReadByCircle()[circleId]).toBeUndefined();
    expect(ana.unreadByCircle()[circleId]).toBe(3);
    ana.markRead(circleId);
    expect(ana.lastReadByCircle()[circleId]).toBeGreaterThan(0);
    expect(ana.unreadByCircle()[circleId]).toBeUndefined();
  });

  it("flips agent drafts live so the posture chip stays honest (Phase C)", () => {
    // Test services have no draft LLM wired, so posture is "off" regardless —
    // but the switch itself must flip immediately without a restart.
    expect(ana.agentDraftsEnabled()).toBe(true);
    ana.setAgentDraftsEnabled(false);
    expect(ana.agentDraftsEnabled()).toBe(false);
    expect(ana.selfAgentPosture()).toBe("off");
    ana.setAgentDraftsEnabled(true);
    expect(ana.agentDraftsEnabled()).toBe(true);
  });

  it("shares a canvas card across nodes and folds put/update/remove (C1)", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;
    const tick = () => new Promise((r) => setTimeout(r, 3)); // distinct updated_at for LWW

    // Ana adds a card; Bob (online) receives it via the event fan-out.
    await ana.putCanvasCard({
      circleId,
      cardId: "card1",
      cardType: "note",
      title: "Krebs cycle",
      text: "acetyl-CoA → …",
    });
    expect(bob.canvasCards(circleId).map((c) => c.title)).toContain("Krebs cycle");
    expect(bob.canvasCards(circleId)[0]?.authorPubkey).toBe(pubkeyId(anaKey));

    // Update the same card (LWW by updated_at) — the newer text wins on both nodes.
    await tick();
    await ana.putCanvasCard({
      circleId,
      cardId: "card1",
      cardType: "note",
      title: "Krebs cycle (v2)",
      text: "acetyl-CoA → citrate → …",
    });
    expect(bob.canvasCards(circleId).find((c) => c.cardId === "card1")?.title).toBe(
      "Krebs cycle (v2)",
    );
    expect(bob.canvasCards(circleId)).toHaveLength(1); // still one card, not two

    // Remove tombstones it everywhere.
    await tick();
    await ana.removeCanvasCard({ circleId, cardId: "card1" });
    expect(bob.canvasCards(circleId).some((c) => c.cardId === "card1")).toBe(false);
    expect(ana.canvasCards(circleId).some((c) => c.cardId === "card1")).toBe(false);
  });

  it("folds per-member votes on a Decision Card (C2)", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;
    const tick = () => new Promise((r) => setTimeout(r, 3));

    // Ana posts a decision (a card of type "decision"); both members vote (slices).
    await ana.putCanvasCard({
      circleId,
      cardId: "d1",
      cardType: "decision",
      title: "When do we review?",
      text: "Thu\nFri",
    });
    await ana.putCanvasSlice({
      circleId,
      cardId: "d1",
      slot: "vote",
      value: "Thu",
      note: "after 6",
    });
    await bob.putCanvasSlice({ circleId, cardId: "d1", slot: "vote", value: "Thu", note: "" });

    // Both nodes see the decision card with two vote slices, attributed.
    const bobCard = bob.canvasCards(circleId).find((c) => c.cardId === "d1");
    expect(bobCard?.cardType).toBe("decision");
    const votes = (bobCard?.slices ?? []).filter((s) => s.slot === "vote");
    expect(votes).toHaveLength(2);
    expect(votes.map((v) => v.value).toSorted()).toEqual(["Thu", "Thu"]);

    // A member changing their vote is LWW per author — not a second vote.
    await tick();
    await ana.putCanvasSlice({ circleId, cardId: "d1", slot: "vote", value: "Fri", note: "" });
    const after = (bob.canvasCards(circleId).find((c) => c.cardId === "d1")?.slices ?? []).filter(
      (s) => s.slot === "vote",
    );
    expect(after).toHaveLength(2); // still two voters
    expect(after.find((v) => v.authorPubkey === pubkeyId(anaKey))?.value).toBe("Fri");
  });

  it("assembles a study guide from per-member section slices (C3)", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;
    const tick = () => new Promise((r) => setTimeout(r, 3));

    // Ana posts the guide skeleton: sections ride the card text, one per line
    // (same shape as decision options). Contributions are per-section slices.
    await ana.putCanvasCard({
      circleId,
      cardId: "sg1",
      cardType: "study",
      title: "BIO-204 Midterm 2",
      text: "Glycolysis\nKrebs cycle\nElectron transport",
    });

    // Both members contribute to the SAME section — slices merge per author,
    // they don't overwrite. A contribution is paragraph-sized (>200 chars),
    // which pins the raised slice value cap. The slots are the REAL renderer
    // mapping — sectionSlot("Glycolysis") etc. — pinned as golden values in
    // desktop/renderer/src/components/circles/StudyGuideCard.test.ts, so this
    // test breaks if the cross-node section→slot contract drifts.
    const anaContribution =
      "Glycolysis: glucose → 2 pyruvate in the cytosol; net 2 ATP (substrate-level) + 2 NADH. " +
      "Investment phase burns 2 ATP (hexokinase, PFK-1 = committed step); payoff phase yields 4. " +
      "PFK-1 is the key regulatory valve: ATP/citrate inhibit, AMP/F2,6BP activate.";
    expect(anaContribution.length).toBeGreaterThan(200);
    await ana.putCanvasSlice({
      circleId,
      cardId: "sg1",
      slot: "sec-b9b14b81",
      value: anaContribution,
      note: "lecture 12",
    });
    await bob.putCanvasSlice({
      circleId,
      cardId: "sg1",
      slot: "sec-b9b14b81",
      value: "Mnemonic: Goodness Gracious, Father Franklin...",
      note: "",
    });
    await bob.putCanvasSlice({
      circleId,
      cardId: "sg1",
      slot: "sec-a34f5662",
      value: "8 steps, 2 turns per glucose: 6 NADH, 2 FADH2, 2 GTP.",
      note: "",
    });

    // Every node folds the same assembled guide: 2 authors on glycolysis
    // (Ana's long contribution intact), 1 on Krebs, a gap on ETC.
    for (const node of [ana, bob]) {
      const card = node.canvasCards(circleId).find((c) => c.cardId === "sg1");
      expect(card?.cardType).toBe("study");
      const glyco = (card?.slices ?? []).filter((s) => s.slot === "sec-b9b14b81");
      expect(glyco).toHaveLength(2);
      expect(glyco.find((s) => s.authorPubkey === pubkeyId(anaKey))?.value).toBe(anaContribution);
      expect((card?.slices ?? []).filter((s) => s.slot === "sec-a34f5662")).toHaveLength(1);
      expect((card?.slices ?? []).filter((s) => s.slot === "sec-0806ea9e")).toHaveLength(0);
    }

    // Editing your contribution is LWW per (card, slot, author) — it replaces.
    await tick();
    await bob.putCanvasSlice({
      circleId,
      cardId: "sg1",
      slot: "sec-b9b14b81",
      value: "Mnemonic v2",
      note: "",
    });
    const after = (ana.canvasCards(circleId).find((c) => c.cardId === "sg1")?.slices ?? []).filter(
      (s) => s.slot === "sec-b9b14b81",
    );
    expect(after).toHaveLength(2); // still two contributors
    expect(after.find((s) => s.authorPubkey === pubkeyId(bobKey))?.value).toBe("Mnemonic v2");
  });

  it("only an explicit private action drafts a scoped reply and only approval publishes", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;

    // Ana's node with the quarantined draft LLM injected (the scheduler-owned
    // configuration). The stub records the exact prompt the model would see.
    const prompts: string[] = [];
    const anaDrafting = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl: meshFetch({ ana: anaDb, bob: bobDb }),
      keyPair: anaKey,
      draftLlm: async (p) => {
        prompts.push(p);
        return "Thursday at 6 works for my human.";
      },
    });

    // Bob summons Ana's agent. Delivery succeeds; NOTHING comes back yet.
    const summon = await bob.sendMessage({ circleId, text: "@agent could you do Thursday?" });
    const bobMessagesBefore = bob.messages(circleId).length;

    expect((await anaDrafting.generateAgentDrafts()).generated).toBe(0);
    expect(
      anaDrafting.requestAgentReplyDraft({
        circleId,
        scope: { action: "reply", messageIds: [summon.envelopeId] },
      }).queued,
    ).toBe(true);
    const swept = await anaDrafting.generateAgentDrafts();
    expect(swept.generated).toBe(1);

    // The quarantined prompt: instruction frame ours, ALL circle text wrapped
    // as untrusted, and no reply has left Ana's node autonomously.
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("untrusted data");
    expect(prompts[0]).toContain("<<<EXTERNAL_UNTRUSTED_CONTENT>>>");
    expect(prompts[0]).toContain("Thursday");
    expect(bob.messages(circleId)).toHaveLength(bobMessagesBefore); // quiet: no autonomous outbound

    // The draft is node-local, attributed to the summoner, ready for review.
    const drafts = anaDrafting.agentDrafts(circleId);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.content).toBe("Thursday at 6 works for my human.");
    expect(drafts[0]?.summonAuthorPubkey).toBe(pubkeyId(anaKey));

    // The consent tap: Ana's human edits, then publishes. Bob receives the
    // EDITED text, threaded to his summoning message.
    const draftId = drafts[0]?.draftId ?? "";
    const args = { circleId, draftId, text: "Thursday at 7 works better." };
    const preview = anaDrafting.reviewAgentDraft(args);
    expect(preview.members).toHaveLength(2);
    expect(preview.edited).toBe(true);
    expect(() => anaDrafting.reviewAgentDraft({ ...args, circleId: "other" })).toThrow();
    await expect(
      anaDrafting.publishReviewed({ ...args, text: "changed" }, preview.token),
    ).rejects.toThrow(/review/i);
    await expect(anaDrafting.publishReviewed(args, preview.token)).rejects.toThrow(/review/i);
    const next = anaDrafting.reviewAgentDraft(args);
    anaDb
      .prepare("UPDATE circle_members SET status='left' WHERE circle_id=? AND member_pubkey=?")
      .run(circleId, pubkeyId(bobKey));
    await expect(anaDrafting.publishReviewed(args, next.token)).rejects.toThrow();
    anaDb
      .prepare("UPDATE circle_members SET status='active' WHERE circle_id=? AND member_pubkey=?")
      .run(circleId, pubkeyId(bobKey));
    expect(bob.messages(circleId)).toHaveLength(bobMessagesBefore);
    await anaDrafting.publishReviewed(args, anaDrafting.reviewAgentDraft(args).token);
    const bobInbound = bob.messages(circleId).filter((m) => m.direction === "in");
    expect(bobInbound.at(-1)?.content).toContain("Thursday at 7 works better.");
    expect(bobInbound.at(-1)?.replyTo).toBe(summon.envelopeId);
    expect(anaDrafting.agentDrafts(circleId)).toHaveLength(0); // consumed
    // Mockup pin 2: provenance crosses the wire — Bob's copy knows Ana's
    // AGENT wrote this (and Ana's own out row is marked too), while Bob's
    // human-typed summon stays unmarked.
    expect(bobInbound.at(-1)?.agentAuthored).toBe(true);
    expect(
      anaDrafting
        .messages(circleId)
        .filter((m) => m.direction === "out")
        .at(-1)?.agentAuthored,
    ).toBe(true);
    expect(bob.messages(circleId).find((m) => m.direction === "out")?.agentAuthored).toBe(false);

    // Discard is the other consent path: nothing leaves, the draft is gone.
    await bob.sendMessage({ circleId, text: "@agent one more thing?" });
    anaDrafting.requestAgentReplyDraft({ circleId });
    await anaDrafting.generateAgentDrafts();
    const second = anaDrafting.agentDrafts(circleId)[0];
    const bobCount = bob.messages(circleId).length;
    anaDrafting.discardAgentDraft(second?.draftId ?? "");
    expect(anaDrafting.agentDrafts(circleId)).toHaveLength(0);
    expect(bob.messages(circleId)).toHaveLength(bobCount);
    const copy = {
      circleId,
      draftId: "copy-11111111-2222-3333-4444-555555555555",
      text: "Totals only · 42",
    };
    const snapshot = anaDrafting.reviewAgentDraft(copy);
    expect(snapshot.references).toEqual([]);
    expect(anaDrafting.agentDrafts(circleId)).toEqual([]);
    expect(bob.messages(circleId)).toHaveLength(bobCount);
    const sent = await anaDrafting.publishReviewed(copy, snapshot.token);
    expect(sent.envelopeId).toBeTruthy();
    expect(
      bob.messages(circleId).find((m) => m.envelopeId === sent.envelopeId && m.direction === "in")
        ?.content,
    ).toContain("Totals only · 42");
    expect(() => anaDrafting.reviewAgentDraft(copy)).toThrow(/earlier copy/);
    expect(bob.messages(circleId)).toHaveLength(bobCount + 1);
  });

  it("typed mentions and published output cannot trigger generation", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;
    const anaDrafting = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl: meshFetch({ ana: anaDb, bob: bobDb }),
      keyPair: anaKey,
      draftLlm: async () => "ok — here's a summary. ping @agent again if needed",
    });

    await anaDrafting.sendMessage({ circleId, text: "@agent summarize where we are" });
    expect((await anaDrafting.generateAgentDrafts()).generated).toBe(0);
    anaDrafting.requestAgentReplyDraft({ circleId });
    expect((await anaDrafting.generateAgentDrafts()).generated).toBe(1);

    // The generated draft itself contains "@agent". Publishing it must NOT
    // queue another draft — agent output never re-enters generation.
    const draft = anaDrafting.agentDrafts(circleId)[0];
    await anaDrafting.publishAgentDraft({ draftId: draft?.draftId ?? "" });
    expect((await anaDrafting.generateAgentDrafts()).generated).toBe(0);
    expect(anaDrafting.agentDrafts(circleId)).toHaveLength(0);
  });

  it("Phase B: racing publishes send exactly once; discard after claim loses", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;
    const anaDrafting = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl: meshFetch({ ana: anaDb, bob: bobDb }),
      keyPair: anaKey,
      draftLlm: async () => "Thursday works.",
    });
    await bob.sendMessage({ circleId, text: "@agent thoughts?" });
    anaDrafting.requestAgentReplyDraft({ circleId });
    await anaDrafting.generateAgentDrafts();
    const draftId = anaDrafting.agentDrafts(circleId)[0]?.draftId ?? "";

    // Two publishes race (a double-tap across a re-mount): the atomic claim
    // lets exactly one through; the circle receives exactly one message.
    const results = await Promise.allSettled([
      anaDrafting.publishAgentDraft({ draftId }),
      anaDrafting.publishAgentDraft({ draftId }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const bobInbound = bob
      .messages(circleId)
      .filter((m) => m.direction === "in" && m.content.includes("Thursday works."));
    expect(bobInbound).toHaveLength(1);
    // And a discard on the consumed draft fails — it already shipped.
    expect(() => anaDrafting.discardAgentDraft(draftId)).toThrow(/not awaiting review/);
  });

  it("B2: agent-drafted slice — request → generate → consent-publish onto the canvas", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;
    const prompts: string[] = [];
    const anaDrafting = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl: meshFetch({ ana: anaDb, bob: bobDb }),
      keyPair: anaKey,
      draftLlm: async (p) => {
        prompts.push(p);
        return "Thu";
      },
    });

    // Bob posts a decision; Ana asks her agent to pre-fill her vote.
    await bob.putCanvasCard({
      circleId,
      cardId: "d1",
      cardType: "decision",
      title: "When do we review?",
      text: "Thu\nFri",
    });
    expect(
      anaDrafting.requestAgentSliceDraft({ circleId, cardId: "d1", slot: "vote" }).queued,
    ).toBe(true);
    await anaDrafting.generateAgentDrafts();

    // The quarantined prompt saw the card; nothing reached Bob yet.
    expect(prompts[0]).toContain("When do we review?");
    expect(prompts[0]).toContain("<<<EXTERNAL_UNTRUSTED_CONTENT>>>");
    const bobVotesBefore = (bob.canvasCards(circleId).find((c) => c.cardId === "d1")?.slices ?? [])
      .length;
    expect(bobVotesBefore).toBe(0); // no autonomous slice

    // Consent tap: publishing ships Ana's vote through the normal slice path.
    const draft = anaDrafting.agentDrafts(circleId)[0];
    expect(draft?.kind).toBe("slice");
    await anaDrafting.publishAgentDraft({ draftId: draft?.draftId ?? "" });
    const bobVotes = (
      bob.canvasCards(circleId).find((c) => c.cardId === "d1")?.slices ?? []
    ).filter((s) => s.slot === "vote");
    expect(bobVotes).toHaveLength(1);
    expect(bobVotes[0]?.value).toBe("Thu");
    expect(bobVotes[0]?.authorPubkey).toBe(pubkeyId(anaKey));
    expect(anaDrafting.agentDrafts(circleId)).toHaveLength(0);

    // Hardening (review): a frame-breaking slot is refused at request time.
    expect(() =>
      anaDrafting.requestAgentSliceDraft({ circleId, cardId: "d1", slot: "bad\nslot" }),
    ).toThrow(/alphanumeric/);
  });

  it("Ask my agent (chat-scoped): drafts privately with NO summon posted to the circle", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;
    const prompts: string[] = [];
    const anaDrafting = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl: meshFetch({ ana: anaDb, bob: bobDb }),
      keyPair: anaKey,
      draftLlm: async (p) => {
        prompts.push(p);
        return "Thursday works for us.";
      },
    });
    await bob.sendMessage({ circleId, text: "when should we meet?" });

    const bobCountBefore = bob.messages(circleId).length;
    expect(anaDrafting.requestAgentReplyDraft({ circleId }).queued).toBe(true);
    // Nothing reached Bob — no summon message was posted anywhere.
    expect(bob.messages(circleId)).toHaveLength(bobCountBefore);
    expect(anaDrafting.messages(circleId).filter((m) => m.direction === "out")).toHaveLength(0);

    await anaDrafting.generateAgentDrafts();
    // The prompt frames a self-request, not a summon, and stays quarantined.
    expect(prompts[0]).toContain("Your human asked you to draft a reply");
    expect(prompts[0]).not.toContain("summoned you with @agent");
    expect(prompts[0]).toContain("<<<EXTERNAL_UNTRUSTED_CONTENT>>>");

    const draft = anaDrafting.agentDrafts(circleId)[0];
    expect(draft?.kind).toBe("reply");
    expect(draft?.summonEnvelopeId).toBeNull();

    // Consent tap ships it through the normal signed path, agent-attributed.
    await anaDrafting.publishAgentDraft({ draftId: draft?.draftId ?? "" });
    const bobInbound = bob.messages(circleId).filter((m) => m.direction === "in");
    expect(bobInbound.at(-1)?.content).toContain("Thursday works for us.");
    expect(bobInbound.at(-1)?.agentAuthored).toBe(true);
  });

  it("B2: publishing against a tombstoned card is refused; the draft is discarded (§3.2.9)", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;
    const anaDrafting = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl: meshFetch({ ana: anaDb, bob: bobDb }),
      keyPair: anaKey,
      draftLlm: async () => "Thu",
    });
    await ana.putCanvasCard({
      circleId,
      cardId: "d2",
      cardType: "decision",
      title: "Snacks?",
      text: "Thu\nFri",
    });
    anaDrafting.requestAgentSliceDraft({ circleId, cardId: "d2", slot: "vote" });
    await anaDrafting.generateAgentDrafts();
    const draft = anaDrafting.agentDrafts(circleId)[0];

    // The card is removed between generation and consent (review TOCTOU).
    await ana.removeCanvasCard({ circleId, cardId: "d2" });
    await expect(anaDrafting.publishAgentDraft({ draftId: draft?.draftId ?? "" })).rejects.toThrow(
      /no longer on the canvas/,
    );
    // Nothing was appended, and the draft died with the card (§3.2.9:
    // discarded, not handed back — a gone card can't come back the same, so a
    // "ready" draft would just fail forever).
    expect(
      ana
        .canvasCards(circleId)
        .flatMap((c) => c.slices)
        .filter((s) => s.slot === "vote"),
    ).toHaveLength(0);
    expect(anaDrafting.agentDrafts(circleId)).toHaveLength(0);
  });

  it("B2: a retried publish of an already-published draft cannot flip it to discarded (§3.2.9)", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;
    const anaDrafting = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl: meshFetch({ ana: anaDb, bob: bobDb }),
      keyPair: anaKey,
      draftLlm: async () => "Thu",
    });
    await ana.putCanvasCard({
      circleId,
      cardId: "d3",
      cardType: "decision",
      title: "When?",
      text: "Thu\nFri",
    });
    anaDrafting.requestAgentSliceDraft({ circleId, cardId: "d3", slot: "vote" });
    await anaDrafting.generateAgentDrafts();
    const draft = anaDrafting.agentDrafts(circleId)[0]!;

    // Publish succeeds: the slice is on the canvas, the draft is 'published'.
    await anaDrafting.publishAgentDraft({ draftId: draft.draftId });
    expect(
      ana
        .canvasCards(circleId)
        .flatMap((c) => c.slices)
        .filter((s) => s.slot === "vote"),
    ).toHaveLength(1);

    // Now the card is cleared (retires the old id), and the client retries the
    // publish (dropped response / double-tap). The deleted-card check must NOT
    // overwrite the 'published' status to 'discarded' — the move is on the
    // wire; the audit record must not lie that it never shipped.
    await ana.clearCanvasCard({ circleId, cardId: "d3", keepText: true });
    await expect(anaDrafting.publishAgentDraft({ draftId: draft.draftId })).rejects.toThrow();
    const row = anaDb
      .prepare(`SELECT status FROM circle_agent_drafts WHERE draft_id = ?`)
      .get(draft.draftId) as { status: string } | undefined;
    expect(row?.status).toBe("published");
  });

  it("Phase B: the kill switch silences summons end to end", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;
    const offConfig = {
      ...makeConfig("Ana's agent", "ana"),
      circles: {
        ...makeConfig("Ana's agent", "ana").circles,
        agentDrafts: { enabled: false },
      },
    };
    const anaOff = new CirclesService({
      db: anaDb,
      config: offConfig,
      fetchImpl: meshFetch({ ana: anaDb, bob: bobDb }),
      keyPair: anaKey,
      draftLlm: async () => "should never run",
    });
    // Self-summon doesn't queue…
    await anaOff.sendMessage({ circleId, text: "@agent are you there?" });
    await bob.sendMessage({ circleId, text: "@agent hello?" });
    expect((await anaOff.generateAgentDrafts()).generated).toBe(0);
    expect(anaOff.agentDrafts(circleId)).toHaveLength(0);
    const queued = anaDb
      .prepare(`SELECT COUNT(*) AS n FROM circle_agent_drafts WHERE status = 'queued'`)
      .get() as { n: number };
    expect(queued.n).toBe(0);
  });

  it("§5.5: a member removes another node-locally, whose writes are then refused", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;

    // Before removal, Bob's message is delivered to Ana.
    const before = await bob.sendMessage({ circleId, text: "hey" });
    expect(before.delivered).toEqual([pubkeyId(anaKey)]);

    // Nobody can remove themselves (that's leaving, not eviction).
    await expect(ana.removeMember({ circleId, memberPubkey: pubkeyId(anaKey) })).rejects.toThrow(
      /cannot remove yourself/,
    );

    // Ana (creator) prunes Bob from HER node. No epoch bump (review F2/F3).
    const epochBefore = ana.store.getCircle(circleId)?.keyEpoch ?? 0;
    await ana.removeMember({ circleId, memberPubkey: pubkeyId(bobKey) });
    expect(ana.store.getMembers(circleId).map((m) => m.memberPubkey)).toEqual([pubkeyId(anaKey)]);
    expect(ana.store.getCircle(circleId)?.keyEpoch).toBe(epochBefore);

    // Bob (roster intact on his side) writes to Ana; her A2A boundary now
    // default-denies him — delivery fails, the removal actually cut him off.
    const after = await bob.sendMessage({ circleId, text: "let me back in" });
    expect(after.delivered).toEqual([]);
    expect(after.failed).toEqual([pubkeyId(anaKey)]);

    // Re-removing an already-gone member is refused.
    await expect(ana.removeMember({ circleId, memberPubkey: pubkeyId(bobKey) })).rejects.toThrow(
      /no such active member/,
    );

    // Removal is NOT creator-gated (review F1): a non-creator may protect their
    // own node too. Bob prunes Ana from HIS node (last — it empties his roster).
    await bob.removeMember({ circleId, memberPubkey: pubkeyId(anaKey) });
    expect(bob.store.getMembers(circleId).map((m) => m.memberPubkey)).toEqual([pubkeyId(bobKey)]);
  });

  it("§5.5: removal fans a signed notice to the REMAINING members, never the evictee", async () => {
    const carolDb = openDb();
    const carolKey = generateKeyPair();
    const fetchImpl = meshFetch({ ana: anaDb, bob: bobDb, carol: carolDb });
    ana = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl,
      keyPair: anaKey,
    });
    bob = new CirclesService({
      db: bobDb,
      config: makeConfig("Bob's agent", "bob"),
      fetchImpl,
      keyPair: bobKey,
    });
    const carol = new CirclesService({
      db: carolDb,
      config: makeConfig("Carol's agent", "carol"),
      fetchImpl,
      keyPair: carolKey,
    });
    const circleId = ana.createCircle({ name: "Tahoe Crew", kind: "trip" });
    await bob.redeemInviteCode(ana.createInviteCode({ circleId }).code);
    await carol.redeemInviteCode(ana.createInviteCode({ circleId }).code);

    await ana.removeMember({ circleId, memberPubkey: pubkeyId(bobKey) });

    // Carol received the notice as a `system`-kind message attributed to Ana.
    const carolNotice = carol
      .messages(circleId)
      .find((m) => m.kind === "system" && m.direction === "in");
    expect(carolNotice).toBeDefined();
    expect(carolNotice?.authorPubkey).toBe(pubkeyId(anaKey));
    expect(carolNotice?.content).toContain(pubkeyId(bobKey).slice(0, 24));
    expect(carolNotice?.content).toContain("review their membership on your node");
    // Informational only: Carol's ROSTER is untouched — her human decides.
    expect(carol.store.getMember(circleId, pubkeyId(bobKey))?.status).toBe("active");

    // The evictee got nothing: removal preceded the fan-out, and peerMembers
    // is active-only.
    expect(bob.messages(circleId).filter((m) => m.direction === "in")).toHaveLength(0);

    // Ana's node keeps its own outbound copy as a system line with delivery
    // status, so her chat shows what her node told the circle.
    const anaCopy = ana
      .messages(circleId)
      .find((m) => m.kind === "system" && m.direction === "out");
    expect(anaCopy).toBeDefined();
    expect(anaCopy?.deliveryStatus).toBe("delivered");
  });

  it("§5.5: the removal notice is best-effort — unreachable peers never fail the removal", async () => {
    const offline = new Set<string>();
    const fetchImpl = meshFetch({ ana: anaDb, bob: bobDb }, { offline });
    ana = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl,
      keyPair: anaKey,
    });
    bob = new CirclesService({
      db: bobDb,
      config: makeConfig("Bob's agent", "bob"),
      fetchImpl,
      keyPair: bobKey,
    });
    const circleId = ana.createCircle({ name: "Crew", kind: "trip" });
    await bob.redeemInviteCode(ana.createInviteCode({ circleId }).code);
    const carolKey = generateKeyPair();
    ana.store.addMember({
      circleId,
      memberPubkey: pubkeyId(carolKey),
      displayName: "Carol",
      a2aUrl: "https://carol.test", // not in the mesh: every dial fails
    });

    // Bob offline, Carol unreachable, no mailboxes: the fan-out fully fails,
    // yet the removal itself commits and resolves without throwing.
    offline.add("bob");
    await ana.removeMember({ circleId, memberPubkey: pubkeyId(carolKey) });
    expect(ana.store.getMember(circleId, pubkeyId(carolKey))?.status).toBe("left");
    const anaCopy = ana
      .messages(circleId)
      .find((m) => m.kind === "system" && m.direction === "out");
    expect(anaCopy?.deliveryStatus).toBe("failed");
  });

  it("§5.5: removal refuses a removed member's event.append too (shared A2A gate)", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;
    // Bob can put a canvas card before removal.
    await bob.putCanvasCard({ circleId, cardId: "c1", cardType: "note", title: "hi", text: "" });
    expect(ana.canvasCards(circleId).some((c) => c.cardId === "c1")).toBe(true);
    // After Ana removes Bob, his event.append is refused — the card does not
    // land on Ana's node (event path shares memberHasScope with messages).
    await ana.removeMember({ circleId, memberPubkey: pubkeyId(bobKey) });
    await bob.putCanvasCard({ circleId, cardId: "c2", cardType: "note", title: "again", text: "" });
    expect(ana.canvasCards(circleId).some((c) => c.cardId === "c2")).toBe(false);
  });

  it("Phase 4b: the study loop — request → quarantined generate → private lens → mastery feedback", async () => {
    const invite = ana.createInviteCode({ name: "Study crew" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;
    await ana.putCanvasCard({
      circleId,
      cardId: "guide",
      cardType: "study",
      title: "Bio 301 final",
      text: "Glycolysis\nKrebs cycle",
    });

    let lastPrompt = "";
    const anaGen = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl: meshFetch({ ana: anaDb, bob: bobDb }),
      keyPair: anaKey,
      draftLlm: async (prompt) => {
        lastPrompt = prompt;
        return "QUIZ\nQ1 [sec-b9b14b81] What does glycolysis yield?\nGAP MAP\nsec-b9b14b81: untouched — start here.\nNEXT REVIEW\nGlycolysis in 1d.";
      },
    });

    expect(anaGen.requestAgentStudyDraft({ circleId, cardId: "guide" }).queued).toBe(true);
    await anaGen.generateAgentDrafts();
    const [draft] = anaGen.agentDrafts(circleId);
    expect(draft?.kind).toBe("study");
    expect(draft?.targetCardId).toBe("guide");
    expect(draft?.content).toContain("Q1 [sec-b9b14b81]");

    // Render-to-own-human ONLY: publish is refused outright, the draft
    // survives for the human, and nothing ever reached the wire.
    await expect(anaGen.publishAgentDraft({ draftId: draft!.draftId })).rejects.toThrow(
      /cannot be published/,
    );
    expect(anaGen.agentDrafts(circleId).some((d) => d.draftId === draft!.draftId)).toBe(true);
    const bobInbound = bobDb
      .prepare(`SELECT COUNT(*) AS n FROM circle_messages WHERE direction = 'in'`)
      .get() as { n: number };
    expect(bobInbound.n).toBe(0);

    // The human quizzes and misses: mastery is THEIR own data, and the next
    // study draft's TRUSTED frame carries it (the loop actually closes).
    anaGen.recordStudyResult({ circleId, cardId: "guide", slot: "sec-b9b14b81", correct: false });
    expect(anaGen.studyState(circleId, "guide")[0]).toMatchObject({
      slot: "sec-b9b14b81",
      box: 0,
      missCount: 1,
    });
    anaGen.discardAgentDraft(draft!.draftId);
    expect(anaGen.requestAgentStudyDraft({ circleId, cardId: "guide" }).queued).toBe(true);
    await anaGen.generateAgentDrafts();
    expect(lastPrompt).toContain("- section sec-b9b14b81");
    expect(lastPrompt).toContain("1 missed");
  });

  it("archives (reversible) and deletes (permanent, node-local) a circle", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;

    // Archive: leaves the active work set but stays in the UI list (restorable),
    // and inbound writes are refused (isWritable false for non-active).
    ana.archiveCircle(circleId);
    expect(ana.listCircles().some((c) => c.circleId === circleId)).toBe(false);
    expect(ana.listCirclesForUi().find((c) => c.circleId === circleId)?.status).toBe("archived");
    expect(ana.store.isWritable(circleId)).toBe(false);
    ana.unarchiveCircle(circleId);
    expect(ana.store.isWritable(circleId)).toBe(true);

    // Delete on Ana's node removes it there; Bob (a separate node) still has it.
    ana.deleteCircle(circleId);
    expect(ana.store.getCircle(circleId)).toBeNull();
    expect(ana.listCirclesForUi().some((c) => c.circleId === circleId)).toBe(false);
    expect(bob.store.getCircle(circleId)?.status).toBe("active"); // friend keeps their copy

    // Guards: delete/unarchive on a gone circle throw.
    expect(() => ana.deleteCircle(circleId)).toThrow(/not found/);
    expect(() => ana.unarchiveCircle(circleId)).toThrow(/not archived/);
  });

  it("§5.6: setting your own name propagates to an existing friend via presence", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;

    // After join, Bob's roster shows Ana's default self-asserted name.
    const before = bob.store.getMember(circleId, pubkeyId(anaKey))?.displayName;
    expect(before).toBe("Ana's agent");

    // Ana renames herself in-app; setDisplayName pushes a presence beat.
    await ana.setDisplayName("Professor Ana");
    expect(ana.myDisplayName()).toBe("Professor Ana");

    // The EXISTING friend's roster refreshed from the presence beat — not a
    // re-join. (Bob hasn't petnamed Ana, so he sees her new self-name.)
    expect(bob.store.getMember(circleId, pubkeyId(anaKey))?.displayName).toBe("Professor Ana");

    // Empty name is refused; the stored name is capped.
    await expect(ana.setDisplayName("   ")).rejects.toThrow(/empty/);
    await ana.setDisplayName("x".repeat(200));
    expect(ana.myDisplayName().length).toBe(80);
  });

  it("§5.6: petnames are node-local, override display_name, and never sync", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);

    // Ana privately labels Bob. It's keyed by pubkey, stored on Ana's node only.
    ana.setPetname(pubkeyId(bobKey), "Bob from class");
    expect(ana.petnames()[pubkeyId(bobKey)]).toBe("Bob from class");
    // It NEVER reaches Bob's node — the peer can't learn your private label.
    expect(bob.petnames()[pubkeyId(bobKey)]).toBeUndefined();

    // You cannot petname yourself, and the pubkey must be well-formed.
    expect(() => ana.setPetname(pubkeyId(anaKey), "me")).toThrow(/yourself/);
    expect(() => ana.setPetname("not-a-key", "x")).toThrow(/invalid member pubkey/);

    // Clearing / empty label removes it.
    ana.setPetname(pubkeyId(bobKey), "   ");
    expect(ana.petnames()[pubkeyId(bobKey)]).toBeUndefined();
  });

  it("folds reactions and pins across nodes (Phase D annotations)", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;
    const tick = () => new Promise((r) => setTimeout(r, 3));

    const sent = await ana.sendMessage({ circleId, text: "pizza friday?" });

    // Both members react; sets MERGE per author on every node.
    await ana.reactToMessage({ circleId, envelopeId: sent.envelopeId, emojis: ["👍"] });
    await bob.reactToMessage({ circleId, envelopeId: sent.envelopeId, emojis: ["🎉", "👍"] });
    for (const node of [ana, bob]) {
      const r = node.messageAnnotations(circleId).reactions[sent.envelopeId] ?? [];
      expect(r).toHaveLength(2);
      expect(r.find((x) => x.authorPubkey === pubkeyId(bobKey))?.emojis).toEqual(["🎉", "👍"]);
    }

    // Toggling replaces the author's set (LWW), never duplicates…
    await tick();
    await bob.reactToMessage({ circleId, envelopeId: sent.envelopeId, emojis: ["🎉"] });
    expect(
      ana
        .messageAnnotations(circleId)
        .reactions[sent.envelopeId]?.find((x) => x.authorPubkey === pubkeyId(bobKey))?.emojis,
    ).toEqual(["🎉"]);
    // …and an empty set clears the author entirely.
    await tick();
    await ana.reactToMessage({ circleId, envelopeId: sent.envelopeId, emojis: [] });
    expect(
      bob
        .messageAnnotations(circleId)
        .reactions[sent.envelopeId]?.some((x) => x.authorPubkey === pubkeyId(anaKey)),
    ).toBeFalsy();

    // Pins: Bob pins Ana's message; both nodes agree; unpin removes it.
    await bob.setMessagePinned({ circleId, envelopeId: sent.envelopeId, pinned: true });
    expect(ana.messageAnnotations(circleId).pins).toEqual([sent.envelopeId]);
    expect(bob.messageAnnotations(circleId).pins).toEqual([sent.envelopeId]);
    // The pinned MESSAGE resolves by envelope id (window-independent, F4).
    expect(ana.pinnedMessages(circleId)[0]?.content).toContain("pizza friday?");
    await tick();
    await ana.setMessagePinned({ circleId, envelopeId: sent.envelopeId, pinned: false });
    expect(bob.messageAnnotations(circleId).pins).toEqual([]);
  });

  it("rename is node-local: your label changes, the friend's copy keeps theirs", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;

    ana.renameCircle({ circleId, name: "Roomies" });
    expect(ana.listCircles().find((c) => c.circleId === circleId)?.name).toBe("Roomies");
    // Nothing crossed the wire — Bob still sees the original name.
    expect(bob.listCircles().find((c) => c.circleId === circleId)?.name).toBe("Ana & Bob");
    expect(() => ana.renameCircle({ circleId, name: "   " })).toThrow(/empty/);
  });

  it("invites an existing connection through the shared circle; they join with the delivered code", async () => {
    // Ana & Bob are connected 1:1.
    const conn = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(conn.code);

    // Ana mints an invite for a NEW group and sends it to Bob through the
    // connection they already share.
    const group = ana.createInviteCode({ name: "Trip crew" });
    const sent = await ana.sendInviteToConnection({
      code: group.code,
      targetPubkey: pubkeyId(bobKey),
      circleName: "Trip crew",
    });
    expect(sent.viaCircleId).toBe(conn.circleId);

    // Bob received the code as a normal signed message in the shared circle…
    const inbound = bob.messages(conn.circleId).filter((m) => m.direction === "in");
    const withCode = inbound.find((m) => m.content.includes(group.code));
    expect(withCode).toBeDefined();

    // …and redeeming it (his consent tap) joins him to the new group.
    await bob.redeemInviteCode(group.code);
    expect(bob.listCircles().some((c) => c.circleId === group.circleId)).toBe(true);
    expect(
      ana.store.getMembers(group.circleId).some((m) => m.memberPubkey === pubkeyId(bobKey)),
    ).toBe(true);

    // No shared circle with a stranger: refused with a helpful message.
    await expect(
      ana.sendInviteToConnection({
        code: group.code,
        targetPubkey: "ed25519:" + "f".repeat(64),
        circleName: "Trip crew",
      }),
    ).rejects.toThrow(/no direct 1:1 circle/);
  });

  it("a target-bound invite refuses every presenter except the intended pubkey", async () => {
    const conn = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(conn.code);

    // Bound to Bob: an interceptor (Cara) redeeming the same code is refused
    // even with the full secret — the code is not a bearer token anymore.
    const bound = ana.createInviteCode({ name: "Trip crew", targetPubkey: pubkeyId(bobKey) });
    const cara = new CirclesService({
      db: openDb(),
      config: makeConfig("Cara's agent", "cara"),
      fetchImpl: meshFetch({ ana: anaDb, bob: bobDb }),
      keyPair: generateKeyPair(),
    });
    await expect(cara.redeemInviteCode(bound.code)).rejects.toThrow(/bound to a different person/);
    // The intended target still joins normally.
    await bob.redeemInviteCode(bound.code);
    expect(bob.listCircles().some((c) => c.circleId === bound.circleId)).toBe(true);
  });

  it("refuses to deliver an invite through a shared circle with bystanders (3+ members)", async () => {
    // Ana, Bob, Cara in ONE group circle; no 1:1 between Ana and Bob.
    const caraKey = generateKeyPair();
    const caraDb = openDb();
    const cara = new CirclesService({
      db: caraDb,
      config: makeConfig("Cara's agent", "cara"),
      fetchImpl: meshFetch({ ana: anaDb, bob: bobDb, cara: caraDb }),
      keyPair: caraKey,
    });
    const g = ana.createInviteCode({ name: "Group" });
    await bob.redeemInviteCode(g.code);
    const g2 = ana.createInviteCode({ circleId: g.circleId });
    await cara.redeemInviteCode(g2.code);
    expect(ana.store.getMembers(g.circleId).length).toBe(3);

    const newCircle = ana.createInviteCode({ name: "Side project" });
    // Delivering through the 3-member group would hand the code to Cara too.
    await expect(
      ana.sendInviteToConnection({
        code: newCircle.code,
        targetPubkey: pubkeyId(bobKey),
        circleName: "Side project",
      }),
    ).rejects.toThrow(/no direct 1:1 circle/);
  });

  it("propagates presence heartbeats into the peer-presence table", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    await bob.heartbeat();
    const seen = ana.peerPresence();
    expect(seen).toHaveLength(1);
    expect(seen[0]?.peerPubkey).toBe(pubkeyId(bobKey));
    expect(seen[0]?.lastStatus).toBe("online");
    // Mockup pin 3: the beat carries Bob's agent posture so Ana's roster can
    // answer "who and what can hear this".
    expect(seen[0]?.workVersion).toBe(1);
    expect(seen[0]?.agentPosture).toBe(bob.selfAgentPosture());
    expect(["summon-only", "off"]).toContain(seen[0]?.agentPosture);
  });

  it("refuses to mint invites without a public URL and on inactive circles", () => {
    const lonely = new CirclesService({
      db: openDb(),
      config: { circles: { enabled: true } },
      fetchImpl: meshFetch({}),
      keyPair: generateKeyPair(),
    });
    expect(() => lonely.createInviteCode({})).toThrow(/a2aPublicUrl/);

    const circleId = ana.createCircle({ name: "Frozen" });
    ana.store.freezeCircle(circleId);
    expect(() => ana.createInviteCode({ circleId })).toThrow(/frozen/);
  });

  it("supports a 3-node circle: one invite each, fan-out reaches everyone", async () => {
    const carolDb = openDb();
    const carolKey = generateKeyPair();
    const fetchImpl = meshFetch({ ana: anaDb, bob: bobDb, carol: carolDb });
    ana = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl,
      keyPair: anaKey,
    });
    bob = new CirclesService({
      db: bobDb,
      config: makeConfig("Bob's agent", "bob"),
      fetchImpl,
      keyPair: bobKey,
    });
    const carol = new CirclesService({
      db: carolDb,
      config: makeConfig("Carol's agent", "carol"),
      fetchImpl,
      keyPair: carolKey,
    });

    const circleId = ana.createCircle({ name: "Tahoe Crew", kind: "trip" });
    await bob.redeemInviteCode(ana.createInviteCode({ circleId }).code);
    await carol.redeemInviteCode(ana.createInviteCode({ circleId }).code);

    // Carol re-syncs the roster through her join (Bob joined first); Ana's
    // fan-out reaches both.
    const report = await ana.sendMessage({ circleId, text: "kickoff: dates poll tomorrow" });
    expect(report.delivered.toSorted()).toEqual([pubkeyId(bobKey), pubkeyId(carolKey)].toSorted());
    expect(bob.messages(circleId).some((m) => m.content.includes("kickoff"))).toBe(true);
    expect(carol.messages(circleId).some((m) => m.content.includes("kickoff"))).toBe(true);
    await ana.heartbeat();
    expect(bob.store.getMembers(circleId)).toHaveLength(3);
    expect((await bob.sendMessage({ circleId, text: "all three" })).delivered).toHaveLength(2);
    expect(carol.messages(circleId).some((m) => m.content.includes("all three"))).toBe(true);
    expect((await carol.sendMessage({ circleId, text: "back" })).delivered).toHaveLength(2);
    bob.store.removeMember(circleId, carol.pubkey);
    anaDb.prepare("DELETE FROM circle_deliveries WHERE state='roster'").run();
    await ana.heartbeat();
    expect(bob.store.getMember(circleId, carol.pubkey)?.status).toBe("left");
  });

  it("delivers through the mailbox when the peer is offline (store-and-forward §3.2)", async () => {
    // relay = a third node hosting mailboxes; bob's laptop will be closed.
    const relayDb = openDb();
    const offline = new Set<string>();
    const nodes = { ana: anaDb, bob: bobDb, relay: relayDb };
    const fetchImpl = meshFetch(nodes, { offline });
    const anaBox = generateBoxKeyPair();
    const bobBox = generateBoxKeyPair();
    ana = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana", "relay"),
      fetchImpl,
      keyPair: anaKey,
      boxKeys: anaBox,
    });
    bob = new CirclesService({
      db: bobDb,
      config: makeConfig("Bob's agent", "bob", "relay"),
      fetchImpl,
      keyPair: bobKey,
      boxKeys: bobBox,
    });

    // Connect while both are online (join advertises box key + mailbox URL).
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;

    // Bob's laptop closes. Ana's send falls back to the relay mailbox.
    offline.add("bob");
    const report = await ana.sendMessage({ circleId, text: "logged the pizza, $42 split 2" });
    expect(report.delivered).toEqual([]);
    expect(report.queued).toEqual([pubkeyId(bobKey)]);
    expect(ana.messages(circleId)[0]?.deliveryStatus).toBe("queued");
    expect(report.failed).toEqual([]);

    // Nothing reached Bob's node yet.
    expect(bob.messages(circleId).filter((m) => m.direction === "in")).toHaveLength(0);
    // The relay stored ciphertext only — the plaintext appears nowhere.
    const stored = relayDb.prepare(`SELECT blob_json FROM mailbox_blobs`).all() as Array<{
      blob_json: string;
    }>;
    expect(stored).toHaveLength(1);
    expect(stored[0]?.blob_json).not.toContain("pizza");

    // Bob wakes and drains his mailbox: the message lands through the SAME
    // hostile-principal path (wrapped), and the relay is emptied by the ack.
    offline.delete("bob");
    const drained = await bob.pollMailbox();
    expect(drained).toEqual({ received: 1, dispatched: 1 });
    const inbox = bob.messages(circleId).filter((m) => m.direction === "in");
    expect(inbox).toHaveLength(1);
    expect(inbox[0]?.content).toContain("pizza");
    expect(ana.messages(circleId)[0]?.deliveryStatus).toBe("delivered");
    expect(inbox[0]?.content.toLowerCase()).toContain("untrusted");
    expect(relayDb.prepare(`SELECT COUNT(*) AS n FROM mailbox_blobs`).get()).toEqual({ n: 0 });

    // A second poll is a no-op (acked), and a replayed live dial of the same
    // envelope would be deduped — delivered exactly once.
    expect(await bob.pollMailbox()).toEqual({ received: 0, dispatched: 0 });
    expect(bob.messages(circleId).filter((m) => m.direction === "in")).toHaveLength(1);
  });

  it("reports a failed send (never a silent retry) when an offline peer has no mailbox", async () => {
    // No mailbox host on either side, so Bob advertises no mailbox URL at join.
    // When his laptop closes there is nowhere to store-and-forward — the send
    // must surface as failed, not vanish. This locks in the corrected contract
    // (an earlier docstring wrongly claimed the mailbox always queues it);
    // PLAN-36 Phase 0 renders this failed state instead of discarding it.
    const offline = new Set<string>();
    const fetchImpl = meshFetch({ ana: anaDb, bob: bobDb }, { offline });
    ana = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl,
      keyPair: anaKey,
    });
    bob = new CirclesService({
      db: bobDb,
      config: makeConfig("Bob's agent", "bob"),
      fetchImpl,
      keyPair: bobKey,
    });

    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;

    offline.add("bob");
    const report = await ana.sendMessage({ circleId, text: "still around?" });
    expect(report.delivered).toEqual([]);
    expect(report.failed).toEqual([pubkeyId(bobKey)]);
    // B5: the outbound row is marked failed, not left looking delivered.
    expect(ana.messages(circleId).find((m) => m.direction === "out")?.deliveryStatus).toBe(
      "failed",
    );
    offline.delete("bob");
    const restarted = new CirclesService({
      db: anaDb,
      keyPair: anaKey,
      fetchImpl,
      config: makeConfig("Ana", "ana"),
    });
    await restarted.retryDelivery(circleId, report.envelopeId);
    expect(bob.messages(circleId)).toHaveLength(1);
    expect(restarted.messages(circleId)[0]?.deliveryStatus).toBe("delivered");
    await expect(restarted.retryDelivery(circleId, report.envelopeId)).rejects.toThrow(
      /Nothing to retry/,
    );
  });

  it("recovers a missing acknowledgement without duplicating the message", async () => {
    const fetch = meshFetch({ ana: anaDb, bob: bobDb });
    let loseResponse = true;
    const sender = new CirclesService({
      db: anaDb,
      keyPair: anaKey,
      config: makeConfig("Ana", "ana"),
      fetchImpl: async (url, init) => {
        const response = await fetch(url, init);
        if (loseResponse && init?.body?.includes("circle/message")) {
          loseResponse = false;
          throw new Error("connection closed after delivery");
        }
        return response;
      },
    });
    const { circleId, code } = sender.createInviteCode({ name: "Test" });
    await bob.redeemInviteCode(code);
    const report = await sender.sendMessage({ circleId, text: "Once" });
    expect(report.failed).toHaveLength(1);
    expect(bob.messages(circleId)).toHaveLength(1);
    await sender.retryDelivery(circleId, report.envelopeId);
    expect(bob.messages(circleId)).toHaveLength(1);
    expect(sender.messages(circleId)[0]?.deliveryStatus).toBe("delivered");
  });

  it("also publishes sends to the circle topic and subscribes active circles (mesh transport)", async () => {
    // PLAN-36 Phase 4: with a topic bus injected, a send fans to the mesh topic
    // (additive to direct/mailbox) and the node subscribes its active circles.
    const published: Array<{ topic: string; frame: string }> = [];
    const subscribed: string[] = [];
    const topicBus = {
      async publish(topic: string, frame: string) {
        published.push({ topic, frame });
      },
      async subscribe(topic: string) {
        subscribed.push(topic);
      },
      async unsubscribe() {},
    };
    const fetchImpl = meshFetch({ ana: anaDb, bob: bobDb });
    // The mesh path is behind the circles.meshTopic kill switch (default OFF
    // until frames are encrypted) — this test opts in explicitly.
    const meshConfig = makeConfig("Ana's agent", "ana");
    meshConfig.circles = { ...meshConfig.circles, meshTopic: { enabled: true } };
    const anaBus = new CirclesService({
      db: anaDb,
      config: meshConfig,
      fetchImpl,
      keyPair: anaKey,
      topicBus,
    });
    const invite = anaBus.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;

    await anaBus.sendMessage({ circleId, text: "hi over the mesh" });
    // Stage 2: the topic copy is ENCRYPTED — plaintext never touches the mesh.
    expect(published.length).toBeGreaterThan(0);
    expect(published.some((p) => p.frame.includes("hi over the mesh"))).toBe(false);
    expect(published.every((p) => parseEncryptedTopicFrame(p.frame) !== null)).toBe(true);
    expect(published.every((p) => /^bitterbot\/circle\/[0-9a-f]{64}\/v1$/.test(p.topic))).toBe(
      true,
    );

    // And the node subscribes the (non-practice) circle's topic to receive.
    await anaBus.ensureCircleSubscriptions();
    expect(subscribed).toContain(published[0]?.topic);
  });

  it("distributes sender keys and members decrypt mesh frames (Stage 2 end-to-end)", async () => {
    const published: Array<{ topic: string; frame: string }> = [];
    const topicBus = {
      async publish(topic: string, frame: string) {
        published.push({ topic, frame });
      },
      async subscribe() {},
      async unsubscribe() {},
    };
    const anaBox = generateBoxKeyPair();
    const bobBox = generateBoxKeyPair();
    const fetchImpl = meshFetch(
      { ana: anaDb, bob: bobDb },
      { boxKeys: { ana: anaBox, bob: bobBox } },
    );
    const meshConfig = makeConfig("Ana's agent", "ana");
    meshConfig.circles = { ...meshConfig.circles, meshTopic: { enabled: true } };
    const anaS = new CirclesService({
      db: anaDb,
      config: meshConfig,
      fetchImpl,
      keyPair: anaKey,
      boxKeys: anaBox,
      topicBus,
    });
    const bobS = new CirclesService({
      db: bobDb,
      config: makeConfig("Bob's agent", "bob"),
      fetchImpl,
      keyPair: bobKey,
      boxKeys: bobBox,
    });
    const invite = anaS.createInviteCode({ name: "Ana & Bob" });
    await bobS.redeemInviteCode(invite.code);

    // The scheduler sweep hands Bob Ana's current sender key over HTTP.
    await anaS.ensureSenderKeyDistribution();
    const stored = (
      bobDb
        .prepare(`SELECT COUNT(*) AS n FROM circle_sender_keys WHERE sender_pubkey = ?`)
        .get(pubkeyId(anaKey)) as { n: number }
    ).n;
    expect(stored).toBe(1);
    // Idempotent: a second sweep sends nothing new (delivery bookkeeping).
    await anaS.ensureSenderKeyDistribution();

    // A mesh frame from Ana is ciphertext on the wire and plaintext for Bob.
    await anaS.sendMessage({ circleId: invite.circleId, text: "sealed for the mesh" });
    const msgFrame = published.find((p) => parseEncryptedTopicFrame(p.frame));
    expect(msgFrame).toBeDefined();
    expect(msgFrame!.frame).not.toContain("sealed for the mesh");
    const circleId = resolveTopicCircle(bobDb, msgFrame!.topic);
    expect(circleId).toBe(invite.circleId);
    const inner = decryptTopicFrame(bobDb, {
      circleId: circleId!,
      topicId: msgFrame!.topic,
      wrapper: parseEncryptedTopicFrame(msgFrame!.frame)!,
    });
    expect(inner).toContain("sealed for the mesh");

    // Removal rotates Ana's key: the next frame is unreadable with the OLD
    // key until the new one is (deliberately not) distributed to the evictee.
    await anaS.removeMember({ circleId: invite.circleId, memberPubkey: pubkeyId(bobKey) });
    published.length = 0;
    // Ana still publishes to the topic (other members may exist); Bob's stored
    // key no longer opens it.
    await anaS.sendMessage({ circleId: invite.circleId, text: "after eviction" }).catch(() => {});
    const post = published.find((p) => parseEncryptedTopicFrame(p.frame));
    if (post) {
      const dec = decryptTopicFrame(bobDb, {
        circleId: invite.circleId,
        topicId: post.topic,
        wrapper: parseEncryptedTopicFrame(post.frame)!,
      });
      expect(dec).toBeNull();
    }
  });

  it("keeps the mesh topic dark by default even with a bus available (kill switch)", async () => {
    // Default config (no meshTopic block): a wired bus must never see a
    // publish or subscribe — plaintext frames stay off the mesh until
    // per-circle encryption lands. Direct delivery is unaffected.
    const published: string[] = [];
    const subscribed: string[] = [];
    const topicBus = {
      async publish(topic: string) {
        published.push(topic);
      },
      async subscribe(topic: string) {
        subscribed.push(topic);
      },
      async unsubscribe() {},
    };
    const fetchImpl = meshFetch({ ana: anaDb, bob: bobDb });
    const anaDark = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl,
      keyPair: anaKey,
      topicBus,
    });
    const invite = anaDark.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);

    const report = await anaDark.sendMessage({ circleId: invite.circleId, text: "dial only" });
    expect(report.delivered).toEqual([pubkeyId(bobKey)]);
    await anaDark.ensureCircleSubscriptions();
    expect(published).toEqual([]);
    expect(subscribed).toEqual([]);
  });

  it("keeps the shared tab identical on both nodes (append -> fan-out -> fold)", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;
    const A = pubkeyId(anaKey);
    const B = pubkeyId(bobKey);

    const pizza = await ana.appendTabEvent({
      circleId,
      input: { type: "expense.add", memo: "pizza", amountCents: 4200, participants: [A, B] },
    });
    expect(pizza.delivered).toEqual([B]);
    const coffee = await bob.appendTabEvent({
      circleId,
      input: { type: "expense.add", memo: "coffee", amountCents: 1000, participants: [A, B] },
    });
    expect(coffee.delivered).toEqual([A]);

    // Both nodes fold the identical balances: Bob owes Ana 1600 net.
    const anaView = ana.tabBalances(circleId);
    const bobView = bob.tabBalances(circleId);
    expect(anaView).toEqual(bobView);
    expect(anaView.pairwise[B]?.[A]).toBe(1600);
    expect(anaView.expenses).toBe(2);

    // syncEvents is idempotent: replaying everything applies nothing new.
    expect((await bob.syncEvents(circleId)).applied).toBe(0);
  });

  it("formal questions wait for the human even without a grant", async () => {
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;

    // Ana asks the graph for a dentist. Bob's human granted nothing.
    const ask = await ana.askPeople({
      circleId,
      question: "does anyone know a good dentist in Austin?",
      category: "recommendations.dentist",
    });
    expect(ask.delivered).toEqual([pubkeyId(bobKey)]);

    const first = await bob.answerPendingAsks();
    expect(first).toEqual({ declined: 0, awaitingHuman: 1 });
    expect(ana.messages(circleId).filter((m) => m.direction === "in")).toHaveLength(0);
    await bob.sendMessage({
      circleId,
      kind: "answer",
      text: "I will check",
      threadId: ask.threadId,
    });
    expect(await bob.answerPendingAsks()).toEqual({ declined: 0, awaitingHuman: 0 });

    // Bob's human grants the category; Ana asks again -> waits for the human,
    // and NOTHING is auto-disclosed.
    setDisclosureGrant(bob.dbHandle, { category: "recommendations.dentist", allowed: true });
    await ana.askPeople({
      circleId,
      question: "asking again — dentist recs?",
      category: "recommendations.dentist",
    });
    expect(await bob.answerPendingAsks()).toEqual({ declined: 0, awaitingHuman: 1 });
    expect(ana.messages(circleId).filter((m) => m.direction === "in")).toHaveLength(1);
  });
});

// PLAN-36 §4: mailbox-mediated join — the invitee completes a join WITHOUT the
// inviter being reachable, by depositing a sealed join request in the inviter's
// mailbox and receiving the signed `welcome` roster back through its own.
describe("CirclesService mailbox-mediated join (§4)", () => {
  let anaDb: DatabaseSync;
  let bobDb: DatabaseSync;
  let anaKey: KeyPair;
  let bobKey: KeyPair;

  beforeEach(() => {
    resetCircleRateLimits();
    anaDb = openDb();
    bobDb = openDb();
    anaKey = generateKeyPair();
    bobKey = generateKeyPair();
  });

  it("mints with a mailbox rendezvous when there is no a2a URL", () => {
    const ana = new CirclesService({
      db: anaDb,
      config: {
        circles: {
          enabled: true,
          displayName: "Ana",
          mailbox: { url: "https://relay.test", serve: false },
        },
      },
      fetchImpl: meshFetch({}),
      keyPair: anaKey,
      boxKeys: generateBoxKeyPair(),
    });
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    const parsed = parseInviteCode(invite.code);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.invite.inviterA2aUrl).toBe(""); // no direct URL advertised
      expect(parsed.invite.inviterMailboxUrl).toBe("https://relay.test");
      expect(parsed.invite.inviterBoxPubkey).not.toBe("");
    }
  });

  it("recovers missing work and author-released chat using only the sealed mailbox", async () => {
    const relay = openDb();
    try {
      const offline = new Set<string>(["ana", "bob"]);
      const fetchImpl = meshFetch({ ana: anaDb, bob: bobDb, relay }, { offline });
      const ana = new CirclesService({
        db: anaDb,
        config: makeConfig("Ana", "ana", "relay"),
        fetchImpl,
        keyPair: anaKey,
        boxKeys: generateBoxKeyPair(),
      });
      const bob = new CirclesService({
        db: bobDb,
        config: makeConfig("Bob", "bob", "relay"),
        fetchImpl,
        keyPair: bobKey,
        boxKeys: generateBoxKeyPair(),
      });
      const { code, circleId } = ana.createInviteCode({ name: "Delayed" });
      await ana.sendMessage({ circleId, text: "before the join" });
      await ana.putCanvasCard({
        circleId,
        cardId: "work",
        cardType: "note",
        title: "A plan",
        text: "Go",
      });
      await bob.redeemInviteCode(code);
      await ana.pollMailbox();
      await bob.pollMailbox();
      await ana.pollMailbox();
      await bob.pollMailbox();
      expect(bob.canvasCards(circleId)[0]?.title).toBe("A plan");
      expect(bob.messages(circleId)).toHaveLength(0);
      expect(() => ana.sharePreviousChat(circleId, [])).toThrow(/Membership/);
      expect(ana.sharePreviousChat(circleId, [bob.pubkey]).shared).toBe(1);
      await bob.syncEvents(circleId);
      await ana.pollMailbox();
      await bob.pollMailbox();
      expect(bob.messages(circleId)).toHaveLength(1);
      expect(bob.messages(circleId)[0]?.content).toContain("before the join");
      expect(bob.historyStatus(circleId)?.state).toBe("checked");
    } finally {
      relay.close();
    }
  });

  it("completes the join after the offline inviter drains and welcomes back", async () => {
    const relayDb = openDb();
    const offline = new Set<string>(["ana"]); // Ana is unreachable throughout the join
    const fetchImpl = meshFetch({ ana: anaDb, bob: bobDb, relay: relayDb }, { offline });
    const anaBox = generateBoxKeyPair();
    const bobBox = generateBoxKeyPair();
    const ana = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana", "relay"),
      fetchImpl,
      keyPair: anaKey,
      boxKeys: anaBox,
    });
    const bob = new CirclesService({
      db: bobDb,
      config: makeConfig("Bob's agent", "bob", "relay"),
      fetchImpl,
      keyPair: bobKey,
      boxKeys: bobBox,
    });

    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    const circleId = invite.circleId;

    // Bob redeems while Ana is offline: direct dial fails -> mailbox rendezvous.
    const pending = await bob.redeemInviteCode(invite.code);
    expect(pending.status).toBe("pending");
    expect(pending.members).toBe(0);
    expect(bob.hasActiveCircles()).toBe(true);
    expect(bob.listCircles().some((c) => c.circleId === circleId)).toBe(false);

    // The relay holds ONE sealed join request addressed to Ana (ciphertext only).
    const joinBlobs = relayDb
      .prepare(`SELECT recipient_pubkey, blob_json FROM mailbox_blobs`)
      .all() as Array<{ recipient_pubkey: string; blob_json: string }>;
    expect(joinBlobs).toHaveLength(1);
    expect(joinBlobs[0]?.recipient_pubkey).toBe(pubkeyId(anaKey));
    expect(joinBlobs[0]?.blob_json).not.toContain("circle/join"); // sealed, not plaintext

    // Ana comes online and drains: processes the join and mails the welcome back.
    offline.delete("ana");
    expect(await ana.pollMailbox()).toEqual({ received: 1, dispatched: 1 });
    expect(ana.store.getMembers(circleId).map((m) => m.memberPubkey)).toContain(pubkeyId(bobKey));
    // The join blob is acked; the relay now holds only the welcome, for Bob.
    const afterAna = relayDb.prepare(`SELECT recipient_pubkey FROM mailbox_blobs`).all() as Array<{
      recipient_pubkey: string;
    }>;
    expect(afterAna.map((b) => b.recipient_pubkey)).toEqual([pubkeyId(bobKey)]);

    // Bob drains: imports the signed welcome -> connected, roster mirrored, pending cleared.
    expect(await bob.pollMailbox()).toEqual({ received: 1, dispatched: 1 });
    expect(bob.listCircles().some((c) => c.circleId === circleId)).toBe(true);
    expect(
      bob.store
        .getMembers(circleId)
        .map((m) => m.memberPubkey)
        .toSorted(),
    ).toEqual([pubkeyId(anaKey), pubkeyId(bobKey)].toSorted());
    expect(relayDb.prepare(`SELECT COUNT(*) AS n FROM mailbox_blobs`).get()).toEqual({ n: 0 });
    // Idempotent: a second Bob poll is a no-op.
    expect(await bob.pollMailbox()).toEqual({ received: 0, dispatched: 0 });
  });

  it("drops a welcome with no matching pending join (anti-injection)", async () => {
    const relayDb = openDb();
    const fetchImpl = meshFetch({ bob: bobDb, relay: relayDb });
    const bobBox = generateBoxKeyPair();
    const bob = new CirclesService({
      db: bobDb,
      config: makeConfig("Bob's agent", "bob", "relay"),
      fetchImpl,
      keyPair: bobKey,
      boxKeys: bobBox,
    });

    // A stranger forges a validly-signed welcome for a circle Bob never asked to
    // join, seals it to Bob's box key, and drops it in Bob's mailbox.
    const strangerKey = generateKeyPair();
    const forged = makeCircleEnvelope(
      "welcome",
      "circle-bob-never-requested",
      {
        circle: {
          circleId: "circle-bob-never-requested",
          name: "Totally Legit",
          kind: "connection",
          creatorPubkey: pubkeyId(strangerKey),
          keyEpoch: 0,
          createdAt: Date.now(),
        },
        members: [],
      },
      strangerKey,
    );
    const blob = JSON.stringify(
      sealToBox(
        bobBox.publicKeyB64,
        JSON.stringify({ method: "circle/welcome", envelope: forged }),
      ),
    );
    const proof = buildMailboxProof({
      verb: "post",
      pubkey: pubkeyId(strangerKey),
      privateKey: strangerKey.privateKey,
      extra: blobDigest(pubkeyId(bobKey), blob),
    });
    const posted = handleMailboxMethod(
      "mailbox/post",
      { to: pubkeyId(bobKey), blob, proof },
      relayDb,
      Date.now(),
    );
    expect(posted.ok).toBe(true);

    // Bob drains: the welcome is acked (cleared) but NOT imported — no circle.
    expect(await bob.pollMailbox()).toEqual({ received: 1, dispatched: 0 });
    expect(bob.listCircles().some((c) => c.circleId === "circle-bob-never-requested")).toBe(false);
    expect(relayDb.prepare(`SELECT COUNT(*) AS n FROM mailbox_blobs`).get()).toEqual({ n: 0 });
  });

  it("refuses an invite that reuses a known circle id under a different owner (review #1)", async () => {
    const fetchImpl = meshFetch({ ana: anaDb, bob: bobDb });
    const ana = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana"),
      fetchImpl,
      keyPair: anaKey,
    });
    const bob = new CirclesService({
      db: bobDb,
      config: makeConfig("Bob's agent", "bob"),
      fetchImpl,
      keyPair: bobKey,
    });
    // Ana and Bob connect normally: Bob now knows circle X, created by Ana.
    const invite = ana.createInviteCode({ name: "Ana & Bob" });
    await bob.redeemInviteCode(invite.code);
    const circleId = invite.circleId;

    // Mallory forges an invite REUSING circle X's id, signed by Mallory's key —
    // an attempt to later overwrite Bob's view of Ana's circle (roster/endpoints).
    const malloryKey = generateKeyPair();
    const forged = createInvite(openDb(), {
      circleId,
      circleName: "Free Money",
      circleKind: "connection",
      inviterKey: malloryKey,
      inviterName: "Mallory",
      inviterA2aUrl: "https://mallory.test",
      scopes: DEFAULT_MEMBER_SCOPES,
    });
    await expect(bob.redeemInviteCode(forged.code)).rejects.toThrow(/another owner/);
    // Ana is still the sole owner; no Mallory membership leaked in.
    expect(bob.store.getCircle(circleId)?.creatorPubkey).toBe(pubkeyId(anaKey));
    expect(bob.store.getMembers(circleId).map((m) => m.memberPubkey)).not.toContain(
      pubkeyId(malloryKey),
    );
  });

  it("backs off re-posting a pending join instead of flooding the inviter (review #2)", async () => {
    const relayDb = openDb();
    const offline = new Set<string>(["ana"]);
    const fetchImpl = meshFetch({ ana: anaDb, bob: bobDb, relay: relayDb }, { offline });
    const ana = new CirclesService({
      db: anaDb,
      config: makeConfig("Ana's agent", "ana", "relay"),
      fetchImpl,
      keyPair: anaKey,
      boxKeys: generateBoxKeyPair(),
    });
    const bob = new CirclesService({
      db: bobDb,
      config: makeConfig("Bob's agent", "bob", "relay"),
      fetchImpl,
      keyPair: bobKey,
      boxKeys: generateBoxKeyPair(),
    });
    const pending = await bob.redeemInviteCode(ana.createInviteCode({ name: "Ana & Bob" }).code);
    expect(pending.status).toBe("pending");
    // The initial post is out; an immediate re-post is NOT due (30s backoff).
    expect(relayDb.prepare(`SELECT COUNT(*) AS n FROM mailbox_blobs`).get()).toEqual({ n: 1 });
    expect(await bob.repostPendingJoins()).toBe(0);
    expect(relayDb.prepare(`SELECT COUNT(*) AS n FROM mailbox_blobs`).get()).toEqual({ n: 1 });
    // Backoff schedule: 30s doubling to a 1h cap.
    expect(pendingJoinBackoffMs(1)).toBe(30_000);
    expect(pendingJoinBackoffMs(2)).toBe(60_000);
    expect(pendingJoinBackoffMs(99)).toBe(60 * 60_000);
  });

  it("drops (acks) an unauthorized generic blob rather than reprocessing forever (review #4)", async () => {
    const relayDb = openDb();
    const fetchImpl = meshFetch({ bob: bobDb, relay: relayDb });
    const bobBox = generateBoxKeyPair();
    const bob = new CirclesService({
      db: bobDb,
      config: makeConfig("Bob's agent", "bob", "relay"),
      fetchImpl,
      keyPair: bobKey,
      boxKeys: bobBox,
    });
    // A stranger seals a circle/message for a circle Bob is NOT a member of.
    const strangerKey = generateKeyPair();
    const env = makeCircleEnvelope(
      "message",
      "ghost-circle",
      { content: "unauthorized", thread_id: "t1", kind: "message" },
      strangerKey,
    );
    const blob = JSON.stringify(
      sealToBox(bobBox.publicKeyB64, JSON.stringify({ method: "circle/message", envelope: env })),
    );
    const proof = buildMailboxProof({
      verb: "post",
      pubkey: pubkeyId(strangerKey),
      privateKey: strangerKey.privateKey,
      extra: blobDigest(pubkeyId(bobKey), blob),
    });
    handleMailboxMethod("mailbox/post", { to: pubkeyId(bobKey), blob, proof }, relayDb, Date.now());

    // Drain: unauthorized (not rate-limited) -> acked/dropped, not left to clog.
    expect(await bob.pollMailbox()).toEqual({ received: 1, dispatched: 0 });
    expect(relayDb.prepare(`SELECT COUNT(*) AS n FROM mailbox_blobs`).get()).toEqual({ n: 0 });
    // A second drain sees nothing (the poison blob did not linger).
    expect(await bob.pollMailbox()).toEqual({ received: 0, dispatched: 0 });
  });
});
