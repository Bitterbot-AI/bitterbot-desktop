import { createHash, createPublicKey, randomBytes, sign, verify } from "node:crypto";
import type { KeyPair } from "../commerce/envelope.js";
import { openBox, sealToBox, type BoxKeyPair, type SealedBlob } from "./box-crypto.js";
import { computeSandboxSessions } from "./sandbox.js";
import type { CirclesService } from "./service.js";
import { supportsGuestAnswers } from "./task.js";

const DAY = 86_400_000;
type Ticket = {
  id: string;
  circle_id: string;
  card_id: string;
  binding: string;
  digest: string;
  expires: number;
  created: number;
  state: "open" | "claimed" | "waiting" | "approved" | "revoked";
  browser: string | null;
  approval: number;
};
type Input = Record<string, unknown>;
type Proof = {
  id: string;
  browser: string;
  signature: string;
  stamp: number;
  choice: number;
  name: string;
  binding: string;
};
function hash(s: string) {
  return createHash("sha256").update(s).digest("hex");
}
function cleanName(name: unknown) {
  if (typeof name !== "string" || name.length > 40 || /[\p{Cc}\p{Cf}]/u.test(name))
    throw new Error("Use a short display name");
  return name.trim();
}
export function guestProofText(op: string, p: Proof) {
  return JSON.stringify(["circles.guest.1", op, p.id, p.stamp, p.binding, p.choice, p.name]);
}
function verified(op: string, p: Proof) {
  try {
    if (!/^[\w-]{122}$/.test(p.browser) || !/^[\w-]{86}$/.test(p.signature)) return false;
    const key = createPublicKey({
      key: Buffer.from(p.browser, "base64url"),
      format: "der",
      type: "spki",
    });
    return (
      key.asymmetricKeyType === "ec" &&
      key.asymmetricKeyDetails?.namedCurve === "prime256v1" &&
      verify(
        "sha256",
        Buffer.from(guestProofText(op, p)),
        { key, dsaEncoding: "ieee-p1363" },
        Buffer.from(p.signature, "base64url"),
      )
    );
  } catch {
    return false;
  }
}

