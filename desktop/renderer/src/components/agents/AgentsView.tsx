import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { describeError } from "../../lib/describe-error";
import { useAgentsStore, type AgentEntry, type AgentFile } from "../../stores/agents-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { LoadError } from "../ui/load-error";
import { CompareText } from "../workspace/FileChanges";

function AgentFilePanel({
  file,
  agentId,
  onSave,
}: {
  file: AgentFile;
  agentId: string;
  onSave: (agentId: string, name: string, content: string) => Promise<boolean>;
}) {
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(file.content ?? "");

  return (
    <div className="rounded-lg border border-line bg-canvas overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-subtle">
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-foreground">{file.name}</span>
          {file.missing && (
            <span className="text-xs px-1 py-0.5 rounded bg-warning/10 text-warning">missing</span>
          )}
          {file.size != null && (
            <span className="text-xs text-muted-foreground">
              {file.size < 1024 ? `${file.size}B` : `${(file.size / 1024).toFixed(1)}KB`}
            </span>
          )}
        </div>
        <div className="flex gap-1">
          {editing ? (
            <>
              <button
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  if (await onSave(agentId, file.name, draft)) setEditing(false);
                  setSaving(false);
                }}
                className="px-2 py-0.5 text-xs rounded bg-brand/20 text-brand hover:bg-brand/40"
              >
                {saving ? "Saving…" : "Save"}
              </button>
              <button
                disabled={saving}
                onClick={() => {
                  setDraft(file.content ?? "");
                  setEditing(false);
                }}
                className="px-2 py-0.5 text-xs rounded bg-muted text-muted-foreground hover:bg-muted/90"
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              onClick={() => {
                setDraft(file.content ?? "");
                setEditing(true);
              }}
              className="px-2 py-0.5 text-xs rounded bg-muted text-muted-foreground hover:bg-muted/90"
            >
              Edit
            </button>
          )}
        </div>
      </div>
      {editing && draft !== (file.content ?? "") && (
        <CompareText before={file.content ?? ""} after={draft} />
      )}
      {editing ? (
        <textarea
          disabled={saving}
          aria-label={"Edit " + file.name}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="w-full p-3 text-xs font-mono bg-transparent border-0 focus:outline-none resize-none min-h-[120px]"
          rows={8}
        />
      ) : file.content ? (
        <pre className="p-3 text-xs font-mono text-foreground/80 whitespace-pre-wrap max-h-[200px] overflow-y-auto">
          {file.content}
        </pre>
      ) : (
        <div className="p-3 text-xs text-muted-foreground italic">
          {file.missing ? "File does not exist yet" : "No content"}
        </div>
      )}
    </div>
  );
}

const GENOME_FILES = new Set(["GENOME.md"]);
const PROTOCOL_FILES = new Set(["PROTOCOLS.md", "TOOLS.md", "HEARTBEAT.md"]);
const MEMORY_FILES = new Set(["MEMORY.md", "memory/MEMORY.md"]);

