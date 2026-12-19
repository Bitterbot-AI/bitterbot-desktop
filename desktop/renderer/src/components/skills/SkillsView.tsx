import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { describeError } from "../../lib/describe-error";
import { cn } from "../../lib/utils";
import { useGatewayStore } from "../../stores/gateway-store";
import {
  type SkillInstallOption,
  type SkillOrigin,
  type SkillState,
  type SkillStatus,
  useSkillsStore,
} from "../../stores/skills-store";
import { LoadError } from "../ui/load-error";
import { AgentAllowlistEditor } from "./AgentAllowlistEditor";
import { EvolutionPanel } from "./EvolutionPanel";
import { IncomingPanel } from "./IncomingPanel";
import { SkillEditor } from "./SkillEditor";
import { TrustSettings } from "./TrustSettings";

type SkillMetrics = {
  skillKey: string;
  totalExecutions: number;
  successRate: number;
  avgRewardScore: number;
  avgExecutionTimeMs: number;
  userFeedbackScore: number;
  lastExecutedAt: number;
  errorBreakdown: Record<string, number>;
};

type RawSkillEntry = {
  skillKey?: string;
  name?: string;
  description?: string;
  source?: string;
  disabled?: boolean;
  eligible?: boolean;
  primaryEnv?: string;
  requirements?: { bins?: string[] };
  install?: SkillInstallOption[];
  state?: SkillState;
  reasons?: string[];
  platformLabel?: string;
  hasApiKey?: boolean;
  origin?: SkillOrigin;
  /** PLAN-20 marketplace tier: 'executable' | 'advisory' | 'data'. */
  tier?: "executable" | "advisory" | "data";
  /** PLAN-20: declared interceptors (count is the only thing we render today). */
  interceptors?: Array<{ id: string }>;
};

type SkillReport = {
  skills?: RawSkillEntry[];
  [key: string]: unknown;
};

const VALID_STATES: ReadonlySet<SkillState> = new Set([
  "ready",
  "disabled-by-user",
  "missing-os",
  "missing-bin",
  "missing-env",
  "missing-config",
  "blocked-by-allowlist",
]);

function normalizeSkill(raw: RawSkillEntry): SkillStatus | null {
  const key = typeof raw.skillKey === "string" ? raw.skillKey : "";
  const name = typeof raw.name === "string" ? raw.name : "";
  if (!key) return null;
  const declaredState = raw.state && VALID_STATES.has(raw.state) ? raw.state : undefined;
  const fallbackState: SkillState =
    raw.disabled === true ? "disabled-by-user" : raw.eligible ? "ready" : "missing-bin";
  return {
    key,
    name: name || key,
    description: raw.description,
    category: raw.source,
    enabled: raw.disabled !== true,
    installed: raw.eligible === true,
    hasApiKey: raw.hasApiKey === true,
    state: declaredState ?? fallbackState,
    reasons: Array.isArray(raw.reasons) ? raw.reasons : [],
    platformLabel: raw.platformLabel,
    primaryEnv: raw.primaryEnv,
    requires: raw.requirements?.bins?.length ? { bins: raw.requirements.bins } : undefined,
    install: Array.isArray(raw.install) ? raw.install : undefined,
    origin: raw.origin,
    tier: raw.tier,
    interceptorCount: Array.isArray(raw.interceptors) ? raw.interceptors.length : 0,
  };
}

type StateAppearance = {
  label: string;
  className: string;
};

const STATE_APPEARANCE: Record<SkillState, StateAppearance> = {
  ready: { label: "Ready", className: "bg-success/10 text-success border-success/20" },
  "disabled-by-user": {
    label: "Disabled",
    className: "bg-muted/10 text-foreground border-border/20",
  },
  "missing-os": {
    label: "Incompatible OS",
    className: "bg-danger/10 text-danger border-danger/20",
  },
  "missing-bin": {
    label: "Needs install",
    className: "bg-warning/10 text-warning border-warning/20",
  },
  "missing-env": {
    label: "Needs API key",
    className: "bg-warning/10 text-warning border-warning/20",
  },
  "missing-config": {
    label: "Needs config",
    className: "bg-warning/10 text-warning border-warning/20",
  },
  "blocked-by-allowlist": {
    label: "Allowlisted off",
    className: "bg-muted/10 text-foreground border-border/20",
  },
};

