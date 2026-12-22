import fs from "node:fs";
import { expect, it } from "vitest";
import { guide, renderGuide, snapshot, supportTable } from "../../scripts/release-support.js";

const release = JSON.parse(fs.readFileSync(snapshot, "utf8")) as Parameters<typeof supportTable>[0];

it("publishes the launcher-compatible release assets in the install guide", async () => {
  const table = supportTable(release);
  const actual = fs.readFileSync(guide, "utf8").replaceAll("\r\n", "\n");
  expect(await renderGuide(actual, release)).toBe(actual);
  expect(table).toContain("Intel");
  expect(table).toContain("WSL2");
});

it.each([
  "checksums.txt.minisig",
  "install.sh",
  "install.ps1",
  "darwin-x64.tar.gz",
  "linux-arm64.manifest.json",
])("refuses incomplete metadata without %s", (name) => {
  expect(() =>
    supportTable({ ...release, assets: release.assets.filter((a) => !a.name.endsWith(name)) }),
  ).toThrow();
});
