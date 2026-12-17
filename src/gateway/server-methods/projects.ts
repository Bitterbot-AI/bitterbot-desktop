import { buildProjectContext } from "../../agents/project-rag.js";
import {
  listProjects,
  getProject,
  createProject,
  updateProject,
  deleteProject,
  addProjectFile,
  listProjectFiles,
  deleteProjectFile,
} from "../../agents/projects.js";
import type { GatewayRequestHandler, GatewayRequestHandlers } from "./types.js";

const projectsList: GatewayRequestHandler = async ({ respond }) => {
  const projects = listProjects();
  respond(true, { projects, isolation: "references-only" });
};

const projectsGet: GatewayRequestHandler = async ({ params, respond }) => {
  const id = typeof params.id === "string" ? params.id : "";
  if (!id) {
    respond(false, undefined, { code: "INVALID_REQUEST", message: "id required" });
    return;
  }
  const project = getProject(id);
  if (!project) {
    respond(false, undefined, { code: "NOT_FOUND", message: "project not found" });
    return;
  }
  respond(true, { project });
};

const projectsCreate: GatewayRequestHandler = async ({ params, respond }) => {
  const name = typeof params.name === "string" ? params.name.trim() : "";
  if (!name || name.length > 100) {
    respond(false, undefined, { code: "INVALID_REQUEST", message: "name required" });
    return;
  }
  const systemPrompt = typeof params.systemPrompt === "string" ? params.systemPrompt : undefined;
  const project = await createProject({ name, systemPrompt });
  respond(true, { project });
};

const projectsUpdate: GatewayRequestHandler = async ({ params, respond }) => {
  const id = typeof params.id === "string" ? params.id : "";
  if (!id) {
    respond(false, undefined, { code: "INVALID_REQUEST", message: "id required" });
    return;
  }
  const updates: Record<string, unknown> = {};
  if (typeof params.name === "string") {
    updates.name = params.name;
  }
  if (typeof params.systemPrompt === "string") {
    updates.systemPrompt = params.systemPrompt;
  }
  const project = await updateProject(id, updates as { name?: string; systemPrompt?: string });
  if (!project) {
    respond(false, undefined, { code: "NOT_FOUND", message: "project not found" });
    return;
  }
  respond(true, { project });
};

const projectsDelete: GatewayRequestHandler = async ({ params, respond }) => {
  const id = typeof params.id === "string" ? params.id : "";
  if (!id) {
    respond(false, undefined, { code: "INVALID_REQUEST", message: "id required" });
    return;
  }
  const ok = await deleteProject(id);
  if (!ok) {
    respond(false, undefined, { code: "NOT_FOUND", message: "project not found" });
    return;
  }
  respond(true, { ok: true });
};

const projectsFilesList: GatewayRequestHandler = async ({ params, respond }) => {
  const projectId = typeof params.projectId === "string" ? params.projectId : "";
  if (!projectId) {
    respond(false, undefined, { code: "INVALID_REQUEST", message: "projectId required" });
    return;
  }
  const files = listProjectFiles(projectId);
  respond(true, { files });
};

const projectsFilesUpload: GatewayRequestHandler = async ({ params, respond }) => {
  const projectId = typeof params.projectId === "string" ? params.projectId : "";
  const fileName = typeof params.fileName === "string" ? params.fileName : "";
  const contentBase64 = typeof params.content === "string" ? params.content : "";

  if (!projectId || !fileName || !contentBase64) {
    respond(false, undefined, {
      code: "INVALID_REQUEST",
      message: "projectId, fileName, and content (base64) required",
    });
    return;
  }

  if (
    fileName.length > 160 ||
    contentBase64.length > 341_336 ||
    !/\.(txt|md|csv)$/i.test(fileName)
  ) {
    respond(false, undefined, {
      code: "INVALID_REQUEST",
      message: "Choose a text, Markdown or CSV file up to 256 KB.",
    });
    return;
  }
  const project = getProject(projectId);
  if (!project) {
    respond(false, undefined, { code: "NOT_FOUND", message: "Project unavailable" });
    return;
  }
  const content = Buffer.from(contentBase64, "base64");
  if (
    project.knowledgeBase.files.reduce((n, f) => n + f.sizeBytes, content.length) >
    Math.min(256000, project.knowledgeBase.ragThresholdTokens * 3)
  ) {
    respond(false, undefined, {
      code: "INVALID_REQUEST",
      message: "Project files exceed the context limit. Remove a file or choose a smaller one.",
    });
    return;
  }
  if (
    !content.length ||
    content.length > 256_000 ||
    content.includes(0) ||
    content.toString("base64") !== contentBase64 ||
    !Buffer.from(content.toString("utf8")).equals(content)
  ) {
    respond(false, undefined, {
      code: "INVALID_REQUEST",
      message: "Choose a valid UTF-8 text file up to 256 KB.",
    });
    return;
  }
  let file: Awaited<ReturnType<typeof addProjectFile>>;
  try {
    file = await addProjectFile(projectId, fileName, content);
  } catch {
    respond(false, undefined, {
      code: "UNAVAILABLE",
      message: "Could not save this project file. Check the project folder.",
    });
    return;
  }
  if (!file) {
    respond(false, undefined, { code: "NOT_FOUND", message: "project not found" });
    return;
  }
  respond(true, { file });
};

const projectsFilesDelete: GatewayRequestHandler = async ({ params, respond }) => {
  const projectId = typeof params.projectId === "string" ? params.projectId : "";
  const fileId = typeof params.fileId === "string" ? params.fileId : "";

  if (!projectId || !fileId) {
    respond(false, undefined, {
      code: "INVALID_REQUEST",
      message: "projectId and fileId required",
    });
    return;
  }

  const ok = await deleteProjectFile(projectId, fileId);
  if (!ok) {
    respond(false, undefined, { code: "NOT_FOUND", message: "file not found" });
    return;
  }
  respond(true, { ok: true });
};

const projectsContext: GatewayRequestHandler = async ({ params, respond }) => {
  const projectId = typeof params.projectId === "string" ? params.projectId : "";
  if (!projectId) {
    respond(false, undefined, { code: "INVALID_REQUEST", message: "projectId required" });
    return;
  }
  const context = await buildProjectContext(projectId);
  if (!context) {
    respond(false, undefined, { code: "NOT_FOUND", message: "project not found" });
    return;
  }
  respond(true, { context });
};

export const projectsHandlers: GatewayRequestHandlers = {
  "projects.list": projectsList,
  "projects.get": projectsGet,
  "projects.create": projectsCreate,
  "projects.update": projectsUpdate,
  "projects.delete": projectsDelete,
  "projects.files.list": projectsFilesList,
  "projects.files.upload": projectsFilesUpload,
  "projects.files.delete": projectsFilesDelete,
  "projects.context": projectsContext,
};
