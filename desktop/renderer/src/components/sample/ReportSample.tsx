import { ChartColumn } from "lucide-react";
import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "../ui/dialog";
import { compareWeeks, weeks } from "./service-report";

const button = "rounded-lg border border-line px-3 py-2 text-sm font-medium hover:bg-hover";
const signed = new Intl.NumberFormat("en", { signDisplay: "exceptZero", maximumFractionDigits: 1 });

export function ReportSample() {
  return (
    <Dialog>
      <DialogTrigger className={button + " inline-flex items-center gap-2"}>
        <ChartColumn aria-hidden="true" className="size-4" />
        Try a private report
      </DialogTrigger>
      <DialogContent className="max-w-xl text-foreground text-sm">
        <DialogTitle className="pr-6">Weekly service report</DialogTitle>
        <DialogDescription>
          Two sample files, calculated in this browser. No model call, charge or delivery. Changes
          last until you close this sample.
        </DialogDescription>
        <ReportBody />
      </DialogContent>
    </Dialog>
  );
}

function ReportBody() {
  const [mode, setMode] = useState<"original" | "preview" | "applied">("original");
  const [missing, setMissing] = useState(false);
  const report = compareWeeks(
    missing
      ? [weeks[0], { ...weeks[1], csv: weeks[1].csv.split("\n").slice(0, -1).join("\n") }]
      : weeks,
  );
  const corrected = mode !== "original";
  const revision =
    mode === "preview" ? "Preview of revision 2" : corrected ? "Revision 2" : "Revision 1";
  const result = report.valid ? (corrected ? report.corrected : report.original) : null;
  return (
    <>
      <div role="status" aria-atomic="true" className="space-y-1">
        <p className="font-semibold">
          {revision} · {corrected ? "Completed only" : "All requests"}
        </p>
        {report.valid && result ? (
          <>
            <p className="text-xl font-semibold tabular-nums">
              {result.previous} → {result.current} requests
            </p>
            <p>
              Change {signed.format(result.delta)}{" "}
              {result.percent === null
                ? "(no baseline for a percentage)"
                : "(" + signed.format(result.percent) + "%)"}
            </p>
            <p>
              Cancelled units {report.pair[0].cancelled} → {report.pair[1].cancelled} ·{" "}
              {corrected ? "excluded" : "included"}
            </p>
            <p>
              {corrected
                ? "Revision 1 counted " +
                  report.original.previous +
                  " → " +
                  report.original.current +
                  " on the same rows."
                : "Both weeks include cancellations."}
            </p>
          </>
        ) : (
          <p>Totals withheld. {!report.valid && report.issues.join(" ")}</p>
        )}
      </div>
      {report.valid && result && (
        <>
          <div aria-hidden="true" className="space-y-2">
            {report.pair.map((week, i) => (
              <div key={week.file} className="flex items-center gap-3">
                <span>Week {i + 1}</span>
                <div className="flex-1 bg-muted rounded-sm">
                  <div
                    className="h-3 bg-primary rounded-sm"
                    style={{
                      width:
                        (100 * week[result.metric]) /
                          Math.max(1, ...report.pair.map((w) => w.total)) +
                        "%",
                    }}
                  />
                </div>
                <span className="tabular-nums">{week[result.metric]}</span>
              </div>
            ))}
          </div>
          <details className="space-y-3">
            <summary className="cursor-pointer font-medium underline underline-offset-4">
              Inspect rows and calculation
            </summary>
            {report.pair.map((w) => (
              <table key={w.file} className="text-left w-full text-xs tabular-nums">
                <caption className="text-left font-semibold pb-1">{w.file} · input v1</caption>
                <thead>
                  <tr>
                    {["Row", "ID", "Status", "Units", "Counted"].map((label) => (
                      <th scope="col" key={label}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {w.rows.map((row) => (
                    <tr key={row.id} className="border-t">
                      <td>{row.line}</td>
                      <td>{row.id}</td>
                      <td>{row.status}</td>
                      <td>{row.units}</td>
                      <td>{corrected && row.status === "cancelled" ? "No" : "Yes"}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={5} className="pt-1 font-medium">
                      {w.rows
                        .filter((row) => !corrected || row.status === "completed")
                        .map((r) => r.units)
                        .join(" + ")}{" "}
                      = {w[result.metric]}
                    </td>
                  </tr>
                </tfoot>
              </table>
            ))}
            <p>
              Week 2 minus week 1 gives {result.current} − {result.previous} = {result.delta}.
              {result.percent !== null &&
                " Divide by " + result.previous + " and multiply by 100 for the percentage."}
            </p>
          </details>
        </>
      )}
      <section
        className="rounded-lg border border-line p-3 space-y-2"
        aria-label="Report correction"
      >
        <p className="font-medium">For this report only</p>
        <p>Exclude cancelled requests and show the cancelled units.</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={button}
            disabled={!report.valid && mode !== "applied"}
            onClick={() =>
              setMode(mode === "original" ? "preview" : mode === "preview" ? "applied" : "original")
            }
          >
            {mode === "original"
              ? "Preview correction"
              : mode === "preview"
                ? "Apply correction"
                : "Undo correction"}
          </button>
          {mode === "preview" && (
            <button type="button" className={button} onClick={() => setMode("original")}>
              Keep revision 1
            </button>
          )}
        </div>
      </section>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={missing} onChange={(e) => setMissing(e.target.checked)} />
        Test a missing row in week 2
      </label>
    </>
  );
}
