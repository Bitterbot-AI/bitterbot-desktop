import { BookOpen, Download, Star } from "lucide-react";
import { useRef, useState } from "react";
import {
  groupReadingList,
  maxBytes,
  maxSources,
  openReadingList,
  type ReadingList,
  type ReadingSource,
} from "../../../../../src/compute/reading-list";
import { Button, buttonVariants } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../ui/dialog";

const example = [
  "Urban trees provide shade that reduces summer heat on crowded streets.",
  "Battery storage helps solar power meet electricity demand after dark.",
  "Open data helps cities map heat and plan shade from urban trees.",
  "Solar power forecasts help balance battery storage across the grid.",
  "Wetland restoration gives migrating birds places to feed and rest.",
  "Migrating birds return to coastal marshes after wetland restoration.",
].join("\n");

type Batch = { inputs: string[]; vectors: unknown };
const field =
  "block w-full min-w-0 rounded-lg border border-control bg-background px-3 py-2 text-sm";
async function readText(file: File) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw Error("Choose readable UTF-8 text files.");
  }
}
export async function readSources(files: File[]): Promise<ReadingSource[]> {
  if (
    !files.length ||
    files.length > maxSources ||
    files.some((f) => !/\.(txt|md)$/i.test(f.name)) ||
    files.reduce((sum, f) => sum + f.size, 0) > maxBytes
  )
    throw Error("Select up to 24 .txt or .md files, 32 KiB total.");
  return Promise.all(files.map(async (file) => ({ name: file.name, text: await readText(file) })));
}

