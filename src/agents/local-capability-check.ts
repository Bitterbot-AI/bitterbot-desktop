// Current observations and access to tools are different facts. Render
// narrowly scoped status questions directly from the same policy-filtered
// registry used for dispatch and the visible, paired tool results.
export type CapabilityEvidence =
  | { kind: "session"; model: string }
  | { kind: "delegation"; configured: string[] }
  | { kind: "features"; area: string; parts: Feature[] };

type Feature = {
  part: string;
  state: string;
  nextTurn?: string;
  because?: string;
  missing?: string;
};

export const webTools: ReadonlyMap<string, string> = new Map([
  ["web search", "web_search"],
  ["web fetch", "web_fetch"],
  ["browser", "browser"],
]);

// Comparing settings is different from checking an individual tool.
// Keep the results of every requested area, including dependencies that
// explain why a feature cannot run even with its parent switched on.
function compareSettings(evidence: CapabilityEvidence[]) {
  const labels = new Map([
    ["on", "Switched on"],
    ["recording", "Recording only"],
    ["paused", "Paused by the owner"],
    ["blocked", "Blocked"],
    ["off", "Switched off"],
  ]);
  const sections: string[] = [];
  for (const fact of evidence) {
    if (
      fact.kind !== "features" ||
      !["dreams", "curiosity", "skills", "network"].includes(fact.area) ||
      !fact.parts.length
    )
      return;
    const groups = new Map<string, string[]>();
    for (const { part, state, because, missing, nextTurn } of fact.parts) {
      if (!labels.has(state) || nextTurn) return;
      const cause = because || (missing ? "needs " + missing : "");
      if (
        !/^[\p{L}\d '’()-]{1,72}$/u.test(part) ||
        (cause && (typeof cause !== "string" || !/^[\p{L}\d '’.,()-]{1,160}$/u.test(cause)))
      )
        return;
      const values = groups.get(state) ?? [];
      values.push(cause ? part + " (" + cause + ")" : part);
      groups.set(state, values);
    }
    const lines = ["**" + fact.area[0].toUpperCase() + fact.area.slice(1) + "**"];
    for (const [state, label] of labels) {
      const values = groups.get(state);
      if (values) lines.push("- " + label + " — " + values.join(", ") + ".");
    }
    sections.push(lines.join("\n"));
  }
  return sections.join("\n\n");
}

export function capabilityAnswer(
  task: string,
  evidence: CapabilityEvidence[],
  hasTool: (name: string) => boolean,
): string | undefined {
  if (
    !evidence.length ||
    /\b(?:json|yaml|format|only|exactly|table|tokens?|context|usage|time|version|latency|cost|why|troubleshoot|fix|steps?|how (?:to|do|can) I)\b/i.test(
      task,
    )
  )
    return;
  if (evidence.length > 1 && /\b(?:compare|settings|configured|set up|status)\b/i.test(task)) {
    const summary = compareSettings(evidence);
    if (summary) return summary;
  }
  const lines: string[] = [];
  let hasWeb = false;
  let hasMemory = false;
  let usableWeb = false;
  for (const fact of evidence) {
    if (fact.kind === "session") {
      lines.push("The current model is " + fact.model + ".");
      continue;
    }
    if (fact.kind === "delegation") {
      const canSpawn = hasTool("sessions_spawn");
      const targets = fact.configured;
      if (!targets.length)
        lines.push("No other agents are available for delegation in this session.");
      else lines.push("The delegation list includes " + targets.join(", ") + ".");
      if (!canSpawn) lines.push("This agent cannot start a delegated session.");
      if (/\b(?:split|divide|across)\b/i.test(task))
        lines.push(
          canSpawn && targets.length
            ? "Independent parts of the work could be split across agents."
            : "Keep the work in this chat.",
        );
      continue;
    }
    if (!["memory", "tools"].includes(fact.area)) return;
    const parts = fact.parts;
    const status = (name: string, tool?: string) => {
      const item = parts.find((p) => p.part === name);
      if (!item || !["on", "off", "blocked", "paused", "recording"].includes(item.state)) return;
      const present = tool && hasTool(tool);
      const label = name[0].toUpperCase() + name.slice(1);
      const enabled = item.state === "on";
      const state =
        item.state === "blocked" ? "switched on but blocked by a missing prerequisite" : item.state;
      let line = label + " is " + state + ".";
      if (tool && !present) line += " The tool is unavailable to this agent.";
      else if (present && enabled) line += " This agent has access to the tool.";
      else if (present) line += " This agent has the tool, but it is not ready for use.";
      if (item.nextTurn && item.nextTurn !== item.state) line += " A different setting is pending.";
      lines.push(line);
      return Boolean(present && enabled);
    };
    if (fact.area === "tools") {
      // Generic tool inventories and other capabilities need the full answer.
      if (!/\b(?:web|browser)\b/i.test(task) || /\b(?:monitor|monitors|plugins?)\b/i.test(task))
        return;
      const broad = /\bweb\b(?! search| fetch)/i.test(task);
      for (const [name, tool] of webTools) {
        if (!broad && !task.toLowerCase().includes(name)) continue;
        const access = status(name, tool);
        if (access === undefined) return;
        hasWeb = true;
        usableWeb ||= access;
      }
    } else {
      if (
        status("conversation memory") === undefined ||
        status("memory search", "memory_search") === undefined
      )
        return;
      hasMemory = true;
    }
  }
  if (!hasWeb && !evidence.some((e) => e.kind === "delegation")) return;
  if (hasMemory) {
    if (!hasWeb) return;
    lines.push("Memory settings alone cannot guarantee that every result will be retained.");
  }
  if (hasWeb && /\b(?:research|recommend)\b/i.test(task))
    lines.push(
      usableWeb
        ? "Check the available sources and keep a copy of important findings."
        : "For research, share the source material here or use a session with web access.",
    );
  return lines.join("\n");
}
