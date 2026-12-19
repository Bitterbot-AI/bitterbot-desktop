import { createHash } from "node:crypto";
/**
 * Zero-Trust Skill Ingestion Pipeline
 *
 * Verifies, validates, and optionally ingests skills arriving via Gossipsub.
 * Policies: "auto" (accept if valid), "review" (quarantine), "deny" (reject all).
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { BitterbotConfig } from "../../config/config.js";
import { createSubsystemLogger } from "../../logging/subsystem.js";
import { STRATEGY_PACKET_MARKER } from "../../memory/learning-strategy-peer.js";
import { LEARNING_PACKET_MARKER } from "../../memory/procedural-learning-peer.js";
import { parseSkillMarkdown } from "../../memory/skill-curator-judge.js";
import {
  type ApplicabilityFit,
  assessApplicabilityFit,
  type ReceiverFacts,
} from "../../memory/skill-evolution/applicability-profile.js";
import {
  bindingMismatch,
  type EvolutionProvenanceRecord,
  type EvolutionRetractionRecord,
  parseProvenanceTrailer,
  parseRetractionTrailer,
} from "../../memory/skill-evolution/provenance-trailer.js";
import {
  type InjectionScanResult,
  type InjectionSeverity,
  scanSkillForInjection,
  shouldForceQuarantine,
} from "../../security/skill-injection-scanner.js";
import { hasBinary, resolveRuntimePlatform } from "../../shared/config-eval.js";
import { CONFIG_DIR } from "../../utils.js";
import { resolveAgentModelPrimary, resolveDefaultAgentId } from "../agent-scope.js";
import {
  checkDescriptionContract,
  type DescriptionContractIssue,
  describeContractIssues,
} from "./description-contract.js";
import {
  findDescriptionOverlap,
  type LiveSkillIndexEntry,
  listLiveSkillIndex,
} from "./description-overlap.js";
import { verifySkillSignature as verifySignature } from "./envelope-validation.js";
import { appendImpactEntry, resolveWikiDir } from "./impact-trail.js";
import { SELF_LOOPBACK_REASON } from "./ingest-stats.js";
import { peerStageCollision, stagePeerSkill } from "./peer-staging.js";
import { bumpSkillsSnapshotVersion, getSkillsSnapshotVersion } from "./refresh.js";
import { archiveVersion, resolveStorageRoots } from "./skill-storage.js";
import { declarations } from "./version-review.js";

const log = createSubsystemLogger("skills/ingest");

/**
 * Atomic write for quarantine artifacts. Gossip re-broadcasts the same skill
 * repeatedly and two deliveries can ingest the same name concurrently; plain
 * writeFile interleaves the two writers and the loser's tail survives past
 * the winner's EOF ("...false\n}se\n}") — 28 of 31 quarantine envelopes on
 * the pilot node were corrupted this way and rendered as "Incomplete
 * download". rename() is atomic, so concurrent writers now leave exactly one
 * intact winner.
 */
async function atomicWriteFile(filePath: string, content: string): Promise<void> {
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    await fs.writeFile(tmp, content, "utf-8");
    await fs.rename(tmp, filePath);
  } catch (err) {
    try {
      await fs.unlink(tmp);
    } catch {
      // ignore
    }
    throw err;
  }
}

/**
 * Parse an envelope JSON, salvaging legacy files corrupted by the concurrent
 * write bug above: their content is one valid JSON object with garbage
 * appended, so cutting at the first balanced close brace recovers it.
 */
export function parseEnvelopeJson(raw: string): SkillEnvelope | undefined {
  try {
    return JSON.parse(raw) as SkillEnvelope;
  } catch {
    // Salvage: cut at the first top-level balanced brace.
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        escaped = inString;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) {
        continue;
      }
      if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          try {
            return JSON.parse(raw.slice(0, i + 1)) as SkillEnvelope;
          } catch {
            return undefined;
          }
        }
      }
    }
    return undefined;
  }
}

export type SkillEnvelope = {
  version: number;
  skill_md: string; // base64
  name: string;
  author_peer_id: string;
  author_pubkey: string; // base64
  signature: string; // base64
  timestamp: number;
  content_hash: string; // sha256 hex
  // Versioning (Phase 6 — optional, backward-compatible)
  stable_skill_id?: string;
  skill_version?: number;
  previous_content_hash?: string;
  tags?: string[];
  category?: string;
  // Management verification (Phase 3)
  management_signature?: string;
  management_pubkey?: string;
  /** Unix ms expiration for auto-generated skills (PLAN-10 Skill Seekers TTL). */
  expires_at?: number;
  /** Free-form provenance metadata (e.g. marketplace_opportunity, source_url). */
  provenance?: Record<string, unknown>;
};

export type IngestResult = {
  proceduralCandidate?: boolean;
  ok: boolean;
  /**
   * `retracted`: PLAN-45 Phase 3.4, a signed retraction stub was applied (never stored as a skill).
   * `staged`: PLAN-45 4.2, admitted to the local validation gate (not live until it passes).
   */
  action: "accepted" | "quarantined" | "rejected" | "retracted" | "staged";
  skillName?: string;
  skillPath?: string;
  reason?: string;
};

type RateState = {
  count: number;
  windowStart: number;
};

const peerRates = new Map<string, RateState>();
const seenHashes = new Set<string>();
const MAX_SEEN_HASHES = 10_000;

/**
 * Rejections that are final for these bytes FROM THIS AUTHOR, keyed by
 * author pubkey + content hash, so an exact re-broadcast short-circuits instead
 * of re-running the pipeline and re-penalizing the sender. Keyed by author on
 * purpose: a hash-only memory would let bytes rejected for one sender (say, a
 * signed trailer lifted onto another node's envelope) block the genuine author.
 * Only recorded AFTER the signature and content hash verified.
 */
const rejectedEnvelopes = new Set<string>();
const MAX_REJECTED_ENVELOPES = 10_000;

function rejectionKey(envelope: SkillEnvelope): string {
  return `${envelope.author_pubkey}\u0000${envelope.content_hash}`;
}

function rememberRejection(envelope: SkillEnvelope): void {
  if (rejectedEnvelopes.size >= MAX_REJECTED_ENVELOPES) {
    rejectedEnvelopes.clear();
  }
  rejectedEnvelopes.add(rejectionKey(envelope));
}

/**
 * Legacy dream crystals already rejected, keyed by author + skill name. The
 * legacy publisher re-sends the SAME crystal with different bytes (its current
 * text) every broadcast, so the content-hash dedupe never matches: one peer's
 * 5 crystals arrived 314 times, each counted as a fresh rejection. The first
 * copy is recorded (one receipt, one rejection); later copies are dropped
 * without touching reputation.
 */
const rejectedLegacyCrystals = new Set<string>();
const MAX_REJECTED_LEGACY = 10_000;

