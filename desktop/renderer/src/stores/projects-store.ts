import { create } from "zustand";
import { useGatewayStore } from "./gateway-store";

export interface ProjectFile {
  id: string;
  name: string;
  sizeBytes: number;
  addedAt: number;
}

export interface Project {
  id: string;
  name: string;
  systemPrompt: string;
  knowledgeBase: {
    files: ProjectFile[];
    autoRag: boolean;
    ragThresholdTokens: number;
  };
  createdAt: number;
  updatedAt: number;
}

interface ProjectsState {
  referenceOnly: boolean;
  projects: Project[];
  activeProjectId: string | null;
  loading: boolean;
  error: string | null;

  setProjects: (projects: Project[]) => void;
  setActiveProjectId: (id: string | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;

  // Async actions (call gateway)
  fetchProjects: () => Promise<void>;
  createProject: (name: string, systemPrompt?: string) => Promise<Project | null>;
  updateProject: (id: string, updates: { name?: string; systemPrompt?: string }) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  uploadFile: (projectId: string, fileName: string, content: string) => Promise<void>;
  deleteFile: (projectId: string, fileId: string) => Promise<void>;
}

export const useProjectsStore = create<ProjectsState>((set, get) => ({
  referenceOnly: false,
  projects: [],
  activeProjectId: null,
  loading: false,
  error: null,

  setProjects: (projects) => set({ projects, referenceOnly: false }),
  setActiveProjectId: (id) => set({ activeProjectId: id }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),

  fetchProjects: async () => {
    const { request, client } = useGatewayStore.getState();
    const stale = () => useGatewayStore.getState().client !== client;
    set({ error: null });
    set({ loading: true, error: null });
    try {
      const res = await request<{ projects: Project[]; isolation?: string }>("projects.list");
      if (stale()) return;
      set({
        projects: res.projects ?? [],
        referenceOnly: res.isolation === "references-only",
        loading: false,
      });
    } catch (err) {
      if (!stale())
        set({
          error: err instanceof Error ? err.message : "Failed to fetch projects",
          referenceOnly: false,
          loading: false,
        });
    }
  },

  createProject: async (name, systemPrompt) => {
    const { request, client } = useGatewayStore.getState();
    const stale = () => useGatewayStore.getState().client !== client;
    set({ error: null });
    try {
      const res = await request<{ project: Project }>("projects.create", { name, systemPrompt });
      if (stale()) return null;
      if (res.project) {
        set((s) => ({ projects: [...s.projects, res.project] }));
        return res.project;
      }
      return null;
    } catch (err) {
      if (!stale()) set({ error: err instanceof Error ? err.message : "Failed to create project" });
      return null;
    }
  },

  updateProject: async (id, updates) => {
    const { request, client } = useGatewayStore.getState();
    const stale = () => useGatewayStore.getState().client !== client;
    set({ error: null });
    try {
      const res = await request<{ project: Project }>("projects.update", { id, ...updates });
      if (stale()) return;
      if (res.project) {
        set((s) => ({
          projects: s.projects.map((p) => (p.id === id ? res.project : p)),
        }));
      }
    } catch (err) {
      if (!stale()) set({ error: err instanceof Error ? err.message : "Failed to update project" });
    }
  },

  deleteProject: async (id) => {
    const { request, client } = useGatewayStore.getState();
    const stale = () => useGatewayStore.getState().client !== client;
    set({ error: null });
    try {
      await request("projects.delete", { id });
      if (stale()) return;
      set((s) => ({
        projects: s.projects.filter((p) => p.id !== id),
        activeProjectId: s.activeProjectId === id ? null : s.activeProjectId,
      }));
    } catch (err) {
      if (!stale()) set({ error: err instanceof Error ? err.message : "Failed to delete project" });
    }
  },

  uploadFile: async (projectId, fileName, content) => {
    const { request, client } = useGatewayStore.getState();
    const stale = () => useGatewayStore.getState().client !== client;
    set({ error: null });
    try {
      await request("projects.files.upload", { projectId, fileName, content });
      if (stale()) return;
      // Re-fetch to get updated file list
      await get().fetchProjects();
    } catch (err) {
      if (!stale()) set({ error: err instanceof Error ? err.message : "Failed to upload file" });
    }
  },

  deleteFile: async (projectId, fileId) => {
    const { request, client } = useGatewayStore.getState();
    const stale = () => useGatewayStore.getState().client !== client;
    set({ error: null });
    try {
      await request("projects.files.delete", { projectId, fileId });
      if (stale()) return;
      await get().fetchProjects();
    } catch (err) {
      if (!stale()) set({ error: err instanceof Error ? err.message : "Failed to delete file" });
    }
  },
}));
