import assert from "node:assert/strict";
/** Three real ordinary chat requests in separate private evaluation sessions.
 * As with normal chat, this may invoke the agent's configured model. */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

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
      "35000",
    ],
    { encoding: "utf8", timeout: 55000, stdio: ["ignore", "pipe", "pipe"] },
  );
  return JSON.parse(raw);
}
const questions = [
  "Has Bitterbot-AI/bitterbot-desktop PR #495 merged?",
  "Is PR #495 in Bitterbot-AI/bitterbot-desktop merged?",
  "Did Bitterbot-AI/bitterbot-desktop pull request #495 merge?",
];
let sessionKey;
async function ask(message, waitForOffer = false, direct = false) {
  const idempotencyKey = randomUUID();
  const start = performance.now();
  const ack = call("chat.send", { sessionKey, message, idempotencyKey, timeoutMs: 60000 });
  assert.equal(ack.status, "started");
  for (let i = 0; i < 15; i++) {
    await sleep(1200);
    const history = call("chat.history", { sessionKey, limit: 100 });
    const msgs = history.messages;
    const index = msgs.findLastIndex(
      (m) => m.role === "user" && JSON.stringify(m).includes(message),
    );
    const replies = msgs
      .slice(index + 1)
      .filter((m) => m.role === "assistant" && !["toolUse", "tool_calls"].includes(m.stopReason));
    const last = replies.at(-1);
    if (!last || index < 0 || last.stopReason === "error") continue;
    if (direct && last.model !== "gateway-injected") continue;
    const text =
      last.content
        ?.filter?.((c) => c.type === "text")
        .map((c) => c.text)
        .join(" ") || "";
    if (waitForOffer && !text.includes("approve check")) continue;
    console.log(
      JSON.stringify({
        step: message.split(" ")[0],
        timeIncludingCLI: Math.round(performance.now() - start),
        offer: text.includes("approve check"),
        injected: last.model === "gateway-injected",
        modelMessages: msgs
          .slice(index + 1)
          .filter((m) => m.role === "assistant" && m.model !== "gateway-injected").length,
        mentionsMerged: /merged/i.test(text),
        error: last.stopReason === "error",
      }),
    );
    return text;
  }
  throw Error("No final response in evaluation chat");
}
const resume = process.argv[2];
if (resume) assert.match(resume, /^agent:wf-recurring-[a-f0-9-]+:chat-[a-f0-9-]{36}$/);
const isolatedAgent = "wf-recurring-" + randomUUID().slice(0, 12);
for (const [n, q] of questions.entries()) {
  if (resume && n < 2) continue;
  sessionKey = resume || "agent:" + isolatedAgent + ":chat-" + randomUUID();
  const reply = resume
    ? call("chat.history", { sessionKey, limit: 100 }).messages.findLast(
        (m) => m.model === "gateway-injected" && m.content?.[0]?.text?.includes("approve check "),
      )?.content[0].text
    : await ask(q, n === 2);
  if (resume)
    console.log(
      JSON.stringify({ step: "resumed discovery", offer: reply.includes("approve check") }),
    );
  if (n < 2) {
    assert.equal(reply.includes("approve check"), false);
    continue;
  }
  const code = reply.match(/approve check ([a-f0-9]{10})/)?.[1];
  assert.ok(code, "Expected an offer on third independent request");
  if (!(await ask("approve check " + code)).startsWith("Saved")) throw Error("Approval failed");
  try {
    for (const question of questions) {
      const answer = await ask(question, false, true);
      if (!answer.startsWith("Yes.") || !answer.includes("GitHub (live)"))
        throw Error("Expected verified merged PR");
    }
  } finally {
    if (!(await ask("remove check " + code)).startsWith("Removed")) throw Error("Removal failed");
  }
}
console.log("PASS");
