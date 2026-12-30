// Opt-in live test. Build and stage the Control UI and install the model first.
// Install the test browser with `pnpm exec playwright install chromium --only-shell`.
// node scripts/test-local-ollama.mjs qwen3:8b [--unload] [--extensions] [--bundle]
// --unload evicts this model before setup and before Finish. Use only on
// an idle server. --extensions exercises bundled plugins with a built SDK.
// --bundle uses dist/entry.js for the CLI phase and checks JSON and process exit.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const id = process.argv[2] ?? "qwen3:8b";
const local = "http://127.0.0.1:11434";
const marker = "SYNTHETIC_WORKSPACE_MARKER";
const ui = fileURLToPath(new URL("../dist/control-ui", import.meta.url));

if (!process.env.BITTERBOT_LIVE_TEMP) {
  assert.ok(existsSync(join(ui, "index.html")), "Stage the Control UI first");
  const root = mkdtempSync(join(tmpdir(), "bitterbot-ollama-"));
  try {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) =>
        /^(path|pathext|systemroot|windir|temp|tmp|tmpdir|comspec|lang|systemdrive|PLAYWRIGHT_BROWSERS_PATH)$/i.test(
          key,
        ),
      ),
    );
    for (const phase of ["setup", "restart", "cli"]) {
      // The restart must reuse the wizard config, while the CLI gets its own
      // first boot. No ambient provider keys or real user files.
      const home = join(root, phase === "cli" ? "cli" : "browser");
      mkdirSync(home, { recursive: true });
      const state = join(home, "state");
      const child = spawnSync(
        process.execPath,
        ["--import", import.meta.resolve("tsx"), process.argv[1], id, phase],
        {
          cwd: home,
          timeout: 420000,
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
            BITTERBOT_TEST_EVICT: process.argv.includes("--unload") ? "1" : "0",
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
            ...(phase === "setup" ? { BITTERBOT_SETUP_GATEWAY: "1" } : {}),
          },
        },
      );
      if (child.error) throw child.error;
      assert.equal(child.status, 0, phase);
    }
  } finally {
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

async function live(phase) {
  const unload = async () => {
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

  const realFetch = globalThis.fetch;
  const calls = [],
    outside = [];
  let offline = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input.url ?? input);
    if (url.origin === origin) return realFetch(input, init);
    if (url.origin !== local) {
      if (url.origin !== "http://127.0.0.1:1234") outside.push(url.origin);
      throw new Error("Unexpected destination");
    }
    if (offline) throw new Error("Test outage");
    if (url.pathname === "/api/chat") {
      const body = JSON.parse(init.body);
      const call = {
        model: body.model,
        options: body.options,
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
      "ollama/" + id,
      "--skip-health",
      "--no-install-daemon",
      "--json",
    ];
    if (process.env.BITTERBOT_TEST_BUNDLE === "1") {
      const entry = fileURLToPath(new URL("../dist/entry.js", import.meta.url));
      const run = (argv) => {
        const result = spawnSync(process.execPath, [entry, ...argv], {
          encoding: "utf8",
          timeout: 360000,
          env: { ...process.env, BITTERBOT_NO_RESPAWN: "1" },
        });
        if (result.error) throw result.error;
        assert.equal(result.status, 0, result.stderr.slice(-1000));
        return JSON.parse(result.stdout);
      };
      const summary = run(args);
      assert.equal(summary.localModel, "ollama/" + id);
      assert.equal(summary.memoryDownload, false);
      const reply = run([
        "agent",
        "--local",
        "--agent",
        "main",
        "--message",
        "What is 321 plus 506? Give only the sum in digits.",
        "--json",
      ]);
      assert.match(reply.payloads[0].text, /827/);
      assert.equal(reply.meta.agentMeta.model, id);
      assert.equal(reply.meta.agentMeta.provider, "local-ollama");
      console.log("Packaged onboarding and embedded agent passed");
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
      const installed = (await listLocalModels("ollama")).candidates.find((m) => m.id === id);
      assert.ok(installed, "Install a local Ollama chat model before testing");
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
    const server = await startGatewayServer(port, {
      bind: "loopback",
      auth: { mode: "token", token: admin },
    });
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
        const { token } = issueSetupToken({ stateDir: process.env.BITTERBOT_STATE_DIR });
        await page.goto(origin + "/setup?token=" + token);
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
            const label = page.getByText(id, { exact: true });
            await label.click();
            assert.ok(await option(id).first().isChecked());
          }
          assert.doesNotMatch(message, /No eligible local models found|No confirmed chat models/);
          if (message.includes("What can this model do")) await option(/Allow read-only/).check();
          if (
            message.includes("background service") ||
            message.includes("running in the background")
          ) {
            if (await option(/No, I will start|Leave it as it is/).count())
              await option(/No, I will start|Leave it as it is/).check();
          }
          if (await button("Finish").isVisible()) {
            assert.ok(!(await readConfigFileSnapshot()).config.models?.localOnly);
            if (process.env.BITTERBOT_TEST_EVICT === "1") await unload();
            await button("Finish").click();
            break;
          }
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
        const { config, valid } = await readConfigFileSnapshot();
        assert.ok(valid);
        assert.equal(config.models.localOnly.model, id);
        assert.equal(config.models.providers[config.models.localOnly.provider].localTools, "read");
        assert.equal(config.agents.defaults.memorySearch.local.autoDownload, false);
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
        stale.models.localOnly.digest = "replaced";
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
        (c) => c.model === id && !c.auth && c.think === false && c.options.num_ctx === 16384,
      ),
  );
  console.log(phase + " passed");
}