type FilterTab = "all" | "ready" | "disabled" | "needs-setup" | "incompatible";

const NEEDS_SETUP_STATES: ReadonlySet<SkillState> = new Set([
  "missing-bin",
  "missing-env",
  "missing-config",
]);

function matchesTab(skill: SkillStatus, tab: FilterTab): boolean {
  switch (tab) {
    case "all":
      return skill.state !== "missing-os";
    case "ready":
      return skill.state === "ready";
    case "disabled":
      return skill.state === "disabled-by-user" || skill.state === "blocked-by-allowlist";
    case "needs-setup":
      return NEEDS_SETUP_STATES.has(skill.state);
    case "incompatible":
      return skill.state === "missing-os";
  }
}

function StateBadge({ state, reasons }: { state: SkillState; reasons: string[] }) {
  const appearance = STATE_APPEARANCE[state];
  const tooltip = reasons.length > 0 ? reasons.join(" ") : appearance.label;
  return (
    <span
      title={tooltip}
      className={cn("text-xs px-1.5 py-0.5 rounded border", appearance.className)}
    >
      {appearance.label}
    </span>
  );
}

function MetricsLine({ metrics }: { metrics: SkillMetrics | undefined }) {
  if (!metrics || metrics.totalExecutions === 0) return null;
  const pct = Math.round(metrics.successRate * 100);
  const avgMs =
    metrics.avgExecutionTimeMs > 0 ? `${Math.round(metrics.avgExecutionTimeMs)}ms` : null;
  return (
    <div
      className="text-badge text-muted-foreground mt-1 flex flex-wrap gap-x-3"
      title={`Last run: ${new Date(metrics.lastExecutedAt).toLocaleString()}`}
    >
      <span>
        {metrics.totalExecutions} run{metrics.totalExecutions === 1 ? "" : "s"} ·{" "}
        <span
          className={cn(pct >= 80 ? "text-success" : pct >= 50 ? "text-warning" : "text-danger")}
        >
          {pct}% success
        </span>
      </span>
      {avgMs && <span>avg {avgMs}</span>}
      {metrics.userFeedbackScore !== 0 && (
        <span title="Aggregated user feedback score (-1..1)">
          fb {metrics.userFeedbackScore.toFixed(2)}
        </span>
      )}
    </div>
  );
}