export async function ingestSkill(params: {
  envelope: SkillEnvelope;
  config: BitterbotConfig;
  workspaceDir?: string;
  /**
   * Where this skill came from. "peer" (default) is the zero-trust gossip
   * receive path that skills-incoming/ is specced for. "external-scrape" is
   * the node's OWN research output (skill-seekers harvesting a GitHub repo) —
   * a local artifact, NOT a peer skill, so it is accepted directly rather than
   * laundered through the peer quarantine under a synthetic peer id. The origin
   * is also recorded so the review UI can label local vs peer content honestly.
   */
  origin?: "peer" | "external-scrape";
  /**
   * Our own skill-publish pubkey. When set, a "peer" skill whose author_pubkey
   * matches it is dropped as self-loopback (a crystal we broadcast came back to
   * us over gossip) instead of being quarantined as if a stranger sent it.
   */
  ownPublishPubkey?: string;
  reputationManager?: {
    getTrustLevel(pubkey: string): string;
    recordSkillReceived(pubkey: string, peerId: string): void;
    recordIngestionResult(pubkey: string, accepted: boolean): void;
    recordInjectionFlag?(pubkey: string, severity: InjectionSeverity): void;
  };
  /** PLAN-58: override this node's facts for the applicability fit (tests). */
  receiverFacts?: ReceiverFacts;
  /** Override system-event sink for tests; production uses the real queue. */
  notifyQuarantine?: (message: string) => void;
}): Promise<IngestResult> {
  const { envelope, config } = params;
  const origin = params.origin ?? "peer";
  // PLAN-45 Phase 0: "external-scrape" (Skill Seekers harvest) used to count
  // as local origin and accept straight into skills/, bypassing the review
  // policy, the routing hold and the synthetic peer's trust level, while the
  // adapter's docs promised quarantine. Scraped content is untrusted input
  // like any peer skill: the origin is kept as a provenance label only.
  const p2pConfig = config.skills?.p2p;
  const policy = p2pConfig?.ingestPolicy ?? "review";

  // Self-loopback guard: a crystal this node published can be delivered back to
  // it over gossip. Dropping it here stops the node from quarantining its own
  // output as an anonymous inbound peer skill (a source of the "received from
  // unknown peer" clutter).
  if (params.ownPublishPubkey && envelope.author_pubkey === params.ownPublishPubkey) {
    return { ok: false, action: "rejected", reason: SELF_LOOPBACK_REASON };
  }

  // Policy: deny all (peer skills and scraped harvests alike).
  if (policy === "deny") {
    return { ok: false, action: "rejected", reason: "ingestion policy is deny" };
  }

  // 1. Verify Ed25519 signature
  if (!verifySignature(envelope)) {
    log.warn(`Rejected skill from ${envelope.author_peer_id}: invalid signature`);
    return { ok: false, action: "rejected", reason: "invalid Ed25519 signature" };
  }

  // 2. Verify content hash
  const skillBytes = Buffer.from(envelope.skill_md, "base64");
  const computedHash = createHash("sha256").update(skillBytes).digest("hex");
  if (computedHash !== envelope.content_hash) {
    log.warn(`Rejected skill from ${envelope.author_peer_id}: content hash mismatch`);
    return { ok: false, action: "rejected", reason: "content hash mismatch" };
  }

  // 2a. An exact repeat of bytes this author already had rejected: drop it
  // quietly, without another reputation hit.
  if (rejectedEnvelopes.has(rejectionKey(envelope))) {
    return { ok: false, action: "rejected", reason: "repeat of a rejected skill" };
  }

  // 2b. PLAN-45 Phase 3.4: bytes the author retracted stay retracted (a
  // fresh envelope has a fresh timestamp/signature, the same hash).
  if (await isRetracted(envelope.author_pubkey, envelope.content_hash)) {
    rememberRejection(envelope);
    return { ok: false, action: "rejected", reason: "retracted by its author" };
  }

  // 3. Content-hash dedup
  if (seenHashes.has(envelope.content_hash)) {
    return { ok: false, action: "rejected", reason: "duplicate content hash" };
  }

  // 3b. PLAN-42 quality doctrine: unvalidated machine-generated crystals from
  // the legacy auto-publish pipeline (UUID-named "Dream-generated skill
  // crystal" envelopes) are rejected at the door instead of cluttering the
  // review queue — 28 of them sat in this node's quarantine as junk. A
  // wiki-evolution provenance trailer marks a skill that passed a validation
  // gate somewhere; those still quarantine for local review. Kill switch:
  // skills.p2p.rejectLegacyCrystals=false restores the old behavior.
  if (p2pConfig?.rejectLegacyCrystals !== false) {
    const md = Buffer.from(envelope.skill_md, "base64").toString("utf-8");
    const looksLikeLegacyCrystal =
      /^description:\s*Dream-generated skill crystal\s*$/m.test(md) || /\bcrystal_id:/.test(md);
    // PLAN-45 Phase 0: evidence means a PARSED trailer with an accepted
    // verdict, not the marker text (a bare substring exempted anything).
    const hasValidationEvidence = parseProvenanceTrailer(md) !== null;
    if (looksLikeLegacyCrystal && !hasValidationEvidence) {
      // Keyed by author + name (not bytes): the legacy publisher changes the
      // bytes every broadcast. No byte memory here, so flipping the kill
      // switch takes effect for the next copy.
      const legacyKey = `${envelope.author_pubkey}\u0000${normalizeSkillName(envelope.name)}`;
      if (rejectedLegacyCrystals.has(legacyKey)) {
        return { ok: false, action: "rejected", reason: "legacy dream crystal (repeat)" };
      }
      // Rate-limit before writing reputation rows: keys are free, so first
      // copies from throwaway keys must not grow the DB at mesh speed.
      if (!checkRateLimit(envelope.author_peer_id, p2pConfig?.maxIngestedPerHour ?? 20)) {
        return { ok: false, action: "rejected", reason: "rate limit exceeded" };
      }
      if (rejectedLegacyCrystals.size >= MAX_REJECTED_LEGACY) {
        rejectedLegacyCrystals.clear();
      }
      rejectedLegacyCrystals.add(legacyKey);
      log.info(
        `Rejected legacy unvalidated dream crystal "${envelope.name}" from ${envelope.author_peer_id} (later copies are ignored)`,
      );
      // Record the receipt with the rejection so rejections never outnumber receipts.
      params.reputationManager?.recordSkillReceived(
        envelope.author_pubkey,
        envelope.author_peer_id,
      );
      params.reputationManager?.recordIngestionResult(envelope.author_pubkey, false);
      return { ok: false, action: "rejected", reason: "legacy unvalidated dream crystal" };
    }
  }

  // 3c. PLAN-45 Phase 3.4: a signed RETRACTION rides the same verb. It is
  // bound to the original by author pubkey + content hash (the signature
  // covers the stub, and only the original key's copies match), never
  // stored as a skill, and remembered so a republish of the same bytes by
  // the same key is refused. It runs BEFORE the rate limit (adversarial
  // 3-9): the one message that must land after a publish burst.
  const skillContent = skillBytes.toString("utf-8");
  const proceduralCandidate =
    skillContent.includes(LEARNING_PACKET_MARKER) || skillContent.includes(STRATEGY_PACKET_MARKER);
  const retraction = parseRetractionTrailer(skillContent);
  if (retraction) {
    if (seenHashes.size >= MAX_SEEN_HASHES) {
      seenHashes.clear();
    }
    seenHashes.add(envelope.content_hash);
    if (await isRetracted(envelope.author_pubkey, retraction.contentSha256)) {
      return {
        ok: true,
        action: "retracted",
        skillName: normalizeSkillName(retraction.name),
        reason: "already applied",
      };
    }
    return applyPeerRetraction({ envelope, retraction, config });
  }

  // 4. Rate limiting
  const maxPerHour = p2pConfig?.maxIngestedPerHour ?? 20;
  if (!checkRateLimit(envelope.author_peer_id, maxPerHour)) {
    return { ok: false, action: "rejected", reason: "rate limit exceeded" };
  }

  // 5. Parse and validate SKILL.md
  if (!validateSkillContent(skillContent)) {
    rememberRejection(envelope);
    return { ok: false, action: "rejected", reason: "invalid SKILL.md structure" };
  }
  // Sender's validation claim, parsed once and carried on the envelope for
  // the review list and the receiver re-gate (PLAN-45 Phase 4). Null when
  // absent or malformed; never a reason to skip local review.
  const evolutionProvenance = parseProvenanceTrailer(skillContent);
  // PLAN-45 4.4: a SIGNED trailer must belong to this envelope: the device
  // key named this node key and described this body. A lifted trailer is a
  // reject, not a review item.
  if (evolutionProvenance) {
    const mismatch = bindingMismatch(evolutionProvenance, envelope, skillContent);
    if (mismatch) {
      log.warn(`Rejected skill from ${envelope.author_peer_id}: ${mismatch}`);
      params.reputationManager?.recordIngestionResult(envelope.author_pubkey, false);
      // Not remembered: the mismatch can come from the unsigned envelope name,
      // so a relay could rename a genuine author's bytes and get them blocked.
      return { ok: false, action: "rejected", reason: mismatch };
    }
  }

  // PLAN-58: this node's fit against the sender's applicability profile.
  // Display + evaluation order + canary strictness only; never admission.
  const applicabilityFit = assessApplicabilityFit(
    evolutionProvenance?.applicability ?? null,
    params.receiverFacts ?? receiverFactsFromConfig(params.config),
  );

  // 5b. Injection scan (PLAN-13 Phase A).
  // Runs on the decoded bytes to catch adversarial content from a signed-but-
  // malicious peer. A `critical` severity force-quarantines regardless of the
  // configured policy or the publisher's trust level, on the grounds that we
  // cannot solve content-layer attacks at the transport layer.
  const scannerMode = p2pConfig?.injectionScanner ?? "regex";
  const scanResult: InjectionScanResult | null =
    scannerMode === "off" ? null : scanSkillForInjection(skillContent);
  const forceQuarantine = scanResult ? shouldForceQuarantine(scanResult.severity) : false;
  if (scanResult && scanResult.severity !== "ok") {
    log.warn(
      `Skill from ${envelope.author_peer_id} flagged by injection scan: ${scanResult.reason}`,
    );
    params.reputationManager?.recordInjectionFlag?.(envelope.author_pubkey, scanResult.severity);
  }

  // 6. Check existing skills for content-hash dedup
  const existingSkillsDir = path.join(CONFIG_DIR, "skills");
  if (await skillExistsWithHash(existingSkillsDir, envelope.content_hash)) {
    // Not remembered: it depends on local state (the user may delete the skill).
    return { ok: false, action: "rejected", reason: "skill already exists" };
  }
  // 6b. PLAN-45 4.4: version-bound trust. A name already bound to another
  // author's key is not up for grabs (name squat); a new version from the
  // SAME author is a fresh review + re-gate, never a silent overwrite; an
  // envelope older than the version we hold is a downgrade replay.
  const quarantineRoot = p2pConfig?.quarantineDir ?? path.join(CONFIG_DIR, "skills-incoming");
  const collision = await nameCollision({
    name: normalizeSkillName(envelope.name),
    envelope,
    liveRoot: existingSkillsDir,
    quarantineDir: quarantineRoot,
    stagingRoot: resolveStorageRoots().stagingRoot,
  });
  if (collision) {
    log.warn(`Rejected skill "${envelope.name}" from ${envelope.author_peer_id}: ${collision}`);
    return { ok: false, action: "rejected", reason: collision };
  }

  // Record this hash (cap at MAX_SEEN_HASHES to prevent unbounded growth)
  if (seenHashes.size >= MAX_SEEN_HASHES) {
    seenHashes.clear();
  }
  seenHashes.add(envelope.content_hash);

  // 7. Check trust: supports both legacy trustList and graduated reputation (Phase 4)
  const trustList = p2pConfig?.trustList ?? [];
  const isTrusted = trustList.includes(envelope.author_pubkey);

  // Graduated trust: check for PeerReputationManager via optional reputationManager param
  // If available, use trust level; otherwise fall back to binary trust list
  const trustLevel = params.reputationManager
    ? params.reputationManager.getTrustLevel(envelope.author_pubkey)
    : isTrusted
      ? "verified"
      : "untrusted";

  const isAutoAccepted = trustLevel === "trusted" || trustLevel === "verified";

  // Record in reputation system if available
  params.reputationManager?.recordSkillReceived(envelope.author_pubkey, envelope.author_peer_id);

  // 7b. PLAN-44 Phase 5b: the description contract and the overlap check
  // at ingest, AFTER dedupe and existence (a rejected skill pays nothing).
  // The receiving agent finds a skill ONLY through its description in the
  // runtime index, and opens one only when exactly one description
  // applies. A peer skill whose description cannot route, or collides with
  // a local skill's, is held for review with the reason on the envelope.
  const routing = await assessRouting(envelope.name, skillContent);
  const routingHold = routing.contractIssues.length > 0 || routing.overlap !== null;
  if (routing.contractIssues.length > 0 || routing.overlap) {
    log.warn(
      `Skill ${normalizeSkillName(envelope.name)} (${envelope.author_peer_id}): ${describeRouting(routing)}${routingHold ? "; held for review" : ""}`,
    );
  }

  // 8. Determine destination based on origin, policy, trust level, and scan.
  // `forceQuarantine` overrides accept when the scanner returns critical — the
  // injection scan still guards even our own scraped content. A skill is
  // accepted directly when it is local-origin (our own research) OR a trusted
  // peer under `auto` policy; everything else is held for review.
  const acceptDirectly =
    !proceduralCandidate && !forceQuarantine && !routingHold && policy === "auto" && isAutoAccepted;
  if (acceptDirectly) {
    // PLAN-45 4.2 (D-8): "auto" skips quarantine REVIEW, never the gate. A
    // trusted peer's skill lands in staging for the local validation gate;
    // it serves only after it passes (canary -> stable).
    const skillName = normalizeSkillName(envelope.name);
    const staged = await stagePeerSkill({
      name: skillName,
      content: skillContent,
      provenance: {
        ...envelope,
        origin,
        ingested_at: Date.now(),
        injection_scan: scanResult ?? undefined,
        routing,
        evolution_provenance: evolutionProvenance ?? undefined,
        applicability_fit: applicabilityFit,
      },
      trailer: evolutionProvenance,
      applicabilityFit,
      reason: `auto-accepted from trusted peer ${envelope.author_peer_id}`,
    });
    log.info(
      `Staged skill (${origin}) for the local gate: ${skillName} from ${envelope.author_peer_id}`,
    );
    params.reputationManager?.recordIngestionResult(envelope.author_pubkey, true);
    return { ok: true, action: "staged", skillName, skillPath: staged.stagingPath };
  }

  // Quarantine: write to skills-incoming directory.
  // We land here for any of: review/deny policy, untrusted publisher under auto,
  // or `forceQuarantine === true` because the injection scan flagged critical.
  const quarantineDir = p2pConfig?.quarantineDir ?? path.join(CONFIG_DIR, "skills-incoming");
  const skillName = normalizeSkillName(envelope.name);
  const incomingDir = path.join(quarantineDir, skillName);
  await fs.mkdir(incomingDir, { recursive: true });

  // Write the envelope BEFORE the SKILL.md: the review list keys a skill's
  // origin/peer off the envelope, so if the process is killed mid-write an
  // envelope-first order can never leave a SKILL.md with no envelope (which the
  // UI would render as "received from unknown peer"). An envelope with no
  // SKILL.md yet is a recognizably-incomplete entry, not a phantom peer.
  const envelopePath = path.join(incomingDir, ".envelope.json");
  await atomicWriteFile(
    envelopePath,
    JSON.stringify(
      {
        ...envelope,
        origin,
        injection_scan: scanResult ?? undefined,
        force_quarantined: forceQuarantine,
        routing,
        routing_hold: routingHold,
        evolution_provenance: evolutionProvenance ?? undefined,
        applicability_fit: applicabilityFit,
      },
      null,
      2,
    ),
  );
  const skillPath = path.join(incomingDir, "SKILL.md");
  await atomicWriteFile(skillPath, skillContent);

  // Reputation: a force-quarantine on a previously-trusted peer is the loud
  // signal we want to feed back into trust. Counts as a rejected ingestion.
  if (forceQuarantine) {
    params.reputationManager?.recordIngestionResult(envelope.author_pubkey, false);
  }

  // Notify the operator. Quarantined skills are invisible without this.
  const reason = forceQuarantine
    ? `injection scan ${scanResult?.severity} (${scanResult?.flags.join(", ") ?? "none"})`
    : scanResult?.severity === "medium" || scanResult?.severity === "low"
      ? `injection scan ${scanResult.severity}; trust=${trustLevel}`
      : `trust=${trustLevel}`;
  const notification =
    `Skill "${skillName}" from peer ${envelope.author_peer_id} held in quarantine ` +
    `(${reason}). Run "skills.incoming.list" to review.`;
  if (params.notifyQuarantine) {
    try {
      params.notifyQuarantine(notification);
    } catch {
      // Best-effort
    }
  } else {
    await emitQuarantineSystemEvent(notification);
  }

  log.info(`Quarantined skill: ${skillName} from ${envelope.author_peer_id} (${reason})`);
  return {
    ok: true,
    action: "quarantined",
    skillName,
    skillPath,
    ...(proceduralCandidate && !forceQuarantine ? { proceduralCandidate: true } : {}),
  };
}

