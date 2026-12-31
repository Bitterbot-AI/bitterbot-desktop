// Opt-in live test. Build and stage the Control UI and install the model first.
// Install the test browser with `pnpm exec playwright install chromium --only-shell`.
// node scripts/test-local-live.mjs ollama/qwen3:8b [--unload] [--extensions] [--bundle]
// node scripts/test-local-live.mjs lmstudio/qwen3-4b-instruct-2507 [--unload] [--extensions] [--bundle]
// --unload evicts this model before setup and before Finish. Use only on
// an idle server. --extensions exercises bundled plugins with a built SDK.
// --handoff runs only the packaged browser flow, including its automatic restart.
// Add --windows-service to --handoff to register, run and remove a real test task.
// --bundle uses dist/entry.js for the CLI phase and checks JSON and process exit.
// Add --switch=lmstudio/<key> or --switch=ollama/<tag> with --bundle to test
// switching to a second installed model and back in the same temporary profile.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const ref = process.argv[2] ?? "qwen3:8b";
const studio = ref.startsWith("lmstudio/");
const runtime = studio ? "lmstudio" : "ollama";
const id = ref.replace(/^(ollama|lmstudio)\//, "");
const local = studio ? "http://127.0.0.1:1234" : "http://127.0.0.1:11434";
const other = studio ? "http://127.0.0.1:11434" : "http://127.0.0.1:1234";
const marker = "SYNTHETIC_WORKSPACE_MARKER";
const ui = fileURLToPath(new URL("../dist/control-ui", import.meta.url));

function testTask(name, op) {
  assert.match(name, /^Bitterbot Live Test [a-f0-9-]{36}$/);
  return spawnSync("schtasks.exe", [op, ...(op === "/Delete" ? ["/F"] : []), "/TN", name], {
    windowsHide: true,
    encoding: "utf8",
    timeout: 15000,
  });
}

// A fresh process with no test preloads must restore the saved route. Require
// the gateway response envelope, since the CLI can fall back to embedded mode.
async function verifySignIn(name, port, origin) {
  const entry = fileURLToPath(new URL("../dist/entry.js", import.meta.url));
  assert.equal(testTask(name, "/Run").status, 0);
  for (let n = 0; ; n++) {
    const res = await fetch(origin + "/", { signal: AbortSignal.timeout(2000) }).catch(() => null);
    await res?.body?.cancel();
    if (res?.ok) break;
    if (n >= 180) throw new Error("Scheduled gateway never became ready");
    await delay(1000);
  }
  const reply = spawnSync(
    process.execPath,
    [
      entry,
      "agent",
      "--agent",
      "main",
      "--message",
      "What is 321 plus 506? Reply with only the sum in digits. No tools.",
      "--json",
    ],
    {
      env: { ...process.env, BITTERBOT_GATEWAY_PORT: String(port), BITTERBOT_NO_RESPAWN: "1" },
      encoding: "utf8",
      windowsHide: true,
      timeout: 180000,
    },
  );
  assert.equal(reply.status, 0, "Agent CLI failed");
  const { result, runId, status } = JSON.parse(reply.stdout);
  assert.ok(runId && status === "ok");
  assert.equal(result.meta.agentMeta.provider, "local-" + runtime);
  assert.equal(result.meta.agentMeta.model, id);
  assert.ok(result.payloads.some((p) => p.text?.includes("827")));
  console.log("Windows sign-in task restored the selected model and answered", id);
  assert.equal(testTask(name, "/End").status, 0);
  for (let n = 0; n < 30; n++) {
    await delay(500);
    const res = await fetch(origin + "/", { signal: AbortSignal.timeout(1000) }).catch(() => null);
    if (!res) return;
    await res.body?.cancel();
  }
  throw new Error("Gateway still listening after task stop");
}

if (!process.env.BITTERBOT_LIVE_TEMP) {
  const serviceTest = process.argv.includes("--windows-service");
  if (serviceTest) assert.ok(process.platform === "win32" && process.argv.includes("--handoff"));
  const task = serviceTest ? "Bitterbot Live Test " + randomUUID() : undefined;
  const alternate = process.argv.find((arg) => arg.startsWith("--switch="))?.slice(9);
  if (alternate) {
    assert.ok(process.argv.includes("--bundle"), "Switching requires --bundle");
    assert.ok(alternate.startsWith(studio ? "ollama/" : "lmstudio/"), "Select the other runtime");
  }
  assert.ok(existsSync(join(ui, "index.html")), "Stage the Control UI first");
  const root = mkdtempSync(join(tmpdir(), "bitterbot-local-live-"));
  try {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) =>
        /^(path|pathext|systemroot|windir|temp|tmp|tmpdir|comspec|lang|systemdrive|PLAYWRIGHT_BROWSERS_PATH)$/i.test(
          key,
        ),
      ),
    );
    const handoff = process.argv.includes("--handoff");
    for (const phase of handoff ? ["setup"] : ["setup", "restart", "cli"]) {
      // The restart must reuse the wizard config, while the CLI gets its own
      // first boot. No ambient provider keys or real user files.
      const home = join(root, phase === "cli" ? "cli" : "browser");
      mkdirSync(home, { recursive: true });
      const state = join(home, "state");
      const child = spawnSync(
        process.execPath,
        ["--import", import.meta.resolve("tsx"), process.argv[1], ref, phase],
        {
          cwd: home,
          timeout: serviceTest || (alternate && phase === "cli") ? 900000 : 420000,
          stdio: "inherit",
          env: {
            ...env,
            PLAYWRIGHT_BROWSERS_PATH:
              process.env.PLAYWRIGHT_BROWSERS_PATH ??
              join(
                process.env.LOCALAPPDATA ??
                  join(homedir(), process.platform === "darwin" ? "Library/Caches" : ".cache"),
                "ms-playwright",
              ),
            ...(task
              ? {
                  USERNAME: process.env.USERNAME,
                  USERDOMAIN: process.env.USERDOMAIN,
                  BITTERBOT_WINDOWS_TASK_NAME: task,
                  BITTERBOT_TEST_SERVICE: task,
                }
              : {}),
            BITTERBOT_TEST_EVICT: process.argv.includes("--unload") ? "1" : "0",
            BITTERBOT_TEST_HANDOFF: handoff ? "1" : "0",
            BITTERBOT_TEST_ALTERNATE: alternate ?? "",
            BITTERBOT_TEST_BUNDLE: process.argv.includes("--bundle") ? "1" : "0",
            HOME: home,
            USERPROFILE: home,
            APPDATA: home,
            LOCALAPPDATA: home,
            BITTERBOT_LIVE_TEMP: home,
            BITTERBOT_HOME: home,
            ...(phase === "setup" || process.argv.includes("--extensions")
              ? {}
              : { BITTERBOT_BUNDLED_PLUGINS_DIR: join(home, "no-bundled-plugins") }),
            BITTERBOT_CONTROL_UI_DIR: ui,
            BITTERBOT_STATE_DIR: state,
            BITTERBOT_CONFIG_PATH: join(state, "bitterbot.json"),
            BITTERBOT_AGENT_DIR: join(state, "agent"),
            PI_CODING_AGENT_DIR: join(state, "agent"),
            BITTERBOT_SKIP_CHANNELS: "1",
            BITTERBOT_SKIP_GMAIL_WATCHER: "1",
            BITTERBOT_SKIP_CRON: "1",
            BITTERBOT_SKIP_CANVAS_HOST: "1",
            BITTERBOT_SKIP_BROWSER_CONTROL_SERVER: "1",
            ...(phase === "setup" && !handoff ? { BITTERBOT_SETUP_GATEWAY: "1" } : {}),
          },
        },
      );
      if (child.error) throw child.error;
      assert.equal(child.status, 0, phase);
    }
  } finally {
    if (task && testTask(task, "/Query").status === 0) {
      testTask(task, "/End");
      assert.equal(testTask(task, "/Delete").status, 0, "Could not remove " + task);
    }
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
} else {
  assert.equal(process.cwd(), process.env.BITTERBOT_LIVE_TEMP);
  assert.equal(process.env.HOME, process.env.BITTERBOT_LIVE_TEMP);
  await live(process.argv[3]).catch((err) => {
    console.error(err);
    process.exit(1);
  });
  process.exit(0);
}

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

