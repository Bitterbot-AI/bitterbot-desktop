// node scripts/test-local-models.mjs
// Exercise both protocols over real loopback HTTP. Redirect only the two fixed
// recipes to an ephemeral port so this never talks to an installed runtime.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

if (!process.argv[2]) {
  for (const runtime of ["ollama", "lmstudio"]) {
    const home = mkdtempSync(join(tmpdir(), "bitterbot-local-smoke-"));
    try {
      const env = Object.fromEntries(
        Object.entries(process.env).filter(([key]) =>
          /^(path|pathext|systemroot|windir|temp|tmp|tmpdir|comspec|lang|systemdrive)$/i.test(key),
        ),
      );
      const child = spawnSync(
        process.execPath,
        ["--import", import.meta.resolve("tsx"), process.argv[1], runtime],
        {
          stdio: "inherit",
          timeout: 120000,
          cwd: home,
          env: {
            ...env,
            HOME: home,
            USERPROFILE: home,
            APPDATA: home,
            LOCALAPPDATA: home,
            BITTERBOT_HOME: home,
            BITTERBOT_STATE_DIR: join(home, "state"),
            BITTERBOT_CONFIG_PATH: join(home, "state", "bitterbot.json"),
            BITTERBOT_AGENT_DIR: join(home, "agent"),
            PI_CODING_AGENT_DIR: join(home, "agent"),
            OPENAI_API_KEY: "fixture-ambient",
            OLLAMA_API_KEY: "fixture-ambient",
            BITTERBOT_MEMORY_OFF: "1",
          },
        },
      );
      if (child.error) throw child.error;
      assert.equal(child.status, 0, runtime);
    } finally {
      rmSync(home, { recursive: true, force: true, maxRetries: 5 });
    }
  }
} else {
  await smoke(process.argv[2]).catch((err) => {
    console.error(err);
    process.exit(1);
  });
  process.exit(0);
}