type VersionReport = {
  hash: string;
  evidence: { runs: number; passed: number } | null;
  declared: string[] | null;
  previous?: { version: number; at: number; rollback: boolean; changes: string[] } | null;
};
function VersionEvidence({ skill }: { skill: SkillStatus }) {
  const request = useGatewayStore((s) => s.request);
  const supported = useGatewayStore((s) =>
    s.hello?.features?.methods?.includes("skills.versionEvidence"),
  );
  const [state, setState] = useState<VersionReport | "busy" | "failed" | null>(null);
  const inspect = async () => {
    setState("busy");
    try {
      const result = await request<VersionReport>("skills.versionEvidence", { name: skill.name });
      if (!result?.hash) throw new Error();
      setState(result);
    } catch {
      setState("failed");
    }
  };
  return (
    <details className="my-2 text-xs [overflow-wrap:anywhere]">
      <summary className="cursor-pointer">Source and version evidence</summary>
      <p>
        {skill.origin?.registry || skill.category || "Source unknown"} ·{" "}
        {skill.origin?.version || "No version label"} · {skill.state}
      </p>
      {supported ? (
        <button
          onClick={() => void inspect()}
          disabled={state === "busy"}
          className="text-link py-2"
        >
          {state === "busy" ? "Checking…" : "Check installed version"}
        </button>
      ) : (
        <p>Exact version results require gateway support and access.</p>
      )}
      {state === "failed" ? (
        <p role="alert">Couldn’t verify this version. Check the installed skill and retry.</p>
      ) : (
        state &&
        state !== "busy" && (
          <div role="status">
            <p>Checked SKILL.md · {state.hash}</p>
            {state.previous ? (
              <p>
                {state.previous.rollback ? "Archived during rollback" : "Previous archive"} · v
                {state.previous.version}{" "}
                {state.previous.at ? new Date(state.previous.at).toLocaleString() : ""} ·{" "}
                {state.previous.changes.join(", ") || "No changes to declared capabilities"}
              </p>
            ) : (
              <p>Earlier local declarations unavailable.</p>
            )}
            <p>
              {state.evidence
                ? state.evidence.passed +
                  " of " +
                  state.evidence.runs +
                  " verified outcomes passed in the default context"
                : "Insufficient verified outcomes for these exact instructions."}
            </p>
            <p>
              Declarations · {state.declared?.join(", ") || "None recorded"}. Trust and runtime
              policy determine access.
            </p>
          </div>
        )
      )}
    </details>
  );
}
function SkillCard({
  skill,
  metrics,
  onToggle,
  onInstall,
  installing,
}: {
  skill: SkillStatus;
  metrics: SkillMetrics | undefined;
  onToggle: (key: string, enabled: boolean) => void;
  onInstall: (skill: SkillStatus) => void;
  installing: boolean;
}) {
  const isHardDisabled = skill.state === "missing-os" || skill.state === "blocked-by-allowlist";
  const showInstall = skill.state === "missing-bin" && (skill.install?.length ?? 0) > 0;
  return (
    <div className="flex items-start gap-3 px-4 py-3 rounded-lg bg-card/40 border border-border/10">
      <button
        onClick={() => !isHardDisabled && onToggle(skill.key, !skill.enabled)}
        disabled={isHardDisabled}
        title={
          isHardDisabled
            ? skill.reasons.join(" ") || "Cannot enable on this system"
            : skill.enabled
              ? "Disable"
              : "Enable"
        }
        className={cn(
          "mt-0.5 w-9 h-5 rounded-full transition-colors relative flex-shrink-0",
          skill.enabled && !isHardDisabled ? "bg-brand" : "bg-muted",
          isHardDisabled && "opacity-40 cursor-not-allowed",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform",
            skill.enabled && !isHardDisabled ? "left-[18px]" : "left-0.5",
          )}
        />
      </button>
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-foreground">{skill.name}</span>
          <StateBadge state={skill.state} reasons={skill.reasons} />
          {skill.platformLabel && skill.state !== "missing-os" && (
            <span
              title={`Declared platform support: ${skill.platformLabel}`}
              className="text-xs px-1.5 py-0.5 rounded border bg-info/10 text-info border-info/20"
            >
              {skill.platformLabel}
            </span>
          )}
          {skill.hasApiKey && (
            <span className="text-xs px-1.5 py-0.5 rounded bg-success/10 text-success">
              API key set
            </span>
          )}
          {skill.category && (
            <span className="text-xs px-1.5 py-0.5 rounded bg-brand/10 text-brand">
              {skill.category}
            </span>
          )}
          {skill.tier === "executable" && (
            <span
              title={`Executable tier — ships with ${skill.interceptorCount ?? "0"} deterministic interceptor${(skill.interceptorCount ?? 0) === 1 ? "" : "s"}`}
              className="text-badge px-1.5 py-0.5 rounded border border-info/40 bg-info/10 text-info uppercase tracking-wider"
            >
              executable
            </span>
          )}
          {skill.tier === "data" && (
            <span className="text-badge px-1.5 py-0.5 rounded border border-border/40 bg-muted/10 text-foreground uppercase tracking-wider">
              data
            </span>
          )}
        </div>
        {skill.description && (
          <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{skill.description}</p>
        )}
        <VersionEvidence skill={skill} />
        {skill.primaryEnv && <SkillApiKeyField skill={skill} />}
        {skill.requires?.bins && skill.requires.bins.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1">
            {skill.requires.bins.map((bin) => (
              <span
                key={bin}
                className="text-badge px-1 py-0.5 rounded bg-muted font-mono text-muted-foreground"
              >
                {bin}
              </span>
            ))}
          </div>
        )}
        {skill.origin?.registry && (
          <div className="text-badge text-muted-foreground mt-1 flex flex-wrap gap-x-2">
            <span title="Registry the skill was imported from">
              from <span className="text-foreground/80">{skill.origin.registry}</span>
            </span>
            {skill.origin.slug && <span>· slug {skill.origin.slug}</span>}
            {skill.origin.version && <span>· v{skill.origin.version}</span>}
            {skill.origin.license && <span>· {skill.origin.license}</span>}
            {skill.origin.upstreamUrl && (
              <a
                href={skill.origin.upstreamUrl}
                target="_blank"
                rel="noreferrer"
                className="text-brand hover:underline"
              >
                upstream
              </a>
            )}
          </div>
        )}
        {showInstall && (
          <button
            onClick={() => onInstall(skill)}
            disabled={installing}
            className={cn(
              "mt-2 px-2 py-1 text-xs rounded-md border transition-colors",
              "bg-warning/10 text-warning border-warning/20 hover:bg-warning/30",
              installing && "opacity-50 cursor-not-allowed",
            )}
          >
            {installing ? "Installing…" : (skill.install?.[0]?.label ?? "Install dependency")}
          </button>
        )}
        <MetricsLine metrics={metrics} />
      </div>
    </div>
  );
}