// Keep the real detached gateway and any respawned children scoped to this
// temporary profile. Shutdown uses the gateway's own signal handler.
function packagedSetup(port, origin) {
  const home = process.env.BITTERBOT_LIVE_TEMP;
  const lease = join(home, "live");
  const hook = join(home, "lifetime.mjs");
  const log = join(process.env.BITTERBOT_STATE_DIR, "logs", "gateway-setup.log");
  writeFileSync(lease, "");
  writeFileSync(
    hook,
    `
    import { existsSync } from "node:fs";
    if (process.argv[2] === "gateway") {
      const timer = setInterval(() => {
        if (!existsSync(${JSON.stringify(lease)})) {
          clearInterval(timer);
          if (!process.emit("SIGTERM")) process.exit(0);
        }
      },500);
      timer.unref();
    }
  `,
  );
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      pathToFileURL(hook).href,
      fileURLToPath(new URL("../dist/entry.js", import.meta.url)),
      "onboard",
      "--browser",
    ],
    {
      windowsHide: true,
      encoding: "utf8",
      timeout: 125000,
      env: { ...process.env, BITTERBOT_GATEWAY_PORT: String(port) },
    },
  );
  const url = result.stdout?.match(/http:\/\/127\.0\.0\.1:\d+\/setup\?token=[\w-]+/)?.[0];
  const readLog = () => (existsSync(log) ? readFileSync(log, "utf8") : "");
  if (result.status !== 0 || !url?.startsWith(origin + "/setup?token=")) {
    rmSync(lease, { force: true });
    throw new Error(
      "Packaged onboard did not return the expected setup link. Exit " + result.status,
    );
  }
  return {
    url,
    async ready() {
      for (let i = 0; i < 360; i++) {
        if ((readLog().match(/listening on ws:\/\/127\.0\.0\.1/g) ?? []).length >= 2) return;
        await delay(500);
      }
      throw new Error("Gateway did not restart after Finish");
    },
    async close({ expectService = false } = {}) {
      if (!expectService) rmSync(lease, { force: true });
      for (let i = 0; i < 40; i++) {
        await delay(500);
        try {
          await fetch(origin + "/", { signal: AbortSignal.timeout(1000) });
        } catch {
          return;
        }
      }
      throw new Error("Test gateway did not close");
    },
  };
}