/**
 * Best-effort dispatch of a quarantine notification onto the main session's
 * system-event queue. We resolve the dependencies dynamically because the
 * reputation/system-events surface is gateway-runtime; tests typically pass
 * `notifyQuarantine` directly to skip this path.
 */
async function emitQuarantineSystemEvent(message: string): Promise<void> {
  try {
    const [{ enqueueSystemEvent }, { resolveMainSessionKeyFromConfig }] = await Promise.all([
      import("../../infra/system-events.js"),
      import("../../config/sessions.js"),
    ]);
    const sessionKey = resolveMainSessionKeyFromConfig();
    if (!sessionKey) return;
    enqueueSystemEvent(message, { sessionKey });
  } catch (err) {
    log.debug(`quarantine notification skipped: ${String(err)}`);
  }
}

/**
 * Read the author pubkey from a quarantined skill's envelope so a manual
 * accept/reject can feed graduated trust. Best-effort; returns null on any
 * read/parse failure.
 */
async function readQuarantineContentHash(incomingDir: string): Promise<string | null> {
  try {
    const raw = await fs.readFile(path.join(incomingDir, ".envelope.json"), "utf-8");
    const parsed = parseEnvelopeJson(raw) as { content_hash?: unknown } | undefined;
    return typeof parsed?.content_hash === "string" ? parsed.content_hash : null;
  } catch {
    return null;
  }
}

