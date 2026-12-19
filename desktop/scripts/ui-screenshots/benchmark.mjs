// Compare production bundles with the same synthetic gateway on one host.
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { DEMO_SESSION_KEY, HELLO } from "./fixtures.mjs";
import { screenData } from "./screen-data.mjs";
export async function benchmark(browser, gateway, out) {
  const data = screenData(true);
  const messages = Array.from({ length: 1000 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    content: "Report sample " + i + " · synthetic totals by team and release date.",
    timestamp: HELLO.ts - 1000000 + 1000 * i,
  }));
  data["chat.history"] = (p) => ({
    sessionKey: p.sessionKey,
    messages: p.sessionKey === DEMO_SESSION_KEY ? messages : [],
  });
  gateway.scenario.intercept = (ws, { id, method, params }) => {
    if (method !== "connect" && !Object.hasOwn(data, method)) return false;
    const payload =
      method === "connect"
        ? { ...HELLO, features: { methods: Object.keys(data), events: [] } }
        : typeof data[method] === "function"
          ? data[method](params)
          : data[method];
    ws.send(JSON.stringify({ id, type: "res", ok: true, payload }));
    return true;
  };
  const samples = [];
  const rounds = Math.max(3, Math.min(Number(process.env.BITTERBOT_BENCH_ROUNDS) || 5, 12));
  for (let i = 0; i < rounds; i++) {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 830 },
      reducedMotion: "reduce",
    });
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === gateway.origin ? route.continue() : route.abort(),
    );
    const measure = async (fn) => {
      const start = performance.now();
      await fn();
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      return Math.round(performance.now() - start);
    };
    const button = (name) => page.getByRole("button", { name, exact: true }).first();
    try {
      const title = page.getByText("Clone and download numbers, week 47").first();
      const cold = await measure(async () => {
        await page.goto(gateway.origin);
        await title.waitFor();
      });
      const transfer = await page.evaluate(() =>
        performance
          .getEntriesByType("resource")
          .filter((r) => r.name.includes(".js") || r.name.includes(".css"))
          .reduce((sum, r) => sum + r.transferSize, 0),
      );
      const history = await measure(async () => {
        await title.click();
        await page
          .getByText(/Report sample 999 /)
          .first()
          .waitFor();
      });
      const composer = await page
        .getByRole("textbox", { name: "Message Bitterbot" })
        .elementHandle();
      if (!composer) throw new Error("Missing message input");
      // Separate the locator and automation cost from the input event to two frames.
      const input = await composer.evaluate(async (element) => {
        element.focus();
        if (
          !(element instanceof HTMLTextAreaElement) ||
          !Reflect.set(HTMLTextAreaElement.prototype, "value", "New draft", element)
        ) {
          throw new Error("Unable to exercise the native text field");
        }
        const start = performance.now();
        element.dispatchEvent(
          new InputEvent("input", { bubbles: true, data: "New draft", inputType: "insertText" }),
        );
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return Math.round(performance.now() - start);
      });
      await page.getByRole("textbox", { name: "Message Bitterbot" }).evaluate((element) => {
        if (element.value !== "New draft") throw new Error("Draft did not survive rendering");
      });
      // Chromium's current heap before forced collection is a sample, not a leak test.
      const session = await page.context().newCDPSession(page);
      const { usedSize: heapBytes } = await session.send("Runtime.getHeapUsage");
      await session.detach();
      const memory = await measure(async () => {
        await button("Memory").click();
        await page.getByRole("heading", { name: "Practices" }).waitFor();
      });
      const compute = await measure(async () => {
        await page
          .getByRole("button", { name: /^Control Center/ })
          .first()
          .click();
        await page
          .getByRole("navigation", { name: "Control Center" })
          .getByRole("button", { name: "Compute", exact: true })
          .click();
        await page
          .getByRole("heading", { name: /^Compute/ })
          .first()
          .waitFor();
      });
      samples.push({ cold, transfer, history, input, heapBytes, memory, compute });
      console.log("Round", i + 1, samples.at(-1));
    } finally {
      await page.close();
    }
  }
  const p75 = Object.fromEntries(
    Object.keys(samples[0]).map((key) => [
      key,
      samples.map((s) => s[key]).toSorted((a, b) => a - b)[Math.ceil(samples.length * 0.75) - 1],
    ]),
  );
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(
    path.join(out, "benchmark.json"),
    JSON.stringify(
      { browser: browser.version(), messages: messages.length, samples, p75 },
      null,
      2,
    ) + "\n",
  );
  console.log("p75", p75);
  delete gateway.scenario.intercept;
}
