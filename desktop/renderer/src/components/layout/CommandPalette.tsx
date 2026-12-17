import { MessageSquare, Monitor, Moon, SquarePen, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { useAvailableFeatures } from "../../hooks/useAvailableFeatures";
import { openSession, startNewChat } from "../../lib/chat-nav";
import { useCanOrganize } from "../../lib/organize";
import { CONTROL_SECTIONS, visibleNavItems } from "../../nav-manifest";
import { useGatewayStore } from "../../stores/gateway-store";
import { sessionTitle, useSessionsStore } from "../../stores/sessions-store";
import { useUIStore, type TabId, type ThemePreference } from "../../stores/ui-store";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../ui/command";

const SECTION_LABEL: Record<string, string> = Object.fromEntries(
  CONTROL_SECTIONS.map((s) => [s.id, s.label]),
);

/**
 * Plain matching: every word typed must appear in the item's text. cmdk's
 * default is a fuzzy subsequence score, which offers "Draft the release
 * notes" for "clone". Items are matched on their keywords, which hold only
 * what the person can read; `value` is just a unique id.
 */
export function matchesAllWords(_value: string, search: string, keywords?: string[]): number {
  const haystack = (keywords ?? []).join(" ").toLowerCase();
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((word) => haystack.includes(word)) ? 1 : 0;
}

export function CommandPalette() {
  const open = useUIStore((s) => s.paletteOpen);
  const setOpen = useUIStore((s) => s.setPaletteOpen);
  const setActiveTab = useUIStore((s) => s.setActiveTab);
  const setTheme = useUIStore((s) => s.setTheme);
  const sessions = useSessionsStore((s) => s.sessions);
  const features = useAvailableFeatures();
  const client = useGatewayStore((s) => s.client);
  const canSearch = useCanOrganize();
  const request = useGatewayStore((s) => s.request);
  const [query, setQuery] = useState("");
  const term = query.trim();
  const [search, setSearch] = useState<{
    results: {
      key: string;
      title: string;
      snippet: string;
      through?: number;
      updatedAt: number | null;
      archived: boolean;
    }[];
    incomplete: boolean;
    error?: boolean;
  }>();
  useEffect(() => {
    setSearch(undefined);
    if (!open) {
      setQuery("");
      return;
    }
    if (!canSearch || term.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void request<NonNullable<typeof search>>("sessions.search", { query: term })
        .then((result) => {
          if (!cancelled) setSearch(result);
        })
        .catch(() => {
          if (!cancelled) setSearch({ results: [], incomplete: true, error: true });
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      cancelled = true;
    };
  }, [client, open, term, canSearch, request]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const ui = useUIStore.getState();
        ui.setPaletteOpen(!ui.paletteOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const run = (action: () => void) => {
    setOpen(false);
    action();
  };
  const go = (id: TabId) => run(() => setActiveTab(id));
  const theme = (preference: ThemePreference) => run(() => setTheme(preference));

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Search"
      description="Find a conversation by title, go to a view, or run a command."
      // 560px wide, in the upper third of the window.
      contentClassName="top-1/2 max-h-[90dvh] sm:max-w-[560px]"
      filter={matchesAllWords}
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        maxLength={160}
        placeholder="Search conversations and commands"
      />
      <CommandList>
        <CommandEmpty>
          {canSearch
            ? term.length < 2
              ? "Enter at least two characters."
              : !search
                ? "Searching messages…"
                : "No matching conversations."
            : "Nothing matches. Search covers conversation titles, not their contents yet."}
        </CommandEmpty>
        {sessions.length > 0 && (
          <CommandGroup heading="Conversations">
            {sessions.map((session) => (
              <CommandItem
                key={session.key}
                value={`session ${session.key}`}
                keywords={[sessionTitle(session)]}
                onSelect={() => run(() => openSession(session.key))}
              >
                <MessageSquare strokeWidth={1.75} />
                <span className="truncate">{sessionTitle(session)}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {search && (
          <CommandGroup heading="Chat history">
            {search.results
              .filter((r) => r.snippet || !sessions.some((s) => s.key === r.key))
              .map((r) => {
                const i = r.snippet.toLowerCase().indexOf(term.toLowerCase());
                return (
                  <CommandItem
                    key={r.key}
                    value={"history " + r.key}
                    keywords={[term]}
                    onSelect={() =>
                      run(() =>
                        openSession(
                          r.key,
                          r.through ? { through: r.through, query: term } : undefined,
                        ),
                      )
                    }
                  >
                    <div className="min-w-0">
                      <div className="truncate">
                        {r.title} {r.archived ? "· Archived" : ""}{" "}
                        <span className="text-xs text-ink-secondary">
                          {r.updatedAt ? new Date(r.updatedAt).toLocaleDateString() : ""}
                        </span>
                      </div>
                      {i >= 0 && (
                        <div className="truncate text-sm text-ink-secondary">
                          {r.snippet.slice(0, i)}
                          <mark>{r.snippet.slice(i, i + term.length)}</mark>
                          {r.snippet.slice(i + term.length)}
                        </div>
                      )}
                    </div>
                  </CommandItem>
                );
              })}
          </CommandGroup>
        )}
        <CommandGroup heading="Go to">
          {visibleNavItems(features).map((item) => (
            <CommandItem
              key={item.id}
              value={`go ${item.id}`}
              keywords={[
                item.label,
                ...(item.section ? [SECTION_LABEL[item.section], "control center"] : []),
              ]}
              onSelect={() => go(item.id)}
            >
              <item.icon strokeWidth={1.75} />
              <span>{item.label}</span>
              {item.section && (
                <span className="ml-auto text-xs text-ink-muted">
                  {SECTION_LABEL[item.section]}
                </span>
              )}
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Commands">
          <CommandItem
            value="command new chat"
            keywords={["new chat conversation"]}
            onSelect={() => run(() => startNewChat())}
          >
            <SquarePen strokeWidth={1.75} />
            New chat
          </CommandItem>
          <CommandItem
            value="command theme system"
            keywords={["appearance theme follow system"]}
            onSelect={() => theme("system")}
          >
            <Monitor strokeWidth={1.75} />
            Appearance: follow system
          </CommandItem>
          <CommandItem
            value="command theme light"
            keywords={["appearance theme light"]}
            onSelect={() => theme("light")}
          >
            <Sun strokeWidth={1.75} />
            Appearance: light
          </CommandItem>
          <CommandItem
            value="command theme dark"
            keywords={["appearance theme dark"]}
            onSelect={() => theme("dark")}
          >
            <Moon strokeWidth={1.75} />
            Appearance: dark
          </CommandItem>
        </CommandGroup>
      </CommandList>
      {search?.incomplete && (
        <p role="status" className="px-4 py-2 text-xs text-ink-secondary">
          {search.error
            ? "Message search unavailable. Showing titles only."
            : "Partial results. Some conversations could not be searched."}
        </p>
      )}
    </CommandDialog>
  );
}
