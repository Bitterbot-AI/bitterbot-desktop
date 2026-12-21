import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tsImport } from "tsx/esm/api";
import { HELLO } from "./fixtures.mjs";
import { screenData } from "./screen-data.mjs";

export const primary = ["Chat", "Memory", "Automations", "Files", "Circles"];
export const controls = [
  "Agents",
  "Skills",
  "Connectors",
  "Curiosity",
  "Dreams",
  "Models & Keys",
  "Usage",
  "Channels",
  "Nodes",
  "P2P Network",
  "Compute",
  "Wallet",
  "Spend Grants",
  "Active Guards",
  "Overview",
  "Settings",
  "Logs",
  "Management",
];
export const methods = [
  "chat.history",
  "memory.list",
  "cron.list",
  "workspace.tree",
  "circles.status",
  "agents.list",
  "skills.status",
  "mcp.list",
  "curiosity.list",
  "dream.status",
  "models.auth.list",
  "usage.ledger.summary",
  "channels.status",
  "node.list",
  "skills.network",
  "soapbox.status",
  "wallet.getConfig",
  "spendGrant.list",
  "guards.status",
  "health",
  "config.get",
  "logs.tail",
  "management.census",
];
const button = (p, name) => p.getByRole("button", { name, exact: true }).first();
export async function navigate(page, width, label) {
  const control = controls.includes(label);
  if (!control || label === "Agents") {
    if (width < 1024) await button(page, "Open sidebar").click();
    if (label === "Chat")
      await page.getByText("Clone and download numbers, week 47").first().click();
    else if (control)
      await page
        .getByRole("button", { name: /^Control Center/ })
        .first()
        .click();
    else await button(page.getByRole("navigation", { name: "Primary" }), label).click();
  }
  if (!control) return;
  if (width >= 1024)
    await button(page.getByRole("navigation", { name: "Control Center" }), label).click();
  else {
    await page
      .getByRole("button", { name: /^Control Center/ })
      .first()
      .click();
    await page.getByRole("menuitem", { name: label, exact: true }).click();
  }
}

function inspect(root) {
  const clipped = [];
  for (const node of root.querySelectorAll("button,input,select,textarea,[role=tab],a")) {
    const r = node.getBoundingClientRect();
    if (
      !r.width ||
      !r.height ||
      node.closest('[aria-hidden="true"],.sr-only') ||
      getComputedStyle(node).visibility === "hidden"
    )
      continue;
    let container = node.parentElement;
    while (container && getComputedStyle(container).overflowX === "visible")
      container = container.parentElement;
    if (
      container &&
      ["auto", "scroll"].includes(getComputedStyle(container).overflowX) &&
      container.scrollWidth > container.clientWidth
    )
      continue;
    if (r.right > innerWidth + 2 || r.left < -2)
      clipped.push((node.innerText || node.ariaLabel || node.title || node.tagName).slice(0, 60));
  }
  return {
    clipped,
    text: root.innerText.replaceAll("\n", " ").slice(-270),
    overflow: root.scrollWidth - root.clientWidth,
  };
}

