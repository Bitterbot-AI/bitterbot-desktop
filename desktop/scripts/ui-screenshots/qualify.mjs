// Run twice with capture.mjs --no-build --qualify, once adding --released-ui
// and setting BITTERBOT_UI_DIST to the unpacked release's dist/control-ui.
// Exercise the actual renderers against isolated websocket fixtures.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tsImport } from "tsx/esm/api";
import { HELLO } from "./fixtures.mjs";

const release = "d968e51e1e35c8b815ca2ecffbee8458f94482fd";
const methods = [
  "chat.delivery",
  "chat.draft",
  "chat.review",
  "chat.receipts",
  "chat.stopTree",
  "cron.preview",
  "cron.sample",
  "cron.private",
  "tasks.stop",
  "workspace.save",
  "circles.drafts.review",
  "circles.drafts.publishReviewed",
];

export async function qualify(browser, gateway, args, root, dist) {
  const file = "src/gateway/server-methods-list.ts";
  const ui = args.released ? "release" : "candidate";
  const { origin, scenario } = gateway;
  const results = [];
  const { renderMobileUiPage } = await tsImport(
    "../../../src/gateway/mobile-ui-page.ts",
    import.meta.url,
  );
  scenario.dashboards = { "/m": renderMobileUiPage(origin.replace("http:", "ws:")) };
  for (const host of ["release", "candidate"]) {
    const source =
      host === "release"
        ? execFileSync("git", ["show", release + ":" + file], { cwd: root, encoding: "utf8" })
        : readFileSync(path.join(root, file), "utf8");
    const supported = methods.filter((m) => source.includes('"' + m + '"'));
    const hasDraft = supported.includes("chat.draft");
    assert.equal(hasDraft, host === "candidate");
    const trace = { ui, host, supported, renderMs: 0, checks: [] };
    const effects = new Set();
    let submissions = 0;
    let lookups = 0;
    let refuse = false;
    const errors = [];
    scenario.intercept = (ws, frame) => {
      const { method, id, params } = frame;
      const ok = (payload) => {
        ws.send(JSON.stringify({ id, type: "res", ok: true, payload }));
        return true;
      };
      if (method === "connect")
        return ok({
          ...HELLO,
          features: {
            methods: [...new Set([...HELLO.features.methods, ...supported])],
            events: [],
          },
        });
      if (method === "chat.history") return ok({ sessionKey: params.sessionKey, messages: [] });
      if (method === "wizard.start")
        return ok({
          sessionId: "trial",
          step: {
            type: "note",
            id: "welcome",
            title: "Fixture welcome",
            message: "Check this setup.",
          },
        });
      if (method === "chat.send" || method === "chat.draft") {
        submissions++;
        if (refuse) {
          ws.send(
            JSON.stringify({
              id,
              type: "res",
              ok: false,
              error: { code: "UNAVAILABLE", message: "Test provider refused" },
            }),
          );
          return true;
        }
        // A synthetic inbox commits the result before the acknowledgment is lost.
        effects.add(params.idempotencyKey);
        ws.close(1012, "Fixture restart");
        return true;
      }
      if (method === "chat.delivery") {
        lookups++;
        assert.deepEqual(Object.keys(params).sort(), ["runId", "sessionKey"]);
        return ok({ runId: params.runId, status: effects.has(params.runId) ? "ok" : "unknown" });
      }
      return false;
    };
    async function visit(route, width) {
      const page = await browser.newPage({
        viewport: { width, height: 850 },
        reducedMotion: "reduce",
      });
      page.setDefaultTimeout(15000);
      page.on("pageerror", (e) => errors.push(e.name));
      await page.route("**/*", (r) =>
        new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
      );
      await page.goto(origin + route);
      return page;
    }
    const page = await visit("/setup?token=fixture", 1280);
    try {
      await page.getByText("Check this setup.").waitFor();
      await page.screenshot({ path: path.join(args.outDir, ui + "-setup.png") });
      trace.checks.push("first-step");
      const start = performance.now();
      await page.goto(origin);
      const composer = page.getByLabel("Message Bitterbot", { exact: true });
      await composer.waitFor();
      trace.renderMs = Math.round(performance.now() - start);
      const control = page.getByRole("checkbox", { name: /Draft only/ });
      if (args.released) {
        assert.equal(await control.count(), 0);
        trace.checks.push("legacy-chat");
      } else {
        await control.waitFor();
        assert.equal(await control.isEnabled(), hasDraft);
        if (!hasDraft) await page.getByText(/Requires a gateway with draft support/).waitFor();
        trace.checks.push(hasDraft ? "draft-enabled" : "draft-disabled");
        for (const width of [1280, 390, 320]) {
          await page.setViewportSize({ width, height: 850 });
          const open = page.getByRole("button", { name: "Try a private report" });
          await open.focus();
          await page.keyboard.press("Enter");
          const dialog = page.getByRole("dialog", { name: "Weekly service report" });
          await dialog.waitFor();
          const press = async (name) => {
            const button = dialog.getByRole("button", { name });
            await button.focus();
            await page.keyboard.press("Enter");
          };
          await press("Preview correction");
          await dialog.getByText("120 → 132 requests").waitFor();
          await press("Apply correction");
          await dialog.getByText("Inspect rows and calculation").click();
          await dialog.getByText("80 + 52 = 132").waitFor();
          assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
          assert.ok((await dialog.ariaSnapshot()).includes("Cancelled units"));
          await page.screenshot({ path: path.join(args.outDir, "sample-" + width + ".png") });
          await press("Undo correction");
          await dialog.getByText("140 → 140 requests").waitFor();
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "hidden" });
          await page.waitForFunction(() =>
            document.activeElement?.textContent.includes("Try a private report"),
          );
          trace.checks.push("sample-" + width);
        }
        assert.equal(submissions, 0);
        await page.setViewportSize({ width: 1280, height: 850 });
        await composer.fill("Test result");
        await page.getByRole("button", { name: "Send", exact: true }).click();
        await page.getByText("Delivery unconfirmed").waitFor();
        await composer.fill("Keep my next draft");
        await page.getByText("Delivery unconfirmed").waitFor({ state: "hidden" });
        assert.equal(await composer.inputValue(), "Keep my next draft");
        assert.equal(submissions, 1);
        assert.equal(lookups, 1);
        assert.equal(effects.size, 1);
        trace.checks.push("desktop-reconcile");
      }
    } finally {
      await page.close();
    }
    if (!args.released) {
      const phone = await visit("/m", 390);
      try {
        await phone.locator("#dot.ok").waitFor();
        const input = phone.locator("#input");
        await input.fill("Phone test");
        await phone.locator("#send").click();
        const check = phone.getByRole("button", { name: "Check delivery" });
        await check.waitFor();
        await input.fill("Unsent phone text");
        await phone.locator("#dot.ok").waitFor();
        await check.click();
        await check.waitFor({ state: "hidden" });
        assert.equal(await input.inputValue(), "Unsent phone text");
        assert.equal(submissions, 2);
        assert.equal(lookups, 2);
        assert.equal(effects.size, 2);
        refuse = true;
        await phone.locator("#send").click();
        await phone.getByText(/Test provider refused/).waitFor();
        assert.equal(effects.size, 2);
        assert.equal(submissions, 3);
        trace.checks.push("phone-reconcile", "provider-refusal");
      } finally {
        await phone.close();
      }
    }
    assert.deepEqual(errors, []);
    console.log("PASS", ui, host, trace.checks.join(", "));
    results.push(trace);
  }
  const htmlHash = createHash("sha256")
    .update(readFileSync(path.join(dist, "index.html")))
    .digest("hex");
  writeFileSync(
    path.join(args.outDir, ui + ".json"),
    JSON.stringify({ htmlHash, results }, null, 2) + "\n",
  );
}
