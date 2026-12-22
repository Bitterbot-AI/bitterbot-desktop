#!/usr/bin/env node
// PLAN-65 screenshot harness.
//
// Serves the built Control UI from a throwaway local server that also plays
// the gateway (same-origin token handoff plus a WebSocket that answers RPCs
// from fixtures.mjs), then captures a fixed set of screens in light and dark.
//
// The output is for people: attach it to a restyle PR as before and after.
// It is not a pixel-diff gate.
//
//   node desktop/scripts/ui-screenshots/capture.mjs [--out <dir>] [--no-build]
//        [--check | --connection | --screens | --benchmark] [--only <state,...>] [--theme light|dark]
// --connection runs just the credential, login and mobile recovery checks.
// --check exercises chat and file workflows at five sizes. --screens walks
// the navigation with --only populated,empty,failure at 1280 and 390 px.
// Set BITTERBOT_SCREEN_WIDTHS=1440,1024,820 for other screen widths.
//   node desktop/scripts/ui-screenshots/capture.mjs --no-build --serve 5199
//        (no screenshots: serve the build with fixture data to click around)
//
// Chromium: BITTERBOT_UI_CHROME_PATH, else Playwright's own download, else a
// system chromium. No real gateway is contacted and nothing is written
// outside --out.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { HELLO, RESPONSES } from "./fixtures.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

/** A flat-colour PNG, so the attachment state has real image bytes to show. */
function solidPng(width, height, [r, g, b]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from([r, g, b]))]);
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const desktopDir = path.resolve(here, "..", "..");
const repoRoot = path.resolve(desktopDir, "..");
const distDir = path.resolve(
  process.env.BITTERBOT_UI_DIST || path.join(desktopDir, "dist-renderer"),
);
const require = createRequire(path.join(repoRoot, "package.json"));

function parseArgs(argv) {
  const out = {
    outDir: path.join(desktopDir, ".ui-screenshots"),
    build: true,
    only: null,
    themes: ["light", "dark"],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out") out.outDir = path.resolve(argv[++i]);
    else if (a === "--no-build") out.build = false;
    else if (a === "--benchmark") out.benchmark = true;
    else if (a === "--screens") out.screens = true;
    else if (a === "--check") out.check = true;
    else if (a === "--qualify") out.qualify = true;
    else if (a === "--released-ui") out.released = true;
    else if (a === "--connection") out.connection = true;
    else if (a === "--only") out.only = new Set(argv[++i].split(",").map((s) => s.trim()));
    else if (a === "--theme") out.themes = [argv[++i]];
    else if (a === "--serve") out.serve = Number(argv[++i] ?? 5199);
    else {
      console.error(`unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return out;
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
};

/** Static files + token handoff + fake gateway WebSocket, all on one port. */
async function startFakeGateway(unanswered, port = 0) {
  const { WebSocketServer } = require("ws");
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/auth/session-token") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ token: "screenshot-harness" }));
      return;
    }
    if (scenario.dashboards?.[url.pathname] && Object.hasOwn(scenario.dashboards, url.pathname)) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(scenario.dashboards[url.pathname]);
      return;
    }
    const rel = path.normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, "");
    let file = path.join(distDir, rel);
    if (!file.startsWith(distDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(distDir, "index.html");
    }
    res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  const scenario = {};
  const wss = new WebSocketServer({ server });
  wss.on("connection", (ws) => {
    ws.send(JSON.stringify({ type: "event", event: "connect.challenge", payload: { nonce: "n" } }));
    ws.on("message", (raw) => {
      let frame;
      try {
        frame = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (frame?.type !== "req") return;
      if (scenario.intercept?.(ws, frame)) return;
      let payload;
      if (frame.method === "connect") payload = HELLO;
      else if (frame.method in RESPONSES) {
        const r = RESPONSES[frame.method];
        payload = typeof r === "function" ? r(frame.params) : r;
      } else {
        // Refuse, as a gateway without the method would. An empty object in
        // an unexpected shape crashes views; a refusal exercises the error
        // path they already have.
        unanswered.set(frame.method, (unanswered.get(frame.method) ?? 0) + 1);
        ws.send(
          JSON.stringify({
            type: "res",
            id: frame.id,
            ok: false,
            error: { code: "INVALID_REQUEST", message: `unknown method: ${frame.method}` },
          }),
        );
        return;
      }
      ws.send(JSON.stringify({ type: "res", id: frame.id, ok: true, payload }));
    });
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  const bound = server.address().port;
  return {
    scenario,
    origin: `http://localhost:${bound}`,
    close: () =>
      new Promise((resolve) => {
        for (const c of wss.clients) c.terminate();
        wss.close(() => server.close(() => resolve()));
      }),
  };
}

/**
 * Chromium builds an earlier Playwright left in its cache, newest first. A
 * dependency bump changes the revision Playwright asks for; an older download
 * is still fine for screenshots.
 */
function cachedPlaywrightBrowsers() {
  const cache =
    process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), ".cache", "ms-playwright");
  if (!fs.existsSync(cache)) return [];
  const names = ["chrome", "headless_shell", "chrome-headless-shell"];
  const found = [];
  for (const dir of fs
    .readdirSync(cache)
    .filter((d) => d.startsWith("chromium"))
    .toSorted((a, b) => b.localeCompare(a))) {
    for (const sub of fs.readdirSync(path.join(cache, dir), { withFileTypes: true })) {
      if (!sub.isDirectory()) continue;
      for (const name of names) {
        const exe = path.join(cache, dir, sub.name, name);
        if (fs.existsSync(exe)) found.push(exe);
      }
    }
  }
  return found;
}

