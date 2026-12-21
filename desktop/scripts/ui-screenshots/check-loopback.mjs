// Opt-in. Use a fresh browser on a local operator gateway. No traces, screenshots,
// response bodies, message text, identifying URLs or raw errors in the report.
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { tsImport } from "tsx/esm/api";
import { controls, methods, navigate, primary } from "./check-screens.mjs";

const port = Number(process.env.BITTERBOT_AUDIT_PORT || 19001);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid port");
const origin = "http://127.0.0.1:" + port;
// Only use this opt-in mode with a trusted local build. The browser still
// authenticates normally and talks to the installed gateway for its data.
const candidate = process.argv.includes("--candidate");
const dist = process.env.BITTERBOT_UI_DIST;
if (candidate && !dist) throw new Error("Set BITTERBOT_UI_DIST to the built renderer");
const html = candidate ? readFileSync(path.join(dist, "index.html"), "utf8") : "";
const mobileHtml = candidate
  ? (await tsImport("../../../src/gateway/mobile-ui-page.ts", import.meta.url)).renderMobileUiPage(
      origin.replace("http:", "ws:"),
    )
  : null;
console.log(candidate ? "Candidate UI, live data" : "Installed UI, live data");
const reads = new Set([
  "connect",
  "status",
  "sessions.list",
  "sessions.resolve",
  "sessions.search",
  "chat.history",
  "chat.delivery",
  "chat.receipts",
  "cron.preview",
  "forage.stats",
  "projects.list",
  "review.list",
  "tasks.list",
  "models.list",
  "workspace.tree",
  "workspace.read",
  "memory.list",
  "memory.facts",
  "memory.preferences",
  "memory.audit",
  "memory.practices",
  "memory.retrievalHealth",
  "cron.list",
  "cron.runs",
  "circles.status",
  "circles.list",
  "circles.messages",
  "circles.canvas.list",
  "circles.drafts.list",
  "circles.outbound.list",
  "circles.tab.balances",
  "circles.sandbox.state",
  "agents.list",
  "agents.files.list",
  "agents.files.get",
  "skills.status",
  "skills.evolution.status",
  "skills.metrics",
  "skills.incoming.list",
  "mcp.list",
  "curiosity.status",
  "curiosity.list",
  "dream.status",
  "dream.analytics",
  "dream.curiosityReward",
  "dream.emotional",
  "dream.history",
  "dream.insights",
  "dream.utility",
  "genome.temperament.status",
  "models.auth.list",
  "usage.ledger.summary",
  "usage.ledger.events",
  "channels.status",
  "node.list",
  "node.pair.list",
  "skills.network",
  "skills.networkHistory",
  "soapbox.mesh.status",
  "soapbox.status",
  "wallet.getConfig",
  "wallet.getBalance",
  "wallet.getMoneyView",
  "wallet.getHistory",
  "wallet.getAddress",
  "spendGrant.approvals",
  "spendGrant.list",
  "guards.status",
  "health",
  "doctor.findings",
  "config.get",
  "config.schema",
  "logs.tail",
  "monitors.list",
  "management.health",
  "management.anomalies",
  "management.census",
  "management.economics",
  "management.usage",
]);

const fail = (label, what) => {
  console.error("FAIL", label, what);
  process.exitCode = 1;
};

