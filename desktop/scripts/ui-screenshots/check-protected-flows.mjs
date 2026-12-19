// Real local browser, disposable keys, synthetic account and refused writes.
// Run through capture.mjs --no-build --check. No provider or wallet connection.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { tsImport } from "tsx/esm/api";
import { HELLO } from "./fixtures.mjs";
import { screenData } from "./screen-data.mjs";

function signedLink(expires_at) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  // The keys are in canonical order, including those in the body.
  const env = {
    author_pubkey:
      "ed25519:" + publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("hex"),
    body: { circle_name: "Fixture circle", expires_at, inviter_name: "Robin" },
    type: "invite",
  };
  const material = Buffer.from("circle/v1\n" + JSON.stringify(env));
  const signature = sign(null, material, privateKey).toString("hex");
  return (
    "/join#bbc1." +
    Buffer.from(JSON.stringify({ env: { ...env, signature } })).toString("base64url")
  );
}

export async function checkProtectedFlows(browser, gateway) {
  const { renderMobileUiPage } = await tsImport(
    "../../../src/gateway/mobile-ui-page.ts",
    import.meta.url,
  );
  const { renderWalletFundingPage } = await tsImport(
    "../../../src/gateway/wallet-funding-page.ts",
    import.meta.url,
  );
  const data = screenData(true);
  data["circles.drafts.review"] = (params) => ({
    ...params,
    token: "copy-review",
    name: "Research group",
    target: "Chat message",
    handoff: true,
    members: [{ key: "robin", name: "Robin" }],
    expires: Date.now() + 300000,
    references: [],
  });
  data["circles.drafts.publishReviewed"] = { delivered: ["robin"] };
  data["memory.practices"] = {
    practices: [
      {
        id: "weekly",
        statement: "Report on Thursdays",
        scope: "global",
        status: "active",
        createdAt: Date.now() - 1000,
        counts: { applied: 1, repeats: 0 },
        recent: [
          { kind: "applied", ts: Date.now() },
          { kind: "edited", ts: Date.now() - 500 },
        ],
      },
    ],
    taskTypes: [],
  };
  data["skills.versionEvidence"] = {
    hash: "e".repeat(64),
    evidence: { runs: 4, passed: 3 },
    declared: ["shell · default → disabled"],
  };
  let file = {
    path: "summary.csv",
    revision: "a".repeat(64),
    content: "Week,Total\n46,1204\n47,1612",
    modifiedAt: 123,
    size: 26,
  };
  const before = file;
  let version = null;
  data["workspace.read"] = () => file;
  data["workspace.history"] = () => ({ version });
  const ws = gateway.origin.replace("http:", "ws:");
  const calls = [];
  const errors = [];
  let refuse;
  const refused = new Promise((resolve) => {
    refuse = resolve;
  });
  gateway.scenario.dashboards = {
    "/join": await readFile(
      new URL("../../../deploy/guest-page/index.html", import.meta.url),
      "utf8",
    ),
    "/m": renderMobileUiPage(ws, "/auth/session-token"),
    "/fund": renderWalletFundingPage(ws, "fixture"),
  };
  const reject = (socket, id) =>
    socket.send(
      JSON.stringify({
        id,
        type: "res",
        ok: false,
        error: { code: "UNAVAILABLE", message: "Fixture refusal" },
      }),
    );
  gateway.scenario.intercept = (socket, { id, method, params }) => {
    calls.push({ method, params });
    if (method === "chat.review") {
      socket.send(
        JSON.stringify({
          id,
          type: "res",
          ok: true,
          payload: {
            status: "started",
            runId: params.idempotencyKey,
            policy: { mode: "review", tools: "none" },
          },
        }),
      );
      socket.send(
        JSON.stringify({
          type: "event",
          event: "chat",
          payload: {
            state: "final",
            seq: 1,
            sessionKey: params.sessionKey,
            runId: params.idempotencyKey,
            message: {
              content: "Review this replacement.\n```csv\nWeek,Total\n46,1204\n47,1613\n```",
            },
          },
        }),
      );
      return true;
    }
    if (method === "workspace.retain" || method === "workspace.restore") {
      if (
        params.expectedRevision !== file.revision ||
        params.path !== file.path ||
        (method === "workspace.restore" && params.id !== version?.id)
      ) {
        reject(socket, id);
        return true;
      }
      const restore = method === "workspace.restore";
      const content = restore ? version.content : params.content;
      const receipt = {
        id: restore ? "restore" : "save",
        action: restore ? "restore" : "save",
        before: file.revision,
        revision: restore ? before.revision : "b".repeat(64),
        retained: true,
        at: Date.now(),
        bytes: content.length,
      };
      version = { ...receipt, content: file.content };
      file = { ...file, revision: receipt.revision, content };
      socket.send(JSON.stringify({ type: "res", id, ok: true, payload: { receipt } }));
      return true;
    }
    if (method === "chat.send") {
      refuse(() => reject(socket, id));
      return true;
    }
    if (["cron.add", "cron.private", "spendGrant.set", "mcp.update"].includes(method)) {
      reject(socket, id);
      return true;
    }
    if (!Object.hasOwn(data, method) && method !== "connect") return false;
    const payload =
      method === "connect"
        ? {
            ...HELLO,
            features: { methods: [...Object.keys(data), "chat.draft", "chat.review"], events: [] },
          }
        : typeof data[method] === "function"
          ? data[method](params)
          : data[method];
    socket.send(JSON.stringify({ id, type: "res", ok: true, payload }));
    return true;
  };
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === gateway.origin ? route.continue() : route.abort(),
  );
  const button = (name) => page.getByRole("button", { name, exact: true }).first();
  const go = (path) => page.goto(gateway.origin + path);
  try {
    await go(signedLink(Date.now() - 600000));
    await page.getByText(/Verified — signed/).waitFor();
    assert.equal(await page.locator("#copy,a[href^='bitterbot:']").count(), 0);
    await go(signedLink(Date.now() + 60000));
    await page.locator("#copy").waitFor();
    await page.evaluate(() => {
      const now = Date.now() + 61000;
      Date.now = () => now;
      document.querySelector("#copy").click();
    });
    await page.getByText(/This invite expired/).waitFor();
    assert.equal(await page.locator("#copy,a[href^='bitterbot:']").count(), 0);

    data["wallet.fund"] = { network: "base-sepolia", fundingUrl: "https://example.invalid" };
    await go("/fund");
    await page.locator("#faucet-link").waitFor();
    assert.ok(await page.locator("#fund-btn").isDisabled());
    assert.ok(!calls.some((c) => c.method === "wallet.stripeOnramp"));
    data["chat.history"] = { messages: [] };
    await go("/m");
    const text = page.locator("#input");
    await text.fill("first");
    await page.locator("#send").click();
    await text.fill("second");
    const pending = await Promise.race([refused, page.waitForTimeout(5000).then(() => undefined)]);
    assert.ok(pending);
    pending();
    await button("Edit").click();
    assert.equal(await text.inputValue(), "second");
    await text.fill("");
    await button("Edit").click();
    assert.equal(await text.inputValue(), "first");

    await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
    await page.waitForTimeout(150);
    assert.equal(await text.inputValue(), "first");
    assert.equal(calls.filter((c) => c.method === "chat.send").length, 1);
    data["cron.private"] = {};
    data["cron.preview"] = { times: [1800000000000, 1800604800000, 1801209600000], tz: "UTC" };
    data["cron.sample"] = { sample: "Synthetic private brief" };
    data["chat.receipts"] = {
      runs: [
        {
          sessionKey: "cron:demo-week",
          runId: "week",
          source: "schedule",
          started: 1800000000000,
          mode: "draft",
          state: "reply",
          errors: 0,
          tools: 0,
          seen: false,
        },
      ],
    };
    delete data["chat.history"];
    await page.setViewportSize({ width: 1280, height: 820 });
    await go("/");
    await page.getByRole("button", { name: /Recent work · 1/ }).click();
    await page.getByRole("combobox", { name: /^source$/i }).selectOption("schedule");
    await page.getByText(/0 tool results/).waitFor();
    await page.getByRole("button", { name: /Recent work · 1/ }).click();
    await page.getByText("Clone and download numbers, week 47").first().click();
    await page.getByText("Downloads rose and clones fell").waitFor();
    await button("Copy text to a Circle").click();
    await page.getByLabel("Destination Circle").selectOption("circle-demo");
    await page.getByLabel("Text to share").fill("Selected total 42");
    await button("Review audience and text").click();
    await page.getByRole("dialog", { name: "Share with Research group?" }).waitFor();
    await page.waitForFunction(() => document.activeElement?.textContent === "Keep private");
    await page.keyboard.press("Escape");
    assert.equal(
      calls.some((c) => c.method === "circles.drafts.publishReviewed"),
      false,
    );
    await button("Review audience and text").click();
    await button("Publish to Research group").click();
    await page.getByText(/Confirmed deliveries · 1/).waitFor();
    assert.deepEqual(
      calls.filter((c) => c.method === "circles.drafts.publishReviewed").map((c) => c.params.text),
      ["Selected total 42"],
    );
    await page.keyboard.press("Escape");
    console.log("PASS private edit, audience check, cancel, re-review and one publication");
    await page.getByRole("textbox", { name: "Message Bitterbot" }).fill("Write a cleanup script");
    assert.ok(await page.getByRole("checkbox", { name: /Draft only/ }).isChecked());
    await button("Files").click();
    await page.getByText("summary.csv").first().click();
    await page.getByTitle("Preview summary.csv").waitFor();
    await page.getByText("Clone and download numbers, week 47").first().click();
    const composer = page.getByRole("textbox", { name: "Message Bitterbot" });
    await composer.fill("Revise my example data");
    await page.getByRole("checkbox", { name: /Draft only/ }).check();
    await page.getByRole("checkbox", { name: /Review file changes/ }).check();
    await button("Send").click();
    await page.getByText(/Reply ready · File proposal/).click();
    await page.getByLabel("File to review").selectOption("summary.csv");
    await button("Stage in Files").click();
    await button("Compare changes").click();
    await page.getByText("47,1613", { exact: true }).first().waitFor();
    assert.equal(file, before);
    await page.getByLabel(/Keep one previous/).check();
    await button("Save").click();
    await page.getByText(/Saved · bbbbbbbbbb/).waitFor();
    assert.ok(file.content.endsWith("1613"));
    await button("Previous version").click();
    await button("Restore as a new version").click();
    await page.getByText(/Restored as a new version/).waitFor();
    assert.equal(file.content, before.content);
    console.log("PASS review, stage, compare, save and restore");
    await button("Automations").click();
    const job = page.getByPlaceholder("Message text…");
    await page.getByLabel("Private schedule preset").selectOption("0 9 * * 1");
    await page.getByLabel("Time zone").fill("UTC");
    await job.fill("Draft report");
    await page.getByText(/Next three in UTC/).waitFor();
    await button("Test without sending").click();
    await page.getByText(/Synthetic private brief/).waitFor();
    assert.equal(calls.filter((c) => c.method === "cron.private").length, 0);
    await button("Add Job").click();
    await page.locator("#cron-error").waitFor();
    assert.equal(await job.inputValue(), "Draft report");
    await button("Add Job").click();
    await page.locator("#cron-error").waitFor();
    const schedules = calls.filter((c) => c.method === "cron.private");
    assert.equal(schedules.length, 2);
    assert.deepEqual(schedules[0].params, schedules[1].params);
    assert.equal(schedules[0].params.delivery.mode, "none");
    console.log("PASS resume, work filters, private sample, schedule and retry");
    await button("Memory").click();
    await page.getByText(/^Learning review/).click();
    await page.getByText(/Included in instructions/).waitFor();
    await button("Report on Thursdays").click();
    await page.waitForFunction(() => document.activeElement?.id === "practice-weekly");
    await page
      .getByRole("button", { name: /^Control Center/ })
      .first()
      .click();
    const nav = (name) =>
      page
        .getByRole("navigation", { name: "Control Center" })
        .getByRole("button", { name, exact: true })
        .click();
    await nav("Overview");
    await button("Connection and checks").click();
    const checks = page.getByRole("dialog", { name: "Overview checks" });
    await checks.getByRole("button", { name: "Run read-only check" }).click();
    await checks.getByText(/Received a new read/).waitFor();
    await checks.getByText("Review support summary").click();
    const exported = JSON.parse(await checks.locator("pre").innerText());
    assert.equal(exported.checks[0].method, "health");
    assert.deepEqual(Object.keys(exported).sort(), ["checks", "connected", "panel", "supported"]);
    await page.keyboard.press("Escape");
    console.log("PASS operator read, redacted support summary and keyboard return");
    await nav("Spend Grants");
    const allowance = page.getByLabel(/Allowance \(USD/);
    await allowance.fill("4");
    assert.ok(await button("Review grant").isDisabled());
    await page.getByLabel("Allow any payee").check();
    await button("Review grant").click();
    await button("Create Grant").click();
    await page.getByText(/Grant could not be confirmed/).waitFor();
    assert.equal(await allowance.inputValue(), "4");
    assert.deepEqual(
      calls.filter((c) => c.method === "spendGrant.set").map((c) => c.params),
      [{ payees: ["*"], allowanceUsd: 4, periodSeconds: 86400, ttlMs: 2592000000 }],
    );
    await nav("Connectors");
    await page
      .getByLabel(/Let this connector/)
      .first()
      .click();
    await page.getByRole("dialog", { name: /Allow future changes by Reports/ }).waitFor();
    await page.keyboard.press("Escape");
    assert.ok(!calls.some((c) => c.method === "mcp.update"));
    await nav("Skills");
    await page.getByText("Source and version evidence").first().click();
    await button("Check installed version").first().click();
    await page.getByText(/3 of 4 verified outcomes/).waitFor();
    console.log("PASS practice history, focus handoff and version-specific skill outcomes");
    await button("Trust settings").click();
    const modal = page.getByRole("dialog", { name: "Skill trust settings" });
    await modal.getByRole("combobox", { name: /Ingest policy/ }).waitFor();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      assert.ok(await modal.evaluate((node) => node.contains(document.activeElement)));
    }
    await page.keyboard.press("Escape");
    await modal.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () => document.activeElement?.textContent?.trim() === "Trust settings",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS invite expiry, test funds, mobile recovery, script scope, cron, grants, connector consent and keyboard focus",
    );
  } finally {
    delete gateway.scenario.intercept;
    delete gateway.scenario.dashboards;
    await page.close();
  }
}