// Each path is read-only. A missing gateway method or an uncaught page
// error fails the run even if the rest of the screen looks normal.
async function exercise(page, root, label) {
  const text = (t) => root.getByText(t, { exact: true }).first();
  const show = async (t) => text(t).waitFor({ timeout: 3500 });
  switch (label) {
    case "Chat": {
      await page.keyboard.press("Control+f");
      const find = page.getByLabel("Find in chat");
      await find.fill("weekly comparison");
      await show("1 / 1");
      await find.press("Escape");
      assert.ok(
        await page
          .getByLabel("Message Bitterbot", { exact: true })
          .evaluate((el) => el === document.activeElement),
      );
      break;
    }
    case "Memory":
      await show("Use Canadian spelling for the release notes.");
      break;
    case "Automations":
      await button(root, "History").click();
      await button(root, "Hide history").click();
      break;
    case "Files": {
      const box = root.getByPlaceholder(/Filter files/);
      await box.fill("unknown");
      await show("No matching files");
      await box.fill("");
      await show("summary.csv");
      break;
    }
    case "Circles": {
      const box = root.getByLabel("Message the circle", { exact: true });
      await box.fill("A draft for review");
      for (const name of [/^members$/i, /^work$/i, /^chat$/i]) {
        const tab = root.getByRole("button", { name });
        await tab.click();
        assert.equal(await tab.getAttribute("aria-pressed"), "true");
        const info = await root.evaluate(inspect);
        assert.ok(info.overflow <= 2 && !info.clipped.length, JSON.stringify(info));
      }
      assert.equal(await box.inputValue(), "A draft for review");
      await box.focus();
      await box.press("Shift+Enter");
      assert.equal(await box.inputValue(), "A draft for review\n");
      await box.fill("");
      break;
    }
    case "Agents": {
      const select = root.getByLabel("Select agent");
      await select.selectOption("research");
      await show("Check sources before publishing.");
      await button(root, "Edit").click();
      await root.getByLabel("Edit TOOLS.md").fill("Unsaved");
      await button(root, "Cancel").click();
      await show("Check sources before publishing.");
      await select.selectOption("editor");
      await show("Use the weekly totals for the chart.");
      break;
    }
    case "Skills": {
      const search = root.getByPlaceholder("Filter skills…");
      await search.fill("nomatch");
      await show("No skills match this view");
      await search.fill("");
      await show("Chart weekly totals");
      break;
    }
    case "Connectors":
      await text("Tools").click();
      await show("read_table");
      await text("Tools").click();
      break;
    case "Curiosity":
      await root.getByPlaceholder(/Give it something/).fill("What changed?");
      break;
    case "Dreams":
    case "Management": {
      const tabs = root.locator(".tab");
      for (let i = 1; i < (await tabs.count()); i++) {
        await tabs.nth(i).click();
        const tab = await tabs.nth(i).getAttribute("data-tab");
        await root.locator((label === "Dreams" ? "#panel-" : "#tab-") + tab + ".active").waitFor();
      }
      await tabs.first().click();
      break;
    }
    case "Models & Keys":
      await button(root, "Claude Sonnet 5.5").click();
      await page.getByPlaceholder("Search models…").fill("mini");
      await page.getByText("GPT-5.4 mini", { exact: true }).first().waitFor();
      await page.keyboard.press("Escape");
      break;
    case "Usage":
      for (const name of ["Models", "Features", "Sessions", "Live", "Overview"]) {
        const tab = root.getByRole("tab", { name, exact: true });
        await tab.click();
        assert.equal(await tab.getAttribute("aria-selected"), "true");
      }
      break;
    case "Channels": {
      const channel = root.getByRole("button", { name: /Telegram/ });
      await channel.press("Enter");
      assert.equal(await channel.getAttribute("aria-expanded"), "true");
      await channel.press("Space");
      break;
    }
    case "Nodes":
      await show("Studio laptop");
      await button(root, "Refresh").click();
      await show("Studio laptop");
      break;
    case "P2P Network":
      await show("Skill sharing");
      await root.getByRole("button", { name: "Copy peer ID" }).waitFor();
      await root.getByRole("button", { name: /Peer compute/ }).click();
      await root.getByRole("tab", { name: "Overview", exact: true }).waitFor();
      break;
    case "Compute": {
      const tab = (name) => root.getByRole("tab", { name, exact: true });
      await tab("Peer access").click();
      await show("Peers and operator access");
      await tab("Batches").click();
      await text("Run a distributed batch").click();
      await root.getByLabel("Batch inputs, one per line").fill("one\ntwo");
      await tab("Overview").click();
      await tab("Batches").click();
      await text("Run a distributed batch").click();
      assert.equal(await root.getByLabel("Batch inputs, one per line").inputValue(), "one\ntwo");
      await tab("Overview").click();
      break;
    }
    case "Wallet":
      await button(root, "Show crypto details").click();
      await button(root, "Hide crypto details").click();
      break;
    case "Spend Grants": {
      await show("Weekly dataset");
      const amount = root.getByPlaceholder(/5\.00/).first();
      await amount.fill("12");
      await amount.fill("");
      break;
    }
    case "Active Guards":
      await show("Review exports");
      await button(root, "Refresh").click();
      await show("Review exports");
      break;
    case "Overview":
      await button(root, "Refresh").click();
      await show("Gateway dashboard");
      break;
    case "Settings":
      assert.ok(
        await root.locator('[data-setting="gateway.port"]').evaluate((row) => {
          const [details, control] = row.children;
          const field = control.getBoundingClientRect();
          return [...details.querySelectorAll("span, p")].every((label) => {
            const rect = label.getBoundingClientRect();
            return rect.right <= field.left || rect.bottom <= field.top;
          });
        }),
        "Settings label or badge overlaps the port control",
      );
      await button(root, "Raw JSON").click();
      assert.match(await root.locator("textarea").first().inputValue(), /19001/);
      await button(root, "Form").click();
      break;
    case "Logs": {
      const filter = root.getByLabel("Filter logs");
      await filter.fill("ready");
      await show("[info] Report ready for review");
      await button(root, "info").click();
      await show("No entries match these filters.");
      await button(root, "info").click();
      await filter.fill("");
      await button(root, "Clear").click();
      await show("No log entries");
      break;
    }
    default:
      throw Error("Missing check for " + label);
  }
}

