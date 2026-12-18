import { useState } from "react";
import { useWorkspaceStore, type TabEntry } from "../../stores/workspace-store";

const action = "underline underline-offset-4 text-sm px-1 py-1.5 disabled:opacity-50";

export function CompareText({
  before,
  after,
  label = "Compare changes",
  table = false,
}: {
  before: string;
  after: string;
  label?: string;
  table?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-w-0">
      <button type="button" aria-expanded={open} className={action} onClick={() => setOpen(!open)}>
        {label}
      </button>
      {open && <Lines before={before} after={after} table={table} />}
    </div>
  );
}

function Lines({ before, after, table }: { before: string; after: string; table: boolean }) {
  const a = before.split("\n"),
    b = after.split("\n");
  const differences: number[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) differences.push(i);
  if (!differences.length) return <p>No differences.</p>;
  return (
    <div
      className="max-h-52 overflow-auto text-sm"
      tabIndex={0}
      role="region"
      aria-label="Changed lines"
    >
      <p>
        {differences.length} differing line positions
        {table ? " · Raw table lines, including headers" : ""}.{" "}
        {differences.length > 100 ? "Showing the first 100." : ""}
      </p>
      {differences.slice(0, 100).map((i) => (
        <div key={i} className="border-t py-2 font-mono text-xs whitespace-pre-wrap break-all">
          <div>Line {i + 1} · Before</div>
          <del className="block">{a[i] === undefined ? "(absent)" : a[i] || "(blank)"}</del>
          <div>After</div>
          <ins className="block">{b[i] === undefined ? "(absent)" : b[i] || "(blank)"}</ins>
        </div>
      ))}
    </div>
  );
}

export function FileChanges({ tab }: { tab: TabEntry }) {
  const check = useWorkspaceStore((s) => s.checkVersion);
  const table = /\.[ct]sv$/i.test(tab.path);
  return (
    <div className="max-h-[42%] overflow-auto px-3 py-1 text-sm text-ink-secondary border-b border-line">
      {tab.reviewError && (
        <p role="alert" className="break-words">
          {tab.reviewError}
        </p>
      )}
      {tab.pendingSave ? (
        <p role="status">Saving…</p>
      ) : (
        tab.lastSave && (
          <p role="status">
            {tab.lastSave.action === "unchanged"
              ? "Unchanged"
              : tab.lastSave.action === "restore"
                ? "Restored as a new version"
                : "Saved"}{" "}
            · {tab.lastSave.revision.slice(0, 10)} · {tab.lastSave.bytes} bytes
          </p>
        )
      )}
      <div className="flex flex-wrap gap-x-3 items-start">
        {tab.dirty && <CompareText before={tab.content} after={tab.editContent} table={table} />}
        <button
          className={action}
          disabled={!!tab.pendingSave}
          onClick={() => void check(tab.path, "latest")}
        >
          Check latest
        </button>
        {tab.revision && (
          <button
            disabled={!!tab.pendingSave}
            className={action}
            onClick={() => void check(tab.path, "history")}
          >
            Previous version
          </button>
        )}
      </div>
      {tab.editing && tab.revision && /\.(txt|csv|tsv|md)$/i.test(tab.path) && (
        <label className="flex items-start gap-2 py-1">
          <input
            disabled={!!tab.pendingSave}
            className="mt-1"
            type="checkbox"
            checked={!!tab.keep}
            onChange={() => void check(tab.path, "keep")}
          />
          Keep one previous version on the gateway for up to 7 days. Admin only, 128 KB max. Leave
          off for sensitive files.
        </label>
      )}
      {tab.latest &&
        (tab.latest.revision === tab.revision ? (
          <p>Up to date.</p>
        ) : (
          <>
            <CompareText
              label="Compare latest with your draft"
              before={tab.latest.content}
              after={tab.editContent}
              table={table}
            />
            <button
              className={action}
              disabled={!!tab.pendingSave}
              onClick={() => void check(tab.path, "adopt")}
            >
              Use latest as base and keep my draft
            </button>
          </>
        ))}
      {tab.prior === null && <p>No recoverable copy for this version.</p>}
      {tab.prior && (
        <>
          <p>
            Previous copy from {new Date(tab.prior.at).toLocaleString()}. Restoring replaces this
            file and keeps the current version. It cannot undo commands, payments or external
            actions.
          </p>
          <CompareText
            label="Compare before restoring"
            before={tab.content}
            after={tab.prior.content}
            table={table}
          />
          <button
            className={action}
            disabled={!!tab.pendingSave || tab.dirty}
            onClick={() => void check(tab.path, "restore")}
          >
            Restore as a new version
          </button>
          <button
            className={action}
            disabled={!!tab.pendingSave}
            onClick={() => void check(tab.path, "forget")}
          >
            Delete previous copy
          </button>
        </>
      )}
    </div>
  );
}
