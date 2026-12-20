import assert from "node:assert/strict";
import { tsImport } from "tsx/esm/api";
import { HELLO } from "./fixtures.mjs";
import { screenData } from "./screen-data.mjs";

export async function checkConnections(browser, gateway) {
  const { renderMobileUiPage } = await tsImport(
    "../../../src/gateway/mobile-ui-page.ts",
    import.meta.url,
  );
  const data = screenData(true);
  const { origin, scenario } = gateway;
  const calls = [];
  const errors = [];
  scenario.dashboards = { "/m": renderMobileUiPage(origin.replace("http:", "ws:")) };
  let stall = false;
  scenario.intercept = (socket, { id, method, params }) => {
    calls.push(method);
    if (method === "connect" && stall) {
      stall = false;
      return true;
    }
    if (method === "connect" && params.auth?.token !== "screenshot-harness") {
      socket.close(4008, params.auth?.token ? "gateway token mismatch" : "gateway token missing");
      return true;
    }
    if (method !== "connect" && !Object.hasOwn(data, method)) return false;
    const payload =
      method === "connect"
        ? { ...HELLO, features: { methods: [...Object.keys(data), "chat.draft"] } }
        : typeof data[method] === "function"
          ? data[method](params)
          : data[method];
    socket.send(JSON.stringify({ id, type: "res", ok: true, payload }));
    return true;
  };
  async function test(label, run) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(10000);
    page.on("pageerror", (err) => errors.push(err));
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    );
    try {
      await run(page);
      console.log("PASS", label);
    } catch (err) {
      console.error("FAIL", label, err.message.slice(0, 450));
      errors.push(err);
    } finally {
      await page.close();
    }
  }
  const manual = async (page) => {
    await page.route("**/auth/session-token", (route) => route.fulfill({ status: 403 }));
    await page.goto(origin);
    await page.getByLabel("Gateway token").fill("screenshot-harness");
  };
  try {
    await test("automatic sign-in works without credential storage", async (page) => {
      await page.addInitScript(() => {
        const local = localStorage.setItem.bind(localStorage);
        const session = sessionStorage.setItem.bind(sessionStorage);
        Storage.prototype.setItem = function (key, value) {
          if (key.startsWith("bitterbot-gateway-")) throw new Error("Storage unavailable");
          return (this === localStorage ? local : session)(key, value);
        };
      });
      const before = calls.filter((m) => m === "chat.history").length;
      const connections = calls.filter((m) => m === "connect").length;
      await page.goto(origin);
      await page.getByLabel("Message Bitterbot", { exact: true }).waitFor();
      for (let i = 0; i < 40 && calls.filter((m) => m === "chat.history").length === before; i++)
        await page.waitForTimeout(100);
      assert.ok(calls.filter((m) => m === "chat.history").length > before, "history after hello");
      assert.equal(calls.filter((m) => m === "connect").length, connections + 1);
    });
    await test("invalid address and cancelled login leave the form editable", async (page) => {
      await manual(page);
      const url = page.getByLabel("Gateway URL");
      const original = await url.inputValue();
      await url.fill("bad address");
      await page.getByRole("button", { name: "Connect", exact: true }).click();
      await page.getByRole("alert").first().waitFor();
      await url.fill(original);
      stall = true;
      await page.getByRole("button", { name: "Try again" }).click();
      await page.getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("button", { name: "Connect", exact: true }).waitFor();
      assert.ok(await url.isEditable());
    });
    stall = false;
    await test("manual connection enters Chat once", async (page) => {
      const before = calls.filter((m) => m === "connect").length;
      await manual(page);
      await page.getByRole("button", { name: "Connect", exact: true }).click();
      await page.getByLabel("Message Bitterbot", { exact: true }).waitFor();
      assert.equal(calls.filter((m) => m === "connect").length, before + 1);
    });
    await test("refused credentials can be corrected", async (page) => {
      await manual(page);
      await page.getByLabel("Gateway token").fill("refused");
      await page.getByRole("button", { name: "Connect", exact: true }).click();
      await page.getByRole("alert").first().waitFor();
      await page.getByLabel("Gateway token").fill("screenshot-harness");
      await page.getByRole("button", { name: "Try again" }).click();
      await page.getByLabel("Message Bitterbot", { exact: true }).waitFor();
    });
    await test("mobile retries stalled handoff and hello without sending the draft", async (page) => {
      let requests = 0;
      await page.route("**/auth/session-token", (route) => {
        if (++requests > 1) return route.continue();
      });
      await page.clock.install();
      stall = true;
      await page.goto(origin + "/m", { waitUntil: "domcontentloaded" });
      const input = page.getByLabel("Message", { exact: true });
      await input.fill("Still editing");
      await page.clock.fastForward(16000);
      await page.getByText(/Gateway unavailable/).waitFor();
      await page.clock.fastForward(4000);
      await page.waitForFunction(
        () => document.querySelector("#stext").textContent === "Connecting…",
      );
      for (let i = 0; i < 30 && stall; i++) await page.waitForTimeout(100);
      assert.equal(stall, false, "first hello");
      await page.clock.fastForward(31000);
      await page
        .getByText(/Disconnected|timed out/i)
        .first()
        .waitFor();
      await page.clock.fastForward(4000);
      await page.locator("#dot.ok").waitFor();
      assert.equal(await input.inputValue(), "Still editing");
      assert.equal(await page.locator("#draft-only").isEnabled(), true);
      assert.ok(!calls.some((method) => method === "chat.send" || method === "chat.draft"));
    });
  } finally {
    delete scenario.intercept;
    delete scenario.dashboards;
  }
  assert.equal(errors.length, 0, "Connection checks failed");
}