async function observe(context, state) {
  await context.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const sidecar =
      url.origin === "http://127.0.0.1:9847" &&
      ["/api/stats", "/api/contributions"].includes(url.pathname);
    if (request.method() !== "GET" || (url.origin !== origin && !sidecar)) return route.abort();
    if (candidate && url.origin === origin) {
      if (/^\/assets\/[\w.-]+\.(?:js|css)$/.test(url.pathname)) {
        return route.fulfill({ path: path.join(dist, url.pathname.slice(1)) });
      }
    }
    return route.continue();
  });
  await context.routeWebSocket("**/*", (socket) => {
    if (new URL(socket.url()).origin !== origin.replace("http:", "ws:")) return socket.close();
    const server = socket.connectToServer();
    state.attempts++;
    const pending = new Map();
    socket.onMessage((message) => {
      const { type, method, id, params } = JSON.parse(message);
      const localUpdateCheck = method === "update.check" && params?.fetch === false;
      if (type !== "req" || (!reads.has(method) && !localUpdateCheck)) {
        const name = /^[a-zA-Z.]+$/.test(method) ? method : "unrecognized";
        // Opening Circles normally acknowledges unread messages. A cold
        // tarball install also asks for an external registry lookup. Keep
        // both suppressed and flag every other unexpected request in place.
        if (name !== "circles.markRead" && !(name === "update.check" && params?.fetch === true))
          fail(state.screen, "unexpected blocked request " + name);
        if (!state.blocked.has(name)) console.log("Blocked", name);
        state.blocked.add(name);
        return socket.send(
          JSON.stringify({
            type: "res",
            id,
            ok: false,
            error: { code: "UNAVAILABLE", message: "Read-only audit" },
          }),
        );
      }
      pending.set(id, { method, start: Date.now() });
      if (method === "connect") state.handshakes++;
      server.send(message);
    });
    server.onMessage((message) => {
      const { type, id, ok, error } = JSON.parse(message);
      if (type === "res" && pending.has(id)) {
        const { method, start } = pending.get(id);
        const elapsed = Date.now() - start;
        if (elapsed > 2000) console.log("Slow", method, elapsed, "ms");
        pending.delete(id);
        if (ok) state.success.add(method);
        else if (method === "management.health") state.gated = true;
        else
          fail(
            state.screen,
            method + " " + (/^[A-Z_]+$/.test(error?.code) ? error.code : "refused"),
          );
      }
      socket.send(message);
    });
  });
}

async function layout(root) {
  return root.evaluate((el) => {
    let outside = 0;
    for (const node of el.querySelectorAll("button,input,textarea,select,[role=tab],a")) {
      const r = node.getBoundingClientRect();
      if (
        !r.width ||
        !r.height ||
        node.closest("[aria-hidden=true],.sr-only") ||
        getComputedStyle(node).visibility === "hidden"
      )
        continue;
      if (r.left >= -2 && r.right <= innerWidth + 2) continue;
      let parent = node.parentElement;
      while (parent && getComputedStyle(parent).overflowX === "visible")
        parent = parent.parentElement;
      if (!parent || !["scroll", "auto"].includes(getComputedStyle(parent).overflowX)) outside++;
    }
    return { outside, overflow: el.scrollWidth - el.clientWidth, blank: !el.innerText.trim() };
  });
}

