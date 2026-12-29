import fs from "node:fs";
/** Run in the WSL test gateway directory. Uses the pre-existing approved
 * GitHub reports, no changes to issues, rules, thresholds or training rows. */
import { createRequire } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";
import { parseEnv } from "node:util";
const require = createRequire(import.meta.url);
const { definitions, acquire, publish } = require(process.cwd() + "/.github-evidence.cjs");
const arm = process.argv[2];
if (!["baseline", "manual", "warmup", "automatic", "repeat"].includes(arm))
  throw Error("Select arm");
const token = parseEnv(fs.readFileSync(process.env.HOME + "/.bitterbot/.env", "utf8")).GITHUB_TOKEN;
async function truth() {
  const r = await fetch("https://api.github.com/graphql", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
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
  if (!r.ok) throw Error("Truth unavailable " + r.status);
  const j = await r.json(),
    repo = j.data?.repository;
  if (
    j.errors ||
    typeof repo?.pullRequest?.merged !== "boolean" ||
    !["OPEN", "CLOSED"].includes(repo.issue?.state)
  )
    throw Error("Missing reference");
  return [repo.pullRequest.merged, repo.issue.state === "OPEN"];
}
const write = (x) => console.log(JSON.stringify(x));
const warmup = arm === "warmup";
for (let block = 0; block < (warmup ? 1 : 6); block++) {
  if (block > 0) await sleep(11000);
  const before = await truth();
  const start = performance.now();
  if (arm === "manual") await publish();
  const publishMs = arm === "manual" ? Math.round(performance.now() - start) : 0;
  const data = [];
  for (let round = 0; round < (warmup ? 27 : 6); round++) {
    for (const i of block % 2 ? [1, 0] : [0, 1]) {
      const x = await acquire(definitions[i]);
      const { id, ok, outcome, proof, ms, localReads, serviceReads, window, reason, comparison } =
        x;
      data.push({
        round,
        id,
        ok,
        outcome,
        proof,
        ms,
        localReads,
        serviceReads,
        window,
        reason,
        comparison,
      });
      if (!ok || outcome === "unknown") {
        if (data.filter((v) => !v.ok || v.outcome === "unknown").length >= 4)
          throw Error("Repeated gateway failures");
      }
    }
  }
  const elapsedMs = Math.round(performance.now() - start);
  const after = await truth();
  write({ arm, block, before, after, publishMs, elapsedMs, data });
}