export class GuestDecisions {
  private readonly db;
  constructor(
    private readonly svc: CirclesService,
    private readonly key: KeyPair,
    private readonly box: BoxKeyPair,
  ) {
    this.db = svc.dbHandle;
    this.db.exec(`CREATE TABLE IF NOT EXISTS circle_guest_tickets(
      id TEXT PRIMARY KEY, circle_id TEXT NOT NULL, card_id TEXT NOT NULL, binding TEXT NOT NULL,
      digest TEXT NOT NULL, expires INTEGER NOT NULL, created INTEGER NOT NULL, state TEXT NOT NULL,
      browser TEXT, approval INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS circle_guest_lookup ON circle_guest_tickets(circle_id,card_id,expires);`);
  }
  private sign(domain: string, value: string) {
    return sign(null, Buffer.from(domain + "." + value), this.key.privateKey).toString("base64url");
  }
  private get paused() {
    return this.svc.store.getSetting("guest.pause") === "1";
  }
  pause(paused: boolean) {
    if (paused)
      this.db
        .prepare("UPDATE circle_guest_tickets SET state='revoked' WHERE state!='revoked'")
        .run();
    this.svc.store.setSetting("guest.pause", paused ? "1" : "0");
  }
  private target(circleId: string, cardId: string) {
    const circle = this.svc.store.getCircle(circleId);
    const card = this.svc.canvasCards(circleId).find((c) => c.cardId === cardId);
    const poll = computeSandboxSessions(this.db, circleId).find((p) => p.cardId === cardId);
    if (!circle || !card || card.cardType !== "decision" || !poll)
      throw new Error("Decision unavailable");
    const members = this.svc.store.getMembers(circleId);
    const host = circle.creatorPubkey === this.svc.pubkey;
    const options = poll.options.map((o) => o.label);
    const roster = members
      .map((m) => [
        m.memberPubkey,
        m.joinedAt,
        m.memberPubkey === this.svc.pubkey ? this.box.publicKeyB64 : m.boxPubkey,
      ])
      .toSorted((a, b) => String(a[0]).localeCompare(String(b[0])));
    const binding = hash(
      JSON.stringify([
        circleId,
        cardId,
        card.revision,
        options,
        roster,
        circle.keyEpoch,
        this.svc.myDisplayName(),
      ]),
    );
    const unavailable =
      circle.status !== "active" ||
      poll.status === "closed" ||
      !this.svc.store.isWritable(circleId);
    const unsupported = members.some(
      (m) =>
        m.memberPubkey !== this.svc.pubkey &&
        (!m.boxPubkey || !supportsGuestAnswers(this.db, m.memberPubkey)),
    );
    const reason = this.paused
      ? "Guest links are paused."
      : !host
        ? "Only the circle creator can invite guests."
        : unavailable
          ? "This decision is closed or inactive."
          : !card.title.trim() || options.length < 2 || options.length > 20
            ? "Ask a question with 2–20 choices."
            : unsupported
              ? "Waiting for compatible members to connect. Update older nodes before sharing."
              : null;
    return { card, host, creator: circle.creatorPubkey, members, options, binding, reason };
  }
  private ticket(id: string) {
    const t = this.db.prepare("SELECT * FROM circle_guest_tickets WHERE id=?").get(id) as
      | Ticket
      | undefined;
    if (!t) throw new Error("Unavailable");
    return t;
  }
  private live(t: Ticket) {
    if (this.paused || t.expires <= Date.now() || t.state === "revoked")
      throw new Error("Link expired or revoked");
    const target = this.target(t.circle_id, t.card_id);
    if (target.reason || target.binding !== t.binding)
      throw new Error("Decision or recipients changed");
    return target;
  }
  // A committed event is the receipt, including after a restart or lost HTTP response.
  private committed(t: Ticket) {
    return this.db
      .prepare(`SELECT claimed_at AS at FROM circle_events WHERE circle_id=? AND author_pubkey=? AND event_type='guest.answer'
    AND json_valid(body_json) AND json_extract(body_json,'$.invite')=? LIMIT 1`)
      .get(t.circle_id, this.svc.pubkey, t.id);
  }
  counts(circleId: string) {
    const creator = this.svc.store.getCircle(circleId)?.creatorPubkey;
    const counts = new Map<string, number>();
    if (!creator) return counts;
    const rows = this.db
      .prepare(`SELECT json_extract(body_json,'$.revision') AS revision,count(*) AS n FROM circle_events
      WHERE circle_id=? AND author_pubkey=? AND event_type='guest.answer' AND json_valid(body_json)
      AND json_type(body_json,?)='object' GROUP BY revision`)
      .all(circleId, creator, "$.boxes." + this.svc.pubkey);
    for (const r of rows) counts.set(String(r.revision), Number(r.n));
    return counts;
  }
  inspect(circleId: string, cardId: string) {
    const { host, card, binding, reason, members, options, creator } = this.target(
      circleId,
      cardId,
    );
    const records = this.db
      .prepare(`SELECT body_json FROM circle_events WHERE circle_id=? AND author_pubkey=? AND event_type='guest.answer'
      AND json_valid(body_json) AND json_extract(body_json,'$.card_id')=? AND json_extract(body_json,'$.revision')=? ORDER BY seq DESC LIMIT 200`)
      .all(circleId, creator, cardId, card.revision);
    const seen = new Set<string>();
    const answers: {
      id: string;
      name: string;
      choice: number;
      hidden: boolean;
      reported: boolean;
    }[] = [];
    for (const row of records) {
      try {
        const event = JSON.parse(String(row.body_json)) as {
          invite: string;
          boxes: Record<string, SealedBlob>;
        };
        const sealed = event.boxes[this.svc.pubkey];
        if (!sealed || sealed.ct.length > 4096) continue;
        const proof = JSON.parse(openBox(this.box, sealed) ?? "") as Proof & {
          label: string | null;
          revision: string;
        };
        if (proof.revision !== card.revision || proof.label !== (options[proof.choice] ?? null))
          continue;
        if (
          proof.id !== event.invite ||
          !/^([a-f0-9]{32})$/.test(proof.id) ||
          seen.has(proof.id) ||
          !verified("answer", proof) ||
          !Number.isInteger(proof.choice) ||
          proof.choice < -1 ||
          proof.choice >= options.length
        )
          continue;
        const flag = this.svc.store.getSetting("guest.hide." + proof.id);
        answers.push({
          id: proof.id,
          name: flag ? "" : cleanName(proof.name),
          choice: flag ? -1 : proof.choice,
          hidden: !!flag,
          reported: flag === "reported",
        });
        seen.add(proof.id);
      } catch {
        continue;
      }
    }
    const tickets = host
      ? (
          this.db
            .prepare(
              "SELECT * FROM circle_guest_tickets WHERE circle_id=? AND card_id=? AND expires>? AND state!='revoked' ORDER BY created DESC LIMIT 40",
            )
            .all(circleId, cardId, Date.now()) as Ticket[]
        )
          .filter((t) => !seen.has(t.id) && !this.committed(t))
          .map((t) => ({
            id: t.id,
            reference: t.browser ? hash(t.browser).slice(0, 8) : null,
            expires: t.expires,
            state: t.binding !== binding ? "stale" : t.state,
            approval: !!t.approval,
          }))
      : [];
    return {
      host,
      paused: this.paused,
      reason,
      binding,
      question: card.title,
      options,
      count: members.length,
      inviter: this.svc.myDisplayName().slice(0, 64),
      answers,
      tickets,
    };
  }
  manage(circleId: string, cardId: string, p: Input, origin: string) {
    const view = this.inspect(circleId, cardId);
    const action = p.action;
    if (action === "inspect") return { view };
    if (action === "hide" || action === "report" || action === "restore") {
      if (typeof p.id !== "string" || !view.answers.some((a) => a.id === p.id))
        throw new Error("Response unavailable");
      this.svc.store.setSetting(
        "guest.hide." + p.id,
        action === "report" ? "reported" : action === "hide" ? "hidden" : "",
      );
    } else {
      if (!view.host) throw new Error("Only the circle creator can manage guest links.");
      if (action === "issue") {
        if (view.reason) throw new Error(view.reason);
        if (p.binding !== view.binding)
          throw new Error("Review the updated question and audience.");
        this.db.prepare("DELETE FROM circle_guest_tickets WHERE expires<?").run(Date.now() - DAY);
        const recent = this.db
          .prepare("SELECT count(*) AS n FROM circle_guest_tickets WHERE created>?")
          .get(Date.now() - DAY);
        if (Number(recent?.n) >= 100 || view.tickets.length >= 20)
          throw new Error("Guest limit reached. Revoke unused links or try tomorrow.");
        const id = randomBytes(16).toString("hex");
        const approval = p.approval !== false;
        if (!approval && p.forwardable !== true)
          throw new Error("Confirm this is safe to forward.");
        const created = Date.now(),
          expires = created + DAY;
        const payload = Buffer.from(
          JSON.stringify({
            id,
            expires,
            approval,
            origin,
            count: view.count,
            inviter: view.inviter,
            key: this.key.publicKeyHex,
            secret: randomBytes(32).toString("base64url"),
          }),
        ).toString("base64url");
        const token = "cg1." + payload + "." + this.sign("cg1", payload);
        this.db
          .prepare("INSERT INTO circle_guest_tickets VALUES(?,?,?,?,?,?,?,'open',NULL,?)")
          .run(id, circleId, cardId, view.binding, hash(token), expires, created, Number(approval));
        return { view: this.inspect(circleId, cardId), link: origin + "/#" + token, issuedId: id };
      }
      if (action === "pause" || action === "resume") this.pause(action === "pause");
      else {
        if (typeof p.id !== "string") throw new Error("Choose a link");
        const t = this.ticket(p.id);
        if (t.circle_id !== circleId || t.card_id !== cardId) throw new Error("Wrong question");
        if (action === "approve") {
          this.live(t);
          if (
            t.state !== "waiting" ||
            !t.browser ||
            p.reference !== hash(t.browser).slice(0, 8) ||
            p.binding !== view.binding
          )
            throw new Error("Review the latest request");
          this.db.prepare("UPDATE circle_guest_tickets SET state='approved' WHERE id=?").run(t.id);
        } else if (action === "revoke" || action === "block") {
          this.db.prepare("UPDATE circle_guest_tickets SET state='revoked' WHERE id=?").run(t.id);
          if (action === "block") this.svc.store.setSetting("guest.hide." + t.id, "blocked");
        } else throw new Error("Unsupported action");
      }
    }
    return { view: this.inspect(circleId, cardId) };
  }
  async browser(op: string, body: Input) {
    if (
      !["claim", "status", "answer"].includes(op) ||
      typeof body.id !== "string" ||
      typeof body.browser !== "string" ||
      typeof body.signature !== "string" ||
      typeof body.stamp !== "number" ||
      Math.abs(Date.now() - body.stamp) > 300000 ||
      !Number.isSafeInteger(body.stamp)
    )
      throw new Error("Invalid request");
    const t = this.ticket(body.id);
    if (this.paused || t.state === "revoked" || t.expires <= Date.now())
      throw new Error("Unavailable");
    const answer = op === "answer";
    const p: Proof = {
      id: t.id,
      stamp: body.stamp,
      browser: body.browser,
      signature: body.signature,
      binding: answer ? t.binding : "",
      choice: answer ? Number(body.choice) : -2,
      name: answer ? cleanName(body.name) : "",
    };
    if (!verified(op, p)) throw new Error("Invalid proof");
    if (op === "claim") {
      if (typeof body.token !== "string" || hash(body.token) !== t.digest)
        throw new Error("Invalid link");
      this.live(t);
      this.db
        .prepare("UPDATE circle_guest_tickets SET browser=?,state=? WHERE id=? AND state='open'")
        .run(p.browser, t.approval ? "waiting" : "claimed", t.id);
    }
    const current = this.ticket(t.id);
    if (current.browser !== p.browser) throw new Error("Already claimed");
    const receipt = () => {
      const record = this.committed(t);
      if (!record) return;
      const at = Number(record.at);
      return {
        state: "received",
        at,
        receipt: this.sign("cg-receipt", JSON.stringify([t.id, at])),
      };
    };
    const existing = receipt();
    if (existing) return existing;
    const { members, card, options } = this.live(current);
    if (current.state === "waiting")
      return { state: "waiting", reference: hash(p.browser).slice(0, 8) };
    if (current.state !== "approved" && current.state !== "claimed") throw new Error("Unavailable");
    if (!answer)
      return {
        state: "ready",
        binding: t.binding,
        question: card.title,
        options,
        count: members.length,
      };
    if (
      typeof body.choice !== "number" ||
      !Number.isInteger(p.choice) ||
      p.choice < -1 ||
      p.choice >= options.length
    )
      throw new Error("Select one option");
    const boxes: Record<string, SealedBlob> = {};
    for (const m of members) {
      const key = m.memberPubkey === this.svc.pubkey ? this.box.publicKeyB64 : m.boxPubkey;
      if (!key) throw new Error("Member unavailable");
      boxes[m.memberPubkey] = sealToBox(
        key,
        JSON.stringify({ ...p, revision: card.revision, label: options[p.choice] ?? null }),
      );
    }
    try {
      await this.svc.appendTabEvent({
        circleId: t.circle_id,
        input: {
          type: "guest.answer",
          cardId: t.card_id,
          id: t.id,
          revision: card.revision,
          boxes,
        },
        beforeAppend: () => {
          const latest = this.ticket(t.id);
          this.live(latest);
          if (latest.browser !== p.browser || this.committed(t))
            throw new Error("Already received");
        },
      });
    } catch (err) {
      const saved = receipt();
      if (saved) return saved;
      throw err;
    }
    return receipt();
  }
}