function FilesSections({
  files,
  agentId,
  onSaveFile,
}: {
  files: AgentFile[];
  agentId: string;
  onSaveFile: (agentId: string, name: string, content: string) => Promise<boolean>;
}) {
  const genome = files.filter((f) => GENOME_FILES.has(f.name));
  const protocols = files.filter((f) => PROTOCOL_FILES.has(f.name));
  const memory = files.filter((f) => MEMORY_FILES.has(f.name));
  const known = new Set([...GENOME_FILES, ...PROTOCOL_FILES, ...MEMORY_FILES]);
  const other = files.filter((f) => !known.has(f.name));

  return (
    <div className="space-y-5">
      {genome.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-brand uppercase tracking-wider px-1 mb-2">
            Core identity (read-mostly)
          </h4>
          <p className="text-xs text-muted-foreground px-1 mb-2">
            Safety rules, temperament baselines and core values. This file anchors who your agent is
            — everything it learns is constrained by it, and nothing the agent does rewrites it.
          </p>
          <div className="space-y-2">
            {genome.map((file) => (
              <AgentFilePanel key={file.name} file={file} agentId={agentId} onSave={onSaveFile} />
            ))}
          </div>
        </div>
      )}

      {memory.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-brand-cyan uppercase tracking-wider px-1 mb-2">
            Working memory (agent-maintained)
          </h4>
          <p className="text-xs text-muted-foreground px-1 mb-2">
            Rewritten by the agent during its maintenance cycles: its self-notes, what it knows
            about you, what it's working on, and open questions it wants to chase.
          </p>
          <div className="space-y-2">
            {memory.map((file) => (
              <AgentFilePanel key={file.name} file={file} agentId={agentId} onSave={onSaveFile} />
            ))}
          </div>
        </div>
      )}

      {protocols.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-foreground/70 uppercase tracking-wider px-1 mb-2">
            Operating procedures
          </h4>
          <p className="text-xs text-muted-foreground px-1 mb-2">
            Runtime behavior, memory conventions, safety rules, tools config. These govern what the
            agent does, not who it is.
          </p>
          <div className="space-y-2">
            {protocols.map((file) => (
              <AgentFilePanel key={file.name} file={file} agentId={agentId} onSave={onSaveFile} />
            ))}
          </div>
        </div>
      )}

      {other.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-foreground/50 uppercase tracking-wider px-1 mb-2">
            Other
          </h4>
          <div className="space-y-2">
            {other.map((file) => (
              <AgentFilePanel key={file.name} file={file} agentId={agentId} onSave={onSaveFile} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function AgentDetail({
  agent,
  files,
  filesLoading,
  onSaveFile,
}: {
  agent: AgentEntry;
  files: AgentFile[];
  filesLoading: boolean;
  onSaveFile: (agentId: string, name: string, content: string) => Promise<boolean>;
}) {
  return (
    <div className="space-y-4 [overflow-wrap:anywhere]">
      <div className="rounded-xl border border-line bg-card p-4">
        <div className="flex items-center gap-3 mb-3">
          {agent.avatar && <span className="text-2xl">{agent.avatar}</span>}
          <div>
            <h3 className="text-lg font-semibold text-foreground">{agent.name ?? agent.id}</h3>
            <p className="text-xs text-muted-foreground font-mono">{agent.id}</p>
          </div>
          {agent.isDefault && (
            <span className="text-xs px-2 py-0.5 rounded bg-brand/10 text-brand">default</span>
          )}
        </div>
        <div className="grid sm:grid-cols-2 gap-2 text-sm">
          {agent.workspace && (
            <div>
              <span className="text-muted-foreground">Workspace: </span>
              <span className="text-foreground font-mono">{agent.workspace}</span>
            </div>
          )}
          {agent.model && (
            <div>
              <span className="text-muted-foreground">Model: </span>
              <span className="text-foreground">{agent.model}</span>
            </div>
          )}
        </div>
      </div>

      {filesLoading ? (
        <div className="p-4 text-sm text-muted-foreground text-center">Loading files…</div>
      ) : (
        <FilesSections files={files} agentId={agent.id} onSaveFile={onSaveFile} />
      )}
    </div>
  );
}

export function AgentsView() {
  const gwStatus = useGatewayStore((s) => s.status);
  const request = useGatewayStore((s) => s.request);
  const agents = useAgentsStore((s) => s.agents);
  const selectedAgentId = useAgentsStore((s) => s.selectedAgentId);
  const files = useAgentsStore((s) => s.files);
  const filesLoading = useAgentsStore((s) => s.filesLoading);
  const loading = useAgentsStore((s) => s.loading);
  const setAgents = useAgentsStore((s) => s.setAgents);
  const setSelectedAgentId = useAgentsStore((s) => s.setSelectedAgentId);
  const setFiles = useAgentsStore((s) => s.setFiles);
  const setFilesLoading = useAgentsStore((s) => s.setFilesLoading);
  const setLoading = useAgentsStore((s) => s.setLoading);
  const setError = useAgentsStore((s) => s.setError);

  const error = useAgentsStore((s) => s.error);
  const [fileError, setFileError] = useState<string | null>(null);
  const generation = useRef(0);
  const listGeneration = useRef(0);
  const refresh = useCallback(async () => {
    const ticket = ++listGeneration.current;
    if (gwStatus !== "connected") return;
    setLoading(true);
    try {
      const res = (await request("agents.list", {})) as {
        agents?: AgentEntry[];
      };
      if (ticket !== listGeneration.current) return;
      if (res?.agents) {
        setAgents(res.agents);
        if (!res.agents.some((a) => a.id === useAgentsStore.getState().selectedAgentId)) {
          setSelectedAgentId(res.agents[0]?.id ?? null);
        }
      }
      setError(null);
    } catch (err) {
      if (ticket === listGeneration.current)
        setError(err instanceof Error ? err.message : "Failed to load agents");
    } finally {
      if (ticket === listGeneration.current) setLoading(false);
    }
  }, [gwStatus, request, setAgents, setSelectedAgentId, setLoading, setError]);

  // Load files when agent selection changes
  const loadFiles = useCallback(async () => {
    if (gwStatus !== "connected" || !selectedAgentId) return;
    const ticket = ++generation.current;
    setFileError(null);
    setFiles([]);
    setFilesLoading(true);
    try {
      const listRes = (await request("agents.files.list", {
        agentId: selectedAgentId,
      })) as { files?: AgentFile[] };
      const fileList = listRes?.files ?? [];

      // Load content for each file
      const withContent = await Promise.all(
        fileList.map(async (f) => {
          if (f.missing) return f;
          const getRes = (await request("agents.files.get", {
            agentId: selectedAgentId,
            name: f.name,
          })) as { file?: AgentFile };
          if (!getRes?.file || (!getRes.file.missing && typeof getRes.file.content !== "string"))
            throw new Error("Couldn’t read " + f.name);
          return getRes.file;
        }),
      );
      if (ticket === generation.current) setFiles(withContent);
    } catch (err) {
      if (ticket === generation.current) setFileError(describeError(err));
    } finally {
      if (ticket === generation.current) setFilesLoading(false);
    }
  }, [gwStatus, request, selectedAgentId, setFiles, setFilesLoading]);

  useEffect(() => {
    void refresh();
    return () => {
      listGeneration.current++;
    };
  }, [refresh]);

  useEffect(() => {
    void loadFiles();
    return () => {
      generation.current++;
    };
  }, [loadFiles]);

  const handleSaveFile = useCallback(
    async (agentId: string, name: string, content: string) => {
      try {
        const state = useAgentsStore.getState();
        const base = state.files.find((f) => f.name === name);
        const expectedRevision = base?.missing ? "missing" : base?.revision;
        if (state.selectedAgentId !== agentId || !expectedRevision)
          throw Error("Reload this file from a gateway with revision support.");
        const ticket = generation.current;
        const result = await request<{ ok?: boolean; file?: AgentFile }>("agents.files.set", {
          agentId,
          name,
          content,
          expectedRevision,
        });
        if (!result.ok || !result.file?.revision)
          throw Error("Save unconfirmed. Reload and check this file.");
        if (ticket !== generation.current) return false;
        const revision = result.file.revision;
        if (useAgentsStore.getState().selectedAgentId === agentId) {
          setFiles(
            useAgentsStore.getState().files.map((f) =>
              f.name === name
                ? {
                    ...f,
                    content,
                    revision,
                    missing: false,
                    size: new TextEncoder().encode(content).length,
                  }
                : f,
            ),
          );
        }
        return true;
      } catch (err) {
        toast.error("Save failed", {
          description: describeError(err),
        });
        return false;
      }
    },
    [request, setFiles],
  );

  const selectedAgent = agents.find((a) => a.id === selectedAgentId);

  return (
    <div className="mx-auto h-full w-full max-w-6xl space-y-4 overflow-y-auto p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-ink">Agents</h1>
        {agents.length > 0 && (
          <select
            className="h-9 max-w-full rounded-lg border border-control bg-canvas px-3 text-sm"
            aria-label="Select agent"
            value={selectedAgentId ?? ""}
            onChange={(e) => {
              setFiles([]);
              setSelectedAgentId(e.target.value);
            }}
          >
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name ?? a.id}
              </option>
            ))}
          </select>
        )}
      </div>
      {error && <LoadError subject="agents" detail={error} retry={refresh} busy={loading} />}
      {fileError && (
        <LoadError subject="agent files" detail={fileError} retry={loadFiles} busy={filesLoading} />
      )}
      <div>
        {selectedAgent ? (
          <AgentDetail
            key={selectedAgent.id}
            agent={selectedAgent}
            files={files}
            filesLoading={filesLoading}
            onSaveFile={handleSaveFile}
          />
        ) : (
          <div className="flex items-center justify-center h-full text-muted-foreground text-sm">
            {loading ? "Loading agents…" : error ? null : "No agents configured."}
          </div>
        )}
      </div>
    </div>
  );
}
