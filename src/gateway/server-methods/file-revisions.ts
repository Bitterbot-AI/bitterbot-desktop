import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { resolveStateDir } from "../../config/paths.js";
import { requireNodeSqlite } from "../../memory/sqlite.js";
import type { FileReceipt, FileVersion } from "../protocol/file-receipt.js";

const WEEK = 7 * 86400_000;
const MAX_BYTES = 128 * 1024;
const pending = new Map<string, Promise<void>>();
export const revisionOf = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");
export const conflict = "File changed. Compare with the latest version before saving.";
async function serial<T>(target: string, fn: () => Promise<T>): Promise<T> {
  const key = process.platform === "win32" ? target.toLowerCase() : target;
  const previous = pending.get(key);
  let unlock!: () => void;
  const next = new Promise<void>((resolve) => {
    unlock = resolve;
  });
  pending.set(key, next);
  try {
    await previous;
    return await fn();
  } finally {
    unlock();
    if (pending.get(key) === next) pending.delete(key);
  }
}

async function current(root: string, target: string): Promise<Buffer | null> {
  const rel = path.relative(root, target);
  if (!rel || rel.startsWith(".." + path.sep) || rel === ".." || path.isAbsolute(rel))
    throw Error("Outside the workspace.");
  let part = root;
  for (const name of rel.split(path.sep)) {
    part = path.join(part, name);
    const meta = await fs.lstat(part).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!meta) return null;
    if (meta.isSymbolicLink()) throw Error("Linked files are not supported.");
    if (part === target && (!meta.isFile() || meta.nlink > 1 || meta.size > 2 * 1024 * 1024))
      throw Error("Choose a regular file under 2 MB.");
  }
  return fs.readFile(target);
}

// No path, model input or arbitrary diagnostic text in the history database.
// A single opt-in before-image per target. Only the administrator RPCs can
// request retention or read the stored text.
async function history<T>(fn: (db: DatabaseSync) => T): Promise<T> {
  const dir = path.join(resolveStateDir(), "file-history");
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const { DatabaseSync } = requireNodeSqlite();
  const db = new DatabaseSync(path.join(dir, "changes.sqlite"));
  try {
    db.exec(
      "PRAGMA secure_delete=ON;CREATE TABLE IF NOT EXISTS versions(target TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL)",
    );
    db.prepare("DELETE FROM versions WHERE at<=?").run(Date.now() - WEEK);
    const result = fn(db);
    db.exec(
      "DELETE FROM versions WHERE target IN (SELECT target FROM versions ORDER BY at DESC,rowid DESC LIMIT -1 OFFSET 128)",
    );
    return result;
  } finally {
    db.close();
  }
}
function eligible(root: string, target: string, content: Buffer | null): content is Buffer {
  return Boolean(
    content &&
    content.length <= MAX_BYTES &&
    /\.(txt|csv|tsv|md)$/i.test(target) &&
    !/(^|[\\/])\.|secret|credential|token|password|\.env|(?:genome|memory|agents|user|identity|tools|soul|heartbeat|protocols)\.md$/i.test(
      path.relative(root, target),
    ) &&
    !content.includes(0) &&
    Buffer.from(content.toString()).equals(content) &&
    !/BEGIN [A-Z ]*PRIVATE KEY|(?:api[_-]?key|token|password)\s*[:=]|sk-[a-z0-9_-]{16,}/i.test(
      content.toString(),
    ),
  );
}

async function readPrevious(key: string): Promise<FileVersion | null> {
  return history((db) => {
    const row = db.prepare("SELECT data FROM versions WHERE target=?").get(key);
    if (!row) return null;
    const v = JSON.parse(String(row.data)) as FileVersion;
    if (revisionOf(v.content) !== v.before) throw Error("The saved copy is unavailable.");
    return v;
  });
}
export async function fileHistory(root: string, target: string, forgetId?: string) {
  return serial(target, async () => {
    const key = revisionOf(target);
    const previous = await readPrevious(key);
    if (forgetId !== undefined) {
      if (!previous || previous.id !== forgetId) throw Error(conflict);
      await history((db) => db.prepare("DELETE FROM versions WHERE target=?").run(key));
      return null;
    }
    const bytes = await current(root, target);
    if (!previous || !bytes || revisionOf(bytes) !== previous.revision) return null;
    return previous;
  });
}

export async function saveLocalFile(p: {
  root: string;
  target: string;
  expected?: string;
  content?: string;
  keep?: boolean;
  restoreId?: string;
  beforeWrite?: (value: string) => void;
}): Promise<FileReceipt> {
  return serial(p.target, async () => {
    const old = await current(p.root, p.target);
    const before = old ? revisionOf(old) : "missing";
    if (p.expected !== undefined && p.expected !== before) throw Error(conflict);
    const key = revisionOf(p.target);
    let text = p.content;
    if (p.restoreId !== undefined) {
      const v = await readPrevious(key);
      if (!v || v.id !== p.restoreId || v.revision !== before || !p.expected) throw Error(conflict);
      text = v.content;
    }
    if (text === undefined || Buffer.byteLength(text) > 2 * 1024 * 1024)
      throw Error("Text of at most 2 MB required.");
    const revision = revisionOf(text);
    const receipt: FileReceipt = {
      id: randomUUID(),
      action: revision === before ? "unchanged" : p.restoreId ? "restore" : "save",
      before,
      revision,
      at: Date.now(),
      bytes: Buffer.byteLength(text),
      retained: false,
    };
    if (receipt.action === "unchanged") return receipt;
    if (
      p.keep &&
      (!eligible(p.root, p.target, old) || !eligible(p.root, p.target, Buffer.from(text)))
    )
      throw Error(
        "Cannot keep a copy of this file. Choose ordinary text or CSV up to 128 KB without sensitive data, or turn off recovery.",
      );
    await fs.mkdir(path.dirname(p.target), { recursive: true });
    const tmp = path.join(path.dirname(p.target), "." + receipt.id + ".tmp");
    const mode = old ? (await fs.stat(p.target)).mode & 0o777 : 0o600;
    await fs.writeFile(tmp, text, { flag: "wx", mode });
    try {
      const check = await current(p.root, p.target);
      if ((check ? revisionOf(check) : "missing") !== before) throw Error(conflict);
      p.beforeWrite?.(text);
      if (!old) {
        await fs.link(tmp, p.target).catch(async (error: NodeJS.ErrnoException) => {
          if (!["EPERM", "ENOSYS", "ENOTSUP", "EOPNOTSUPP"].includes(error.code ?? "")) throw error;
          await fs.writeFile(p.target, text!, { flag: "wx", mode });
        });
      } else {
        await fs.rename(tmp, p.target);
      }
    } finally {
      await fs.unlink(tmp).catch(() => {});
    }
    // A history failure cannot turn a completed file write into a retry.
    try {
      if (p.keep && old) {
        await history((db) =>
          db
            .prepare("INSERT OR REPLACE INTO versions VALUES(?,?,?)")
            .run(
              key,
              receipt.at,
              JSON.stringify({ ...receipt, retained: true, content: old.toString() }),
            ),
        );
        receipt.retained = true;
      } else {
        const exists = await fs
          .stat(path.join(resolveStateDir(), "file-history", "changes.sqlite"))
          .catch(() => null);
        if (exists)
          await history((db) => db.prepare("DELETE FROM versions WHERE target=?").run(key));
      }
    } catch {
      receipt.retained = false;
    }
    return receipt;
  });
}
