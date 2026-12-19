import { useRef, useCallback, useEffect } from "react";

export function FileEditor({
  content,
  lineCount,
  onContentChange,
  onSave,
  onExit,
}: {
  content: string;
  lineCount: number;
  onContentChange: (value: string) => void;
  onSave: () => void;
  onExit: () => void;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lineNumbersRef = useRef<HTMLDivElement>(null);

  const handleScroll = useCallback(() => {
    if (textareaRef.current && lineNumbersRef.current) {
      lineNumbersRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      // Ctrl+S / Cmd+S → save
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        onSave();
        return;
      }
      // Escape → exit edit mode
      if (e.key === "Escape") {
        e.preventDefault();
        onExit();
        return;
      }
      // Tab and Shift+Tab move between the editor, comparison and save controls.
    },
    [onSave, onExit],
  );

  // Focus textarea on mount
  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  const lines = content.split("\n");
  const actualLineCount = Math.max(lineCount, lines.length);

  return (
    <div className="flex flex-1 overflow-hidden bg-card/60">
      {/* Line numbers */}
      <div
        ref={lineNumbersRef}
        className="flex-shrink-0 py-3 pl-2 pr-1 select-none text-right font-mono text-sm leading-[1.45] text-muted-foreground overflow-hidden"
      >
        {Array.from({ length: actualLineCount }, (_, i) => (
          <div key={i}>{i + 1}</div>
        ))}
      </div>
      {/* Textarea */}
      <textarea
        aria-label="Edit file content"
        ref={textareaRef}
        value={content}
        onChange={(e) => onContentChange(e.target.value)}
        onScroll={handleScroll}
        onKeyDown={handleKeyDown}
        spellCheck={false}
        className="flex-1 py-3 pr-3 pl-1 font-mono text-sm leading-[1.45] text-foreground bg-transparent border-none focus-visible:ring-2 focus-visible:ring-inset resize-none whitespace-pre overflow-auto caret-purple-400"
      />
    </div>
  );
}
