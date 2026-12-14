#!/usr/bin/env npx tsx
/**
 * Usage-collector key helper (management gateways only).
 *
 * Nodes seal their anonymous usage totals to the collector PUBLIC key; only a management
 * gateway that holds the PRIVATE key at `<key-dir>/usage-collector.json` can read them.
 *
 * Creates the key when none exists (never overwrites) and prints the public key to bundle in
 * `DEFAULT_USAGE_COLLECTOR_PUBLIC_KEYS` (src/infra/usage-network-report.ts) or to set in
 * `p2p.usageReporting.collectorPublicKeys`. To let a second management gateway read reports,
 * copy the key file to its key dir over a secure channel.
 *
 * Usage:
 *   npx tsx scripts/usage-collector-keygen.ts
 *   npx tsx scripts/usage-collector-keygen.ts --key-dir /path/to/keys
 */
import { resolveP2pKeyDir } from "../src/infra/p2p-key-dir.js";
import {
  createUsageCollectorKey,
  loadUsageCollectorKey,
  usageCollectorKeyPath,
} from "../src/infra/usage-report-crypto.js";

const args = process.argv.slice(2);
const idx = args.indexOf("--key-dir");
const keyDir = resolveP2pKeyDir(idx >= 0 ? args[idx + 1] : undefined);
const filePath = usageCollectorKeyPath(keyDir);

const existing = loadUsageCollectorKey(filePath);
const pair = existing ?? createUsageCollectorKey(filePath);

console.log(existing ? `Existing key: ${filePath}` : `Created key:  ${filePath}`);
console.log(`Public key:   ${pair.publicKeyB64}`);
console.log("\nKeep the key file private and backed up. Anyone holding it can read usage reports.");
