import assert from "node:assert/strict";
import path from "node:path";
import { HELLO, RESPONSES } from "./fixtures.mjs";

// Tiny self-contained text fixture with byte-accurate xref offsets.
function textPdf() {
  const stream = "BT /F1 14 Tf 36 720 Td (Report for week 47) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  let xref = "xref\n0 6\n0000000000 65535 f \n";
  objects.forEach((entry, i) => {
    xref += String(body.length).padStart(10, "0") + " 00000 n \n";
    body += i + 1 + " 0 obj\n" + entry + "\nendobj\n";
  });
  return Buffer.from(
    body + xref + "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + body.length + "\n%%EOF",
  );
}

export async function checkWorkflows(browser, gateway, out, solidPng) {
  const title = "Clone and download numbers, week 47";
  const other = "Draft the release notes for 1.15";
  const button = (p, name) => p.getByRole("button", { name, exact: true }).first();
  const editor = (p) => p.getByRole("textbox", { name: "Message Bitterbot" });
  const errors = [];
  async function reachable(el) {
    await el.waitFor({ state: "visible" });
    await el.click({ trial: true });
    const hit = await el.evaluate((node) => {
      const r = node.getBoundingClientRect();
      return (
        r.left >= 0 &&
        r.right <= innerWidth &&
        r.bottom <= innerHeight &&
        node.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
      );
    });
    assert.ok(hit, "Obscured or offscreen control " + el);
  }
  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [1024, 768],
    [820, 720],
    [390, 844],
  ]) {
    for (const theme of ["light", "dark"]) {
      const p = await browser.newPage({
        viewport: { width, height },
        colorScheme: theme,
        hasTouch: width <= 820,
        reducedMotion: "reduce",
      });
      p.on("pageerror", (e) => errors.push(e.message));
      p.setDefaultTimeout(25000);
      await p.clock.setFixedTime(HELLO.ts);
      await p.addInitScript((t) => localStorage.setItem("bitterbot-theme", t), theme);
      const shot = (name) =>
        p.screenshot({ path: path.join(out, name + "-" + width + "-" + theme + ".png") });
      try {
        await p.goto(gateway.origin);
        if (width < 1024) await button(p, "Open sidebar").click();
        await p.getByText(title).first().click();
        await p.getByText("Downloads rose and clones fell").waitFor();
        const draft = editor(p);
        await draft.fill("Which step still needs an owner?");
        await reachable(button(p, "Send"));
        await p.evaluate(() => document.fonts.ready);
        await shot("chat");
        if (width < 1024) await button(p, "Open sidebar").click();
        await button(p, "Manage Release reports").click();
        const settings = p.getByRole("dialog", { name: "Project settings" });
        await settings
          .getByText(/Personal memory, browsing and computer controls are off/)
          .waitFor();
        assert.ok(
          await settings.evaluate(
            (el) => el.scrollWidth <= el.clientWidth && el.clientWidth <= 540,
          ),
        );
        await shot("project-settings");
        await p.keyboard.press("Escape");
        await settings.waitFor({ state: "hidden" });
        if (width < 1024) {
          // Wait for the underlying sheet to regain focus after the dialog exits.
          await button(p, "Close sidebar").click();
          await button(p, "Open sidebar").waitFor({ state: "visible" });
        }
        await p.getByText("Downloads and Unique cloners by Week", { exact: true }).waitFor();
        if (width === 390 || width === 1280) {
          await button(p, "View table").click();
          await p.getByRole("cell", { name: "1612", exact: true }).waitFor();
          await button(p, "View chart").click();
          await p.getByText("1 memory result", { exact: true }).click();
          await button(p, "Check saved memory").click();
          await button(p, "Correct").click();
          await p
            .getByRole("textbox", { name: "Correct memory" })
            .fill("Show the weekly trend first.");
          await button(p, "Review change").click();
          await p.getByText(/2 links closed/).waitFor();
          await shot("memory-source");
          await p.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
          if (width === 1280) {
            const correction = theme === "dark";
            const writes = [];
            gateway.scenario.intercept = (ws, frame) => {
              if (!["memory.edit", "memory.forget"].includes(frame.method)) return false;
              writes.push(frame);
              ws.send(
                JSON.stringify({ type: "res", id: frame.id, ok: true, payload: { ok: true } }),
              );
              return true;
            };
            if (!correction) await button(p, "Cancel").click();
            await button(p, correction ? "Review change" : "Forget").click();
            await p
              .getByRole("alertdialog")
              .getByRole("button", { name: correction ? "Replace memory" : "Forget" })
              .click();
            await p
              .getByText(correction ? "Memory corrected." : "Memory forgotten.", { exact: true })
              .waitFor();
            assert.equal(writes.length, 1);
            assert.equal(writes[0].method, correction ? "memory.edit" : "memory.forget");
            assert.equal(writes[0].params.id, "demo-2");
            assert.equal(writes[0].params.planHash, "fixture-only");
            assert.equal(
              writes[0].params.text,
              correction ? "Show the weekly trend first." : undefined,
            );
            gateway.scenario.intercept = undefined;
          }
          await p.getByText("1 memory result", { exact: true }).click();
          await draft.focus();
        }
        await p.locator('button[title="Open Computer"]').click();
        await p.getByRole("heading", { name: "Computer", exact: true }).last().waitFor();
        if (width >= 1024) await reachable(button(p, "Send"));
        else await reachable(button(p, width < 760 ? "Back to chat" : "Close Computer"));
        await shot("computer");
        await p.keyboard.press("Escape");
        await p.locator('button[title="Open Computer"]').waitFor();
        await reachable(button(p, "Send"));
        assert.equal(await draft.inputValue(), "Which step still needs an owner?");
        if (width === 1440 && theme === "light") {
          await draft.focus();
          await draft.evaluate((el) => {
            el.setSelectionRange(6, 10);
            el.dispatchEvent(new Event("select", { bubbles: true }));
          });
          await p.getByText(other).first().click();
          await draft.fill("Unrelated follow-up");
          await p.getByText(title).first().click();
          await p.getByText("Downloads rose and clones fell").waitFor();
          assert.deepEqual(
            await draft.evaluate((el) => [el.selectionStart, el.selectionEnd]),
            [6, 10],
          );
          await p.keyboard.press("Control+k");
          await p.getByPlaceholder(/Search conversations/).fill("weekly comparison");
          await p.locator("mark").first().waitFor();
          await shot("search");
          await p.locator("mark").first().click();
          await p.locator('[data-match="true"]').waitFor();
          await button(p, "Return to latest messages").click();
          await p.getByText("Downloads rose and clones fell").waitFor();
          await draft.fill("Original request");
          await p.getByTestId("attach-input").setInputFiles([
            {
              name: "report.csv",
              mimeType: "text/csv",
              buffer: Buffer.from("week,total\n46,1204\n47,1612"),
            },
            {
              name: "receipt.png",
              mimeType: "image/png",
              buffer: solidPng(80, 50, [102, 128, 195]),
            },
          ]);
          await p.getByTitle("Preview report.csv").click();
          await p.getByRole("cell", { name: "1612" }).waitFor();
          await shot("csv");
          await button(p, "Chart").click();
          await p.getByText("total by week").waitFor();
          await shot("comparison");
          await p.keyboard.press("Escape");
          let reject;
          gateway.scenario.intercept = (ws, frame) => {
            if (frame.method !== "chat.send") return false;
            assert.ok(frame.params.message.includes("47,1612"));
            assert.equal(frame.params.attachments.length, 1);
            reject = () =>
              ws.send(
                JSON.stringify({
                  type: "res",
                  id: frame.id,
                  ok: false,
                  error: { code: "INVALID_REQUEST", message: "Refused for test" },
                }),
              );
            return true;
          };
          await button(p, "Send").click();
          await button(p, "Stop").waitFor();
          await draft.fill("Second draft");
          assert.ok(reject);
          reject();
          await p.getByText("Message was not sent").waitFor();
          assert.equal(await draft.inputValue(), "Second draft");
          assert.ok(await button(p, "Edit").isDisabled());
          await shot("failed");
          await p.getByRole("button", { name: /Needs you,/ }).click();
          const inbox = p.getByRole("region", { name: "Needs you" });
          await inbox.getByText(/Message not sent/).waitFor();
          await shot("needs-you");
          await inbox.getByRole("button", { name: /Open chat/ }).click();
          assert.equal(await draft.inputValue(), "Second draft");
          await button(p, "Discard").click();
          gateway.scenario.intercept = (ws, frame) => {
            if (frame.method !== "chat.history") return false;
            ws.send(
              JSON.stringify({
                type: "res",
                id: frame.id,
                ok: false,
                error: { code: "UNAVAILABLE", message: "Fixture unavailable" },
              }),
            );
            return true;
          };
          await p.getByText(other).first().click();
          await button(p, "Retry").waitFor();
          assert.equal(await p.getByText("What are we working on?").count(), 0);
          await shot("history");
          gateway.scenario.intercept = undefined;
          await button(p, "Retry").click();
          await p.getByText("What are we working on?").waitFor();
          // A completed background run belongs to the chat that started it.
          let finish;
          let submitted;
          let done = false;
          gateway.scenario.intercept = (ws, frame) => {
            const send = (payload) =>
              ws.send(JSON.stringify({ type: "res", id: frame.id, ok: true, payload }));
            if (frame.method === "chat.send") {
              submitted = frame.params;
              const runId = submitted.idempotencyKey;
              send({ status: "started", runId });
              finish = () => {
                done = true;
                ws.send(
                  JSON.stringify({
                    type: "event",
                    event: "chat",
                    payload: {
                      state: "final",
                      runId,
                      seq: 1,
                      sessionKey: submitted.sessionKey,
                      message: { content: "Background complete" },
                    },
                  }),
                );
              };
              return true;
            }
            if (
              done &&
              frame.method === "chat.history" &&
              frame.params.sessionKey === submitted.sessionKey
            ) {
              send({
                messages: [
                  { role: "user", content: submitted.message },
                  { role: "assistant", content: "Background complete" },
                ],
              });
              return true;
            }
            return false;
          };
          await draft.fill("Save this CSV");
          await p.getByTestId("attach-input").setInputFiles({
            name: "results.csv",
            mimeType: "text/csv",
            buffer: Buffer.from("day,count\nTue,84"),
          });
          await button(p, "Send").click();
          await button(p, "Stop").waitFor();
          await p.getByText(title).first().click();
          await p.getByText("Downloads rose and clones fell").waitFor();
          assert.ok(finish);
          finish();
          await p.getByText("Finished ·").first().waitFor();
          assert.equal(await p.getByText("Background complete").count(), 0);
          await p.getByText(other).first().click();
          await p.getByText("Background complete").waitFor();
          await p.getByTitle("Preview results.csv").click();
          const [download] = await Promise.all([
            p.waitForEvent("download"),
            button(p, "Download CSV").click(),
          ]);
          assert.equal(download.suggestedFilename(), "results.csv");
          await p.keyboard.press("Escape");
          gateway.scenario.intercept = undefined;
        }
        if (width === 1280 && theme === "dark") {
          const toggle = async () => {
            await button(p, "Appearance, help and version").click();
            await p.getByRole("menuitemcheckbox", { name: "Recover text drafts" }).click();
          };
          await toggle();
          await button(p, "Enable recovery").click();
          const sample = "Unsaved local note 8842";
          await draft.fill(sample);
          await p.waitForFunction(() =>
            Object.keys(localStorage).some(
              (k) => k.startsWith("bitterbot:drafts:v1:") && localStorage.getItem(k).includes("."),
            ),
          );
          assert.ok(
            !(await p.evaluate((text) => JSON.stringify(localStorage).includes(text), sample)),
          );
          await p.reload();
          await p.getByText(title).first().click();
          await p.waitForFunction(
            (text) => document.querySelector("textarea")?.value === text,
            sample,
          );
          await shot("recovered");
          await toggle();
          await p.waitForFunction(
            () => !Object.keys(localStorage).some((k) => k.startsWith("bitterbot:drafts:v1:")),
          );
          await p.reload();
          await p.getByText(title).first().click();
          await p.getByText("Downloads rose and clones fell").waitFor();
          assert.equal(await editor(p).inputValue(), "");
        }
        if (width === 1440 && theme === "dark") {
          const sessionList = structuredClone(RESPONSES["sessions.list"]);
          const searchScopes = [];
          gateway.scenario.intercept = (ws, frame) => {
            if (frame.method === "sessions.search") {
              searchScopes.push(frame.params.projectId);
              const result = RESPONSES["sessions.search"]({ query: "weekly comparison" });
              const scope =
                frame.params.query === "unscoped" ? {} : { projectId: frame.params.projectId };
              ws.send(
                JSON.stringify({
                  type: "res",
                  id: frame.id,
                  ok: true,
                  payload: {
                    ...result,
                    ...scope,
                    results: [
                      ...result.results,
                      {
                        key: "chat-demo-2",
                        title: "Outside this project",
                        snippet: "weekly comparison from sibling",
                      },
                    ],
                  },
                }),
              );
              return true;
            }
            if (!["sessions.patch", "sessions.list"].includes(frame.method)) return false;
            const item = sessionList.sessions.find((s) => s.key === frame.params.key);
            if (frame.method === "sessions.patch") Object.assign(item, frame.params);
            ws.send(
              JSON.stringify({
                type: "res",
                id: frame.id,
                ok: true,
                payload:
                  frame.method === "sessions.patch" ? { key: item.key, entry: item } : sessionList,
              }),
            );
            return true;
          };
          async function choose(label) {
            await button(p, "Actions for " + title).click();
            await p.getByRole("menuitem", { name: label, exact: true }).click();
          }
          await choose("Pin");
          await p.getByRole("heading", { name: "Pinned" }).waitFor();
          await choose("Archive");
          await button(p, "Archived (1)").click();
          await choose("Restore");
          await choose("Move to Release reports");
          await p.locator("header").getByText("Release reports", { exact: true }).first().waitFor();
          await p.locator("header").getByText("· Project only", { exact: true }).first().waitFor();
          await button(p, "Manage Release reports").click();
          await p
            .getByText(/Personal memory, browsing and computer controls are off/)
            .first()
            .waitFor();
          await p.getByRole("textbox", { name: "Instructions" }).waitFor();
          await shot("project");
          await p.keyboard.press("Escape");
          await p.keyboard.press("Control+k");
          const scoped = p.getByPlaceholder("Search Release reports and commands");
          const palette = p.getByRole("dialog").filter({ has: scoped });
          await scoped.waitFor();
          assert.equal(await palette.getByText("Draft the release notes for 1.15").count(), 0);
          await scoped.fill("weekly comparison");
          await palette.locator("mark").first().waitFor();
          await palette
            .getByText("Searching in Release reports", { exact: true })
            .or(palette.getByText("Searching in", { exact: true }))
            .first()
            .waitFor();
          assert.equal(await palette.locator("mark").first().textContent(), "weekly comparison");
          assert.equal(await palette.getByText("Outside this project").count(), 0);
          await shot("project-search");
          await scoped.fill("unscoped");
          await palette.getByText("Message search unavailable. Showing titles only.").waitFor();
          assert.equal(await palette.locator("mark").count(), 0);
          assert.deepEqual(searchScopes, ["research", "research"]);
          await p.keyboard.press("Escape");
          gateway.scenario.intercept = undefined;
          await p
            .getByTestId("attach-input")
            .setInputFiles({ name: "sample.pdf", mimeType: "application/pdf", buffer: textPdf() });
          await p.getByTitle("Preview sample.pdf").click({ timeout: 20000 });
          await p.getByText("Report for week 47", { exact: true }).waitFor();
          await shot("pdf");
          await p.keyboard.press("Escape");
        }
        if (width === 390 && theme === "dark") {
          await button(p, "Open sidebar").click();
          await button(p, "Files").click();
          await p.getByText("summary.csv").first().click();
          await p.getByTitle("Preview summary.csv").click();
          await p.getByRole("cell", { name: "1612" }).waitFor();
          await shot("workspace");
          await p.keyboard.press("Escape");
          await button(p, "Browse").click();
          await button(p, "Back to file").click();
          await button(p, "Open sidebar").click();
          await button(p, "Memory").click();
          await p.getByText("Use Canadian spelling for the release notes.").first().click();
          await button(p, "Correct it").click();
          await p.getByRole("textbox", { name: "Memory text" }).fill("Use Canadian spelling.");
          await button(p, "Save").click();
          await p.getByText(/2 links closed/).waitFor();
          await shot("memory-preview");
          await p.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
        }
        if (width === 820 && theme === "dark") {
          const sent = [],
            checks = [];
          gateway.scenario.intercept = (ws, frame) => {
            if (frame.method === "chat.send") {
              sent.push(frame.params);
              ws.close(1012, "Gateway restarting");
              return true;
            }
            if (frame.method !== "chat.delivery") return false;
            checks.push(frame.params);
            ws.send(
              JSON.stringify({
                type: "res",
                id: frame.id,
                ok: true,
                payload: { status: "ok", runId: frame.params.runId },
              }),
            );
            return true;
          };
          await draft.fill("Confirm receipt exactly once");
          await button(p, "Send").click();
          await p.getByText("Delivery unconfirmed").waitFor();
          await draft.fill("A separate draft");
          await p.getByText("Delivery unconfirmed").waitFor({ state: "hidden" });
          assert.equal(sent.length, 1);
          assert.deepEqual(checks, [
            { sessionKey: sent[0].sessionKey, runId: sent[0].idempotencyKey },
          ]);
          assert.equal(await draft.inputValue(), "A separate draft");
          gateway.scenario.intercept = undefined;
        }
        if (width === 390 && theme === "light") {
          const job = {
            id: "report",
            label: "Weekly report",
            schedule: "0 9 * * 1",
            enabled: true,
            text: "Review",
            lastRunStatus: "error",
          };
          gateway.scenario.intercept = (ws, frame) => {
            if (!["cron.list", "cron.runs"].includes(frame.method)) return false;
            const payload =
              frame.method === "cron.list"
                ? { jobs: [job] }
                : {
                    runs: [
                      {
                        ts: HELLO.ts,
                        jobId: job.id,
                        status: "error",
                        error: "Test provider offline",
                      },
                    ],
                  };
            ws.send(JSON.stringify({ type: "res", id: frame.id, ok: true, payload }));
            return true;
          };
          await p.reload();
          await p.getByRole("button", { name: /Needs you,/ }).click();
          await p.getByRole("button", { name: /Weekly report.*View history/ }).click();
          await p.getByTestId("cron-runs").getByText("Test provider offline").waitFor();
          await shot("job-history");
          gateway.scenario.intercept = undefined;
        }
        console.log("PASS", width, theme);
      } catch (err) {
        await shot("error");
        console.error("Failed at", width, theme, errors);
        throw err;
      } finally {
        await p.close();
      }
    }
  }
  assert.deepEqual(errors, []);
}
