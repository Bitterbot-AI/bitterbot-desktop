import { FileText } from "lucide-react";
import { useState } from "react";
import { csvPreview, type TextDocument } from "../../lib/documents";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../ui/dialog";

function download(doc: TextDocument) {
  const link = document.createElement("a");
  link.download =
    doc.name.replace(/[^a-zA-Z0-9._ -]/g, "_") + (/\.(csv|txt|md)$/i.test(doc.name) ? "" : ".txt");
  link.href = URL.createObjectURL(new Blob([doc.text], { type: "text/plain;charset=utf-8" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function CsvTable({ text }: { text: string }) {
  const rows = csvPreview(text);
  const [chart, setChart] = useState(false);
  const clipped = rows.length > 50 || rows.some((r) => r.length > 16);
  // Only offer a chart for a complete table with explicit column labels,
  // a category column and finite non-negative values. Keep raw values visible.
  const [headers, ...data] = rows;
  const chartable =
    !clipped &&
    headers?.length >= 2 &&
    headers.length <= 4 &&
    data.length >= 2 &&
    data.length <= 16 &&
    headers.slice(1).every((label) => /[a-z]/i.test(label)) &&
    data.every(
      (row) =>
        row.length === headers.length &&
        row[0].trim() &&
        row
          .slice(1)
          .every((value) => /^\d+(\.\d+)?$/.test(value.trim()) && Number.isFinite(Number(value))),
    );
  return (
    <>
      {chartable && (
        <div className="flex gap-1 self-start rounded-lg bg-subtle p-1 text-xs">
          <button
            type="button"
            className="rounded-md px-3 py-1.5 aria-pressed:bg-canvas"
            aria-pressed={!chart}
            onClick={() => setChart(false)}
          >
            Table
          </button>
          <button
            type="button"
            className="rounded-md px-3 py-1.5 aria-pressed:bg-canvas"
            aria-pressed={chart}
            onClick={() => setChart(true)}
          >
            Chart
          </button>
        </div>
      )}
      {clipped && (
        <p className="text-xs text-ink-secondary">
          Preview limited to 50 rows and 16 columns. Download for the full file.
        </p>
      )}
      {chart && chartable ? (
        <div className="space-y-5 overflow-auto py-1 text-sm">
          {headers.slice(1).map((label, i) => {
            const max = Math.max(...data.map((row) => Number(row[i + 1])));
            return (
              <figure className="space-y-2" key={i}>
                <figcaption className="break-words font-medium">
                  {label} by {headers[0] || "row"}
                </figcaption>
                {data.map((row, j) => (
                  <div
                    className="grid grid-cols-[26%_1fr_auto] items-center gap-3 text-xs tabular-nums"
                    key={j}
                  >
                    <span className="break-words">{row[0]}</span>
                    <div aria-hidden="true" className="h-2 rounded bg-subtle">
                      <div
                        className="h-full rounded bg-brand"
                        style={{ width: (max ? (Number(row[i + 1]) / max) * 100 : 0) + "%" }}
                      />
                    </div>
                    <span className="break-all">{row[i + 1]}</span>
                  </div>
                ))}
              </figure>
            );
          })}
        </div>
      ) : (
        <div className="overflow-auto rounded-md border border-line">
          <table className="w-full text-left text-sm">
            <tbody>
              {rows.slice(0, 50).map((r, i) => (
                <tr className="border-b border-line last:border-0" key={i}>
                  {r.slice(0, 16).map((value, j) => (
                    <td key={j} className="max-w-80 whitespace-pre-wrap break-words px-3 py-2">
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export function DocumentCard({ doc, restore }: { doc: TextDocument; restore?: () => void }) {
  const [open, setOpen] = useState(false);
  const extracted = /\.(pdf|xlsx|docx)$/i.test(doc.name);
  const csv = /\.csv$/i.test(doc.name);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="not-prose flex max-w-full min-w-0 items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-left hover:bg-hover"
          title={"Preview " + doc.name}
        >
          <FileText className="size-4 shrink-0 text-ink-secondary" />
          <span className="min-w-0">
            <span className="block max-w-52 truncate text-sm text-ink">{doc.name}</span>
            <span className="block text-xs text-ink-secondary">
              {extracted ? "Text only" : "Preview"} · {doc.text.length.toLocaleString()} characters
            </span>
          </span>
        </button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85dvh] sm:max-w-2xl flex-col overflow-y-auto">
        <DialogTitle className="break-all pr-6">{doc.name}</DialogTitle>
        <DialogDescription>
          {extracted
            ? "Only extracted text is included. Images, layout and formulas are omitted."
            : csv
              ? "Preview the data or download the full CSV."
              : "Preview or download the text."}
        </DialogDescription>
        {open &&
          (csv ? (
            <CsvTable text={doc.text} />
          ) : (
            <pre className="overflow-auto whitespace-pre-wrap break-words text-sm">{doc.text}</pre>
          ))}
        <div className="flex flex-wrap justify-end gap-2">
          {restore && (
            <Button
              variant="outline"
              type="button"
              onClick={() => {
                setOpen(false);
                restore();
              }}
            >
              Move to draft
            </Button>
          )}
          <Button type="button" onClick={() => download(doc)}>
            Download {extracted ? "text" : csv ? "CSV" : "file"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
