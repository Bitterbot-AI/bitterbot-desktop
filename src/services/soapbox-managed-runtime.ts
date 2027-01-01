import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile, rename, mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import pin from "../compute/soapbox-runtime-release.json" with { type: "json" };

function sha(data: Buffer) {
  return createHash("sha256").update(data).digest("hex");
}

/** Upgrade only the managed coordinator and worker. Retain the operator's
 * isolated image, credentials, approvals and explicitly configured binary. */
export async function managedBinary(directory: string, archive: string) {
  const dest = path.join(directory, "runtime-" + pin.sha256);
  const binary = path.join(dest, "soapbox");
  const cached = await readFile(binary).catch(() => null);
  if (cached && sha(cached) === pin.binarySha256) return binary;
  const bytes = await readFile(archive);
  if (bytes.length !== pin.bytes || sha(bytes) !== pin.sha256)
    throw Error("Invalid bundled Compute archive");
  const { stdout } = await promisify(execFile)(
    "tar",
    ["-xOzf", archive, pin.filename.replace(/\.tar\.gz$/, "") + "/bin/soapbox"],
    { encoding: "buffer", maxBuffer: 32 * 1024 * 1024, timeout: 30000 },
  );
  if (sha(stdout) !== pin.binarySha256) throw Error("Invalid bundled Compute binary");
  await mkdir(dest, { mode: 0o700, recursive: true });
  const pending = binary + "." + randomUUID();
  await writeFile(pending, stdout, { mode: 0o700, flag: "wx" });
  await rename(pending, binary);
  return binary;
}
