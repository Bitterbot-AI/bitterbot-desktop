import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { saveArtifact } from "./artifact-tool.js";

it("keeps concurrent same-ID versions immutable and verifies their bytes", async () => {
  const root = await mkdtemp(join(tmpdir(), "bb-revisions-"));
  try {
    const [first, second] = await Promise.all(
      ["First", "Second"].map((t) => saveArtifact(root, "card", "<head></head>" + t)),
    );
    expect([first.version, second.version]).toEqual([1, 2]);
    for (const saved of [first, second]) {
      const bytes = await readFile(
        join(root, "revisions", "card", String(saved.version), saved.revision + ".html"),
      );
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(saved.revision);
      expect(bytes.toString()).toContain(saved === first ? "First" : "Second");
    }
    expect(await readFile(join(root, "card.html"), "utf8")).toContain("Second");
    await expect(saveArtifact(root, "../outside", "bad")).rejects.toThrow("identifier");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
