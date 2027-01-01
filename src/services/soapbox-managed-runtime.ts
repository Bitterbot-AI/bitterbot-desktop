import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmod, readFile, writeFile, rename, mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import pin from "../compute/soapbox-runtime-release.json" with { type: "json" };

function sha(data: Buffer) {
  return createHash("sha256").update(data).digest("hex");
}

/** Existing enrolled profiles have the original wizard extraction path.
 * Only replace those binaries. Preserve explicit operator-supplied executables. */
export function participantBinary(directory: string, binary: string, archive?: string) {
  const relative = path
    .relative(path.resolve(directory, "../runtime"), binary)
    .split(path.sep)
    .join("/");
  const managed = /^[a-f0-9-]{36}\/soapbox-runtime-[\w.-]+-linux-x64\/bin\/soapbox$/.test(relative);
  return archive && managed ? managedBinary(directory, archive) : Promise.resolve(binary);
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
  // The pinned runner must be executable by Docker's unprivileged UID on
  // a read-only single-file mount. The containing directory remains 0700.
  await writeFile(pending, stdout, { mode: 0o755, flag: "wx" });
  await chmod(pending, 0o755);
  await rename(pending, binary);
  return binary;
}
