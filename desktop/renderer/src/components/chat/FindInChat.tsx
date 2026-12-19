import { useState, useEffect, useRef, useMemo } from "react";
import { useChatStore } from "../../stores/chat-store";

export function FindInChat() {
  const loading = useChatStore((s) => s.loading);
  const messages = useChatStore((s) => s.messages);
  const passage = useChatStore((s) => s.passage);
  const [query, setQuery] = useState<string | null>(passage?.query ?? null);
  const [position, setPosition] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  const hits = useMemo(
    () =>
      query
        ? messages.flatMap((m, i) =>
            m.content.toLowerCase().includes(query.toLowerCase()) ? [i] : [],
          )
        : [],
    [messages, query],
  );
  const count = hits.length;
  const index = count ? position % count : 0;
  const selected = hits[index];
  useEffect(() => {
    const find = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented || e.repeat) return;

      if (
        e.key.toLowerCase() !== "f" ||
        !(e.ctrlKey || e.metaKey) ||
        document.querySelector('[role="dialog"]')
      )
        return;
      e.preventDefault();
      setQuery((q) => q ?? "");
      box.current?.select();
    };
    window.addEventListener("keydown", find);
    return () => window.removeEventListener("keydown", find);
  }, []);
  useEffect(() => {
    if (passage) {
      setQuery(passage.query);
      setPosition(
        Math.max(
          0,
          messages.filter((m) => m.content.toLowerCase().includes(passage.query.toLowerCase()))
            .length - 1,
        ),
      );
    }
  }, [passage, messages]);
  useEffect(() => {
    if (selected === undefined || loading) return;
    const row = document.querySelectorAll<HTMLElement>(
      '[data-testid="transcript"] [data-message-role]',
    )[selected];
    if (!row) return;
    row.setAttribute("data-match", "true");
    row.scrollIntoView?.({ block: "center" });
    if (query && typeof Highlight !== "undefined" && CSS.highlights) {
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      const ranges: Range[] = [];
      while (walker.nextNode() && ranges.length < 100) {
        const node = walker.currentNode;
        const text = node.textContent?.toLowerCase() ?? "";
        for (
          let i = text.indexOf(query.toLowerCase());
          i >= 0 && ranges.length < 100;
          i = text.indexOf(query.toLowerCase(), i + query.length)
        ) {
          if (i + query.length > (node.textContent?.length ?? 0)) continue;
          const range = new Range();
          range.setStart(node, i);
          range.setEnd(node, i + query.length);
          ranges.push(range);
        }
      }
      CSS.highlights.set("chat-find", new Highlight(...ranges));
    }
    return () => {
      row.removeAttribute("data-match");
      if (typeof CSS !== "undefined") CSS.highlights?.delete("chat-find");
    };
  }, [selected, messages, loading, query]);
  if (query === null) return null;
  const close = () => {
    setQuery(null);
    document.querySelector<HTMLTextAreaElement>('[aria-label="Message Bitterbot"]')?.focus();
  };
  return (
    <div className="mx-auto flex w-full max-w-[800px] shrink-0 items-center gap-2 px-3 pb-2 text-sm">
      <style>{"::highlight(chat-find) { background-color: #ffdf73; color: #201b00; }"}</style>
      <input
        autoFocus
        ref={box}
        value={query}
        className="h-9 min-w-0 flex-1 rounded-lg border border-control bg-canvas px-3"
        placeholder="Find in loaded messages"
        aria-label="Find in chat"
        onChange={(e) => {
          setQuery(e.target.value);
          setPosition(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            close();
          }
          if (e.key === "Enter") setPosition(index + (e.shiftKey ? count - 1 : 1));
        }}
      />
      <span role="status">
        {count ? index + 1 : 0} / {count}
      </span>
      <button
        className="size-8"
        aria-label="Previous match"
        disabled={!count}
        onClick={() => setPosition(index + count - 1)}
      >
        ↑
      </button>
      <button
        className="size-8"
        aria-label="Next match"
        disabled={!count}
        onClick={() => setPosition(index + 1)}
      >
        ↓
      </button>
      <button className="size-8" aria-label="Close find" onClick={close}>
        ×
      </button>
    </div>
  );
}
