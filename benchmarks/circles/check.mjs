// Run with node benchmarks/circles/check.mjs. Set CIRCLES_TEST_CHANNEL=msedge to use local Edge.
import { strict as assert } from "node:assert";
import { chromium } from "playwright";
const browser = await chromium.launch({
  headless: true,
  channel: process.env.CIRCLES_TEST_CHANNEL || undefined,
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, offline: true });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (!r.url().startsWith("file:")) errors.push("Unexpected network request");
  });
  await page.goto(new URL("./index.html", import.meta.url).href);
  await page.fill("#group", "1");
  await page.fill("#person", "1");
  await page.click("#start");
  assert(await page.isDisabled("#stop"));
  await page.check("#consent");
  await page.click("#start");
  await page.click("#stop");
  for (const [id, value] of Object.entries({
    outcome: "complete",
    help: "alone",
    audience: "yes",
    incident: "no",
  }))
    await page.selectOption("#" + id, value);
  await page.click("#finish button");
  assert.match(await page.innerText("#summary"), /1 observations/);
  await page.selectOption("#visit", "return");
  await page.check("#consent");
  await page.click("#start");
  assert.match(await page.innerText("#status"), /14 days/);
  const download = page.waitForEvent("download");
  await page.click("#export");
  const file = await download;
  await page.reload();
  await page.setInputFiles("#import", await file.path());
  await page.waitForSelector("#rows tr");
  assert.match(await page.innerText("#rows"), /100.0%/);
  for (const width of [320, 390, 620, 760, 980, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
      "Overflow at " + width,
    );
  }
  // Exercise the same allowlist and cohort calculations with synthetic observations.
  const actual = await page.evaluate(() => {
    const sample = {
      system: "circles",
      cohort: "member",
      visit: "first",
      group: 1,
      person: 1,
      day: 18000,
      ms: 45000,
      condition: "normal",
      outcome: "complete",
      help: "alone",
      audience: "yes",
      incident: "no",
    };
    const data = [
      sample,
      { ...sample, cohort: "guest", outcome: "pass" },
      { ...sample, visit: "return", day: 18014 },
      { ...sample, person: 2, outcome: "exit" },
      { ...sample, system: "buzz", incident: "yes" },
      { ...sample, system: "baseline" },
    ];
    let rejected = 0;
    for (const item of [
      sample,
      { ...sample, person: 3, name: "private" },
      { ...sample, system: "baseline", cohort: "guest" },
      { ...sample, visit: "return", day: 18013 },
    ]) {
      try {
        validate([sample, item]);
      } catch {
        rejected++;
      }
    }
    return { rows: summarize(validate(data)), rejected };
  });
  assert.equal(actual.rows.length, 5);
  assert.equal(actual.rows[0][6], "1/2 (50.0%)");
  assert.equal(actual.rows[1][3], 1);
  assert.equal(actual.rejected, 4);
  assert.deepEqual(errors, []);
  console.log(
    "Offline study checks passed. Consent, timing, cohort separation, 14-day pairing, export, import and seven viewport widths.",
  );
} finally {
  await browser.close();
}