async function readQuarantineAuthorPubkey(incomingDir: string): Promise<string | null> {
  try {
    const raw = await fs.readFile(path.join(incomingDir, ".envelope.json"), "utf-8");
    const parsed = parseEnvelopeJson(raw) as { author_pubkey?: unknown } | undefined;
    return typeof parsed?.author_pubkey === "string" ? parsed.author_pubkey : null;
  } catch {
    return null;
  }
}

/**
 * PLAN-44 Phase 3: only an ACCEPTED envelope becomes a memory chunk in the
 * skill-network bridge. Quarantined ones wait for the operator's accept
 * (skills.incoming.accept re-routes them through `readAcceptedEnvelope`).
 */
export function shouldBridgeIngest(
  result: Pick<IngestResult, "action"> | null | undefined,
): boolean {
  return result?.action === "accepted";
}

/** The envelope an accept carried into the live dir as `.provenance.json`, if any. */
export async function readAcceptedEnvelope(skillPath: string): Promise<SkillEnvelope | null> {
  try {
    const raw = await fs.readFile(path.join(path.dirname(skillPath), ".provenance.json"), "utf-8");
    const parsed = JSON.parse(raw) as SkillEnvelope;
    return parsed && typeof parsed.content_hash === "string" && typeof parsed.skill_md === "string"
      ? parsed
      : null;
  } catch {
    return null;
  }
}

