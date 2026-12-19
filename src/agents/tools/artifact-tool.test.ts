import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createArtifactTool } from "./artifact-tool.js";

type ArtifactResult = { ok: boolean; artifactId: string; updated: boolean; message: string };

describe("create_artifact", () => {
  let stateDir: string;
  let previous: string | undefined;

  beforeEach(async () => {
    stateDir = await fs.mkdtemp(path.join(os.tmpdir(), "bb-artifact-"));
    previous = process.env.BITTERBOT_STATE_DIR;
    process.env.BITTERBOT_STATE_DIR = stateDir;
  });

  afterEach(async () => {
    if (previous === undefined) {
      delete process.env.BITTERBOT_STATE_DIR;
    } else {
      process.env.BITTERBOT_STATE_DIR = previous;
    }
    await fs.rm(stateDir, { recursive: true, force: true });
  });

  async function run(identifier: string, content: string): Promise<ArtifactResult> {
    const result = await createArtifactTool().execute("call-1", {
      type: "html",
      title: "Handoff card",
      content,
      identifier,
    });
    return result.details as ArtifactResult;
  }

  const fileFor = (id: string) => path.join(stateDir, "canvas", "artifacts", `${id}.html`);

  it("says in its description that the same identifier replaces the preview", () => {
    const description = createArtifactTool().description;

    expect(description).toContain("Create or update");
    expect(description).toContain("Reusing an identifier replaces that preview");
    expect(description).toContain("the preview changes only when this tool is called");
  });

  it("reports a first write as created", async () => {
    const details = await run("handoff", "<p>two cards</p>");

    expect(details.ok).toBe(true);
    expect(details.updated).toBe(false);
    expect(details.message).toContain("created successfully");
    expect(await fs.readFile(fileFor("handoff"), "utf8")).toContain("two cards");
  });

  it("reports a second write to the same identifier as an update and replaces the content", async () => {
    await run("handoff", "<p>two cards</p>");
    const details = await run("handoff", "<p>one line</p>");

    expect(details.updated).toBe(true);
    expect(details.message).toContain("updated");
    expect(details.message).not.toContain("created successfully");
    const html = await fs.readFile(fileFor("handoff"), "utf8");
    expect(html).toContain("one line");
    expect(html).not.toContain("two cards");
  });

  it("treats a different identifier as a new preview", async () => {
    await run("handoff", "<p>two cards</p>");
    const details = await run("handoff-one-line", "<p>one line</p>");

    expect(details.updated).toBe(false);
    expect(await fs.readFile(fileFor("handoff"), "utf8")).toContain("two cards");
  });
});
