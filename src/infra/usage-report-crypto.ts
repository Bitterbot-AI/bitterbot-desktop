/**
 * Sealed-box crypto for the anonymous network usage report.
 *
 * Every node encrypts its token totals to the usage-collector public key(s); only a management
 * gateway that holds the matching private key (`<keyDir>/usage-collector.json`) can read a
 * report. The telemetry topic is gossiped to every peer, so without this any node on the mesh
 * could read another node's totals next to its signed peer id.
 *
 * Construction (Node built-ins only): ephemeral X25519 -> ECDH -> HKDF-SHA256
 * (salt = ephemeral pub || recipient pub) -> AES-256-GCM. A dedicated keypair is used, not the
 * node's Ed25519 identity, because the identity private key never leaves the Rust orchestrator.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const HKDF_INFO = "bitterbot usage-report/v1 sealed box";
const X25519_SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");

export const USAGE_COLLECTOR_KEY_FILE = "usage-collector.json";

export type UsageCollectorKeyPair = {
  publicKeyB64: string;
  privateKey: crypto.KeyObject;
};

export type UsageSealedBlob = {
  v: 1;
  /** Ephemeral X25519 public key, raw 32 bytes, base64. */
  epk: string;
  iv: string;
  ct: string;
  tag: string;
};

type StoredCollectorKey = {
  version: 1;
  publicKeyB64: string;
  privateKeyPem: string;
  createdAtMs: number;
};

function rawPublicKey(pub: crypto.KeyObject): Buffer {
  const spki = pub.export({ type: "spki", format: "der" });
  return spki.subarray(spki.length - 32);
}

function publicKeyFromRawB64(b64: string): crypto.KeyObject {
  const raw = Buffer.from(b64, "base64");
  if (raw.length !== 32) {
    throw new Error("usage collector public key must be 32 raw bytes (base64)");
  }
  return crypto.createPublicKey({
    key: Buffer.concat([X25519_SPKI_PREFIX, raw]),
    format: "der",
    type: "spki",
  });
}

function deriveKey(shared: Buffer, epkRaw: Buffer, recipientRaw: Buffer): Buffer {
  return Buffer.from(
    crypto.hkdfSync("sha256", shared, Buffer.concat([epkRaw, recipientRaw]), HKDF_INFO, 32),
  );
}

/** True when `b64` decodes to a usable X25519 public key. */
export function isValidCollectorPublicKey(b64: string): boolean {
  try {
    publicKeyFromRawB64(b64);
    return true;
  } catch {
    return false;
  }
}

export function generateUsageCollectorKeyPair(): UsageCollectorKeyPair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("x25519");
  return { publicKeyB64: rawPublicKey(publicKey).toString("base64"), privateKey };
}

export function sealUsageReport(recipientPubB64: string, plaintext: string): UsageSealedBlob {
  const recipient = publicKeyFromRawB64(recipientPubB64);
  const eph = crypto.generateKeyPairSync("x25519");
  const shared = crypto.diffieHellman({ privateKey: eph.privateKey, publicKey: recipient });
  const epkRaw = rawPublicKey(eph.publicKey);
  const key = deriveKey(shared, epkRaw, Buffer.from(recipientPubB64, "base64"));
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    v: 1,
    epk: epkRaw.toString("base64"),
    iv: iv.toString("base64"),
    ct: ct.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}

/** Open a sealed report. Returns null on any failure (wrong key, tampering, bad shape). */
export function openUsageReport(ours: UsageCollectorKeyPair, blob: unknown): string | null {
  try {
    const b = blob as UsageSealedBlob;
    if (
      b?.v !== 1 ||
      typeof b.epk !== "string" ||
      typeof b.iv !== "string" ||
      typeof b.ct !== "string" ||
      typeof b.tag !== "string"
    ) {
      return null;
    }
    // Pin the GCM parameters: a 96-bit IV and a full 128-bit tag.
    const iv = Buffer.from(b.iv, "base64");
    const tag = Buffer.from(b.tag, "base64");
    if (iv.length !== 12 || tag.length !== 16) {
      return null;
    }
    const shared = crypto.diffieHellman({
      privateKey: ours.privateKey,
      publicKey: publicKeyFromRawB64(b.epk),
    });
    const key = deriveKey(
      shared,
      Buffer.from(b.epk, "base64"),
      Buffer.from(ours.publicKeyB64, "base64"),
    );
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(Buffer.from(b.ct, "base64")), decipher.final()]).toString(
      "utf8",
    );
  } catch {
    return null;
  }
}

export function usageCollectorKeyPath(keyDir: string): string {
  return path.join(keyDir, USAGE_COLLECTOR_KEY_FILE);
}

/**
 * Load the collector keypair, or null when the file does not exist. A file that exists but does
 * not parse throws: the caller must not silently carry on as if this node had no key.
 */
export function loadUsageCollectorKey(filePath: string): UsageCollectorKeyPair | null {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw err;
  }
  const parsed = JSON.parse(raw) as StoredCollectorKey;
  if (
    parsed?.version !== 1 ||
    typeof parsed.publicKeyB64 !== "string" ||
    typeof parsed.privateKeyPem !== "string"
  ) {
    throw new Error(`usage collector key at ${filePath} has an unexpected shape`);
  }
  const privateKey = crypto.createPrivateKey(parsed.privateKeyPem);
  const derived = rawPublicKey(crypto.createPublicKey(privateKey)).toString("base64");
  if (derived !== parsed.publicKeyB64) {
    throw new Error(`usage collector key at ${filePath}: public key does not match private key`);
  }
  return { publicKeyB64: derived, privateKey };
}

/**
 * Write a new collector keypair (0600). Refuses to overwrite: an existing key is the only thing
 * that can read reports sealed to its public half.
 */
export function createUsageCollectorKey(filePath: string): UsageCollectorKeyPair {
  const pair = generateUsageCollectorKeyPair();
  const stored: StoredCollectorKey = {
    version: 1,
    publicKeyB64: pair.publicKeyB64,
    privateKeyPem: pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    createdAtMs: Date.now(),
  };
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  // "wx" fails with EEXIST instead of replacing an existing key.
  fs.writeFileSync(filePath, `${JSON.stringify(stored, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  return pair;
}
