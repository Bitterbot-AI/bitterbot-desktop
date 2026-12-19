// A conservative default for common script-authoring requests. This is a
// convenience, never the authority boundary. Explicit draft mode always wins.
export function scriptDraftRequested(text: string): boolean {
  return (
    /\b(write|draft|create|generate|revise|edit|rewrite|explain|prepare|make|update|modify)\b/i.test(
      text,
    ) && /\b(script|scripts|shell command|batch file|powershell)\b|\.(sh|ps1|bat|cmd)\b/i.test(text)
  );
}

export const DRAFT_PROMPT =
  "Draft only. Reply with text in this conversation. Do not run, test, save, publish or delegate anything. Describe any proposed actions as unperformed.";
