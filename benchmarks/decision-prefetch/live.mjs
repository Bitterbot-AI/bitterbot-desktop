import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv } from "node:util";
/** Opt-in on an isolated test gateway. Uses the normal CLI client and a new
 * private session. Existing operator rules must be present and trained. */
import { GatewayClient } from "../../src/gateway/client.js";
import { GATEWAY_CLIENT_NAMES, GATEWAY_CLIENT_MODES } from "../../src/utils/message-channel.js";

async function main() {
  const arm = process.argv[2];
  assert.ok(["probe", "baseline", "candidate", "control", "smoke"].includes(arm));
  const smoke = arm === "smoke";
  const root = process.env.HOME + "/.bitterbot";
  const cfg = JSON.parse(readFileSync(root + "/bitterbot.json", "utf8"));
  const token = parseEnv(readFileSync(root + "/.env", "utf8")).GITHUB_TOKEN;
  const db = new DatabaseSync(root + "/memory/main.sqlite", { readOnly: true });
  const defs = ["github_pr_488_merged", "github_issue_463_open"];
  const questions = [
    "Has Bitterbot-AI/bitterbot-desktop PR #488 merged?",
    "Is Bitterbot-AI/bitterbot-desktop issue #463 open?",
  ];
  const sessionKey = "agent:main:chat-" + randomUUID();
  const write = (data) => console.log(JSON.stringify(data));
  const waiting = new Map();
  const connected = Promise.withResolvers();
  const client = new GatewayClient({
    url: "ws://127.0.0.1:19001",
    token: cfg.gateway.auth.token,
    clientName: GATEWAY_CLIENT_NAMES.CLI,
    mode: GATEWAY_CLIENT_MODES.CLI,
    role: "operator",
    scopes: ["operator.admin", "operator.approvals", "operator.pairing"],
    onHelloOk: () => connected.resolve(),
    onConnectError: () => connected.reject(Error("Unable to authenticate")),
    onEvent: (e) => {
      if (e.event !== "chat" || e.payload?.sessionKey !== sessionKey) return;
      const p = e.payload,
        match = waiting.get(p.runId);
      if (p.state === "final" && match) match.resolve(p.message);
      if (p.state === "error" && match) match.reject(Error("chat failed"));
    },
  });
  const ask = async (message) => {
    const idempotencyKey = randomUUID(),
      r = Promise.withResolvers();
    waiting.set(idempotencyKey, r);
    const timeout = setTimeout(() => r.reject(Error("No final event")), 20000);
    try {
      const start = performance.now();
      const ack = await client.request("chat.send", { sessionKey, message, idempotencyKey });
      assert.equal(ack.status, "started");
      const answer = await r.promise;
      const ms = Math.round(performance.now() - start);
      assert.equal(answer?.model, "gateway-injected");
      return { text: answer.content[0].text, ms };
    } finally {
      waiting.delete(idempotencyKey);
      clearTimeout(timeout);
    }
  };
  async function truth() {
    const res = await fetch("https://api.github.com/graphql", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        "Cache-Control": "no-cache",
      },
      body: JSON.stringify({
        query:
          'query { repository(owner: "Bitterbot-AI", name: "bitterbot-desktop"){ pullRequest(number:488){merged} issue(number:463){state} } }',
      }),
    });
    const j = await res.json();
    if (!res.ok || j.errors) throw Error("Reference unavailable");
    const repo = j.data.repository;
    assert.equal(typeof repo.pullRequest.merged, "boolean");
    assert.ok(["OPEN", "CLOSED"].includes(repo.issue.state));
    return [repo.pullRequest.merged, repo.issue.state === "OPEN"];
  }
  const checks = [];
  const until = setTimeout(() => connected.reject(Error("Connection timeout")), 12000);
  try {
    client.start();
    await connected.promise;
    clearTimeout(until);
    const { text } = await ask("saved checks");
    if (text !== "No active or pending checks.")
      throw Error("Existing checks, use isolated account");
    const ref = await truth();
    write({ arm, ref, connected: true });
    if (arm === "probe") return;
    for (const [i, key] of defs.entries()) {
      if (smoke && i > 0) break;
      const binding = cfg.memory.decisionEvidence.find(
        (b) => b.agentId === "main" && b.key === "preference.decision." + key,
      );
      assert.ok(binding?.sources[0].mirror.trustSeconds === 10);
      const offer = await ask("Remember check " + questions[i]);
      assert.ok(offer.text.includes("via the existing binding"));
      const code = offer.text.match(/approve check ([a-f0-9]{10})/)?.[1];
      assert.ok(code);
      assert.ok((await ask("approve check " + code)).text.startsWith("Saved"));
      checks.push(code);
      if (arm === "candidate" || smoke) {
        assert.ok(offer.text.includes("Approval includes background reads"));
        const saved = (await ask("saved checks")).text
          .split("\n")
          .find((line) => line.startsWith(code + " · active"));
        assert.ok(saved?.includes("prefetch on"));
      } else if (arm === "control") {
        assert.ok((await ask("stop prefetch check " + code)).text.startsWith("Prefetch stopped"));
      }
    }
    const start = Date.now() + 11500;
    for (let n = 0; n < (smoke ? 5 : 13); n++) {
      const anchor = start + n * 14000 + (n === 12 ? 12500 : 0);
      if (n === 4 || n === 9) assert.deepEqual(await truth(), ref);
      for (let i = 0; i < checks.length; i++) {
        const at = anchor + i * 5000;
        await sleep(Math.max(0, at - Date.now()));
        const time = Date.now();
        const { text, ms } = await ask(questions[i]);
        const stamp = Date.parse(text.match(/\d{4}-\d\d-\d\dT[\d:.]+Z/)?.[0] ?? "");
        const read = text.includes("(live)")
          ? "live"
          : text.includes("verified local")
            ? "local"
            : "other";
        write({
          n,
          i,
          ms,
          slip: time - at,
          age: time - stamp,
          read,
          correct: text.startsWith(ref[i] ? "Yes." : "No."),
        });
      }
    }
    assert.deepEqual(await truth(), ref);
    if (arm === "candidate" || smoke) {
      const stats = db
        .prepare("SELECT attempts, published, hits, failures FROM decision_prefetch ORDER BY id")
        .all();
      write({ stats });
      if (smoke) {
        assert.equal(stats.length, 1);
        assert.equal(stats[0].published, 1);
        assert.equal(stats[0].hits, 1);
        assert.ok(
          (await ask("stop prefetch check " + checks[0])).text.startsWith("Prefetch stopped"),
        );
        assert.ok(!(await ask("saved checks")).text.includes("prefetch on"));
      }
    }
    write({ stable: true });
  } finally {
    clearTimeout(until);
    try {
      for (const code of checks) {
        assert.ok((await ask("remove check " + code)).text.startsWith("Removed"));
      }
      if (checks.length)
        write({
          removed: checks.length,
          empty: (await ask("saved checks")).text === "No active or pending checks.",
        });
    } finally {
      client.stop();
      db.close();
    }
  }
}
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(
      e.name,
      String(e.message).slice(0, 95),
      e.stack
        ?.split("\n")
        .find((l) => l.includes(".cjs:"))
        ?.slice(-75),
    );
    process.exit(1);
  });
