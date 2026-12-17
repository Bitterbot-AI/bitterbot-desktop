import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

const prefix = "project-";
const marker = ".project-private";

export function newConversationId(projectId?: string | null) {
  return (projectId ? prefix : "") + randomUUID();
}

export function isProjectTranscript(file: string) {
  return path.basename(file).startsWith(prefix) || existsSync(file + marker);
}

/** Existing chats keep their original filename. A sidecar prevents personal
 * indexing after the store entry is pruned, even if the project was removed. */
export async function markProjectTranscript(file: string) {
  if (isProjectTranscript(file)) return;
  try {
    await fs.writeFile(file + marker, "", { flag: "wx", mode: 0o600 });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
  }
}