const TABS: Array<{ id: FilterTab; label: string }> = [
  { id: "all", label: "All" },
  { id: "ready", label: "Ready" },
  { id: "disabled", label: "Disabled" },
  { id: "needs-setup", label: "Needs setup" },
  { id: "incompatible", label: "Incompatible" },
];

type AgentRow = { id: string; identity?: { name?: string; emoji?: string } };
type AgentsListResult = { defaultId?: string; agents?: AgentRow[] };

type ViewMode = "installed" | "incoming" | "evolution";

export function SkillsView() {
  const [viewMode, setViewMode] = useState<ViewMode>("installed");
  const [incomingCount, setIncomingCount] = useState(0);
  const [showEditor, setShowEditor] = useState(false);
  const [showTrustSettings, setShowTrustSettings] = useState(false);
  const gwStatus = useGatewayStore((s) => s.status);
  const request = useGatewayStore((s) => s.request);
  const subscribe = useGatewayStore((s) => s.subscribe);

  const refreshIncomingCount = useCallback(async () => {
    if (gwStatus !== "connected") return;
    try {
      const res = (await request("skills.incoming.list", {})) as { skills?: unknown[] };
      setIncomingCount(Array.isArray(res?.skills) ? res.skills.length : 0);
    } catch {
      // non-fatal
    }
  }, [gwStatus, request]);

  useEffect(() => {
    refreshIncomingCount();
  }, [refreshIncomingCount]);

  useEffect(() => {
    return subscribe((evt) => {
      if (evt.event === "skills.changed") {
        void refreshIncomingCount();
      }
    });
  }, [subscribe, refreshIncomingCount]);

  return (
    <div className="mx-auto h-full w-full max-w-6xl overflow-y-auto p-4 md:p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-foreground">Skills</h1>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowTrustSettings(true)}
            className="px-3 py-1.5 text-xs rounded-md border bg-card/50 text-muted-foreground border-border/30 hover:text-foreground transition-colors"
            title="Configure how skills enter your network"
          >
            Trust settings
          </button>
          <button
            onClick={() => setShowEditor(true)}
            className="px-3 py-1.5 text-xs rounded-md border bg-brand/10 text-brand border-brand/20 hover:bg-brand/30 transition-colors"
          >
            + New skill
          </button>
        </div>
      </div>
      <div className="flex items-center gap-2 border-b border-border/20 pb-2">
        <button
          onClick={() => setViewMode("installed")}
          className={cn(
            "px-3 py-1.5 text-sm rounded-md transition-colors",
            viewMode === "installed"
              ? "bg-brand/15 text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Installed
        </button>
        <button
          onClick={() => setViewMode("incoming")}
          className={cn(
            "px-3 py-1.5 text-sm rounded-md transition-colors flex items-center gap-1.5",
            viewMode === "incoming"
              ? "bg-brand/15 text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Incoming
          {incomingCount > 0 && (
            <span className="text-badge px-1.5 py-0.5 rounded-full bg-warning/20 text-warning">
              {incomingCount}
            </span>
          )}
        </button>
        <button
          onClick={() => setViewMode("evolution")}
          className={cn(
            "px-3 py-1.5 text-sm rounded-md transition-colors",
            viewMode === "evolution"
              ? "bg-brand/15 text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Evolution
        </button>
      </div>
      {viewMode === "installed" ? (
        <InstalledSkillsView />
      ) : viewMode === "evolution" ? (
        <EvolutionPanel />
      ) : (
        <IncomingPanel onCountChange={setIncomingCount} />
      )}
      {showEditor && <SkillEditor onClose={() => setShowEditor(false)} />}
      {showTrustSettings && <TrustSettings onClose={() => setShowTrustSettings(false)} />}
    </div>
  );
}

function InstalledSkillsView() {
  const gwStatus = useGatewayStore((s) => s.status);
  const request = useGatewayStore((s) => s.request);
  const subscribe = useGatewayStore((s) => s.subscribe);
  const skills = useSkillsStore((s) => s.skills);
  const loadError = useSkillsStore((s) => s.error);
  const loading = useSkillsStore((s) => s.loading);
  const filter = useSkillsStore((s) => s.filter);
  const setSkills = useSkillsStore((s) => s.setSkills);
  const setLoading = useSkillsStore((s) => s.setLoading);
  const setError = useSkillsStore((s) => s.setError);
  const setFilter = useSkillsStore((s) => s.setFilter);
  const updateSkill = useSkillsStore((s) => s.updateSkill);

  const [tab, setTab] = useState<FilterTab>("all");
  const [installing, setInstalling] = useState<string | null>(null);
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [agentId, setAgentId] = useState<string>("");
  const [metricsByKey, setMetricsByKey] = useState<Record<string, SkillMetrics>>({});
  const [showAllowlistEditor, setShowAllowlistEditor] = useState(false);

  useEffect(() => {
    if (gwStatus !== "connected") return;
    void (async () => {
      try {
        const res = (await request("agents.list", {})) as AgentsListResult;
        const list = Array.isArray(res?.agents) ? res.agents : [];
        setAgents(list);
        if (!agentId && res?.defaultId) {
          setAgentId(res.defaultId);
        }
      } catch {
        // non-fatal: agent selector hides if list unavailable
      }
    })();
  }, [gwStatus, request, agentId]);

  const refresh = useCallback(async () => {
    if (gwStatus !== "connected") return;
    setLoading(true);
    try {
      const params: Record<string, unknown> = {};
      if (agentId) params.agentId = agentId;
      const res = (await request("skills.status", params)) as SkillReport;
      if (Array.isArray(res?.skills)) {
        const normalized = res.skills
          .map(normalizeSkill)
          .filter((s): s is SkillStatus => s !== null);
        setSkills(normalized);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load skills");
    } finally {
      setLoading(false);
    }
    // Per-skill telemetry — best-effort; older gateways without
    // skills.metrics return an error and we just leave metrics empty.
    try {
      const m = (await request("skills.metrics", {})) as { metrics?: SkillMetrics[] };
      if (Array.isArray(m?.metrics)) {
        const map: Record<string, SkillMetrics> = {};
        for (const entry of m.metrics) {
          if (entry?.skillKey) map[entry.skillKey] = entry;
        }
        setMetricsByKey(map);
      }
    } catch {
      // non-fatal: metrics are decorative
    }
  }, [gwStatus, agentId, request, setSkills, setLoading, setError]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    return subscribe((evt) => {
      if (evt.event === "skills.changed") {
        void refresh();
      }
    });
  }, [subscribe, refresh]);

  const handleToggle = useCallback(
    async (key: string, enabled: boolean) => {
      if (!key) {
        toast.error("Update failed", { description: "skill is missing an identifier" });
        return;
      }
      try {
        await request("skills.update", { skillKey: key, enabled });
        updateSkill(key, { enabled });
      } catch (err) {
        toast.error("Update failed", {
          description: describeError(err),
        });
      }
    },
    [request, updateSkill],
  );

  const handleInstall = useCallback(
    async (skill: SkillStatus) => {
      const option = skill.install?.[0];
      if (!option) return;
      setInstalling(skill.key);
      try {
        await request("skills.install", { name: skill.name, installId: option.id });
      } catch (err) {
        toast.error("Install failed", {
          description: describeError(err),
        });
      } finally {
        setInstalling(null);
      }
    },
    [request],
  );

  const tabCounts = useMemo(() => {
    const counts: Record<FilterTab, number> = {
      all: 0,
      ready: 0,
      disabled: 0,
      "needs-setup": 0,
      incompatible: 0,
    };
    for (const skill of skills) {
      for (const t of TABS) {
        if (matchesTab(skill, t.id)) counts[t.id]++;
      }
    }
    return counts;
  }, [skills]);

  const filtered = useMemo(() => {
    let list = skills.filter((s) => matchesTab(s, tab));
    if (filter) {
      const q = filter.toLowerCase();
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.key.toLowerCase().includes(q) ||
          s.category?.toLowerCase().includes(q),
      );
    }
    return list;
  }, [skills, tab, filter]);

  const groups = useMemo(() => {
    const map = new Map<string, SkillStatus[]>();
    for (const skill of filtered) {
      const cat = skill.category ?? "Other";
      const list = map.get(cat) ?? [];
      list.push(skill);
      map.set(cat, list);
    }
    return [...map.entries()].toSorted(([a], [b]) => a.localeCompare(b));
  }, [filtered]);

  const readyCount = skills.filter((s) => s.state === "ready").length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            {readyCount} ready of {skills.length} total
          </p>
        </div>
        <div className="flex items-center gap-2">
          {agents.length > 1 && (
            <select
              value={agentId}
              onChange={(e) => setAgentId(e.target.value)}
              className={cn(
                "h-8 px-2 text-xs rounded-lg border bg-transparent text-foreground",
                "border-border/30 focus:border-brand focus:outline-none",
              )}
              title="View skills for this agent"
            >
              {agents.map((a) => {
                const label = a.identity?.name?.trim() || a.id;
                return (
                  <option key={a.id} value={a.id}>
                    {a.identity?.emoji ? `${a.identity.emoji} ` : ""}
                    {label}
                  </option>
                );
              })}
            </select>
          )}
          {agentId && (
            <button
              onClick={() => setShowAllowlistEditor(true)}
              className={cn(
                "px-3 py-1.5 text-xs rounded-lg",
                "bg-card/50 text-muted-foreground hover:text-foreground",
                "border border-border/30 transition-colors",
              )}
              title="Restrict which skills this agent can use"
            >
              Allowlist
            </button>
          )}
          <button
            onClick={refresh}
            disabled={loading}
            className={cn(
              "px-3 py-1.5 text-xs rounded-lg",
              "bg-brand/10 text-brand hover:bg-brand/30",
              "border border-brand/20 transition-colors",
              loading && "opacity-50",
            )}
          >
            {loading ? "Loading…" : "Refresh"}
          </button>
        </div>
      </div>

      {loadError && (
        <LoadError subject="skills" detail={loadError} retry={refresh} busy={loading} />
      )}
      <div className="flex flex-wrap gap-1 border-b border-border/20">
        {TABS.map((t) => {
          const active = t.id === tab;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "px-3 py-1.5 text-xs rounded-t-md border-b-2 transition-colors",
                active
                  ? "border-brand text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              <span className="ml-1.5 text-badge text-muted-foreground">{tabCounts[t.id]}</span>
            </button>
          );
        })}
      </div>

      <input
        type="text"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Filter skills…"
        className={cn(
          "w-full h-8 px-3 text-sm rounded-lg border bg-transparent",
          "border-border/30 focus:border-brand focus:outline-none",
        )}
      />

      {groups.length === 0 && !loading && !loadError ? (
        <div className="p-8 text-center text-muted-foreground text-sm rounded-xl border border-line bg-card">
          No skills match this view
        </div>
      ) : (
        groups.map(([category, categorySkills]) => (
          <div key={category} className="space-y-2">
            <h3 className="text-xs font-semibold text-brand-cyan uppercase tracking-wider px-1">
              {category}
            </h3>
            <div className="space-y-1">
              {categorySkills.map((skill) => (
                <SkillCard
                  key={skill.key}
                  skill={skill}
                  metrics={metricsByKey[skill.key]}
                  onToggle={handleToggle}
                  onInstall={handleInstall}
                  installing={installing === skill.key}
                />
              ))}
            </div>
          </div>
        ))
      )}

      {showAllowlistEditor && agentId && (
        <AgentAllowlistEditor
          agentId={agentId}
          agentLabel={agents.find((a) => a.id === agentId)?.identity?.name?.trim() || agentId}
          allSkills={skills}
          onClose={() => setShowAllowlistEditor(false)}
          onSaved={() => {
            setShowAllowlistEditor(false);
            void refresh();
          }}
        />
      )}
    </div>
  );
}

/**
 * A skill that needs an API key (its `primaryEnv`) can take it here
 * (PLAN-53 D1). The gateway stores it as skills.entries.<key>.apiKey and
 * never sends it back; the card only says whether one is set.
 */
export function SkillApiKeyField({ skill }: { skill: SkillStatus }) {
  const request = useGatewayStore((s) => s.request);
  const updateSkill = useSkillsStore((s) => s.updateSkill);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);

  const save = async (apiKey: string) => {
    setSaving(true);
    try {
      await request("skills.update", { skillKey: skill.key, apiKey });
      setValue("");
      setEditing(false);
      updateSkill(skill.key, { hasApiKey: Boolean(apiKey) });
      toast.success(
        apiKey ? `Saved the key for ${skill.name}` : `Removed the key for ${skill.name}`,
      );
    } catch (err) {
      toast.error("Could not save the key", { description: describeError(err) });
    } finally {
      setSaving(false);
    }
  };

  if (!editing) {
    return (
      <div className="mt-1 flex items-center gap-2 text-xs" data-testid="skill-api-key">
        <span className="text-muted-foreground">
          {skill.hasApiKey ? "API key set" : "Needs an API key"} (
          <span className="font-mono">{skill.primaryEnv}</span>)
        </span>
        <button onClick={() => setEditing(true)} className="text-brand hover:underline">
          {skill.hasApiKey ? "Change" : "Add key"}
        </button>
        {skill.hasApiKey && (
          <button
            onClick={() => void save("")}
            disabled={saving}
            className="text-muted-foreground hover:text-danger"
          >
            Remove
          </button>
        )}
      </div>
    );
  }
  return (
    <form
      className="mt-1 flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) void save(value.trim());
      }}
    >
      <input
        type="password"
        autoComplete="off"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={skill.primaryEnv}
        aria-label={`API key for ${skill.name}`}
        className="h-7 px-2 text-xs font-mono rounded border border-border/30 bg-transparent focus:border-brand focus:outline-none"
      />
      <button
        type="submit"
        disabled={saving || !value.trim()}
        className="px-2 py-1 text-xs rounded bg-brand text-brand-foreground disabled:opacity-50"
      >
        Save
      </button>
      <button
        type="button"
        onClick={() => {
          setEditing(false);
          setValue("");
        }}
        className="text-xs text-muted-foreground hover:text-foreground"
      >
        Cancel
      </button>
    </form>
  );
}