export async function acceptIncomingSkill(params: {
  expectedHash?: string;
  skillName: string;
  config: BitterbotConfig;
  workspaceDir?: string;
  /** Live reputation manager so a manual accept credits the peer (F6). */
  reputationManager?: { recordIngestionResult(peerPubkey: string, accepted: boolean): void };
}): Promise<IngestResult> {
  const { skillName, config, workspaceDir, reputationManager } = params;
  const quarantineDir =
    config.skills?.p2p?.quarantineDir ?? path.join(CONFIG_DIR, "skills-incoming");
  const incomingDir = path.join(quarantineDir, skillName);
  const skillPath = path.join(incomingDir, "SKILL.md");

  try {
    const content = await fs.readFile(skillPath, "utf-8");
    if (
      params.expectedHash !== undefined &&
      createHash("sha256").update(content).digest("hex") !== params.expectedHash
    )
      return {
        ok: false,
        action: "rejected",
        reason: "The candidate changed. Review the new version.",
      };
    if (content.includes(STRATEGY_PACKET_MARKER) || content.includes(LEARNING_PACKET_MARKER)) {
      return {
        ok: false,
        action: "rejected",
        reason: "Learning packets require host import; they cannot become active filesystem skills",
      };
    }
    // Read the author pubkey BEFORE we delete the quarantine dir.
    const authorPubkey = await readQuarantineAuthorPubkey(incomingDir);
    // PLAN-44 Phase 3 (adversarial L7): the file sat in a writable review
    // dir; what gets accepted (and becomes a memory chunk under the
    // envelope's hash) must still be what the peer signed.
    const envelopeHash = await readQuarantineContentHash(incomingDir);
    if (envelopeHash) {
      const onDisk = createHash("sha256").update(Buffer.from(content, "utf-8")).digest("hex");
      if (onDisk !== envelopeHash) {
        return {
          ok: false,
          action: "rejected",
          reason:
            "quarantined SKILL.md no longer matches its envelope content hash; reject it and ask the peer to republish",
        };
      }
    }
    // PLAN-45 4.2 (D-8): an operator accept admits the skill to the LOCAL
    // validation gate; it is not live until it passes. A routing hold the
    // operator overrides is recorded on the provenance (adversarial L10).
    let provenance: Record<string, unknown> = {};
    try {
      provenance = JSON.parse(
        await fs.readFile(path.join(incomingDir, ".envelope.json"), "utf-8"),
      ) as Record<string, unknown>;
    } catch {
      provenance = {};
    }
    if (provenance.routing_hold === true) {
      provenance = {
        ...provenance,
        routing_hold: false,
        routing_hold_overridden_by: "operator",
        accepted_at: Date.now(),
      };
    }
    if (typeof provenance.author_pubkey !== "string" || !provenance.author_pubkey) {
      return {
        ok: false,
        action: "rejected",
        reason: "quarantined entry has no usable envelope (author key missing)",
      };
    }
    // An entry without a recorded hash (not a gossip envelope) binds to the
    // bytes reviewed here.
    const boundHash =
      typeof provenance.content_hash === "string"
        ? provenance.content_hash
        : createHash("sha256").update(Buffer.from(content, "utf-8")).digest("hex");
    const trailer = parseProvenanceTrailer(content);
    // PLAN-58: the fit computed at ingest travels to the stage; an entry
    // recorded before PLAN-58 (no fit on its envelope) is assessed now.
    const recordedFit = provenance.applicability_fit as ApplicabilityFit | undefined;
    const applicabilityFit =
      recordedFit && typeof recordedFit === "object" && typeof recordedFit.level === "string"
        ? recordedFit
        : assessApplicabilityFit(trailer?.applicability ?? null, receiverFactsFromConfig(config));
    const stageCollision = await peerStageCollision(undefined, skillName, provenance.author_pubkey);
    if (stageCollision) {
      return { ok: false, action: "rejected", reason: stageCollision };
    }
    const staged = await stagePeerSkill({
      name: skillName,
      content,
      provenance: {
        ...provenance,
        author_pubkey: provenance.author_pubkey,
        author_peer_id:
          typeof provenance.author_peer_id === "string" ? provenance.author_peer_id : "unknown",
        content_hash: boundHash,
        timestamp: typeof provenance.timestamp === "number" ? provenance.timestamp : 0,
        accepted_by: "operator",
        accepted_at: Date.now(),
        applicability_fit: applicabilityFit,
      },
      trailer,
      applicabilityFit,
      reason: "operator accept from quarantine",
    });
    const targetDir = path.dirname(staged.stagingPath);

    // Remove from quarantine
    await fs.rm(incomingDir, { recursive: true, force: true });

    bumpSkillsSnapshotVersion({
      workspaceDir,
      reason: "manual",
      changedPath: path.join(targetDir, "SKILL.md"),
    });

    // Credit the peer so graduated trust can eventually auto-accept them.
    // Without this the manual-review flow was a trust dead end: every peer
    // skill went to quarantine, an accept recorded nothing, skills_accepted
    // stayed 0 forever, and no peer could ever leave review (audit F6).
    if (authorPubkey && reputationManager) {
      reputationManager.recordIngestionResult(authorPubkey, true);
    }

    log.info(`Accepted incoming skill into the local gate: ${skillName}`);
    return { ok: true, action: "staged", skillName, skillPath: path.join(targetDir, "SKILL.md") };
  } catch (err) {
    return { ok: false, action: "rejected", reason: String(err) };
  }
}

export async function rejectIncomingSkill(params: {
  skillName: string;
  config: BitterbotConfig;
  /** Live reputation manager so a manual reject debits the peer (F6). */
  reputationManager?: { recordIngestionResult(peerPubkey: string, accepted: boolean): void };
}): Promise<IngestResult> {
  const { skillName, config, reputationManager } = params;
  const quarantineDir =
    config.skills?.p2p?.quarantineDir ?? path.join(CONFIG_DIR, "skills-incoming");
  const incomingDir = path.join(quarantineDir, skillName);

  try {
    const authorPubkey = await readQuarantineAuthorPubkey(incomingDir);
    await fs.rm(incomingDir, { recursive: true, force: true });
    bumpSkillsSnapshotVersion({ reason: "manual", changedPath: incomingDir });
    if (authorPubkey && reputationManager) {
      reputationManager.recordIngestionResult(authorPubkey, false);
    }
    log.info(`Rejected incoming skill: ${skillName}`);
    return { ok: true, action: "rejected", skillName };
  } catch (err) {
    return { ok: false, action: "rejected", reason: String(err) };
  }
}

/**
 * PLAN-13 Phase C: bulk-reject every quarantined skill from a single peer.
 *
 * The natural use case: an operator just learned a peer is compromised
 * and wants to drop everything that peer has staged for review without
 * clicking through each entry. Built on top of `rejectIncomingSkill` so
 * the per-skill behavior (and any future quarantine cleanup hooks) stays
 * single-sourced.
 *
 * The match is on `author_peer_id` from each envelope.json. If a skill
 * in quarantine has no envelope (corruption, partial write), it is left
 * in place — the operator can deal with it manually.
 */
export async function rejectIncomingSkillsByPeer(params: {
  authorPeerId: string;
  config: BitterbotConfig;
}): Promise<{
  ok: boolean;
  rejected: string[];
  errored: Array<{ name: string; reason: string }>;
}> {
  const { authorPeerId, config } = params;
  const incoming = await listIncomingSkills(config);
  const matches = incoming.filter((s) => s.author_peer_id === authorPeerId);

  const rejected: string[] = [];
  const errored: Array<{ name: string; reason: string }> = [];

  for (const match of matches) {
    try {
      const result = await rejectIncomingSkill({ skillName: match.name, config });
      if (result.ok) {
        rejected.push(match.name);
      } else {
        errored.push({ name: match.name, reason: result.reason ?? "rejection failed" });
      }
    } catch (err) {
      errored.push({ name: match.name, reason: String(err) });
    }
  }

  log.info(
    `Bulk-rejected ${rejected.length} skill(s) from peer ${authorPeerId}` +
      (errored.length > 0 ? ` (${errored.length} errored)` : ""),
  );

  return { ok: errored.length === 0, rejected, errored };
}

/**
 * Where an item in the review queue actually came from. The UI must not label
 * local content as "received from a peer":
 *  - "peer"           genuine inbound skill from another node (foreign pubkey)
 *  - "external-scrape" this node's own harvest (skill-seekers / agentskills.io)
 *  - "local-dream"     this node's own dream-engine crystal that looped back
 *  - "incomplete"      an envelope-less / unparseable dir (interrupted write)
 */
export type IncomingSkillOrigin = "peer" | "external-scrape" | "local-dream" | "incomplete";

/** PLAN-44 Phase 5b: why a skill would or would not route on this node. */
export interface RoutingAssessment {
  contractIssues: DescriptionContractIssue[];
  overlap: { name: string; tokens: number; containment: number; bigrams: number } | null;
}

export function describeRouting(r: RoutingAssessment): string {
  const parts: string[] = [];
  if (r.contractIssues.length > 0) {
    parts.push(`description contract: ${describeContractIssues(r.contractIssues)}`);
  }
  if (r.overlap) {
    parts.push(
      `description overlaps local skill "${r.overlap.name}" (containment ${r.overlap.containment.toFixed(2)})`,
    );
  }
  return parts.join("; ");
}

/**
 * The local live index, memoized on the skills snapshot version so a gossip
 * burst does not re-read every SKILL.md per envelope (adversarial M5).
 */
let liveIndexCache: { version: number; index: LiveSkillIndexEntry[] } | null = null;
async function cachedLiveSkillIndex(): Promise<LiveSkillIndexEntry[]> {
  const version = getSkillsSnapshotVersion();
  if (liveIndexCache && liveIndexCache.version === version) {
    return liveIndexCache.index;
  }
  const index = await listLiveSkillIndex(resolveStorageRoots());
  liveIndexCache = { version, index };
  return index;
}

