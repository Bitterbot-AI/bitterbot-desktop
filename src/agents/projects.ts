import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { loadConfig, writeConfigFile } from "../config/config.js";
import { resolveStateDir } from "../config/paths.js";
import { openFileWithinRoot } from "../infra/fs-safe.js";
import { ensureDir } from "../utils.js";

export interface ProjectKnowledgeBase {
  files: ProjectKBFile[];
  autoRag: boolean;
  ragThresholdTokens: number;
}

export interface ProjectKBFile {
  id: string;
  name: string;
  path: string;
  sizeBytes: number;
  sha256?: string;
  addedAt: number;
}

export interface Project {
  id: string;
  name: string;
  systemPrompt: string;
  knowledgeBase: ProjectKnowledgeBase;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectConfig {
  id: string;
  name: string;
  systemPrompt?: string;
  knowledgeBase?: {
    files?: ProjectKBFile[];
    autoRag?: boolean;
    ragThresholdTokens?: number;
  };
  createdAt?: number;
  updatedAt?: number;
}

function resolveProjectsDir(): string {
  return path.join(resolveStateDir(), "projects");
}

function resolveProjectDir(projectId: string): string {
  return path.join(resolveProjectsDir(), projectId);
}

function resolveProjectKnowledgeDir(projectId: string): string {
  return path.join(resolveProjectDir(projectId), "knowledge");
}

// Resolve each directory below the configured state root independently.
// A junction between two otherwise valid projects must not share files.
async function projectFolder(projectId: string, create = false) {
  if (!/^[a-zA-Z0-9_-]+$/.test(projectId)) throw new Error("Invalid project");
  if (create) await ensureDir(resolveStateDir());
  for (const folder of [
    resolveProjectsDir(),
    resolveProjectDir(projectId),
    resolveProjectKnowledgeDir(projectId),
  ]) {
    if (create) {
      try {
        await fs.mkdir(folder, { mode: 0o700 });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      }
    }
    const stat = await fs.lstat(folder);
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new Error("Project directory unavailable");
  }
  return resolveProjectKnowledgeDir(projectId);
}

const digest = (data: Buffer) => crypto.createHash("sha256").update(data).digest("hex");

export async function readProjectReference(
  projectId: string,
  file: ProjectKBFile,
): Promise<string> {
  const rootDir = await projectFolder(projectId);
  const { handle, stat } = await openFileWithinRoot({
    rootDir,
    relativePath: path.relative(rootDir, file.path),
  });
  try {
    if (stat.nlink !== 1 || stat.size !== file.sizeBytes || stat.size > 256_000)
      throw new Error("Project file unavailable");
    const data = await handle.readFile();
    if (data.length !== stat.size || (file.sha256 !== undefined && digest(data) !== file.sha256))
      throw new Error("Project file changed");
    return data.toString("utf8");
  } finally {
    await handle.close();
  }
}

function readProjectsFromConfig(): ProjectConfig[] {
  const cfg = loadConfig();
  const raw = (cfg as Record<string, unknown>).projects as { list?: ProjectConfig[] } | undefined;
  return Array.isArray(raw?.list) ? structuredClone(raw.list) : [];
}

async function writeProjectsToConfig(projects: ProjectConfig[]): Promise<void> {
  const cfg = { ...loadConfig() };
  (cfg as Record<string, unknown>).projects = { list: projects };
  await writeConfigFile(cfg);
}

function toProject(pc: ProjectConfig): Project {
  return {
    id: pc.id,
    name: pc.name,
    systemPrompt: pc.systemPrompt ?? "",
    knowledgeBase: {
      // Never open or delete an arbitrary path from a configuration file.
      files: (pc.knowledgeBase?.files ?? []).map((f) => ({
        ...f,
        path: path.join(
          resolveProjectKnowledgeDir(pc.id),
          f.id + "_" + f.name.replace(/[^a-zA-Z0-9._-]/g, "_"),
        ),
      })),
      autoRag: pc.knowledgeBase?.autoRag ?? true,
      ragThresholdTokens: pc.knowledgeBase?.ragThresholdTokens ?? 100_000,
    },
    createdAt: pc.createdAt ?? Date.now(),
    updatedAt: pc.updatedAt ?? Date.now(),
  };
}

function toConfig(p: Project): ProjectConfig {
  return {
    id: p.id,
    name: p.name,
    systemPrompt: p.systemPrompt || undefined,
    knowledgeBase: {
      files: p.knowledgeBase.files,
      autoRag: p.knowledgeBase.autoRag,
      ragThresholdTokens: p.knowledgeBase.ragThresholdTokens,
    },
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export function listProjects(): Project[] {
  return readProjectsFromConfig().map(toProject);
}

export function getProject(projectId: string): Project | undefined {
  const configs = readProjectsFromConfig();
  const found = configs.find((p) => p.id === projectId);
  return found ? toProject(found) : undefined;
}

export async function createProject(params: {
  name: string;
  systemPrompt?: string;
}): Promise<Project> {
  const id = crypto.randomUUID().slice(0, 8);
  const now = Date.now();
  const project: Project = {
    id,
    name: params.name,
    systemPrompt: params.systemPrompt ?? "",
    knowledgeBase: {
      files: [],
      autoRag: true,
      ragThresholdTokens: 100_000,
    },
    createdAt: now,
    updatedAt: now,
  };
  const configs = readProjectsFromConfig();
  configs.push(toConfig(project));
  await writeProjectsToConfig(configs);
  return project;
}

export async function updateProject(
  projectId: string,
  updates: Partial<Pick<Project, "name" | "systemPrompt">>,
): Promise<Project | undefined> {
  const configs = readProjectsFromConfig();
  const idx = configs.findIndex((p) => p.id === projectId);
  if (idx < 0) {
    return undefined;
  }

  const existing = toProject(configs[idx]);
  if (updates.name !== undefined) {
    existing.name = updates.name;
  }
  if (updates.systemPrompt !== undefined) {
    existing.systemPrompt = updates.systemPrompt;
  }
  existing.updatedAt = Date.now();

  configs[idx] = toConfig(existing);
  await writeProjectsToConfig(configs);
  return existing;
}

export async function deleteProject(projectId: string): Promise<boolean> {
  const configs = readProjectsFromConfig();
  const idx = configs.findIndex((p) => p.id === projectId);
  if (idx < 0) {
    return false;
  }

  configs.splice(idx, 1);
  await writeProjectsToConfig(configs);
  return true;
}

export async function addProjectFile(
  projectId: string,
  fileName: string,
  content: Buffer,
): Promise<ProjectKBFile | undefined> {
  const configs = readProjectsFromConfig();
  const idx = configs.findIndex((p) => p.id === projectId);
  if (idx < 0) {
    return undefined;
  }

  const kbDir = await projectFolder(projectId, true);

  const fileId = crypto.randomUUID().slice(0, 8);
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const filePath = path.join(kbDir, `${fileId}_${safeName}`);

  await fs.writeFile(filePath, content, { flag: "wx", mode: 0o600 });

  const file: ProjectKBFile = {
    id: fileId,
    name: fileName,
    path: filePath,
    sizeBytes: content.length,
    sha256: digest(content),
    addedAt: Date.now(),
  };

  const existing = toProject(configs[idx]);
  existing.knowledgeBase.files.push(file);
  existing.updatedAt = Date.now();
  configs[idx] = toConfig(existing);
  await writeProjectsToConfig(configs);

  return file;
}

export function listProjectFiles(projectId: string): ProjectKBFile[] {
  const project = getProject(projectId);
  return project?.knowledgeBase.files ?? [];
}

export async function deleteProjectFile(projectId: string, fileId: string): Promise<boolean> {
  const configs = readProjectsFromConfig();
  const idx = configs.findIndex((p) => p.id === projectId);
  if (idx < 0) {
    return false;
  }

  const existing = toProject(configs[idx]);
  const fileIdx = existing.knowledgeBase.files.findIndex((f) => f.id === fileId);
  if (fileIdx < 0) {
    return false;
  }

  const [removed] = existing.knowledgeBase.files.splice(fileIdx, 1);
  existing.updatedAt = Date.now();
  configs[idx] = toConfig(existing);
  await writeProjectsToConfig(configs);

  // Best effort: delete the actual file
  try {
    const rootDir = await projectFolder(projectId);
    if (path.dirname(removed.path) === rootDir) await fs.unlink(removed.path);
  } catch {
    // ignore
  }

  return true;
}