function download(list: ReadingList) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(list, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "reading-list.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function ReadingListButton({
  compact = false,
  batch,
}: {
  compact?: boolean;
  batch?: Batch;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<ReadingSource[]>([]);
  const [list, setList] = useState<ReadingList>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);
  const filePicker = useRef<HTMLInputElement>(null);
  const savedPicker = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const pasted = text
    .split(/\r?\n/)
    .filter((t) => t.trim())
    .map((value, i) => ({ name: "Abstract " + (i + 1), text: value }));
  const sources = [...files, ...pasted];
  const bytes = sources.reduce((sum, s) => sum + new TextEncoder().encode(s.text).length, 0);
  const valid = sources.length > 0 && sources.length <= maxSources && bytes <= maxBytes;
  function clear() {
    revision.current++;
    setBusy(false);
    setText("");
    setFiles([]);
    setList(undefined);
    setError("");
  }
  async function processInput(action: () => Promise<ReadingList | ReadingSource[]>) {
    const current = ++revision.current;
    setBusy(true);
    setError("");
    try {
      const next = await action();
      if (current !== revision.current) return;
      if (Array.isArray(next)) setFiles(next);
      else {
        setList(next);
        requestAnimationFrame(() => heading.current?.focus());
      }
    } catch (e) {
      if (current === revision.current)
        setError(
          e instanceof Error && !(e instanceof SyntaxError || e instanceof TypeError)
            ? e.message
            : "Could not read this list. Check its format and open it from a secure window.",
        );
    } finally {
      if (current === revision.current) setBusy(false);
    }
  }
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          revision.current++;
          setBusy(false);
        } else if (batch && !list)
          void processInput(() =>
            groupReadingList(
              batch.inputs.map((value, i) => ({ name: "Input " + (i + 1), text: value })),
              batch.vectors,
            ),
          );
      }}
    >
      <DialogTrigger
        type="button"
        className={buttonVariants({
          variant: compact ? "ghost" : "default",
          size: compact ? "sm" : "default",
        })}
      >
        <BookOpen aria-hidden="true" />
        {batch ? "Group as reading list" : compact ? "Reading list" : "Create a reading list"}
      </DialogTrigger>
      <DialogContent className="max-w-2xl grid-cols-[minmax(0,1fr)] [overflow-wrap:anywhere]">
        <div className="space-y-1 pr-6">
          <DialogTitle>Reading list</DialogTitle>
          <DialogDescription>
            {batch
              ? "Group this completed batch here. No new job or payment."
              : "Group public abstracts by shared words on this device. No uploads, chat messages or model downloads."}
          </DialogDescription>
        </div>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {!batch && !list && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <input
                hidden
                type="file"
                multiple
                accept=".txt,.md"
                aria-label="Choose abstracts"
                ref={filePicker}
                onChange={(e) => {
                  const selected = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  if (selected.length) void processInput(() => readSources(selected));
                }}
              />
              <Button variant="outline" disabled={busy} onClick={() => filePicker.current?.click()}>
                {files.length ? "Replace files" : "Choose files"}
              </Button>
              {!sources.length && (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    setText(example);
                    setError("");
                  }}
                >
                  Try sample
                </Button>
              )}
              <input
                hidden
                type="file"
                accept=".json"
                aria-label="Open reading list file"
                ref={savedPicker}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file)
                    void processInput(async () => {
                      if (file.size > 256 * 1024) throw Error("Choose a saved list under 256 KiB.");
                      return openReadingList(await readText(file));
                    });
                }}
              />
              <Button variant="ghost" disabled={busy} onClick={() => savedPicker.current?.click()}>
                Open saved list
              </Button>
            </div>
            <p className="text-xs text-ink-secondary">
              One abstract per UTF-8 .txt or .md file. Exact copies stay linked to the original.
            </p>
            {files.length > 0 && (
              <ul className="max-h-36 overflow-auto text-sm">
                {files.map((file, i) => (
                  <li key={i} className="flex items-center justify-between gap-2">
                    {file.name}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => setFiles(files.filter((_, j) => j !== i))}
                    >
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <label className="space-y-2 text-sm font-medium">
              Paste abstracts, one per line
              <textarea
                className={field + " mt-2 font-normal"}
                rows={5}
                value={text}
                disabled={busy}
                maxLength={maxBytes}
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => {
                  setError("");
                  setText(e.target.value);
                }}
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p
                role="status"
                className={
                  sources.length && !valid ? "text-danger text-xs" : "text-ink-secondary text-xs"
                }
              >
                {sources.length} / 24 sources · {(bytes / 1024).toFixed(1)} / 32 KiB
                {sources.length > 0 && !valid && " · Remove sources or shorten the text."}
              </p>
              <div className="flex gap-2">
                {!!sources.length && (
                  <Button variant="ghost" onClick={clear}>
                    Clear
                  </Button>
                )}
                <Button
                  disabled={!valid || busy}
                  onClick={() => void processInput(() => groupReadingList(sources))}
                >
                  Group abstracts
                </Button>
              </div>
            </div>
          </>
        )}
        {busy && <p role="status">Reading sources…</p>}
        {list && (
          <ListResult
            list={list}
            change={setList}
            clear={clear}
            edit={!batch && sources.length ? () => setList(undefined) : undefined}
            heading={heading}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ListResult({
  list,
  change,
  clear,
  edit,
  heading,
}: {
  list: ReadingList;
  change: (list: ReadingList) => void;
  clear: () => void;
  edit?: () => void;
  heading: React.RefObject<HTMLHeadingElement>;
}) {
  const { documents, groups, shortlist } = list;
  const byId = new Map(documents.map((d) => [d.id, d]));
  const details = useRef(new Map<string, HTMLDetailsElement>());
  const copies = documents.reduce((sum, d) => sum + d.copies.length, 0);
  return (
    <>
      <div className="space-y-2 rounded-xl bg-muted/50 p-4">
        <h3 className="font-semibold" tabIndex={-1} ref={heading}>
          Read first
        </h3>
        <p className="text-xs text-ink-secondary">
          {documents.length} unique · {copies} duplicates · {groups.length} groups ·{" "}
          {list.method === "keywords"
            ? "Local keyword similarity"
            : "GPU batch similarity · numerical accuracy unverified"}
        </p>
        {shortlist.map((id) => {
          const doc = byId.get(id)!;
          return (
            <button
              key={id}
              className="block w-full rounded-md text-left text-sm hover:bg-hover"
              onClick={() => {
                const source = details.current.get(id);
                if (source) {
                  source.open = true;
                  source.querySelector("summary")?.focus();
                }
              }}
            >
              <span className="font-medium underline underline-offset-2">{doc.name}</span>
              <span className="line-clamp-2 text-ink-secondary">{doc.text.slice(0, 220)}</span>
            </button>
          );
        })}
      </div>
      <p className="text-xs text-ink-secondary">
        The initial picks represent the largest groups. Rename topics or use the stars to change up
        to two picks.
      </p>
      {groups.map((group, i) => (
        <section key={i} className="space-y-1">
          <input
            className={field + " font-medium"}
            maxLength={160}
            aria-label={"Topic " + (i + 1)}
            value={group.label}
            onChange={(e) =>
              change({
                ...list,
                groups: groups.map((g, j) => (i === j ? { ...g, label: e.target.value } : g)),
              })
            }
          />
          {group.ids.map((id) => {
            const doc = byId.get(id)!;
            const picked = shortlist.includes(id);
            return (
              <div key={id} className="flex items-start gap-1 border-b border-line py-1">
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={"Read first · " + doc.name}
                  aria-pressed={picked}
                  disabled={picked ? shortlist.length === 1 : shortlist.length === 2}
                  onClick={() =>
                    change({
                      ...list,
                      shortlist: picked ? shortlist.filter((x) => x !== id) : [...shortlist, id],
                    })
                  }
                >
                  <Star fill={picked ? "currentColor" : "none"} aria-hidden="true" />
                </Button>
                <details
                  className="min-w-0 flex-1 text-sm"
                  ref={(node) => {
                    if (node) details.current.set(id, node);
                    else details.current.delete(id);
                  }}
                >
                  <summary className="cursor-pointer py-2">
                    {doc.name}
                    {doc.copies.length > 0 && " · Also in " + doc.copies.join(", ")}
                  </summary>
                  <p className="whitespace-pre-wrap pb-3">{doc.text}</p>
                </details>
              </div>
            );
          })}
        </section>
      ))}
      <p className="text-xs text-ink-secondary">
        Save a JSON file with full source text and names to reopen later. Clearing this view leaves
        your files intact.
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        {edit && (
          <Button variant="ghost" onClick={edit}>
            Edit inputs
          </Button>
        )}
        <Button variant="outline" onClick={clear}>
          Clear list
        </Button>
        <Button disabled={groups.some((g) => !g.label.trim())} onClick={() => download(list)}>
          <Download aria-hidden="true" />
          Save list
        </Button>
      </div>
    </>
  );
}