/** Description-only contract (the harvest path writes owner/repo names by design) plus overlap against local routable skills. */
async function assessRouting(envelopeName: string, skillMd: string): Promise<RoutingAssessment> {
  const skillName = normalizeSkillName(envelopeName);
  const fm = (parseSkillMarkdown(skillMd)?.frontmatter ?? {}) as Record<string, unknown>;
  const fmName = typeof fm.name === "string" ? fm.name : undefined;
  const description = typeof fm.description === "string" ? fm.description : "";
  const contractIssues = checkDescriptionContract({
    skillName,
    frontmatterName: fmName,
    description,
    liveFrontmatterName: fmName ?? skillName,
  }).filter((i) => i !== "variant-suffix");
  let overlap: RoutingAssessment["overlap"] = null;
  if (contractIssues.length === 0 && description) {
    const index = await cachedLiveSkillIndex();
    const hit = findDescriptionOverlap(description, index, { excludeName: skillName });
    if (hit && index.find((e) => e.name === hit.name)?.contractCompliant) {
      overlap = {
        name: hit.name,
        tokens: hit.tokens,
        containment: hit.containment,
        bigrams: hit.bigrams,
      };
    }
  }
  return { contractIssues, overlap };
}

export type IncomingSkillSummary = {
  reviewedHash?: string;
  requested?: ReturnType<typeof declarations>;
  name: string;
  origin: IncomingSkillOrigin;
  author_peer_id?: string;
  timestamp?: number;
  description?: string;
  category?: string;
  tags?: string[];
  signatureValid?: boolean;
  injectionScan?: { severity?: InjectionSeverity; matches?: number };
  /** PLAN-44 Phase 5b: contract / overlap assessment recorded at ingest; `hold` when it kept the skill out of the live set. */
  routing?: RoutingAssessment & { hold: boolean; summary: string };
  provenance?: Record<string, unknown>;
  contentHash?: string;
  expiresAt?: number;
  /**
   * PLAN-45 4.6/5.4: the sender's validation claim, parsed and verified at
   * ingest (display only; the local gate measures). `signed` means the
   * device-key binding verified and matched this envelope.
   */
  evolutionProvenance?: {
    verdict: string;
    validatedAt: string;
    model: string | null;
    evolverModel: string | null;
    validatedOn: string[];
    singleModel: boolean;
    signed: boolean;
  };
  /**
   * PLAN-58: this node's fit against the sender's applicability profile,
   * computed at ingest. `profile` is a display subset of what the sender
   * shipped; absent when the sender shipped none.
   */
  applicability?: {
    level: ApplicabilityFit["level"];
    score: number | null;
    mismatches: string[];
    profile?: {
      models: string[];
      os: string[];
      runs: number;
      successRate: number | null;
      maxEvidenceLevel: number;
      failures: Array<{ mechanism: string; count: number }>;
    };
  };
};

/** PLAN-58: what this node knows about itself, for the applicability fit. */
export function receiverFactsFromConfig(config: BitterbotConfig): ReceiverFacts {
  let model: string | null = null;
  try {
    // The default agent's own override first, then `agents.defaults.model`
    // (string or `{ primary }`), which is where a typical install sets it.
    // Found live on 2026-10-26: the override alone was null on a stock
    // config, so every fit said "receiver model unknown".
    const raw = config.agents?.defaults?.model as { primary?: string } | string | undefined;
    const fromDefaults =
      typeof raw === "string" ? raw.trim() : typeof raw === "object" ? raw?.primary?.trim() : "";
    model = resolveAgentModelPrimary(config, resolveDefaultAgentId(config)) ?? fromDefaults ?? null;
    if (!model) {
      model = null;
    }
  } catch {
    model = null;
  }
  return {
    platform: resolveRuntimePlatform(),
    model,
    hasBinary,
    hasEnv: (name) => Boolean(process.env[name]),
  };
}

/** The synthetic peer id the skill-seekers harvester stamps on local scrapes. */
const LOCAL_SCRAPE_PEER_IDS = new Set([
  "local-skill-seekers",
  "local-skill-seek",
  "agentskills.io",
]);

function classifyIncomingOrigin(params: {
  envelope: SkillEnvelope | undefined;
  decodedSkillMd: string | undefined;
  description: string | undefined;
}): IncomingSkillOrigin {
  const { envelope, decodedSkillMd, description } = params;
  // No parseable envelope = an interrupted/corrupt write, NOT an anonymous peer.
  if (!envelope) return "incomplete";
  // Envelopes written since the origin fix carry it explicitly.
  const stamped = (envelope as unknown as { origin?: string }).origin;
  if (stamped === "external-scrape") return "external-scrape";
  if (stamped === "local-dream") return "local-dream";
  // Back-compat classification for envelopes written before the origin field.
  if (envelope.author_peer_id && LOCAL_SCRAPE_PEER_IDS.has(envelope.author_peer_id)) {
    return "external-scrape";
  }
  const md = decodedSkillMd ?? "";
  if (description === "Dream-generated skill crystal" || /\bcrystal_id:/.test(md)) {
    return "local-dream";
  }
  return "peer";
}

function extractDescriptionFromFrontmatter(content: string): string | undefined {
  if (!content.startsWith("---")) return undefined;
  const end = content.indexOf("\n---", 3);
  if (end === -1) return undefined;
  const block = content.slice(3, end);
  for (const rawLine of block.split("\n")) {
    const line = rawLine.trim();
    if (line.startsWith("description:")) {
      const value = line.slice("description:".length).trim();
      // Strip surrounding quotes if present.
      return value.replace(/^"|"$/g, "").replace(/^'|'$/g, "") || undefined;
    }
  }
  return undefined;
}

