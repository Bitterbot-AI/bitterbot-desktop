import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { renderManagementDashboardPage } from "./management-dashboard-page.js";

describe("management dashboard page", () => {
  const html = renderManagementDashboardPage("ws://127.0.0.1:19001");

  it("has a Model Usage tab wired to management.usage", () => {
    expect(html).toContain('data-tab="usage"');
    expect(html).toContain('id="tab-usage"');
    expect(html).toContain("rpc('management.usage'");
    for (const id of [
      "usage-total",
      "usage-calls",
      "usage-model-count",
      "usage-reports",
      "usage-chart",
      "usage-table-body",
      "usage-summary-total",
    ]) {
      expect(html).toContain(`id="${id}"`);
    }
  });

  it("every element the script looks up by id exists in the markup", () => {
    const ids = [...html.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(10);
    const missing = [...new Set(ids)].filter(
      (id) => !id.startsWith("tab-") && !html.includes(`id="${id}"`),
    );
    expect(missing).toEqual([]);
  });

  it("ships an inline script that parses", () => {
    const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
    expect(script.length).toBeGreaterThan(1000);
    expect(() => new vm.Script(script)).not.toThrow();
  });
});