// Exercise the local operator separately from the marketplace buyer. No worker,
// access or payment mutations are sent by this walkthrough.
async function checkOperator(page, width, data, outDir, prefix) {
  const previous = { status: data["soapbox.status"], mesh: data["soapbox.mesh.status"] };
  const worker = "Studio workstation";
  const peerId = "12D3KooW" + "B".repeat(44);
  const now = HELLO.ts;
  try {
    data["soapbox.status"] = {
      enabled: true,
      local_operator: true,
      principal: {
        id: "Studio",
        roles: ["admin", "submitter"],
        pools: ["private"],
        projects: ["community"],
      },
      nodes: [
        {
          id: worker,
          online: true,
          operator_paused: false,
          offer: {
            modes: ["private", "collective"],
            isolation: "docker_v1",
            cpu_threads: 1,
            memory_mib: 2048,
            gpu_observed: true,
            paused: false,
            hardware: [
              {
                name: "NVIDIA GeForce RTX 4080",
                uuid: "fixture",
                memory_free_mib: 12288,
                memory_total_mib: 16384,
                temperature_c: 53,
                utilization_pct: 24,
              },
            ],
            runtime: { version: "0.20", model: "all-minilm:latest", model_digest: "c".repeat(64) },
          },
        },
      ],
      jobs: ["embeddings", "sha256"].map((kind, i) => ({
        id: "job-18f0b033-4219-4a79-826f-48849fe3454" + i,
        status: i ? "succeeded" : "running",
        attempts: 1,
        spec: { workload: { kind }, mode: { kind: i ? "private" : "collective" } },
      })),
    };
    data["soapbox.mesh.status"] = {
      ...previous.mesh,
      enabled: true,
      hosting: true,
      peerId,
      pools: ["private"],
      projects: ["community"],
      activity: [
        {
          at: now - 260000,
          kind: "incoming_succeeded",
          items: 5,
          peer: previous.mesh.peers[0].peerId,
        },
      ],
      batches: Array.from({ length: 6 }, (_, i) => ({
        id: "batch-" + i,
        kind: i % 2 ? "sha256" : "embeddings",
        items: 12,
        status: i ? "succeeded" : "running",
        createdAt: now - 45000 - i * 420000,
        finishedAt: i ? now - i * 420000 : undefined,
        shards: [
          { peerId, status: "succeeded" },
          { peerId, status: i ? "succeeded" : "running" },
        ],
      })),
    };
    await navigate(page, width, "Nodes");
    await page.getByText("Studio laptop", { exact: true }).first().waitFor();
    await navigate(page, width, "Compute");
    const main = page.locator("main");
    await button(main, "Pause new work").waitFor();
    const shot = async (name) => {
      await page.waitForTimeout(120);
      const result = await main.evaluate(inspect);
      assert.ok(
        result.overflow <= 2 && !result.clipped.length,
        name + " layout " + JSON.stringify(result),
      );
      await page.screenshot({ path: path.join(outDir, prefix + "-" + name + ".png") });
    };
    await shot("operator");
    await main.getByRole("tab", { name: "Peer access" }).click();
    const grant = button(main, "Grant selected scope");
    assert.ok(await grant.isDisabled());
    await main.getByLabel("Scope to share").selectOption("private:private");
    assert.ok(await grant.isEnabled());
    await shot("peers");
    await main.getByRole("tab", { name: "Batches" }).click();
    await main.getByText("Batch activity").waitFor();
    await shot("batches");
    await main.getByText("Run a distributed batch", { exact: true }).click();
    await shot("batch-form");
  } finally {
    data["soapbox.status"] = previous.status;
    data["soapbox.mesh.status"] = previous.mesh;
  }
}