export async function listIncomingSkills(config: BitterbotConfig): Promise<IncomingSkillSummary[]> {
  const quarantineDir =
    config.skills?.p2p?.quarantineDir ?? path.join(CONFIG_DIR, "skills-incoming");
  try {
    const entries = await fs.readdir(quarantineDir, { withFileTypes: true });
    const skills: IncomingSkillSummary[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const envelopePath = path.join(quarantineDir, entry.name, ".envelope.json");
      let envelope: SkillEnvelope | undefined;
      let envelopeMeta: Record<string, unknown> | undefined;
      try {
        const raw = await fs.readFile(envelopePath, "utf-8");
        envelope = parseEnvelopeJson(raw);
        envelopeMeta = envelope as unknown as Record<string, unknown>;
      } catch {}
      let description: string | undefined;
      let decodedSkillMd: string | undefined;
      if (envelope?.skill_md) {
        try {
          decodedSkillMd = Buffer.from(envelope.skill_md, "base64").toString("utf-8");
          description = extractDescriptionFromFrontmatter(decodedSkillMd);
        } catch {}
      }
      // Fall back to reading SKILL.md directly when the envelope lacks the body
      // (e.g. an interrupted write) so we can still classify origin.
      if (!decodedSkillMd) {
        try {
          decodedSkillMd = await fs.readFile(
            path.join(quarantineDir, entry.name, "SKILL.md"),
            "utf-8",
          );
          description = description ?? extractDescriptionFromFrontmatter(decodedSkillMd);
        } catch {}
      }
      const origin = classifyIncomingOrigin({ envelope, decodedSkillMd, description });
      const injectionScan = envelopeMeta?.injection_scan as
        | { severity?: InjectionSeverity; matches?: { length?: number } | unknown[] }
        | undefined;
      const matchesLen = Array.isArray(injectionScan?.matches)
        ? injectionScan.matches.length
        : (injectionScan?.matches as { length?: number } | undefined)?.length;
      skills.push({
        name: entry.name,
        ...(decodedSkillMd
          ? {
              reviewedHash: createHash("sha256").update(decodedSkillMd).digest("hex"),
              requested: declarations(decodedSkillMd),
            }
          : {}),
        origin,
        author_peer_id: envelope?.author_peer_id,
        timestamp: envelope?.timestamp,
        description,
        category: envelope?.category,
        tags: envelope?.tags,
        signatureValid: envelope ? verifySignature(envelope) : undefined,
        injectionScan: injectionScan
          ? { severity: injectionScan.severity, matches: matchesLen }
          : undefined,
        routing: (() => {
          const r = envelopeMeta?.routing as RoutingAssessment | undefined;
          return r
            ? { ...r, hold: envelopeMeta?.routing_hold === true, summary: describeRouting(r) }
            : undefined;
        })(),
        provenance: envelope?.provenance,
        contentHash: envelope?.content_hash,
        expiresAt: envelope?.expires_at,
        evolutionProvenance: (() => {
          const ep = envelopeMeta?.evolution_provenance as EvolutionProvenanceRecord | undefined;
          if (!ep || typeof ep !== "object" || !ep.verdict) {
            return undefined;
          }
          const validatedOn = ep.validatedOn ?? (ep.model ? [ep.model] : []);
          return {
            verdict: ep.verdict,
            validatedAt: ep.validatedAt,
            model: ep.model ?? null,
            evolverModel: ep.evolverModel ?? null,
            validatedOn,
            singleModel: ep.singleModel ?? validatedOn.length < 2,
            signed: !!ep.binding,
          };
        })(),
        applicability: (() => {
          const fit = envelopeMeta?.applicability_fit as ApplicabilityFit | undefined;
          if (!fit || typeof fit !== "object" || typeof fit.level !== "string") {
            return undefined;
          }
          const ep = envelopeMeta?.evolution_provenance as EvolutionProvenanceRecord | undefined;
          const p = ep?.applicability;
          return {
            level: fit.level,
            score: typeof fit.score === "number" ? fit.score : null,
            mismatches: Array.isArray(fit.mismatches) ? fit.mismatches : [],
            ...(p
              ? {
                  profile: {
                    models: p.measured.models,
                    os: p.measured.os,
                    runs: p.outcomes.runs,
                    successRate: p.outcomes.successRate,
                    maxEvidenceLevel: p.outcomes.maxEvidenceLevel,
                    failures: p.failures,
                  },
                }
              : {}),
          };
        })(),
      });
    }
    return skills;
  } catch {
    return [];
  }
}

function validateSkillContent(content: string): boolean {
  if (!content.startsWith("---")) return false;
  const endIdx = content.indexOf("---", 3);
  if (endIdx === -1) return false;
  const frontmatter = content.slice(3, endIdx);
  return frontmatter.includes("name:");
}

function normalizeSkillName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
}

function checkRateLimit(peerId: string, maxPerHour: number): boolean {
  const now = Date.now();
  const windowMs = 60 * 60 * 1000; // 1 hour
  let state = peerRates.get(peerId);
  if (!state || now - state.windowStart > windowMs) {
    state = { count: 0, windowStart: now };
    peerRates.set(peerId, state);
  }
  if (state.count >= maxPerHour) {
    return false;
  }
  state.count++;
  return true;
}

async function skillExistsWithHash(skillsDir: string, contentHash: string): Promise<boolean> {
  // Simple check: walk existing skills and compare hashes
  try {
    const entries = await fs.readdir(skillsDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const metaPath = path.join(skillsDir, entry.name, ".provenance.json");
      try {
        const meta = JSON.parse(await fs.readFile(metaPath, "utf-8"));
        if (meta.content_hash === contentHash) {
          return true;
        }
      } catch {}
    }
  } catch {}
  return false;
}

// ── PLAN-45 Phase 3.4: peer retractions ──────────────────────────────────

const RETRACTIONS_FILENAME = "retractions.jsonl";
/** PLAN-45 4.4: envelopes stamped further ahead than this are rejected. */
export const ENVELOPE_MAX_FUTURE_MS = 5 * 60 * 1000;

interface RetractionRow {
  direction: "peer" | "own";
  author_pubkey?: string;
  contentSha256?: string;
}

let retractionsCache: { mtimeMs: number; size: number; keys: Set<string> } | null = null;

function retractionsFile(): string {
  return path.join(resolveWikiDir(), RETRACTIONS_FILENAME);
}

/** Whether (author pubkey, content hash) was retracted by a peer stub we applied. Memoized on the ledger's mtime. */
export async function isRetracted(authorPubkey: string, contentHash: string): Promise<boolean> {
  const file = retractionsFile();
  let st: { mtimeMs: number; size: number };
  try {
    st = await fs.stat(file);
  } catch {
    retractionsCache = null;
    return false;
  }
  if (
    !retractionsCache ||
    retractionsCache.mtimeMs !== st.mtimeMs ||
    retractionsCache.size !== st.size
  ) {
    const keys = new Set<string>();
    try {
      for (const line of (await fs.readFile(file, "utf-8")).split("\n")) {
        if (!line.trim()) continue;
        try {
          const row = JSON.parse(line) as RetractionRow;
          if (row.direction === "peer" && row.author_pubkey && row.contentSha256) {
            keys.add(`${row.author_pubkey} ${row.contentSha256}`);
          }
        } catch {
          // malformed line
        }
      }
    } catch {
      // unreadable: treat as empty
    }
    retractionsCache = { mtimeMs: st.mtimeMs, size: st.size, keys };
  }
  return retractionsCache.keys.has(`${authorPubkey} ${contentHash}`);
}