async function launchBrowser() {
  const { chromium } = require("playwright-core");
  const candidates = [
    process.env.BITTERBOT_UI_CHROME_PATH,
    undefined, // Playwright's own download, when its revision matches
    ...cachedPlaywrightBrowsers(),
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ];
  let lastErr;
  for (const executablePath of candidates) {
    if (executablePath === "") continue;
    if (executablePath && !fs.existsSync(executablePath)) continue;
    try {
      return await chromium.launch({ executablePath, args: ["--no-sandbox"] });
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    `no usable Chromium. Set BITTERBOT_UI_CHROME_PATH or run "pnpm exec playwright install chromium". Last error: ${lastErr?.message?.split("\n")[0] ?? "none"}`,
  );
}

const click = (page, name) =>
  page
    .getByRole("button", typeof name === "string" ? { name, exact: true } : { name })
    .first()
    .click();

/** A sidebar destination. */
const navTo = (label) => async (page) => {
  await click(page, label);
  await page.waitForTimeout(600);
};

/** A Control Center view: open the Control Center, then pick the view. */
const controlTo = (label) => async (page) => {
  await page
    .getByRole("button", { name: /^Control Center/ })
    .first()
    .click();
  await page
    .getByRole("navigation", { name: "Control Center" })
    .getByRole("button", { name: label, exact: true })
    .click();
  await page.waitForTimeout(600);
};

/**
 * The fixed set. Names are stable so before and after files line up.
 * `setup` runs after the app has connected and the sidebar has loaded.
 */
const STATES = [
  { name: "chat-empty", setup: async () => {} },
  {
    name: "chat-conversation",
    setup: async (page) => {
      await page.getByText("Clone and download numbers, week 47").first().click();
      await page.getByText("Downloads rose and clones fell").waitFor({ timeout: 10_000 });
    },
  },
  {
    name: "chat-composer-typed",
    setup: async (page) => {
      await page.locator("textarea").first().fill("Chart the two weeks side by side, one chart.");
    },
  },
  {
    name: "chat-narrow",
    viewport: { width: 900, height: 700 },
    setup: async (page) => {
      await page.getByText("Clone and download numbers, week 47").first().click();
      await page.getByText("Downloads rose and clones fell").waitFor({ timeout: 10_000 });
    },
  },
  {
    name: "chat-computer-open",
    setup: async (page) => {
      await page.getByText("Clone and download numbers, week 47").first().click();
      await page.getByText("Downloads rose and clones fell").waitFor({ timeout: 10_000 });
      await page.getByRole("button", { name: /Computer/ }).click();
    },
  },
  {
    name: "chat-attachments",
    setup: async (page) => {
      await page.getByTestId("attach-input").setInputFiles([
        { name: "whiteboard.png", mimeType: "image/png", buffer: solidPng(96, 64, [86, 110, 150]) },
        { name: "receipt.png", mimeType: "image/png", buffer: solidPng(64, 96, [176, 140, 96]) },
        { name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") },
      ]);
      await page.getByRole("img", { name: "receipt.png" }).waitFor({ timeout: 10_000 });
      await page.getByRole("textbox", { name: "Message Bitterbot" }).fill("What do these say?");
    },
  },
  {
    name: "search-open",
    setup: async (page) => {
      await click(page, /^Search/);
      await page.getByPlaceholder(/Search conversations/).fill("clone");
    },
  },
  {
    name: "sidebar-closed",
    setup: async (page) => {
      await click(page, "Close sidebar");
    },
  },
  { name: "view-memory", setup: navTo("Memory") },
  { name: "view-overview", setup: controlTo("Overview") },
  { name: "view-skills", setup: controlTo("Skills") },
  { name: "view-settings", setup: controlTo("Settings") },
];

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.build) {
    console.log("building renderer (vite build)...");
    const r = spawnSync("pnpm", ["exec", "vite", "build"], { cwd: desktopDir, stdio: "inherit" });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
  if (!fs.existsSync(path.join(distDir, "index.html"))) {
    console.error(`no build at ${distDir}. Run without --no-build.`);
    process.exit(1);
  }
  fs.mkdirSync(args.outDir, { recursive: true });

  const unanswered = new Map();
  const failures = [];
  if (args.serve !== undefined) {
    // Preview mode: keep the stand-in gateway up so a person can click
    // around the build with fixture data. Nothing here is real, and
    // actions (rename, delete, send) are refused by the stand-in.
    const preview = await startFakeGateway(unanswered, args.serve);
    console.log(`preview with fixture data: ${preview.origin}  (Ctrl+C to stop)`);
    await new Promise(() => {});
  }
  const gateway = await startFakeGateway(unanswered);
  const browser = await launchBrowser();
  try {
    if (args.qualify) {
      const { qualify } = await import("./qualify.mjs");
      await qualify(browser, gateway, args, repoRoot, distDir);
      return;
    }
    if (args.benchmark) {
      const { benchmark } = await import("./benchmark.mjs");
      await benchmark(browser, gateway, args.outDir);
      return;
    }
    if (args.screens) {
      const { checkScreens } = await import("./check-screens.mjs");
      await checkScreens(browser, gateway, args, unanswered);
      return;
    }
    if (args.check || args.connection) {
      const { checkConnections } = await import("./check-connections.mjs");
      await checkConnections(browser, gateway);
      if (args.connection) return;
    }
    if (args.check) {
      const { checkWorkflows } = await import("./check-workflows.mjs");
      await checkWorkflows(browser, gateway, args.outDir, solidPng);
      const { checkProtectedFlows } = await import("./check-protected-flows.mjs");
      await checkProtectedFlows(browser, gateway);
      return;
    }
    for (const theme of args.themes) {
      for (const state of STATES) {
        if (args.only && !args.only.has(state.name)) continue;
        const context = await browser.newContext({
          viewport: state.viewport ?? { width: 1440, height: 900 },
          deviceScaleFactor: 1,
          colorScheme: theme,
          reducedMotion: "reduce",
        });
        await context.addInitScript((t) => {
          try {
            localStorage.setItem("bitterbot-theme", t);
          } catch {}
        }, theme);
        const page = await context.newPage();
        const pageErrors = [];
        page.on("pageerror", (err) => pageErrors.push(err.message.split("\n")[0]));
        const file = path.join(args.outDir, `${state.name}.${theme}.png`);
        try {
          await page.clock.setFixedTime(HELLO.ts);
          await page.goto(gateway.origin, { waitUntil: "load" });
          if (state.viewport?.width < 1024)
            await page.getByRole("button", { name: "Open sidebar" }).click();
          await page
            .getByText("Clone and download numbers, week 47")
            .first()
            .waitFor({ timeout: 20_000 });
          await state.setup(page);
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(400);
          await page.screenshot({ path: file });
          if (pageErrors.length > 0) throw new Error(`page error: ${pageErrors[0]}`);
          console.log(`ok   ${path.relative(process.cwd(), file)}`);
        } catch (err) {
          const why = pageErrors.length > 0 ? ` (page error: ${pageErrors[0]})` : "";
          failures.push(`${state.name}.${theme}: ${err.message.split("\n")[0]}${why}`);
          if (!fs.existsSync(file)) {
            await page.screenshot({ path: file.replace(/\.png$/, ".FAILED.png") }).catch(() => {});
          }
          console.log(`FAIL ${state.name}.${theme}`);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
    await gateway.close();
  }

  if (unanswered.size > 0) {
    console.log(
      "\nunanswered methods (refused; add to fixtures.mjs if a view shows an error or looks empty):",
    );
    for (const [m, n] of [...unanswered.entries()].toSorted((a, b) => a[0].localeCompare(b[0])))
      console.log(`  ${m} x${n}`);
  }
  if (failures.length > 0) {
    console.error(`\n${failures.length} state(s) failed:`);
    for (const f of failures) console.error(`- ${f}`);
    process.exit(1);
  }
}

await main();