export async function checkScreens(browser, gateway, args, unanswered) {
  const { renderDreamDashboardPage } = await tsImport(
    "../../../src/gateway/dream-dashboard-page.ts",
    import.meta.url,
  );
  const { renderManagementDashboardPage } = await tsImport(
    "../../../src/gateway/management-dashboard-page.ts",
    import.meta.url,
  );
  const wsUrl = gateway.origin.replace("http:", "ws:");
  gateway.scenario.dashboards = {
    "/dreams": renderDreamDashboardPage(wsUrl),
    "/management": renderManagementDashboardPage(wsUrl),
  };
  const { NAV_MANIFEST } = await tsImport("../../renderer/src/nav-manifest.ts", import.meta.url);
  assert.deepEqual(
    [...primary.slice(1), ...controls],
    NAV_MANIFEST.map((item) => item.label),
    "Update screen coverage for the current navigation",
  );
  assert.equal(methods.length, primary.length + controls.length);
  const records = [],
    issues = [];
  for (const mode of ["populated", "empty", "failure"]) {
    if (args.only && !args.only.has(mode)) continue;
    const data = screenData(mode !== "empty");
    const failing = new Set(mode === "failure" ? methods : []);
    const calls = new Set();
    gateway.scenario.intercept = (socket, frame) => {
      const { method, params, id } = frame;
      calls.add(method);
      if (method !== "connect" && !Object.hasOwn(data, method)) return false;
      const result = data[method];
      const payload =
        method === "connect"
          ? { ...HELLO, features: { methods: Object.keys(data), events: [] } }
          : typeof result === "function"
            ? result(params)
            : result;
      socket.send(
        JSON.stringify(
          failing.has(method)
            ? {
                type: "res",
                id,
                ok: false,
                error: { code: "UNAVAILABLE", message: "Temporarily unavailable" },
              }
            : { type: "res", id, ok: true, payload },
        ),
      );
      return true;
    };
    for (const theme of args.themes) {
      for (const width of (process.env.BITTERBOT_SCREEN_WIDTHS || "1280,390")
        .split(",")
        .map(Number)) {
        calls.clear();
        const page = await browser.newPage({
          viewport: { width, height: width < 760 ? 844 : 800 },
          colorScheme: theme === "dark" ? "light" : "dark",
          hasTouch: width < 760,
          reducedMotion: "reduce",
        });
        const prefix = mode + "-" + width + "-" + theme;
        let current = prefix;
        const report = (msg) => {
          issues.push(current + " " + msg);
          console.error("ISSUE", current, msg);
        };
        page.on("pageerror", (err) => report(err.message.slice(0, 200)));
        page.setDefaultTimeout(12000);
        await page.addInitScript((t) => localStorage.setItem("bitterbot-theme", t), theme);
        await page.clock.setFixedTime(HELLO.ts);
        await page.route("**/*", (route) => {
          const u = new URL(route.request().url());
          if (u.origin === gateway.origin) return route.continue();
          if (u.origin === "http://127.0.0.1:9847") {
            const stats = {
              peer_id: "12D3KooW" + "B".repeat(44),
              connected_peers: mode === "populated" ? 3 : 0,
              skills_published: 1,
              skills_received: 2,
              uptime_secs: 300,
            };
            return route.fulfill({
              status: mode === "failure" ? 503 : 200,
              headers: { "access-control-allow-origin": "*" },
              json:
                u.pathname === "/api/stats"
                  ? stats
                  : u.pathname === "/api/contributions"
                    ? {
                        skills_verified: mode === "populated" ? 2 : 0,
                        score: mode === "populated" ? 12.4 : 0,
                      }
                    : null,
            });
          }
          return route.abort();
        });
        try {
          await page.goto(gateway.origin);
          await page.getByRole("textbox", { name: "Message Bitterbot" }).waitFor();
          for (const [index, label] of [...primary, ...controls].entries()) {
            current = prefix + "-" + label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
            await navigate(page, width, label);
            const main = page.locator("main");
            await page.waitForTimeout(120);
            await main
              .getByText("Loading…", { exact: true })
              .first()
              .waitFor({ state: "hidden", timeout: 3000 })
              .catch(() => {});
            const framed = label === "Management" || label === "Dreams";
            const root = framed ? page.frameLocator("iframe").locator("body") : main;
            if (framed) await root.locator(".conn-dot.ok").waitFor();
            await page.evaluate(() => document.fonts.ready);
            await page.waitForTimeout(95);
            const info = await root.evaluate(inspect);
            if (mode === "failure" && (await page.locator("[data-sonner-toast]").count()))
              report("Duplicate error notification");
            const scheme = await root.evaluate((el) => getComputedStyle(el).colorScheme);
            if (scheme !== theme) report("expected " + theme + ", got " + scheme);
            if (
              mode === "failure" &&
              !/Couldn.t (load|refresh)|Temporarily unavailable/i.test(await root.innerText())
            )
              report("Missing failure feedback");
            if (
              mode === "populated" &&
              /Couldn.t load|unknown method:|undefined|NaN/i.test(await root.innerText())
            )
              report("Unexpected data or load failure");
            if (!calls.has(methods[index])) report("missing " + methods[index]);
            if (!info.text || info.overflow > 2 || info.clipped.length)
              report(JSON.stringify(info));
            const name = current + ".png";
            records.push({ name, mode, width, theme, label, ...info });
            console.log(name, info.text.slice(-80));
            await page.screenshot({ path: path.join(args.outDir, name) });
            if (mode === "populated" && theme === "light" && (width === 1280 || width === 390)) {
              try {
                await exercise(page, root, label);
                records.at(-1).action = true;
              } catch (e) {
                report("interaction " + e.message.slice(0, 270));
                await page.keyboard.press("Escape");
              }
            }
            if (label === "Compute" && mode === "populated") {
              await checkOperator(page, width, data, args.outDir, prefix);
            }
            if (
              mode === "failure" &&
              theme === "light" &&
              width === 390 &&
              !framed &&
              !["Compute", "P2P Network"].includes(label)
            ) {
              failing.clear();
              try {
                const retry = button(root, "Retry");
                await retry.click({ timeout: 12000 });
                await retry.waitFor({ state: "hidden", timeout: 12000 });
                await page.waitForTimeout(120);
                assert.equal(await retry.count(), 0);
                records.at(-1).retry = true;
              } catch (e) {
                report("retry " + e.message.slice(0, 150));
              } finally {
                for (const method of methods) failing.add(method);
              }
            }
          }
        } catch (e) {
          report(e.message.slice(0, 420));
          await page
            .screenshot({ path: path.join(args.outDir, "failed-" + current + ".png") })
            .catch(() => {});
        } finally {
          await page.close();
        }
      }
    }
  }
  assert.ok(
    records.length || issues.length,
    "No screens selected. Choose populated, empty or failure.",
  );
  if (unanswered.size) issues.push("Unanswered " + [...unanswered.keys()].join(", "));
  fs.writeFileSync(
    path.join(args.outDir, "results.json"),
    JSON.stringify({ records, issues }, null, 2),
  );
  console.log(records.length, "screens", issues);
  assert.equal(issues.length, 0, "Screen checks failed");
}