async function smoke(runtime) {
  const native = runtime === "ollama";
  const id = native ? "sample:4b" : "vendor/model";
  const model = { name: id, digest: "fixture-digest", context_length: 16384 };
  let studioLoaded = false;
  const calls = [],
    outside = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    const json = (data) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(data));
    };
    if (req.url === "/api/tags" || req.url === "/api/ps") return json({ models: [model] });
    if (req.url === "/api/show")
      return json({
        capabilities: ["completion", "tools"],
        model_info: { "general.architecture": "fixture", "fixture.context_length": 32768 },
      });
    if (req.url === "/api/v1/models")
      return json({
        models: [
          {
            key: id,
            type: "llm",
            max_context_length: 32768,
            selected_variant: "Q4_K_M",
            size_bytes: 2497280448,
            loaded_instances: studioLoaded
              ? [{ id, config: { context_length: model.context_length } }]
              : [],
          },
        ],
      });
    if (!native && req.url === "/api/v1/models/load") {
      assert.equal(studioLoaded, false);
      assert.deepEqual(JSON.parse(body), { model: id, context_length: 16384 });
      assert.equal(req.headers.authorization, undefined);
      studioLoaded = true;
      return json({ type: "llm", instance_id: id, status: "loaded" });
    }
    if (req.url !== (native ? "/api/chat" : "/v1/chat/completions")) {
      res.writeHead(404).end();
      return;
    }
    const request = JSON.parse(body);
    calls.push({ request, auth: req.headers.authorization });
    const last = request.messages.at(-1);
    const input = last.content?.match?.(/with value ([a-f0-9]{8})/);
    const call = input ? { name: "check_local", arguments: { value: input[1] } } : null;
    const content = call ? "" : last.role === "tool" ? last.content : "Hello from the fixture";
    if (native) {
      res.setHeader("Content-Type", "application/x-ndjson");
      res.write(
        JSON.stringify({
          model: id,
          done: false,
          message: {
            role: "assistant",
            content,
            ...(call ? { tool_calls: [{ function: call }] } : {}),
          },
        }) + "\n",
      );
      res.end(
        JSON.stringify({
          model: id,
          done: true,
          done_reason: "stop",
          message: { role: "assistant", content: "" },
          prompt_eval_count: 400,
          eval_count: 4,
        }) + "\n",
      );
    } else {
      assert.equal(studioLoaded, true);
      assert.equal(request.stream_options.include_usage, true);
      res.setHeader("Content-Type", "text/event-stream");
      const delta = call
        ? {
            tool_calls: [
              {
                index: 0,
                id: "sample-id",
                type: "function",
                function: { ...call, arguments: JSON.stringify(call.arguments) },
              },
            ],
          }
        : { content };
      res.write(
        "data: " +
          JSON.stringify({ model: id, choices: [{ delta, finish_reason: null }] }) +
          "\n\n",
      );
      res.end(
        "data: " +
          JSON.stringify({
            model: id,
            choices: [{ delta: {}, finish_reason: call ? "tool_calls" : "stop" }],
          }) +
          "\n\ndata: " +
          JSON.stringify({
            model: id,
            choices: [],
            usage: { prompt_tokens: 400, completion_tokens: 4 },
          }) +
          "\n\ndata: [DONE]\n\n",
      );
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const fetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input.url ?? input);
    if (!["http://127.0.0.1:11434", "http://127.0.0.1:1234"].includes(url.origin)) {
      outside.push(url.origin);
      throw new Error("Unexpected destination");
    }
    if (url.port !== (native ? "11434" : "1234")) throw new Error("Not installed");
    url.port = String(server.address().port);
    return fetch(url, init);
  };
  try {
    const { runSetupWizard } = await import("../src/wizard/setup-wizard.ts");
    const { WizardSession } = await import("../src/wizard/session.ts");
    const { readConfigFileSnapshot } = await import("../src/config/config.ts");
    const { runEmbeddedPiAgent } = await import("../src/agents/embedded-runner/run.ts");
    const { runModelRoundTrip } = await import("../src/commands/doctor-model.ts");
    const marker = "SYNTHETIC_WORKSPACE_MARKER";
    const workspaceDir = join(process.env.BITTERBOT_STATE_DIR, "workspace");
    mkdirSync(workspaceDir, { recursive: true });
    writeFileSync(join(workspaceDir, "MEMORY.md"), marker);
    const wizard = new WizardSession(async (p) => {
      await runSetupWizard(p);
    });
    let reviewed = false;
    for (let i = 0; i < 20; i++) {
      const next = await wizard.next();
      if (next.done) {
        assert.equal(next.status, "done", next.error);
        break;
      }
      const step = next.step;
      assert.ok(!existsSync(process.env.BITTERBOT_CONFIG_PATH), "saved before Finish");
      if (step.data?.kind === "local-review") {
        assert.match(step.message, /tool check passed/);
        reviewed = true;
      }
      if (step.title?.includes("verify")) throw new Error(step.message);
      const answer =
        step.data?.kind === "local-tools" && !native
          ? "read"
          : step.type === "confirm"
            ? true
            : step.type === "select"
              ? step.options.some((o) => o.value === "local-model")
                ? "local-model"
                : step.initialValue
              : null;
      await wizard.answer(step.id, answer);
    }
    assert.ok(reviewed);
    assert.equal(calls.length, 3);
    assert.ok(!JSON.stringify(calls).includes(marker));
    const snapshot = await readConfigFileSnapshot();
    assert.ok(snapshot.exists && snapshot.valid, JSON.stringify(snapshot.issues));
    const config = snapshot.config;
    const { provider, model: stored } = config.models.localOnly;
    assert.equal(stored, id);
    assert.equal(config.models.providers[provider].localTools, native ? "off" : "read");
    assert.equal(config.agents.defaults.memorySearch.local.autoDownload, false);
    if (!native) {
      assert.deepEqual(config.models.providers[provider].models[0].localStudio, {
        key: id,
        variant: "Q4_K_M",
        sizeBytes: 2497280448,
      });
      studioLoaded = false;
    }
    const sessionId = "fixture-session";
    console.log("Testing embedded chat");
    const timer = setTimeout(() => {
      console.error("agent stalled", calls.length, outside);
      process.exit(2);
    }, 35000);
    const result = await runEmbeddedPiAgent({
      config,
      provider,
      model: id,
      agentDir: process.env.BITTERBOT_AGENT_DIR,
      prompt: "Say hello",
      senderIsOwner: true,
      sessionKey: "agent:main:main",
      workspaceDir,
      sessionId,
      runId: sessionId,
      sessionFile: join(process.env.HOME, "fixture.jsonl"),
      timeoutMs: 15000,
      enqueue: (task) => task(),
    });
    clearTimeout(timer);
    console.log("Embedded result", calls.length);
    assert.equal(result.meta.agentMeta?.usage?.input, 400);
    assert.equal(result.meta.agentMeta?.usage?.output, 4);
    assert.ok(
      result.payloads?.some((p) => p.text?.includes("Hello from the fixture")),
      JSON.stringify(result.meta?.error ?? result.payloads),
    );
    assert.ok(
      JSON.stringify(calls[3].request).includes(marker),
      "chat did not use the real workspace",
    );
    if (native) assert.equal(calls[3].request.tools, undefined);
    else {
      const names = calls[3].request.tools.map((t) => t.function.name);
      assert.ok(names.includes("self_state"));
      assert.ok(
        names.every((t) =>
          ["memory_search", "memory_get", "memory_status", "self_state"].includes(t),
        ),
      );
    }
    console.log("Testing Doctor");
    const doctor = await runModelRoundTrip(config);
    assert.equal(doctor.kind, "ok", JSON.stringify(doctor));
    assert.equal(doctor.sample, "Hello from the fixture");
    const { Command } = await import("commander");
    const { registerOnboardCommand } = await import("../src/cli/program/register.onboard.ts");
    const cli = new Command();
    registerOnboardCommand(cli);
    await cli.parseAsync(
      [
        "onboard",
        "--non-interactive",
        "--accept-risk",
        "--local-model",
        runtime + "/" + id,
        "--skip-health",
        "--no-install-daemon",
        "--json",
      ],
      { from: "user" },
    );
    const afterCli = await readConfigFileSnapshot();
    assert.equal(afterCli.config.models.localOnly.provider, provider);
    assert.equal(afterCli.config.models.providers[provider].localTools, "off");
    const { modelsAuthHandlers } = await import("../src/gateway/server-methods/models-auth.ts");
    const probe = async (params) => {
      let response;
      await modelsAuthHandlers["models.auth.test"]({
        params,
        respond: (ok, value) => {
          assert.equal(ok, true);
          response = value;
        },
      });
      return response.result;
    };
    assert.equal((await probe({ provider, baseUrl: "https://example.com" })).ok, false);
    const savedCheck = await probe({ provider });
    assert.equal(savedCheck.model, id);
    assert.equal(savedCheck.ok, true);
    assert.equal(calls[8].request.tools, undefined);
    assert.ok(!JSON.stringify(calls[8]).includes(marker));
    // Invalidate the approved route after saving. No prompt should reach it.
    if (native) model.digest = "changed";
    else model.context_length = 4096;
    const changed = await runModelRoundTrip(afterCli.config);
    assert.equal(changed.kind, "error", JSON.stringify(changed));
    assert.equal((await probe({ provider })).ok, false);
    assert.equal(calls.length, 9);
    assert.deepEqual(outside, []);
    for (const { request, auth } of calls) {
      assert.equal(auth, undefined);
      assert.equal(request.model, id);
      if (native) {
        assert.equal(request.options.num_ctx, 16384);
        assert.equal(request.think, false);
      }
    }
    console.log(
      runtime +
        " • setup, tool qualification, persisted config, embedded chat, Doctor, unattended CLI and stale-route rejection passed (" +
        calls.length +
        " local requests)",
    );
  } finally {
    server.close();
    globalThis.fetch = fetch;
  }
}
