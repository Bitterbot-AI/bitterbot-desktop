import { expect, it } from "vitest";
import { workspaceLayout } from "./useWorkspaceLayout";
it("keeps room for chat after resize, including a wide remembered pane", () => {
  for (const width of [1024, 1110, 1199, 1200, 1280, 1440, 1920]) {
    const { rail, overlay, panelWidth } = workspaceLayout(width, true, true, 1600);
    expect(overlay).toBe(false);
    expect(width - (rail ? 260 : 0) - panelWidth).toBeGreaterThanOrEqual(560);
    expect(rail).toBe(width >= 1200);
    expect(workspaceLayout(width, true, false, 420).rail).toBe(true);
  }
  expect(workspaceLayout(820, true, true, 700)).toMatchObject({
    rail: false,
    overlay: true,
    panelWidth: 420,
  });
  expect(workspaceLayout(390, true, true, 700)).toMatchObject({
    rail: false,
    full: true,
    panelWidth: 390,
  });
});