async function exercise(root, label, page) {
  const button = (name) => root.getByRole("button", { name, exact: true }).first();
  if (label === "Chat") {
    await page.keyboard.press("Control+f");
    const find = page.getByLabel("Find in chat");
    await find.fill("loopback-ui-check");
    await find.press("Escape");
    if (
      !(await page
        .getByLabel("Message Bitterbot", { exact: true })
        .evaluate((el) => el === document.activeElement))
    )
      fail(label, "focus");
    const restricted = page.getByRole("checkbox", { name: /Draft only/ });
    await restricted.check();
    await page.getByRole("checkbox", { name: /Review file changes/ }).waitFor();
    await restricted.uncheck();
  }
  if (label === "Memory") {
    await button("From conversations and files").click();
    await button("Remembered by your agent").click();
    const review = root.getByText(/^Learning review/).first();
    const empty = root.getByText(/^No practices yet/).first();
    await review.or(empty).first().waitFor();
    if (await review.isVisible()) await review.click();
    else console.log("Memory: no saved practices");
  }
  if (label === "Automations") {
    await root.getByLabel("Private schedule preset").selectOption("0 9 * * 1");
    await root.getByLabel("Time zone", { exact: true }).waitFor();
  }
  if (label === "Overview") {
    await button("Connection and checks").click();
    const checks = page.getByRole("dialog", { name: "Overview checks" });
    await checks.getByRole("button", { name: "Run read-only check" }).click();
    await checks.getByText(/Received a new read/).waitFor();
    await checks.getByText("Review support summary").click();
    await page.keyboard.press("Escape");
  }
  if (label === "Files" || label === "Skills" || label === "Logs") {
    const filter =
      label === "Logs"
        ? root.getByLabel("Filter logs")
        : root.getByPlaceholder(label === "Files" ? /Filter files/ : /Filter skills/);
    if (await filter.isVisible()) {
      await filter.fill("loopback-ui-check");
      await filter.clear();
    }
  }
  if (label === "Usage" || label === "Compute") {
    const tabs = root.getByRole("tab");
    await tabs.nth(label === "Usage" ? 4 : 2).waitFor();
    const count = await tabs.count();
    for (let i = 1; i < count; i++) {
      const tab = tabs.nth(i);
      await tab.click();
      if ((await tab.getAttribute("aria-selected")) !== "true") fail(label, "tab selection");
    }
    if (count) await tabs.first().click();
    return count;
  }
  if (label === "Dreams" || label === "Management") {
    const tabs = root.locator(".tab");
    await tabs.first().waitFor();
    const count = await tabs.count();
    for (let i = 1; i < count; i++) {
      await tabs.nth(i).click();
      const tab = await tabs.nth(i).getAttribute("data-tab");
      await root.locator((label === "Dreams" ? "#panel-" : "#tab-") + tab + ".active").waitFor();
    }
    await tabs.first().click();
    return count;
  }
  if (label === "Settings") {
    await root.getByRole("button", { name: "Raw JSON", exact: true }).click();
    await root.locator("textarea").first().waitFor();
    await root.getByRole("button", { name: "Form", exact: true }).click();
  }
}

