import { create } from "zustand";
import type { FileReceipt, FileVersion } from "../../../../src/gateway/protocol/file-receipt";
import { useGatewayStore } from "./gateway-store";

export type FileTreeNode = {
  name: string;
  path: string; // relative to workspace root
  type: "file" | "directory";
  size?: number;
  children?: FileTreeNode[];
};

export type TabEntry = {
  revision?: string;
  agentId?: string;
  lastSave?: FileReceipt;
  pendingSave?: string;
  keep?: boolean;
  reviewError?: string;
  prior?: FileVersion | null;
  latest?: { revision: string; content: string };
  path: string;
  content: string;
  editContent: string;
  size: number;
  modifiedAt: number;
  language: string;
  highlightedHtml: string | null;
  editing: boolean;
  dirty: boolean;
};

export type SearchResult = {
  path: string;
  line: number;
  column: number;
  content: string;
};

interface WorkspaceState {
  /** Workspace root path on disk */
  root: string | null;
  /** Recursive file tree */
  tree: FileTreeNode[];
  /** Set of expanded directory paths */
  expanded: Set<string>;

  /** Open tabs keyed by path */
  openTabs: Map<string, TabEntry>;
  /** Ordered tab paths */
  tabOrder: string[];
  /** Currently active tab path */
  activeTabPath: string | null;

  /** Tree filter string */
  treeFilter: string;

  /** Content search results */
  searchResults: SearchResult[];
  searchLoading: boolean;

  /** Loading states */
  treeLoading: boolean;
  fileLoading: boolean;
  /** Error messages */
  treeError: string | null;
  fileError: string | null;

  /** Load the full file tree from gateway */
  loadTree: (agentId?: string, changed?: boolean) => Promise<void>;
  /** Toggle a directory open/closed */
  toggleDir: (dirPath: string) => void;
  /** Expand a directory */
  expandDir: (dirPath: string) => void;
  /** Open a file - adds to tabs if not present, sets active */
  openFile: (filePath: string, agentId?: string) => Promise<void>;
  checkVersion: (
    path: string,
    action: "history" | "latest" | "adopt" | "forget" | "restore" | "keep",
  ) => Promise<void>;
  /** Save file content */
  saveFile: (
    filePath: string,
    content: string,
    agentId?: string,
    restoreId?: string,
  ) => Promise<void>;

  /** Activate an existing tab */
  activateTab: (path: string) => void;
  /** Close a tab, activate adjacent */
  closeTab: (path: string) => void;
  /** Close all tabs except the given one */
  closeOtherTabs: (path: string) => void;
  /** Toggle edit mode for a tab */
  setEditing: (path: string, editing: boolean) => void;
  /** Update the edit content (marks dirty) */
  updateEditContent: (path: string, content: string) => void;
  /** Save active file - writes editContent via RPC, clears dirty */
  saveActiveFile: (agentId?: string) => Promise<void>;
  /** Set cached highlighted HTML for a tab */
  setHighlightedHtml: (path: string, html: string) => void;

  /** Set tree filter string */
  setTreeFilter: (filter: string) => void;
  /** Search file contents via backend RPC */
  searchContent: (
    query: string,
    opts?: { regex?: boolean; caseSensitive?: boolean },
    agentId?: string,
  ) => Promise<void>;
  /** Clear search results */
  clearSearch: () => void;

  /** Clear all state */
  reset: () => void;
}

function detectLanguage(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    ts: "typescript",
    tsx: "tsx",
    js: "javascript",
    jsx: "jsx",
    py: "python",
    rs: "rust",
    go: "go",
    java: "java",
    rb: "ruby",
    css: "css",
    scss: "scss",
    html: "html",
    json: "json",
    yaml: "yaml",
    yml: "yaml",
    toml: "toml",
    md: "markdown",
    sh: "shell",
    bash: "shell",
    sql: "sql",
    xml: "xml",
    svg: "svg",
    txt: "plaintext",
  };
  return map[ext] ?? "plaintext";
}

