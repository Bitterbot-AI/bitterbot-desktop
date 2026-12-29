import { createHash } from "node:crypto";
import {
  DecisionEvidenceSchema,
  type EvidenceBinding,
  type ServiceSource,
} from "./decision-evidence-contract.js";

// Parse requests rather than general prose. A candidate is a typed suggestion,
// never a URL, script, instruction extracted from a tool response or grant.
export type Intent = {
  label: string;
  rule: string;
  binding: EvidenceBinding;
  /** An operator-supplied binding must still be configured at execution. */
  configured: boolean;
  repo?: string;
};
export function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

const repoPattern = "[a-z0-9][a-z0-9-]{0,38}/[a-z0-9][a-z0-9_.-]{0,99}";
const target = "(pr|pull request|issue)\\s*#?([1-9][0-9]{0,8})";
const status = "(merged|merge|open|closed|draft)";
const lead = "(?:(?:is|has|did|was|check|whether) )?";
const link = new RegExp(
  "^" +
    lead +
    "(?:https://)?github\\.com/(" +
    repoPattern +
    ")/(pull|issues)/([1-9][0-9]{0,8}) (?:is )?" +
    status +
    "$",
);
const first = new RegExp(
  "^" +
    lead +
    "(?:github )?(?:(" +
    repoPattern +
    ") )?" +
    target +
    "(?: (?:in|on|for) (" +
    repoPattern +
    "))? (?:is |has |been )?" +
    status +
    "$",
);
const pkg =
  /^(?:is |check )?(?:npm[: ]+)(@?[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)?)@([0-9]+\.[0-9]+\.[0-9]+(?:[-+][a-z0-9.-]+)?) (?:the )?latest(?: version)?$/;
type Part = { label: string; source: ServiceSource; repo?: string };

function part(text: string, index: number, context?: string): Part | undefined {
  const signal = "condition_" + index;
  const common = {
    id: "service-" + index,
    signal,
    mirror: { id: "observed-" + index, trustSeconds: 10, maxAgeSeconds: 30 },
  };
  const npm = pkg.exec(text);
  if (npm) {
    if (npm[1].startsWith("@") !== npm[1].includes("/")) return;
    return {
      label: "npm " + npm[1] + " latest version equals " + npm[2],
      source: { ...common, kind: "npm_latest", package: npm[1], version: npm[2] },
    };
  }
  const url = link.exec(text);
  const match = url
    ? [text, url[1], url[2] === "pull" ? "pr" : "issue", url[3], "", url[4]]
    : first.exec(text);
  if (!match || (match[1] && match[4])) return;
  const repo = match[1] || match[4] || context;
  if (!repo || repo.endsWith(".") || repo.includes("..")) return;
  const [owner, project] = repo.split("/");
  const number = Number(match[3]);
  const test = match[5] === "merge" ? "merged" : match[5];
  const base = { ...common, owner, repo: project, number };
  if (match[2] === "issue") {
    if (test !== "open" && test !== "closed") return;
    return {
      repo,
      label: repo + " issue #" + number + " is " + test,
      source: { ...base, kind: "github_issue", test },
    };
  }
  if (test !== "open" && test !== "merged" && test !== "draft") return;
  return {
    repo,
    label: repo + " PR #" + number + " is " + test,
    source: { ...base, kind: "github_pull", test },
  };
}

export function normalizeRequest(raw: string) {
  // Trim a single terminal question mark/period, never strip quotes, code,
  // extra instructions or a second sentence to force a match.
  if (raw.length > 420 || /[\r\n]/.test(raw)) return "";
  return raw
    .trim()
    .replace(/[?.]$/, "")
    .replace(/\s+/g, " ")
    .replace(/^(?:please |can you |could you )/i, "")
    .trim();
}

export function recognizeDecision(
  text: string,
  agentId: string,
  bindings: EvidenceBinding[],
  followupRepo?: string,
): Intent | undefined {
  const input = normalizeRequest(text);
  if (!input) return;
  const named = /^(?:check|run) ([a-z][a-z0-9_-]{0,43})$/i.exec(input);
  if (named) {
    const binding = bindings.find(
      (b) => b.agentId === agentId && b.key === "preference.decision." + named[1].toLowerCase(),
    );
    if (
      binding &&
      binding.sources.length &&
      binding.sources.every((s) => s.kind !== "snapshot" && s.kind !== "google_sheets") &&
      (binding.mirrorCaseId || !binding.sources.some((s) => "mirror" in s && s.mirror))
    ) {
      return {
        label: binding.key.slice("preference.decision.".length),
        binding,
        rule: "",
        configured: true,
      };
    }
  }
  // Never lowercase a package version or a potentially case-sensitive npm name.
  const value = input.includes("@")
    ? input.replace(/^(?:is |check )?npm/i, "npm")
    : input.toLowerCase();
  const segments = value.split(/ (and|or) /);
  if (segments.length !== 1 && segments.length !== 3) return;
  const follow = /^(?:and |what about |how about )(.+)$/.exec(segments[0]);
  const a = part(follow?.[1] ?? segments[0], 1, follow ? followupRepo : undefined);
  if (!a) return;
  const b = segments.length > 1 ? part(segments[2], 2, a.repo) : undefined;
  if (segments.length > 1 && (!b || a.label === b.label)) return;
  const rule = b
    ? "condition_1 " + (segments[1] === "and" ? "&" : "|") + " condition_2"
    : "condition_1";
  const label = b ? a.label + " " + segments[1] + " " + b.label : a.label;
  const id = fingerprint([agentId, label, rule]).slice(0, 20);
  const parsed = DecisionEvidenceSchema.safeParse([
    {
      agentId,
      key: "preference.decision.check_" + id,
      mirrorCaseId: "case-" + id,
      sources: b ? [a.source, b.source] : [a.source],
    },
  ]);
  if (!parsed.success) return;
  // Unrecognized targets never inherit credentials. Only reuse an existing
  // private binding for exactly its configured, single-signal predicate.
  if (!b && a.source.kind !== "npm_latest") {
    const spec = a.source;
    for (const binding of bindings) {
      const s = binding.sources[0];
      if (
        binding.agentId === agentId &&
        binding.sources.length === 1 &&
        (spec.kind === "github_issue" || spec.kind === "github_pull") &&
        s.kind === spec.kind &&
        s.owner.toLowerCase() === spec.owner &&
        s.repo.toLowerCase() === spec.repo &&
        s.number === spec.number &&
        s.test === spec.test &&
        (!s.mirror || binding.mirrorCaseId)
      ) {
        return { binding, label, rule: s.signal, repo: a.repo, configured: true };
      }
    }
  }
  return {
    binding: parsed.data[0],
    rule,
    label,
    configured: false,
    repo: b && b.repo !== a.repo ? undefined : a.repo,
  };
}
