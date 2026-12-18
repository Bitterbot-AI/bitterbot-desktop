import { describe, expect, it } from "vitest";
import { buildAgentSystemPrompt } from "./system-prompt.js";

const PARAMS = { workspaceDir: "/tmp/workspace" };

describe("buildAgentSystemPrompt: honest action reports", () => {
  for (const promptMode of ["full", "minimal"] as const) {
    it(`tells the agent to report an action only after its tool call succeeded (${promptMode})`, () => {
      const prompt = buildAgentSystemPrompt({ ...PARAMS, promptMode });

      expect(prompt).toContain(
        "Say you created, updated, sent, saved or ran something only if its tool call succeeded this turn.",
      );
      expect(prompt).toContain("Text only in your reply is not in the preview, a file or sent");
    });

    it(`tells the agent that writing a script is not a request to run it (${promptMode})`, () => {
      const prompt = buildAgentSystemPrompt({ ...PARAMS, promptMode });

      expect(prompt).toContain("Writing a script is not a request to run it");
      expect(prompt).toContain("get a go-ahead before it deletes or overwrites the user's files");
    });
  }

  it("keeps both rules under Tool Call Style", () => {
    const prompt = buildAgentSystemPrompt(PARAMS);
    const style = prompt.indexOf("## Tool Call Style");
    const next = prompt.indexOf("## Work Planning");

    expect(style).toBeGreaterThan(-1);
    expect(prompt.indexOf("Say you created, updated")).toBeGreaterThan(style);
    expect(prompt.indexOf("Writing a script is not")).toBeLessThan(next);
  });
});
