import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { CanonicalFactsStore } from "./canonical-facts.js";
import type { EvidenceBinding } from "./decision-evidence-contract.js";
import {
  fingerprint,
  normalizeRequest,
  recognizeDecision,
  type Intent,
} from "./decision-intent.js";
import { DecisionPrefetch, eligiblePrefetch, type PrefetchJob } from "./decision-prefetch.js";
import { isLocalOwnerSession } from "./session-trust.js";

const day = 86_400_000;
// Keep the scope the owner was shown, including across upgrades and config
// changes. Older offers explicitly promised on-demand access only.
function isOffer(phase?: string) {
  return phase === "offered" || phase === "offered_prefetch";
}
type Row = {
  id: string;
  code: string;
  phrase: string;
  sightings: string;
  phase: string;
  session: string;
  updated: number;
  revision: string | null;
};
export type DecisionTurn = {
  agentId: string;
  sessionKey: string;
  runId: string;
  text: string;
  bindings: EvidenceBinding[];
  allowPrefetch?: boolean;
};
export type WorkflowAction = {
  reply?: string;
  note?: string;
  cancelPrefetch?: string;
  check?: { intent: Intent; revision: string; id: string };
};
const control = /^(approve|dismiss|remove|prefetch|stop prefetch) check ([a-f0-9]{10})$/i;