async function readJsonField(file: string, field: string): Promise<string | null> {
  try {
    const parsed = JSON.parse(await fs.readFile(file, "utf-8")) as Record<string, unknown>;
    const v = parsed[field];
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

/**
 * Apply a retraction stub: drop the quarantined copy, archive and remove
 * the live copy, remember the pair. Matching is by the ORIGINAL envelope's
 * author pubkey and content hash as recorded on the copy; the stub's own
 * name is informational.
 */
async function applyPeerRetraction(params: {
  envelope: SkillEnvelope;
  retraction: EvolutionRetractionRecord;
  config: BitterbotConfig;
}): Promise<IngestResult> {
  const { envelope, retraction, config } = params;
  const pubkey = envelope.author_pubkey;
  const hash = retraction.contentSha256;
  const quarantineDir =
    config.skills?.p2p?.quarantineDir ?? path.join(CONFIG_DIR, "skills-incoming");
  const liveRoot = path.join(CONFIG_DIR, "skills");
  const removed: string[] = [];
  let changed = false;

  // Quarantine copies.
  try {
    for (const entry of await fs.readdir(quarantineDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(quarantineDir, entry.name);
      const envFile = path.join(dir, ".envelope.json");
      if (
        (await readJsonField(envFile, "author_pubkey")) === pubkey &&
        (await readJsonField(envFile, "content_hash")) === hash
      ) {
        await fs.rm(dir, { recursive: true, force: true });
        removed.push(`quarantine:${entry.name}`);
        changed = true;
      }
    }
  } catch {
    // no quarantine dir
  }

  // Staging (adversarial 4-6): a version accepted but not yet gated.
  try {
    const stagingRoot = resolveStorageRoots().stagingRoot;
    for (const entry of await fs.readdir(stagingRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(stagingRoot, entry.name);
      const provFile = path.join(dir, ".provenance.json");
      if (
        (await readJsonField(provFile, "author_pubkey")) === pubkey &&
        (await readJsonField(provFile, "content_hash")) === hash
      ) {
        await fs.rm(dir, { recursive: true, force: true });
        removed.push(`staging:${entry.name}`);
        changed = true;
      }
    }
  } catch {
    // no staging root
  }

  // Live copies: archive first (with the provenance stamped), then remove.
  try {
    for (const entry of await fs.readdir(liveRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(liveRoot, entry.name);
      const provFile = path.join(dir, ".provenance.json");
      if (
        (await readJsonField(provFile, "author_pubkey")) !== pubkey ||
        (await readJsonField(provFile, "content_hash")) !== hash
      ) {
        continue;
      }
      let content: string | null = null;
      try {
        content = await fs.readFile(path.join(dir, "SKILL.md"), "utf-8");
      } catch {
        content = null;
      }
      if (content) {
        try {
          let provenance = "";
          try {
            const parsed = JSON.parse(await fs.readFile(provFile, "utf-8")) as Record<
              string,
              unknown
            >;
            provenance = JSON.stringify(
              { ...parsed, retracted: { at: Date.now(), reason: retraction.reason } },
              null,
              2,
            );
          } catch {
            provenance = "";
          }
          await archiveVersion(resolveStorageRoots(), {
            name: entry.name,
            content,
            reason: `peer retraction (${retraction.reason || "no reason given"})`,
            author: envelope.author_peer_id,
            sidecars: provenance ? { ".provenance.json": provenance } : {},
          });
        } catch (err) {
          log.debug(`archive of retracted ${entry.name} skipped: ${String(err)}`);
        }
      }
      for (const file of ["SKILL.md", ".provenance.json", ".evidence.json"]) {
        await fs.rm(path.join(dir, file), { force: true });
      }
      try {
        await fs.rmdir(dir);
      } catch {
        // attachments keep the dir; the index is SKILL.md-driven
      }
      removed.push(`live:${entry.name}`);
      changed = true;
      await appendImpactEntry({
        source: "evolution",
        action: "peer-retraction",
        skillName: entry.name,
        verdict: "rolled-back",
        detail: `retracted by its author ${envelope.author_peer_id}: ${retraction.reason || "no reason given"}`,
        contentHash: hash,
      });
    }
  } catch {
    // no live root
  }

  const file = retractionsFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.appendFile(
    file,
    `${JSON.stringify({
      direction: "peer",
      author_pubkey: pubkey,
      author_peer_id: envelope.author_peer_id,
      contentSha256: hash,
      name: retraction.name,
      reason: retraction.reason,
      retractedAt: retraction.retractedAt,
      receivedAt: Date.now(),
      removed,
    })}\n`,
    "utf-8",
  );
  retractionsCache = null;
  if (changed) {
    bumpSkillsSnapshotVersion({ reason: "manual", changedPath: liveRoot });
  }
  log.info(
    `Applied retraction of ${retraction.name} (${hash.slice(0, 12)}) from ${envelope.author_peer_id}: ${removed.length > 0 ? removed.join(", ") : "no local copy"}`,
  );
  return {
    ok: true,
    action: "retracted",
    skillName: normalizeSkillName(retraction.name),
    reason: removed.length > 0 ? `removed ${removed.join(", ")}` : "no local copy",
  };
}

// ── PLAN-45 4.4: name binding ────────────────────────────────────────────────

async function readBinding(
  file: string,
): Promise<{ author_pubkey: string; content_hash: string; timestamp: number | null } | null> {
  try {
    const parsed = JSON.parse(await fs.readFile(file, "utf-8")) as Record<string, unknown>;
    if (typeof parsed.author_pubkey !== "string" || typeof parsed.content_hash !== "string") {
      return null;
    }
    return {
      author_pubkey: parsed.author_pubkey,
      content_hash: parsed.content_hash,
      timestamp: typeof parsed.timestamp === "number" ? parsed.timestamp : null,
    };
  } catch {
    return null;
  }
}

/**
 * Why an envelope may not take the name it asks for, or null when it may.
 * Live copies bind by `.provenance.json`, pending ones by `.envelope.json`.
 * Local (non-peer) skills carry no author key and are never overwritten by
 * a peer envelope.
 */
export async function nameCollision(params: {
  name: string;
  envelope: Pick<SkillEnvelope, "author_pubkey" | "content_hash" | "timestamp">;
  liveRoot: string;
  quarantineDir: string;
  stagingRoot?: string;
  now?: number;
}): Promise<string | null> {
  const { name, envelope } = params;
  // Peer-controlled timestamps are bounded (adversarial 4-8): a far-future
  // stamp would turn every later version into a "downgrade".
  const now = params.now ?? Date.now();
  if (envelope.timestamp > now + ENVELOPE_MAX_FUTURE_MS) {
    return "envelope timestamp is in the future";
  }
  const liveDir = path.join(params.liveRoot, name);
  let liveExists = false;
  try {
    await fs.access(path.join(liveDir, "SKILL.md"));
    liveExists = true;
  } catch {
    liveExists = false;
  }
  if (liveExists) {
    const live = await readBinding(path.join(liveDir, ".provenance.json"));
    if (!live) {
      return `name "${name}" belongs to a local skill`;
    }
    if (live.author_pubkey !== envelope.author_pubkey) {
      return `name "${name}" is bound to another author's key`;
    }
    if (live.timestamp !== null && envelope.timestamp < live.timestamp) {
      return `older than the ${name} version already held (downgrade)`;
    }
  }
  // Staging (adversarial 4-2): a pending proposal of this node's own, or
  // another author's peer stage, holds the name.
  if (params.stagingRoot) {
    const stagedMeta = await fs
      .readFile(path.join(params.stagingRoot, name, ".evolution-meta.json"), "utf-8")
      .then((raw) => JSON.parse(raw) as { origin?: unknown; peer?: { authorPubkey?: unknown } })
      .catch(() => null);
    const stagedBody = await fs
      .access(path.join(params.stagingRoot, name, "SKILL.md"))
      .then(() => true)
      .catch(() => false);
    if (stagedBody) {
      if (!stagedMeta || stagedMeta.origin !== "peer") {
        return `name "${name}" has a pending local proposal in staging`;
      }
      if (stagedMeta.peer?.authorPubkey !== envelope.author_pubkey) {
        return `name "${name}" is already staged from another author's key`;
      }
    }
  }
  const pending = await readBinding(path.join(params.quarantineDir, name, ".envelope.json"));
  if (pending && pending.content_hash !== envelope.content_hash) {
    if (pending.author_pubkey !== envelope.author_pubkey) {
      return `name "${name}" is already under review from another author`;
    }
    if (pending.timestamp !== null && envelope.timestamp < pending.timestamp) {
      return `older than the ${name} version already under review`;
    }
  }
  return null;
}

/** Successful filesystem acceptance alone authorizes ordinary crystal import. */
export function permitsCrystalImport(result: IngestResult | null | undefined): boolean {
  return result?.ok === true && shouldBridgeIngest(result);
}
