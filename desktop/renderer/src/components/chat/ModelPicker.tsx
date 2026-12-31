import { Check, ChevronDown, ListPlus, RotateCcw, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "../../lib/utils";
import { useChatStore } from "../../stores/chat-store";
import { useGatewayStore } from "../../stores/gateway-store";
import {
  groupCatalogByProvider,
  groupFeaturedByTier,
  type ModelCatalogEntry,
  TIER_LABEL,
  useModelsStore,
} from "../../stores/models-store";
import { useUIStore } from "../../stores/ui-store";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "../ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";

function localProvider(provider: string) {
  const match = /^local-(ollama|lmstudio)(?:-(\d+))?$/.exec(provider);
  if (!match) return undefined;
  const name = match[1] === "ollama" ? "Ollama" : "LM Studio";
  return match[2] ? name + " " + match[2] : name;
}

/**
 * The composer's model switcher. Reads the session's effective model, lists the
 * gateway's model catalog grouped by provider, and applies a per-session
 * override via sessions.patch — live, no gateway restart. "Default" clears
 * the override so the session follows the node's configured default again.
 */
export function ModelPicker({ busy = false }: { busy?: boolean } = {}) {
  const sessionKey = useChatStore((s) => s.sessionKey);
  const status = useGatewayStore((s) => s.status);
  const hello = useGatewayStore((s) => s.hello);
  const catalog = useModelsStore((s) => s.catalog);
  const catalogLoading = useModelsStore((s) => s.catalogLoading);
  const loadCatalog = useModelsStore((s) => s.loadCatalog);
  const loadSessionModel = useModelsStore((s) => s.loadSessionModel);
  const setSessionModel = useModelsStore((s) => s.setSessionModel);
  const current = useModelsStore((s) => s.sessionModels[sessionKey]);

  const [open, setOpen] = useState(false);
  const saving = useModelsStore((s) => Boolean(s.switching[sessionKey]));
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState("");

  // Version skew: older gateways advertise their methods in the hello frame.
  // Without both RPCs the picker can't work, so render nothing.
  const methods = hello?.features?.methods;
  const supported = methods
    ? methods.includes("models.list") && methods.includes("sessions.patch")
    : true;

  useEffect(() => {
    if (!supported || status !== "connected") return;
    void loadSessionModel(sessionKey);
  }, [supported, status, sessionKey, loadSessionModel]);

  useEffect(() => {
    if (!supported || status !== "connected") return;
    void loadCatalog();
  }, [supported, open, status, loadCatalog]);

  if (!supported) return null;

  const handleSelect = async (modelRef: string | null) => {
    handleOpenChange(false);
    if (busy || saving) return;
    try {
      await setSessionModel(sessionKey, modelRef);
    } catch {
      // Failure lands in the central gateway-store toast; re-read the
      // server's view so the pill never shows a model that didn't apply.
      void loadSessionModel(sessionKey);
    }
  };

  const label =
    catalog.find((m) => m.id === current?.model && m.provider === current.provider)?.name ||
    current?.model ||
    "Choose model";
  // Only offer models the node will actually accept (sessions.patch enforces
  // the same policy). `allowed` is absent on older gateways, which means allow.
  const selectable = catalog.filter((m) => m.allowed !== false);
  const featuredTiers = groupFeaturedByTier(selectable);
  const providerGroups = groupCatalogByProvider(selectable);
  const local = selectable.filter((m) => localProvider(m.provider));
  const localName = current && localProvider(current.provider);
  const hasFeatured = featuredTiers.length > 0;
  // Default to the lean curated view; fall through to the full catalog when the
  // user searches, opts in, or the node has nothing featured to promote.
  const searching = query.trim().length > 0;
  const showFullList = showAll || searching || !hasFeatured;

  const renderItem = (entry: ModelCatalogEntry, opts?: { showProvider?: boolean }) => {
    const isCurrent = current?.model === entry.id && current?.provider === entry.provider;
    return (
      <CommandItem
        key={`${entry.provider}/${entry.id}`}
        value={`${entry.provider}/${entry.id} ${entry.name}`}
        keywords={[localProvider(entry.provider) ?? entry.provider]}
        onSelect={() => void handleSelect(`${entry.provider}/${entry.id}`)}
      >
        <Check className={cn("h-3.5 w-3.5 mr-2", isCurrent ? "opacity-100" : "opacity-0")} />
        <span className="truncate">{entry.name || entry.id}</span>
        {entry.isDefault && <span className="ml-2 text-2xs text-ink-muted">recommended</span>}
        <span className="ml-auto flex items-center gap-2 pl-2 text-2xs text-muted-foreground">
          {opts?.showProvider && (
            <span className="truncate max-w-[90px]">
              {localProvider(entry.provider) ?? entry.provider}
            </span>
          )}
          {entry.reasoning && <span>reasoning</span>}
        </span>
      </CommandItem>
    );
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      // Reopen fresh in the lean curated view.
      setShowAll(false);
      setQuery("");
    }
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          disabled={busy || saving || status !== "connected"}
          className={cn(
            "inline-flex min-w-0 h-8 max-w-[220px] items-center gap-1 truncate rounded-md px-2 text-sm",
            "text-ink-secondary transition-colors hover:bg-hover hover:text-ink",
            (busy || saving || status !== "connected") && "opacity-60",
          )}
          title={
            current
              ? `Model: ${current.provider}/${current.model}${current.overridden ? " (session override)" : " (default)"}`
              : "Switch model"
          }
        >
          <span className="truncate">
            {saving ? (
              "switching…"
            ) : (
              <>
                {localName && <span>{localName} · </span>}
                <span>{label}</span>
              </>
            )}
          </span>
          <ChevronDown className="size-3.5 shrink-0" strokeWidth={1.75} />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(320px,calc(100vw-24px))] p-0" align="end" side="top">
        <Command>
          <CommandInput placeholder="Search models…" value={query} onValueChange={setQuery} />
          <CommandList>
            <CommandEmpty>
              {catalog.length > 0 ? (
                "No models match."
              ) : catalogLoading ? (
                "Loading catalog…"
              ) : (
                <div className="space-y-2">
                  <p>No models available.</p>
                  <button
                    type="button"
                    className="rounded-md border border-line px-3 py-2 hover:bg-hover"
                    onClick={() => {
                      setOpen(false);
                      useUIStore.getState().setActiveTab("models");
                    }}
                  >
                    Open Models &amp; Keys
                  </button>
                </div>
              )}
            </CommandEmpty>
            {current?.overridden && (
              <>
                <CommandGroup>
                  <CommandItem value="__default__" onSelect={() => void handleSelect(null)}>
                    <RotateCcw className="h-3.5 w-3.5 mr-2" />
                    Reset to default
                  </CommandItem>
                </CommandGroup>
                <CommandSeparator />
              </>
            )}
            {!showFullList && local.length > 0 && (
              <CommandGroup heading="Local models">
                {local.map((entry) => renderItem(entry, { showProvider: true }))}
              </CommandGroup>
            )}
            {showFullList
              ? providerGroups.map(([provider, entries]) => (
                  <CommandGroup key={provider} heading={localProvider(provider) ?? provider}>
                    {entries.map((entry) => renderItem(entry))}
                  </CommandGroup>
                ))
              : featuredTiers.map(([tier, entries]) => (
                  <CommandGroup key={tier} heading={TIER_LABEL[tier]}>
                    {entries.map((entry) => renderItem(entry, { showProvider: true }))}
                  </CommandGroup>
                ))}
            {local.length > 0 && local.length === selectable.length && (
              <CommandGroup>
                <CommandItem
                  value="Manage local and API models"
                  keywords={["hosted", "cloud", "Models & Keys"]}
                  onSelect={() => {
                    setOpen(false);
                    useUIStore.getState().setActiveTab("models");
                  }}
                >
                  <ListPlus className="h-3.5 w-3.5 mr-2" />
                  Manage local and API models
                </CommandItem>
              </CommandGroup>
            )}
            {hasFeatured && !searching && (
              <>
                <CommandSeparator />
                <CommandGroup>
                  <CommandItem value="__toggle_all__" onSelect={() => setShowAll((v) => !v)}>
                    {showAll ? (
                      <Sparkles className="h-3.5 w-3.5 mr-2" />
                    ) : (
                      <ListPlus className="h-3.5 w-3.5 mr-2" />
                    )}
                    {showAll ? "Show featured only" : `Show all ${selectable.length} models`}
                  </CommandItem>
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