export function questionKey(text: string) {
  const raw = text.trim();
  if (
    raw.length > 220 ||
    /[\r\n]/.test(raw) ||
    !/^(is|are|has|have|did|do|does|what|how|was|can|where) [^?!]{3,}\?$/i.test(raw)
  )
    return;
  return fingerprint(raw.replace(/\s+/g, " "));
}
export function possibleWorkflow(text: string, hasBindings = false) {
  return (
    text.length <= 420 &&
    !/[\r\n]/.test(text) &&
    ((hasBindings && !!questionKey(text)) ||
      control.test(text.trim()) ||
      /^(?:saved checks|remember check .+|(?:check|run) [a-z][a-z0-9_-]{0,43})$/i.test(
        text.trim(),
      ) ||
      /\b(?:pr|issue|pull request)\s*#?\d|github\.com\/|\bnpm[: ]/i.test(text))
  );
}

function describe(i: Intent) {
  const sources = i.binding.sources.map((s) => {
    const seconds = "mirror" in s ? s.mirror?.trustSeconds : undefined;
    return s.kind + (seconds ? " (up to " + seconds + "s local)" : " (live)");
  });
  return (
    i.label +
    " — " +
    sources.join(", ") +
    (i.configured ? " via the existing binding" : " via public reads only")
  );
}
function identity(intent: Intent, question?: string) {
  const base = fingerprint([intent.binding, intent.rule, intent.label, intent.configured]);
  return question ? fingerprint([base, question]) : base;
}

// Owner approvals never pass through an LLM, agent-supplied arguments or
// transcripts. Only the gateway's authenticated private turn handler calls here.
export class DecisionWorkflows {
  readonly prefetch: DecisionPrefetch;
  constructor(
    private db: DatabaseSync,
    private readonly ledger: CanonicalFactsStore,
  ) {
    this.prefetch = new DecisionPrefetch(db);
  }
  rebind(db: DatabaseSync) {
    this.db = db;
    this.prefetch.rebind(db);
  }
  private ensure() {
    this.db.exec(`CREATE TABLE IF NOT EXISTS decision_workflows(
      id TEXT PRIMARY KEY,code TEXT UNIQUE NOT NULL,phrase TEXT NOT NULL,sightings TEXT NOT NULL,
      phase TEXT NOT NULL,session TEXT NOT NULL,updated INTEGER NOT NULL,revision TEXT);
      CREATE TABLE IF NOT EXISTS decision_context(session TEXT PRIMARY KEY,repo TEXT NOT NULL,updated INTEGER NOT NULL);
      CREATE TRIGGER IF NOT EXISTS remove_decision_workflow AFTER DELETE ON canonical_facts
        BEGIN DELETE FROM decision_workflows WHERE revision=OLD.id; END;
      CREATE TRIGGER IF NOT EXISTS revoke_decision_workflow AFTER UPDATE OF value,key,scope,status,source,valid_until ON canonical_facts
        WHEN NEW.status<>'active' OR NEW.scope<>OLD.scope OR NEW.source<>OLD.source OR NEW.value<>OLD.value
          OR NEW.key<>OLD.key OR NEW.valid_until IS NOT NULL
        BEGIN DELETE FROM decision_workflows WHERE revision=OLD.id; END;`);
    this.prefetch.ensure();
  }
  active(id: string, revision: string) {
    return !!this.db
      .prepare("SELECT 1 FROM decision_workflows WHERE id=? AND revision=? AND phase='active'")
      .get(id, revision);
  }
  private lookup(row: Row, p: Pick<DecisionTurn, "agentId" | "bindings">) {
    const linked = /^linked ([a-f0-9]{64}) (check [a-z0-9_-]+)$/.exec(row.phrase);
    const i = recognizeDecision(linked?.[2] ?? row.phrase, p.agentId, p.bindings);
    return i && identity(i, linked?.[1]) === row.id ? i : undefined;
  }
  resolvePrefetch(job: PrefetchJob, bindings: EvidenceBinding[], claimed: boolean) {
    if (!this.prefetch.valid(job, claimed)) return;
    const row = this.db
      .prepare("SELECT * FROM decision_workflows WHERE id=? AND revision=? AND phase='active'")
      .get(job.id, job.revision) as unknown as Row | undefined;
    if (!row) return;
    const intent = this.lookup(row, { agentId: job.agent, bindings });
    if (!intent || !eligiblePrefetch(intent.binding)) return;
    this.ledger.checkDecision("shadow", intent.binding.key, {}, job.revision);
    return intent.binding;
  }
  handle(p: DecisionTurn, used?: [string, string]): WorkflowAction {
    if (!p.runId || !isLocalOwnerSession(p.sessionKey) || p.sessionKey.split(":")[1] !== p.agentId)
      return {};
    const text = p.text.trim();
    if (!possibleWorkflow(text, !!p.bindings.length)) return {};
    const now = Date.now(),
      session = fingerprint([p.agentId, p.sessionKey]);
    this.ensure();
    this.db
      .prepare("DELETE FROM decision_workflows WHERE phase<>'active' AND updated<?")
      .run(now - 30 * day);
    this.db.prepare("DELETE FROM decision_context WHERE updated<?").run(now - 300000);
    if (/^saved checks$/i.test(text)) {
      const rows = this.db
        .prepare(
          "SELECT * FROM decision_workflows WHERE phase='active' OR (phase IN ('offered','offered_prefetch') AND session=? AND updated>=?) ORDER BY updated DESC LIMIT 64",
        )
        .all(session, now - day) as unknown as Row[];
      return {
        reply:
          rows
            .map((r) => {
              const i = this.lookup(r, p);
              return (
                r.code +
                " · " +
                (r.phase === "offered_prefetch" ? "offered with prefetch" : r.phase) +
                " · " +
                (i ? describe(i) : "binding changed, unavailable") +
                this.prefetch.status(r.id, p.allowPrefetch !== false)
              );
            })
            .join("\n") || "No active or pending checks.",
      };
    }
    const cmd = control.exec(text.toLowerCase());
    if (cmd) {
      const [, verb, code] = cmd;
      const row = this.db
        .prepare("SELECT * FROM decision_workflows WHERE code=?")
        .get(code) as unknown as Row | undefined;
      if (!row) return { reply: "No matching check. Ask for saved checks." };
      const i = this.lookup(row, p);
      if (verb === "stop prefetch") {
        this.prefetch.disable(row.id);
        return {
          reply: "Prefetch stopped. The saved check still works when asked.",
          cancelPrefetch: row.id,
        };
      }
      if (verb === "prefetch") {
        if (
          p.allowPrefetch === false ||
          row.phase !== "active" ||
          !row.revision ||
          !i ||
          !eligiblePrefetch(i.binding)
        )
          return {
            reply:
              "Prefetch requires an active saved check with one fixed service and a learned mirror of at least five seconds.",
          };
        this.ledger.checkDecision("shadow", i.binding.key, {}, row.revision);
        if (!this.prefetch.enable(row.id, row.revision, p.agentId, p.sessionKey))
          return { reply: "Could not enable prefetch." };
        return {
          reply:
            "Prefetch enabled for " +
            i.label +
            ". After four regularly spaced checks I can read this source before your next request. Up to 24 background checks per agent per day. Say “stop prefetch check " +
            code +
            "” to turn it off.",
        };
      }
      if (verb === "remove" && row.phase === "active" && row.revision) {
        if (i && !i.configured) {
          if (!this.ledger.retire(i.binding.key, { reason: "owner", expectedId: row.revision }))
            return { reply: "The saved rule changed. Review it in Memory." };
        }
        this.db.prepare("DELETE FROM decision_workflows WHERE id=?").run(row.id);
        return {
          reply: "Removed the automatic check. Existing operator bindings are unchanged.",
          cancelPrefetch: row.id,
        };
      }
      if (
        !isOffer(row.phase) ||
        row.session !== session ||
        now - row.updated > day ||
        now < row.updated ||
        verb === "remove"
      )
        return { reply: "No matching pending offer in this chat. Ask for saved checks." };
      if (verb === "dismiss") {
        this.db
          .prepare("UPDATE decision_workflows SET phase='dismissed',updated=? WHERE id=?")
          .run(now, row.id);
        return { reply: "Dismissed. I will not offer that check again for 30 days." };
      }
      if (!i) return { reply: "The proposed binding changed. Ask for a new check." };
      this.db.exec("SAVEPOINT approve_decision_workflow");
      try {
        const key = i.binding.key;
        let revision = row.revision;
        if (!i.configured) {
          const prior = this.ledger.get(key);
          if (
            prior &&
            (prior.status !== "owner_retired" || prior.source !== "owner" || prior.value !== i.rule)
          )
            throw Error("Existing rule");
          const pin = this.ledger.pin({
            key,
            value: i.rule,
            source: "owner",
            category: "preference",
          });
          if (pin.op !== "add" && !(prior && pin.op === "strengthen" && pin.fact.id === prior.id))
            throw Error("Cannot create check");
          revision = pin.fact.id;
        }
        if (!revision) throw Error("Missing revision");
        this.ledger.checkDecision("shadow", key, {}, revision);
        const updated = this.db
          .prepare(
            "UPDATE decision_workflows SET phase='active',updated=?,revision=? WHERE id=? AND phase=? AND code=?",
          )
          .run(now, revision, row.id, row.phase, code);
        if (!updated.changes) throw Error("Stale check");
        const prefetch =
          row.phase === "offered_prefetch" &&
          p.allowPrefetch !== false &&
          eligiblePrefetch(i.binding);
        if (prefetch && !this.prefetch.enable(row.id, revision, p.agentId, p.sessionKey))
          throw Error("Could not enable prefetch");
        this.db.exec("RELEASE approve_decision_workflow");
        return {
          reply:
            "Saved " +
            i.label +
            ". Ask the same question to run it. To disable it, say “remove check " +
            code +
            "”." +
            (prefetch
              ? " Prefetch is on. To keep the check on demand, say “stop prefetch check " +
                code +
                "”."
              : " This check runs only when asked."),
        };
      } catch {
        this.db.exec("ROLLBACK TO approve_decision_workflow; RELEASE approve_decision_workflow");
        return {
          reply: "Could not save the check. The rule may have changed. No new read was authorized.",
        };
      }
    }
    const explicit = /^remember check /i.test(text);
    let phrase = normalizeRequest(text.replace(/^remember check /i, ""));
    if (
      !explicit &&
      !text.endsWith("?") &&
      !/^(?:check|run|has|is|did|was|what about|how about)\b/i.test(phrase)
    )
      return {};
    const follow = /^(?:and|what about|how about) /i.test(phrase);
    if (follow) {
      const context = this.db
        .prepare("SELECT repo FROM decision_context WHERE session=? AND updated<=?")
        .get(session, now);
      if (typeof context?.repo !== "string") return {};
      phrase = context.repo + " " + phrase.replace(/^(?:and|what about|how about) /i, "");
    }
    if (explicit && /^[a-z][a-z0-9_-]{0,43}$/i.test(phrase)) phrase = "check " + phrase;
    let intent = recognizeDecision(phrase, p.agentId, p.bindings);
    const question = !intent && !explicit && p.bindings.length ? questionKey(text) : undefined;
    if (question) {
      if (!used) {
        const rows = this.db
          .prepare("SELECT * FROM decision_workflows WHERE phase='active' AND phrase GLOB ?")
          .all("linked " + question + " *") as unknown as Row[];
        if (rows.length !== 1) return {};
        const link = rows[0],
          match = this.lookup(link, p);
        return match && link.revision
          ? { check: { id: link.id, revision: link.revision, intent: match } }
          : {};
      }
      const [key, revision] = used;
      if (
        !p.bindings.some((b) => b.agentId === p.agentId && b.key === key) ||
        this.ledger.get(key)?.id !== revision
      )
        return {};
      const named = "check " + key.slice("preference.decision.".length);
      intent = recognizeDecision(named, p.agentId, p.bindings);
      if (!intent?.configured) return {};
      phrase = "linked " + question + " " + named;
    }
    if (!intent)
      return explicit
        ? {
            reply:
              "Please specify the repository, PR or issue number and exact status, or an npm package and version.",
          }
        : {};
    if (intent.repo) {
      this.db
        .prepare("INSERT OR REPLACE INTO decision_context VALUES(?,?,?)")
        .run(session, intent.repo, now);
      this.db.exec(
        "DELETE FROM decision_context WHERE rowid IN (SELECT rowid FROM decision_context ORDER BY updated DESC,rowid DESC LIMIT -1 OFFSET 32)",
      );
    }
    const id = identity(intent, question);
    const row = this.db
      .prepare("SELECT * FROM decision_workflows WHERE id=?")
      .get(id) as unknown as Row | undefined;
    if (row?.phase === "active" && row.revision) {
      if (explicit)
        return { reply: "Already saved. " + describe(intent) + " · remove check " + row.code };
      return { check: { id, intent, revision: row.revision } };
    }
    if (row?.phase === "dismissed" && !explicit) return {};
    if (row && isOffer(row.phase) && now >= row.updated && now - row.updated <= day && !explicit)
      return {};
    const previous: string[] = row ? JSON.parse(row.sightings) : [];
    // Retries and repeats in the same session on the same day count once.
    const sight = fingerprint([session, Math.floor(now / day)]);
    if (previous.includes(sight) && !explicit && !isOffer(row?.phase)) return {};
    const sightings = [...new Set([...previous, sight])].slice(-3);
    let revision: string | null = null;
    if (intent.configured) {
      try {
        const current = this.ledger.checkDecision("shadow", intent.binding.key, {});
        if (intent.rule && current.rule !== intent.rule) return {};
        revision = current.revision;
      } catch {
        return explicit ? { reply: "No active matching rule. Review the existing binding." } : {};
      }
    }
    const offer = explicit || sightings.length >= 3;
    const prefetch = p.allowPrefetch !== false && eligiblePrefetch(intent.binding);
    const code = randomBytes(5).toString("hex");
    if (
      !row &&
      Number(this.db.prepare("SELECT COUNT(*) AS n FROM decision_workflows").get()?.n) >= 64
    ) {
      this.db.exec(
        "DELETE FROM decision_workflows WHERE id=(SELECT id FROM decision_workflows WHERE phase='candidate' ORDER BY updated LIMIT 1)",
      );
      if (!this.db.prepare("SELECT changes() AS n").get()?.n)
        return explicit ? { reply: "Review saved checks before adding more." } : {};
    }
    this.db
      .prepare(`INSERT INTO decision_workflows VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET code=excluded.code,phrase=excluded.phrase,sightings=excluded.sightings,
      phase=excluded.phase,session=excluded.session,updated=excluded.updated,revision=excluded.revision
      WHERE decision_workflows.phase<>'active'`)
      .run(
        id,
        code,
        phrase,
        JSON.stringify(sightings),
        offer ? (prefetch ? "offered_prefetch" : "offered") : "candidate",
        session,
        now,
        revision,
      );
    if (!offer) return {};
    const note =
      (explicit
        ? "Save this check? "
        : question
          ? "This exact question used the same verified check three times. Answer it directly with this result? "
          : "You've asked across three sessions or days. Save this check? ") +
      describe(intent) +
      (prefetch
        ? ". Approval includes background reads after four regularly spaced requests, up to 24 per agent per day. You can stop prefetch at any time."
        : ". Only when you ask.") +
      " Verified observations can be stored locally. Reply “approve check " +
      code +
      "” or “dismiss check " +
      code +
      "” within 24 hours.";
    return explicit ? { reply: note } : { note };
  }
}