let loadSequence = 0;
let pendingTree:
  | {
      client: ReturnType<typeof useGatewayStore.getState>["client"];
      epoch: number;
      agentId?: string;
      refresh: boolean;
      done: Promise<void>;
    }
  | undefined;

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  root: null,
  tree: [],
  expanded: new Set<string>(),

  openTabs: new Map<string, TabEntry>(),
  tabOrder: [],
  activeTabPath: null,

  treeFilter: "",
  searchResults: [],
  searchLoading: false,

  treeLoading: false,
  fileLoading: false,
  treeError: null,
  fileError: null,

  loadTree: (agentId?: string, changed = false) => {
    const { request, client, connectionEpoch: epoch } = useGatewayStore.getState();
    if (
      pendingTree &&
      pendingTree.client === client &&
      pendingTree.epoch === epoch &&
      pendingTree.agentId === agentId
    ) {
      // Mounting another view shares this read. A burst of change events
      // during the scan needs one more pass to include the latest changes.
      pendingTree.refresh ||= changed;
      return pendingTree.done;
    }
    const current = () => {
      const gateway = useGatewayStore.getState();
      return pendingTree === scan && gateway.client === client && gateway.connectionEpoch === epoch;
    };
    const scan = { client, epoch, agentId, refresh: false, done: Promise.resolve() };
    pendingTree = scan;
    set({ treeLoading: true, treeError: null });
    scan.done = (async () => {
      try {
        // The recursive listing can take over 30 seconds on a cold WSL
        // filesystem. Only extend the deadline for this read.
        const res = await request<{ root: string; tree: FileTreeNode[] }>(
          "workspace.tree",
          agentId ? { agentId } : {},
          { timeoutMs: 60000 },
        );
        if (current()) set({ root: res.root, tree: res.tree });
      } catch (err) {
        if (current()) set({ treeError: String(err) });
      } finally {
        if (pendingTree === scan) {
          const refresh = scan.refresh && current();
          pendingTree = undefined;
          if (refresh) await get().loadTree(agentId);
          else set({ treeLoading: false });
        }
      }
    })();
    return scan.done;
  },

  toggleDir: (dirPath: string) => {
    set((s) => {
      const next = new Set(s.expanded);
      if (next.has(dirPath)) {
        next.delete(dirPath);
      } else {
        next.add(dirPath);
      }
      return { expanded: next };
    });
  },

  expandDir: (dirPath: string) => {
    set((s) => {
      if (s.expanded.has(dirPath)) return s;
      const next = new Set(s.expanded);
      next.add(dirPath);
      return { expanded: next };
    });
  },

  openFile: async (filePath: string, agentId?: string) => {
    const state = get();
    const ticket = ++loadSequence;
    // If already open, just activate
    if (state.openTabs.has(filePath)) {
      set({ activeTabPath: filePath, fileLoading: false, fileError: null });
      return;
    }

    set({ fileLoading: true, fileError: null });
    const { request, client } = useGatewayStore.getState();
    try {
      const res = await request<{
        path: string;
        content: string;
        size: number;
        modifiedAt: number;
        revision?: string;
      }>("workspace.read", {
        path: filePath,
        ...(agentId ? { agentId } : {}),
      });

      if (useGatewayStore.getState().client !== client) return;
      if (ticket !== loadSequence) return;
      // Auto-expand parent directories
      const parts = filePath.split("/");
      const expanded = new Set(get().expanded);
      for (let i = 1; i < parts.length; i++) {
        expanded.add(parts.slice(0, i).join("/"));
      }

      const language = detectLanguage(res.path);
      const tab: TabEntry = {
        path: res.path,
        agentId,
        revision: res.revision,
        content: res.content,
        editContent: res.content,
        size: res.size,
        modifiedAt: res.modifiedAt,
        language,
        highlightedHtml: null,
        editing: false,
        dirty: false,
      };

      const newTabs = new Map(get().openTabs);
      newTabs.set(filePath, tab);
      const newOrder = [...get().tabOrder, filePath];

      set({
        openTabs: newTabs,
        tabOrder: newOrder,
        activeTabPath: filePath,
        expanded,
        fileLoading: false,
      });
    } catch (err) {
      if (useGatewayStore.getState().client !== client) return;
      if (ticket === loadSequence) set({ fileError: String(err), fileLoading: false });
    }
  },

  checkVersion: async (filePath, action) => {
    const tab = get().openTabs.get(filePath);
    if (!tab || tab.pendingSave) return;
    const update = (patch: Partial<TabEntry>) => {
      const map = new Map(get().openTabs);
      const current = map.get(filePath);
      if (!current || current.revision !== tab.revision || current.pendingSave !== tab.pendingSave)
        return;
      map.set(filePath, { ...current, ...patch });
      set({ openTabs: map });
    };
    if (action === "keep") {
      update({ keep: !tab.keep });
      return;
    }
    if (action === "adopt") {
      if (tab.latest)
        update({
          content: tab.latest.content,
          revision: tab.latest.revision,
          latest: undefined,
          reviewError: undefined,
          highlightedHtml: null,
          prior: undefined,
          lastSave: undefined,
          dirty: tab.editContent !== tab.latest.content,
        });
      return;
    }
    if (action === "restore") {
      if (!tab.dirty && tab.prior)
        await get().saveFile(filePath, tab.prior.content, tab.agentId, tab.prior.id);
      return;
    }
    const { request, client } = useGatewayStore.getState();
    try {
      const params = { path: filePath, ...(tab.agentId ? { agentId: tab.agentId } : {}) };
      const reply = await request<{
        version?: FileVersion | null;
        revision?: string;
        content?: string;
      }>(
        action === "latest" ? "workspace.read" : "workspace." + action,
        action === "forget" ? { ...params, id: tab.prior?.id } : params,
      );
      if (client !== useGatewayStore.getState().client || get().openTabs.get(filePath) !== tab)
        return;
      if (action === "latest") {
        if (!reply.revision || typeof reply.content !== "string")
          throw Error("Version data unavailable.");
        update({ latest: { content: reply.content, revision: reply.revision } });
      } else {
        if (reply.version && reply.version.revision !== tab.revision)
          throw Error("File changed. Check the latest version.");
        update({ prior: reply.version ?? null, reviewError: undefined });
      }
    } catch (err) {
      if (client === useGatewayStore.getState().client) update({ reviewError: String(err) });
    }
  },
  saveFile: async (filePath, content, agentId, restoreId) => {
    const { request, client } = useGatewayStore.getState();
    const base = get().openTabs.get(filePath);
    if (!base || base.pendingSave) return;
    const pendingSave = crypto.randomUUID();
    const patch = (change: Partial<TabEntry>, initial = false) => {
      const tabs = new Map(get().openTabs);
      const t = tabs.get(filePath);
      if (
        client !== useGatewayStore.getState().client ||
        !t ||
        (!initial && t.pendingSave !== pendingSave)
      )
        return;
      tabs.set(filePath, { ...t, ...change });
      set({ openTabs: tabs });
    };
    patch({ pendingSave, reviewError: undefined }, true);
    try {
      if (!base.revision || (agentId && agentId !== base.agentId))
        throw Error("Reload from a gateway with version support. Your edits are still here.");
      const reply = await request<{ receipt?: FileReceipt }>(
        restoreId ? "workspace.restore" : base.keep ? "workspace.retain" : "workspace.save",
        {
          path: filePath,
          expectedRevision: base.revision,
          ...(restoreId ? { id: restoreId } : { content }),
          ...(base.agentId ? { agentId: base.agentId } : {}),
        },
      );
      const receipt = reply?.receipt;
      if (!receipt?.id || !receipt.revision || receipt.before !== base.revision)
        throw Error("Save unconfirmed. Compare against the latest version before retrying.");
      const now = get().openTabs.get(filePath);
      const newer = now && now.editContent !== base.editContent;
      patch({
        pendingSave: undefined,
        content,
        editContent: newer ? now.editContent : content,
        size: receipt.bytes,
        modifiedAt: receipt.at,
        dirty: Boolean(newer && now.editContent !== content),
        editing: Boolean(newer),
        highlightedHtml: null,
        latest: undefined,
        prior: undefined,
        revision: receipt.revision,
        lastSave: receipt,
        reviewError:
          (base.keep || restoreId) && !receipt.retained && receipt.action !== "unchanged"
            ? "Saved, but the previous version could not be kept."
            : undefined,
      });
    } catch (err) {
      patch({ pendingSave: undefined, reviewError: String(err) });
    }
  },

  activateTab: (path: string) => {
    if (get().openTabs.has(path)) {
      set({ activeTabPath: path });
    }
  },

  closeTab: (path: string) => {
    const { openTabs, tabOrder, activeTabPath } = get();
    const newTabs = new Map(openTabs);
    newTabs.delete(path);
    const newOrder = tabOrder.filter((p) => p !== path);

    let newActive = activeTabPath;
    if (activeTabPath === path) {
      // Activate adjacent tab
      const oldIdx = tabOrder.indexOf(path);
      if (newOrder.length === 0) {
        newActive = null;
      } else if (oldIdx >= newOrder.length) {
        newActive = newOrder[newOrder.length - 1];
      } else {
        newActive = newOrder[oldIdx];
      }
    }

    set({
      openTabs: newTabs,
      tabOrder: newOrder,
      activeTabPath: newActive,
      fileError: null,
    });
  },

  closeOtherTabs: (path: string) => {
    const { openTabs } = get();
    const tab = openTabs.get(path);
    if (!tab) return;
    const newTabs = new Map<string, TabEntry>();
    newTabs.set(path, tab);
    set({
      openTabs: newTabs,
      tabOrder: [path],
      activeTabPath: path,
    });
  },

  setEditing: (path: string, editing: boolean) => {
    const tabs = new Map(get().openTabs);
    const tab = tabs.get(path);
    if (!tab) return;
    tabs.set(path, {
      ...tab,
      editing,
      // When entering edit mode, sync editContent with current content
      editContent: editing ? tab.editContent : tab.editContent,
    });
    set({ openTabs: tabs });
  },

  updateEditContent: (path: string, content: string) => {
    const tabs = new Map(get().openTabs);
    const tab = tabs.get(path);
    if (!tab) return;
    tabs.set(path, {
      ...tab,
      editContent: content,
      dirty: content !== tab.content,
    });
    set({ openTabs: tabs });
  },

  saveActiveFile: async (agentId?: string) => {
    const { activeTabPath, openTabs } = get();
    if (!activeTabPath) return;
    const tab = openTabs.get(activeTabPath);
    if (!tab || !tab.dirty) return;
    await get().saveFile(activeTabPath, tab.editContent, agentId);
  },

  setHighlightedHtml: (path: string, html: string) => {
    const tabs = new Map(get().openTabs);
    const tab = tabs.get(path);
    if (!tab) return;
    tabs.set(path, { ...tab, highlightedHtml: html });
    set({ openTabs: tabs });
  },

  setTreeFilter: (filter: string) => {
    set({ treeFilter: filter });
  },

  searchContent: async (
    query: string,
    opts?: { regex?: boolean; caseSensitive?: boolean },
    agentId?: string,
  ) => {
    if (!query.trim()) {
      set({ searchResults: [], searchLoading: false });
      return;
    }
    set({ searchLoading: true });
    const { request, client } = useGatewayStore.getState();
    try {
      const res = await request<{ results: SearchResult[] }>("workspace.search", {
        query,
        regex: opts?.regex ?? false,
        caseSensitive: opts?.caseSensitive ?? false,
        ...(agentId ? { agentId } : {}),
      });
      if (useGatewayStore.getState().client !== client) return;
      set({ searchResults: res.results, searchLoading: false });
    } catch (err) {
      if (useGatewayStore.getState().client !== client) return;
      set({ searchResults: [], searchLoading: false });
    }
  },

  clearSearch: () => {
    set({ searchResults: [], searchLoading: false });
  },

  reset: () => {
    pendingTree = undefined;
    set({
      root: null,
      tree: [],
      expanded: new Set(),
      openTabs: new Map(),
      tabOrder: [],
      activeTabPath: null,
      treeFilter: "",
      searchResults: [],
      searchLoading: false,
      treeLoading: false,
      fileLoading: false,
      treeError: null,
      fileError: null,
    });
  },
}));
