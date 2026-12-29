import { z } from "zod";
import { parseDecisionRule, validDecisionKey } from "./counterfactual-learning.js";

const id = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
const maxAgeSeconds = z.number().int().min(1).max(31_536_000);
const signal = z.string().refine((s) => {
  try {
    return !s.startsWith("ask_") && parseDecisionRule(s).names[0] === s;
  } catch {
    return false;
  }
}, "Expected a machine-readable decision signal");
const booleanSignal = signal.refine((s) => !/^(?:completed_drop_|total_drop_|gap_below_)/.test(s));
// Profile is a suffix within a provider-specific namespace. No arbitrary
// secret names, URLs or credentials are accepted in memory configuration.
// Do not let a second Google profile resolve another profile's refresh
// token as its bearer token via the shared environment variable suffix.
const profile = z.string().regex(/^[A-Z][A-Z0-9_]{0,31}$/);
const googleProfile = profile.refine((name) => !name.endsWith("_REFRESH"));
// The publisher must mirror this exact service predicate. Outside the
// explicit trust window its value can influence order, never the answer.
const service = {
  id,
  mirror: z
    .object({
      id,
      maxAgeSeconds,
      trustSeconds: z.number().int().min(0).max(300),
      // Learning defaults on. False is an explicit fixed window.
      learnTrust: z.boolean().optional(),
      /** Allow verified, double-read service observations to supply a missing mirror. */
      autoPublish: z.boolean().optional(),
    })
    .strict()
    .refine(
      (m) => m.trustSeconds <= m.maxAgeSeconds,
      "Mirror trust cannot exceed its planning lifetime",
    )
    .optional(),
};
const github = {
  ...service,
  signal: booleanSignal,
  profile: profile.optional(),
  owner: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}$/),
  repo: z
    .string()
    .regex(/^[a-zA-Z0-9_.-]{1,100}$/)
    .refine((s) => s !== "." && s !== ".."),
  number: z.number().int().positive().safe(),
};
const remote = [
  z
    .object({ ...github, kind: z.literal("github_issue"), test: z.enum(["open", "closed"]) })
    .strict(),
  z
    .object({
      ...github,
      kind: z.literal("github_pull"),
      test: z.enum(["open", "merged", "draft"]),
    })
    .strict(),
  z
    .object({
      ...service,
      kind: z.literal("npm_latest"),
      maxAgeSeconds: z.number().int().min(1).max(300).optional(),
      signal: booleanSignal,
      package: z
        .string()
        .max(214)
        .regex(/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/),
      version: z
        .string()
        .max(128)
        .regex(/^\d+\.\d+\.\d+(?:[-+][0-9a-zA-Z.+-]+)?$/),
    })
    .strict(),
  z
    .object({
      ...service,
      kind: z.literal("gmail_label"),
      profile: googleProfile,
      signal: booleanSignal,
      account: z.string().max(254).email(),
      messageId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
      label: z.enum(["UNREAD", "STARRED", "INBOX", "IMPORTANT", "TRASH"]),
    })
    .strict(),
  z
    .object({
      ...service,
      kind: z.literal("google_calendar"),
      profile: googleProfile,
      calendarId: z.string().max(254).email(),
      signal: signal.refine((s) => s.startsWith("gap_below_")),
    })
    .strict(),
  z
    .object({
      ...service,
      kind: z.literal("google_sheets"),
      profile: googleProfile,
      spreadsheetId: z.string().regex(/^[a-zA-Z0-9_-]{10,160}$/),
      sheet: z
        .string()
        .min(1)
        .max(100)
        .regex(/^[\p{L}\p{N} _.-]+$/u),
      row: z.number().int().min(1).max(10000000),
      signal: signal.refine((s) => !s.startsWith("gap_below_")),
    })
    .strict(),
  z
    .object({
      ...service,
      kind: z.literal("slack_reaction"),
      profile,
      signal: booleanSignal,
      channel: z.string().regex(/^[CGD][A-Z0-9]{5,31}$/),
      timestamp: z.string().regex(/^\d{9,13}\.\d{6}$/),
      reaction: z.string().regex(/^[a-z0-9_+-]{1,80}$/),
    })
    .strict(),
  z
    .object({
      ...service,
      kind: z.literal("notion_checkbox"),
      profile,
      signal: booleanSignal,
      pageId: z.string().uuid(),
      property: z.string().trim().min(1).max(128),
    })
    .strict(),
] as const;
export type ServiceSource = z.infer<(typeof remote)[number]>;
const source = z.discriminatedUnion("kind", [
  ...remote,
  z
    .object({
      kind: z.literal("snapshot"),
      id,
      signals: z.array(signal).min(1).max(6),
      maxAgeSeconds,
    })
    .strict(),
  z
    .object({
      kind: z.literal("pin"),
      id,
      signal: booleanSignal,
      maxAgeSeconds,
      factKey: z
        .string()
        .regex(/^[a-z0-9][a-z0-9._-]{1,63}$/)
        .refine((k) => !k.startsWith("preference.decision.")),
    })
    .strict(),
  z
    .object({
      kind: z.literal("task"),
      id,
      signal: booleanSignal,
      taskId: z.string().min(1).max(128),
      status: z.enum([
        "pending",
        "planning",
        "running",
        "waiting_external",
        "judging",
        "completed",
        "failed",
        "stopped",
      ]),
    })
    .strict(),
]);
export type EvidenceSource = z.infer<typeof source>;
export function isServiceSource(s: EvidenceSource): s is ServiceSource {
  return s.kind !== "pin" && s.kind !== "snapshot" && s.kind !== "task";
}
export function learnsEvidenceTrust(source: ServiceSource) {
  return (
    source.kind !== "google_calendar" &&
    !!source.mirror?.trustSeconds &&
    source.mirror.learnTrust !== false
  );
}
export function hasEvidenceBatch(s: EvidenceSource) {
  return s.kind === "snapshot" || s.kind === "google_sheets";
}
export function requiresEvidenceCase(s: EvidenceSource) {
  return hasEvidenceBatch(s) || (isServiceSource(s) && !!s.mirror);
}
export function sourceSignals(s: EvidenceSource) {
  return s.kind === "snapshot" ? s.signals : [s.signal];
}

export const evidenceCaseId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/);
const binding = z
  .object({
    agentId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
    key: z.string().refine(validDecisionKey),
    mirrorCaseId: evidenceCaseId.optional(),
    maxReads: z.number().int().min(1).max(6).optional(),
    sources: z.array(source).min(1).max(6),
  })
  .strict()
  .refine((value) => {
    const ids = value.sources.flatMap((s) =>
      isServiceSource(s) && s.mirror ? [s.id, s.mirror.id] : [s.id],
    );
    const signals = value.sources.flatMap(sourceSignals);
    return (
      new Set(ids).size === ids.length &&
      new Set(signals).size === signals.length &&
      signals.length <= 6
    );
  }, "Each source and signal must have one binding per decision")
  .refine(
    (b) =>
      !b.mirrorCaseId ||
      (b.sources.some(requiresEvidenceCase) && !b.sources.some(hasEvidenceBatch)),
    "A fixed mirror case requires a mirror without Sheets or stand-alone reports",
  );
export const DecisionEvidenceSchema = z
  .array(binding)
  .max(48)
  .refine(
    (bindings) => new Set(bindings.map((b) => b.agentId + "/" + b.key)).size === bindings.length,
    "Duplicate agent and decision key",
  );
export type EvidenceBinding = z.infer<typeof binding>;
export function needsCallerCase(binding: EvidenceBinding) {
  return !binding.mirrorCaseId && binding.sources.some(requiresEvidenceCase);
}