async function live(phase) {
  const unload = async () => {
    if (studio) {
      const models = async () =>
        (await (await fetch(local + "/api/v1/models", { redirect: "error" })).json()).models;
      const installed = (await models()).find((m) => m.key === id);
      assert.ok(installed, "Use the installed model key for the unload test");
      if (!installed.loaded_instances.length) return;
      assert.deepEqual(
        installed.loaded_instances.map((i) => i.id),
        [id],
      );
      const res = await fetch(local + "/api/v1/models/unload", {
        method: "POST",
        redirect: "error",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ instance_id: id }),
      });
      assert.ok(res.ok);
      await res.text();
      assert.equal((await models()).find((m) => m.key === id)?.loaded_instances.length, 0);
      console.log("Verified LM Studio unload");
      return;
    }
    const res = await fetch(local + "/api/generate", {
      method: "POST",
      redirect: "error",
      body: JSON.stringify({ model: id, keep_alive: 0, stream: false }),
    });
    assert.ok(res.ok, "Could not unload the model");
    await res.text();
    const ps = await (await fetch(local + "/api/ps", { redirect: "error" })).json();
    assert.ok(!ps.models.some((m) => m.name === id), "Model still resident");
    console.log("Verified model unload");
  };
  const port = await freePort();
  const origin = "http://127.0.0.1:" + port;
  const task = process.env.BITTERBOT_TEST_SERVICE;
  if (task) {
    assert.equal(task, process.env.BITTERBOT_WINDOWS_TASK_NAME);
    assert.notEqual(testTask(task, "/Query").status, 0);
  }

  const realFetch = globalThis.fetch;
  const calls = [],
    outside = [];
  let offline = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input.url ?? input);
    if (url.origin === origin) return realFetch(input, init);
    if (url.origin !== local) {
      // Let discovery see both installed runtimes. Never allow inference on the other one.
      if (
        url.origin === other &&
        (studio ? ["/api/tags", "/api/show"] : ["/api/v1/models"]).includes(url.pathname)
      )
        return realFetch(input, init);
      outside.push(url.origin + url.pathname);
      throw new Error("Unexpected destination");
    }
    if (offline) throw new Error("Test outage");
    if (studio && url.pathname === "/api/v1/models/load") {
      assert.deepEqual(JSON.parse(init.body), { model: id, context_length: 16384 });
      assert.equal(new Headers(init.headers).has("authorization"), false);
      console.log("Requesting LM Studio load at 16384");
    }
    if (url.pathname === (studio ? "/v1/chat/completions" : "/api/chat")) {
      const body = JSON.parse(init.body);
      const call = {
        model: body.model,
        options: body.options,
        limit: body.max_tokens,
        usage: body.stream_options?.include_usage,
        think: body.think,
        workspace: init.body.includes(marker),
        role: body.messages.at(-1).role,
        tools: body.tools?.map((t) => t.function.name),
        auth: new Headers(init.headers).has("authorization"),
      };
      console.log(phase, JSON.stringify(call));
      calls.push(call);
    }
    return realFetch(input, init);
  };
  const { readConfigFileSnapshot } = await import("../src/config/config.ts");
  if (phase === "cli") {
    const args = [
      "onboard",
      "--non-interactive",
      "--accept-risk",
      "--local-model",
      runtime + "/" + id,
      "--json",
    ];
    if (process.env.BITTERBOT_TEST_BUNDLE === "1") {
      const entry = fileURLToPath(new URL("../dist/entry.js", import.meta.url));
      const run = (argv, expectFailure = false) => {
        const result = spawnSync(process.execPath, [entry, ...argv], {
          encoding: "utf8",
          timeout: 360000,
          env: { ...process.env, BITTERBOT_NO_RESPAWN: "1" },
        });
        if (result.error) throw result.error;
        if (expectFailure) {
          assert.notEqual(result.status, 0);
          assert.match(result.stderr + result.stdout, /local_model_check_failed/);
          return;
        }
        assert.equal(result.status, 0, result.stderr.slice(-1000));
        return JSON.parse(result.stdout);
      };
      const primary = runtime + "/" + id;
      const alternate = process.env.BITTERBOT_TEST_ALTERNATE;
      const configText = () => readFileSync(process.env.BITTERBOT_CONFIG_PATH, "utf8");
      let gateway;
      for (const selection of alternate ? [primary, alternate, primary] : [primary]) {
        const name = selection.slice(selection.indexOf("/") + 1);
        const provider = "local-" + selection.split("/")[0];
        const summary = run(args.map((arg) => (arg === primary ? selection : arg)));
        assert.equal(summary.localModel, selection);
        assert.equal(summary.memoryDownload, false);
        assert.equal(summary.skipHealth, true);
        const saved = JSON.parse(configText());
        if (gateway)
          assert.ok(
            JSON.stringify(saved.gateway) === gateway,
            "Model switching changed gateway settings",
          );
        gateway = JSON.stringify(saved.gateway);
        assert.equal(saved.models.localOnly.provider, provider);
        assert.equal(saved.models.localOnly.model, name);
        assert.equal(saved.agents.defaults.model.primary, provider + "/" + name);
        const reply = run([
          "agent",
          "--local",
          "--agent",
          "main",
          "--session-id",
          randomUUID(),
          "--message",
          "What is 321 plus 506? Give only the sum in digits.",
          "--json",
        ]);
        assert.match(reply.payloads[0].text, /827/);
        assert.equal(reply.meta.agentMeta.model, name);
        assert.equal(reply.meta.agentMeta.provider, provider);
        const usage = reply.meta.agentMeta.usage;
        assert.ok(usage?.input > 0 && usage?.output > 0, JSON.stringify(usage));
        console.log(
          "Packaged onboarding and embedded agent passed",
          selection,
          "tokens",
          usage.input,
          usage.output,
        );
      }
      const before = configText();
      run(
        args.map((arg) => (arg === primary ? runtime + "/bitterbot-missing-" + randomUUID() : arg)),
        true,
      );
      assert.equal(configText(), before, "Failed onboarding modified the saved configuration");
      console.log("Failed onboarding preserved the saved configuration");
      return;
    }
    const { Command } = await import("commander");
    const { registerOnboardCommand } = await import("../src/cli/program/register.onboard.ts");
    const cli = new Command();
    registerOnboardCommand(cli);
    await cli.parseAsync(args, { from: "user" });
    const { config, valid } = await readConfigFileSnapshot();
    assert.ok(valid);
    assert.equal(config.models.localOnly.model, id);
    assert.equal(config.models.providers[config.models.localOnly.provider].localTools, "off");
  } else {
    if (phase === "setup" && process.env.BITTERBOT_TEST_EVICT === "1") {
      const { listLocalModels, inspectLocalModel } =
        await import("../src/agents/local-inventory.ts");
      const installed = (await listLocalModels(runtime)).candidates.find((m) => m.id === id);
      assert.ok(installed, "Install a local chat model before testing");
      await inspectLocalModel(installed);
      await unload();
    }
    const { startGatewayServer } = await import("../src/gateway/server.ts");
    const { issueSetupToken } = await import("../src/gateway/setup-token.ts");
    const admin = randomUUID();
    const workspace = join(process.env.HOME, ".bitterbot", "workspace");
    if (phase === "setup") {
      mkdirSync(workspace, { recursive: true });
      writeFileSync(join(workspace, "MEMORY.md"), marker);
    }
    console.log("Booting gateway", phase);
    const packaged =
      process.env.BITTERBOT_TEST_HANDOFF === "1" ? packagedSetup(port, origin) : undefined;
    const server =
      packaged ??
      (await startGatewayServer(port, {
        bind: "loopback",
        auth: { mode: "token", token: admin },
      }));
    console.log("Launching browser");
    const browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    );
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(e.message.slice(0, 150)));
    try {
      if (phase === "setup") {
        const setupUrl =
          packaged?.url ??
          origin +
            "/setup?token=" +
            issueSetupToken({ stateDir: process.env.BITTERBOT_STATE_DIR }).token;
        await page.goto(setupUrl);
        const step = page.locator('[data-testid^="setup-step-"]');
        const button = (name) => page.getByRole("button", { name, exact: true });
        const option = (name) => page.getByRole("radio", { name });
        for (let i = 0; i < 18; i++) {
          await step
            .or(page.getByTestId("setup-done"))
            .or(page.getByTestId("setup-error"))
            .first()
            .waitFor({ timeout: 300000 });
          if (await page.getByTestId("setup-done").isVisible()) break;
          const message = await step.innerText();
          console.log(message.slice(0, 130));
          assert.doesNotMatch(message, /Couldn’t verify|Tools are unverified/);
          if (await button("Yes").isVisible()) {
            assert.match(message, /I accept the risk/);
            await button("Yes").click();
            await button("Continue").waitFor();
            continue;
          }
          if (message.includes("Run a local model")) await option(/Run a local model/).check();
          if (message.includes("Select a model to load")) {
            const label = page
              .locator("label")
              .filter({ has: page.getByText(id, { exact: true }) })
              .filter({ hasText: studio ? "LM Studio" : "Ollama" });
            await label.click();
            assert.ok(await label.getByRole("radio").isChecked());
          }
          assert.doesNotMatch(message, /No eligible local models found|No confirmed chat models/);
          if (await option(/Allow read-only/).isVisible()) {
            assert.ok(await option(/Chat without tools/).isChecked());
            assert.ok(await option(/Use all permitted tools/).isVisible());
            await option(/Allow read-only/).check();
          }
          if (
            message.includes("background service") ||
            message.includes("running in the background")
          ) {
            if (task && (await option(/Keep Bitterbot running/).count())) {
              assert.match(message, studio ? /Enable Local LLM Service/ : /Ollama enabled/);
              await option(/Keep Bitterbot running/).check();
            } else if (await option(/No, I will start|Leave it as it is/).count())
              await option(/No, I will start|Leave it as it is/).check();
          }
          if (await button("Finish").isVisible()) {
            assert.ok(!(await readConfigFileSnapshot()).config.models?.localOnly);
            if (process.env.BITTERBOT_TEST_EVICT === "1") await unload();
            await button("Finish").click();
            break;
          }
          if (!task)
            assert.ok(
              !(await page
                .getByRole("radio", {
                  name: /Keep Bitterbot running|Use this version for the background/,
                  checked: true,
                })
                .count()),
            );
          await button("Continue").click();
          await page.waitForFunction(
            (old) => {
              const current = document.querySelector('[data-testid^="setup-step-"]');
              return (
                (current &&
                  !current.querySelector("button:disabled") &&
                  current.innerText !== old) ||
                document.querySelector('[data-testid="setup-error"]')
              );
            },
            message,
            { timeout: 300000 },
          );
        }
        await page.getByTestId("setup-done").waitFor();
        await page.getByTestId("setup-done").getByText(id, { exact: true }).waitFor();
        const { config, valid } = await readConfigFileSnapshot();
        assert.ok(valid);
        assert.equal(config.models.localOnly.model, id);
        assert.equal(config.models.localOnly.provider, "local-" + runtime);
        assert.equal(config.models.providers[config.models.localOnly.provider].localTools, "read");
        assert.equal(config.agents.defaults.memorySearch.local.autoDownload, false);
        if (packaged) {
          if (task) {
            const done = await page.getByTestId("setup-done").innerText();
            assert.match(done, /start when you sign in/);
            assert.match(done, studio ? /Enable Local LLM Service/ : /Ollama enabled/);
          }
          console.log("Waiting for the packaged gateway to restart");
          await page.getByRole("link", { name: "Open Chat" }).click({ timeout: 310000 });
          if (!task) await packaged.ready();
          const input = page.getByPlaceholder("Message Bitterbot");
          await input.waitFor({ timeout: 60000 });
          await input.fill("Give the sum of 413 and 209 as digits only. No tools.");
          await input.press("Enter");
          await page.getByText(/622/).first().waitFor({ timeout: 90000 });
          console.log("Packaged setup link, automatic restart and first chat passed", id);
          if (task) {
            assert.equal(testTask(task, "/Query").status, 0);
            // The first chat must already be owned by the task, not the
            // bootstrap gateway. End it and prove the port closes.
            assert.equal(testTask(task, "/End").status, 0);
            await packaged.close({ expectService: true });
            if (process.env.BITTERBOT_TEST_EVICT === "1") await unload();
            await verifySignIn(task, port, origin);
          }
          return;
        }
        assert.ok(calls.length >= 3 && calls.every((c) => !c.workspace));
      } else {
        const { config } = await readConfigFileSnapshot();
        const { runModelRoundTrip } = await import("../src/commands/doctor-model.ts");
        const doctor = await runModelRoundTrip(config);
        console.log("Doctor", doctor);
        await page.goto(origin + "/");

        const input = page.getByPlaceholder("Message Bitterbot");
        assert.equal(doctor.kind, "ok");
        await input.waitFor({ timeout: 20000 });
        await input.fill("Give the sum of 413 and 209 as digits only. No tools.");
        await input.press("Enter");
        await page.getByText(/622/).first().waitFor({ timeout: 60000 });
        assert.ok(calls.some((c) => c.workspace && c.tools?.includes("self_state")));
        await page.reload();
        await page.getByText(/622/).first().waitFor();
        await input.fill(
          "Call self_state once with area tools to check your current status. After calling it, reply with a one sentence summary.",
        );
        await input.press("Enter");
        await page
          .getByText(/Reply ready.*steps? · self_state/)
          .first()
          .waitFor({ timeout: 60000 });
        assert.ok(calls.some((c) => c.workspace && c.role === "tool"));
        const allowed = new Set(["memory_search", "memory_get", "memory_status", "self_state"]);
        assert.ok(calls.every((c) => !c.tools || c.tools.every((t) => allowed.has(t))));
        console.log("Verified chat history and self_state");
        await page.getByText("Control Center", { exact: true }).first().click();
        await page.getByText("Models & Keys", { exact: true }).first().click();
        const check = page.getByRole("button", { name: "Test chat" });
        await check.click();
        await page.getByText("Local chat verified", { exact: true }).first().waitFor();
        offline = true;
        const count = calls.length;
        await check.click();
        await page.getByText("Local chat unavailable", { exact: true }).first().waitFor();
        assert.equal((await runModelRoundTrip(config)).kind, "error");
        assert.equal(calls.length, count);
        offline = false;
        await page
          .getByText("Local chat verified", { exact: true })
          .first()
          .waitFor({ state: "hidden" });
        await check.click();
        await page.getByText("Local chat verified", { exact: true }).first().waitFor();
        assert.ok(calls.length > count);
        assert.ok(!calls.at(-1).workspace && !calls.at(-1).tools);
        const stale = structuredClone(config);
        if (studio)
          stale.models.providers[stale.models.localOnly.provider].models[0].localStudio.key =
            "replaced";
        else stale.models.localOnly.digest = "replaced";
        const before = calls.length;
        assert.equal((await runModelRoundTrip(stale)).kind, "error");
        assert.equal(calls.length, before);
      }
      assert.deepEqual(pageErrors, []);
    } catch (err) {
      console.error(
        "During failure",
        outside,
        (await page.locator("body").innerText()).slice(0, 1100),
      );
      throw err;
    } finally {
      await browser.close();
      await server.close({ reason: "Live test complete" });
    }
  }
  console.log("Outbound fetches", outside);
  assert.deepEqual(outside, []);
  assert.ok(
    calls.length &&
      calls.every(
        (c) =>
          c.model === id &&
          !c.auth &&
          (studio
            ? c.usage === true && c.limit > 0 && c.limit <= 2048
            : c.think === false && c.options.num_ctx === 16384),
      ),
  );
  console.log(phase + " passed");
}
