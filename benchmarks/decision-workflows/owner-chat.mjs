import assert from "node:assert/strict";
/** Opt-in test. Requires a dedicated, non-personal evaluation agent.
 * Run from the test runtime root with the gateway listening on 19001. */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
const sessionKey = "agent:wf-eval-20261229:chat-" + randomUUID();
function call(method, params) {
  const raw = execFileSync(
    process.execPath,
    [
      "--disable-warning=ExperimentalWarning",
      "dist/entry.js",
      "gateway",
      "call",
      method,
      "--params",
      JSON.stringify(params),
      "--json",
      "--timeout",
      "30000",
    ],
    { encoding: "utf8", timeout: 50000, stdio: ["ignore", "pipe", "pipe"] },
  );
  return JSON.parse(raw);
}
async function turn(message) {
  const idempotencyKey = randomUUID();
  const ack = call("chat.send", { sessionKey, message, idempotencyKey });
  assert.equal(ack.status, "started");
  for (let i = 0; i < 5; i++) {
    await sleep(500);
    const history = call("chat.history", { sessionKey, limit: 8 });
    const msgs = history.messages;
    const last = msgs.at(-1);
    if (!last || last.role !== "assistant" || msgs.at(-2)?.role !== "user") continue;
    if (!JSON.stringify(msgs.at(-2)).includes(message)) continue;
    assert.equal(last.model, "gateway-injected");
    const answer = last.content[0].text;
    console.log(
      JSON.stringify({
        step: message.split(" ")[0],
        reply: answer.replaceAll(/[0-9a-f]{10}/g, "[code]"),
      }),
    );
    return answer;
  }
  throw Error("No persisted owner and assistant pair in the isolated session");
}
const question = "Has Bitterbot-AI/bitterbot-desktop PR #488 merged?";
const offer = await turn("Remember check " + question);
const code = offer.match(/approve check ([a-f0-9]{10})/)?.[1];
assert.ok(code);
assert.match(await turn("approve check " + code), /^Saved/);
assert.match(
  await turn("Is PR #488 in Bitterbot-AI/bitterbot-desktop merged?"),
  /^No\..*GitHub \(live\)/,
);
assert.match(await turn("saved checks"), /active/);
assert.match(await turn("remove check " + code), /^Removed/);
assert.doesNotMatch(await turn("saved checks"), new RegExp(code));
console.log("PASS");