async function sweep(browser, width, mobile) {
  const state = {
    screen: "boot",
    success: new Set(),
    blocked: new Set(),
    gated: false,
    attempts: 0,
    handshakes: 0,
  };
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width, height: width < 760 ? 844 : 850 },
    hasTouch: width < 760,
    reducedMotion: "reduce",
    colorScheme: width < 760 ? "dark" : "light",
  });
  try {
    await observe(context, state);
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", (err) =>
      fail(
        state.screen,
        "browser exception " + (err.stack?.match(/\/assets\/[\w.-]+\.js:\d+:\d+/)?.[0] ?? ""),
      ),
    );
    page.on("console", (msg) => {
      if (msg.type() !== "error") return;
      const text = msg.text();
      const category = /WebSocket/i.test(text)
        ? "WebSocket"
        : /Content Security Policy/i.test(text)
          ? "CSP"
          : /CORS/i.test(text)
            ? "CORS"
            : null;
      if (category) console.log(state.screen, category, text.match(/net::ERR_[A-Z_]+/)?.[0] || "");
    });
    page.on("response", (r) => {
      if (r.status() >= 400)
        fail(state.screen, "HTTP " + r.status() + " " + r.request().resourceType());
    });
    const start = Date.now();
    if (candidate) {
      // Bootstrap an empty document on the actual loopback origin. Serving
      // the new bundle under the old hash would initialize React twice
      // when a lazy chunk imports the main module by its real filename.
      const entry = /\/assets\/index-[\w-]+\.js$/;
      await page.route(entry, (route) =>
        route.fulfill({ contentType: "text/javascript", body: "" }),
      );
      await page.goto(origin, { waitUntil: "load", timeout: 30000 });
      await page.unroute(entry);
      await page.setContent(mobile ? mobileHtml : html, { waitUntil: "domcontentloaded" });
    } else {
      await page.goto(origin + (mobile ? "/m" : "/"), {
        waitUntil: "domcontentloaded",
        timeout: 30000,
      });
    }
    if (mobile) {
      await page.locator("#dot.ok").waitFor();
      await page.locator("#draft-only:enabled").check();
      await page.locator("#input").fill("test only");
      await page.locator("#input").press("Shift+Enter");
      if ((await page.locator("#input").inputValue()) !== "test only\n") fail("mobile", "newline");
      await page.locator("#input").clear();
      const result = await layout(page.locator("body"));
      if (result.overflow > 2 || result.outside || result.blank) fail("/m", JSON.stringify(result));
      console.log(width, "/m", result);
      return;
    }
    await page.getByRole("textbox", { name: "Message Bitterbot" }).waitFor({ timeout: 20000 });
    console.log(width, "startup ms", Date.now() - start);
    for (let n = 0; n < 100 && !state.success.has("connect"); n++) await page.waitForTimeout(150);
    console.log(width, "sockets", state.attempts, "handshakes", state.handshakes);
    if (!state.success.has("connect")) return fail("boot", "authentication did not complete");
    for (const [index, label] of [...primary, ...controls].entries()) {
      state.screen = label;
      if (label === "Management" && state.gated && !state.success.has("management.health")) {
        console.log(width, label, "gated");
        continue;
      }
      let step = "navigation";
      try {
        if (index) await navigate(page, width, label);
        step = "data";
        const main = page.locator("main");
        const framed = ["Dreams", "Management"].includes(label);
        const root = framed ? page.frameLocator("iframe").locator("body") : main;
        if (framed) await root.locator(".conn-dot.ok").waitFor();
        const timeout = label === "Files" ? 60000 : 30000;
        const until = Date.now() + timeout;
        while (Date.now() < until && !state.success.has(methods[index]))
          await page.waitForTimeout(150);
        if (!state.success.has(methods[index])) fail(label, "missing " + methods[index]);
        await page.waitForTimeout(300);
        step = "interaction";
        const tabs = await exercise(root, label, page);
        step = "layout";
        const result = await layout(root);
        if (result.overflow > 2 || result.outside || result.blank)
          fail(label, JSON.stringify(result));
        console.log(width, label, tabs ? tabs + " tabs" : "checked");
      } catch (err) {
        // Browser diagnostics often contain real user text. Keep only
        // structural information, including what blocked a menu click.
        const kind = err.name === "TimeoutError" ? "timeout" : "error";
        const blocked = /intercepts pointer events/.test(err.message) ? " obstructed" : "";
        fail(label, step + " " + kind + blocked);
        if (step === "navigation") {
          const count = await page.locator('[role="dialog"],[role="menu"]').count();
          console.log("Open dialogs or menus", count);
          await page.keyboard.press("Escape");
        }
        if (label === "Chat" && !state.success.has("chat.history")) break;
      }
    }
  } catch {
    fail(state.screen, "could not open " + (mobile ? "/m" : "/"));
  } finally {
    console.log(width, "successful methods", state.success.size);
    await context.close();
  }
}
async function guest(browser) {
  const guestPort = Number(process.env.BITTERBOT_AUDIT_GUEST_PORT);
  if (!Number.isInteger(guestPort) || guestPort < 1 || guestPort > 65535)
    throw new Error("Invalid guest port");
  const host = "http://127.0.0.1:" + guestPort;
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
  });
  try {
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === host && route.request().method() === "GET") return route.continue();
      return route.abort();
    });
    page.on("pageerror", () => fail("Guest", "browser exception"));
    await page.goto(host + "/#invalid");
    await page
      .getByRole("heading", { name: /Couldn.t verify this invitation/ })
      .waitFor({ timeout: 10000 });
    const result = await layout(page.locator("body"));
    if (result.overflow > 2 || result.outside || result.blank)
      fail("Guest", JSON.stringify(result));
    console.log("Guest rejected invalid link");
  } catch {
    fail("Guest", "could not verify invalid-link screen");
  } finally {
    await page.close();
  }
}
const browser = await chromium.launch({ executablePath: process.env.BITTERBOT_UI_CHROME_PATH });
try {
  for (const width of (process.env.BITTERBOT_SCREEN_WIDTHS || "1280,390").split(",").map(Number))
    await sweep(browser, width, false);
  await sweep(browser, 390, true);
  if (process.env.BITTERBOT_AUDIT_GUEST_PORT) await guest(browser);
} finally {
  await browser.close();
}
