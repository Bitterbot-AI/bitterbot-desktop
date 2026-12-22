// This is a fixed, unquoted fixture format. Never use it to ingest user files.
export const weeks = [
  {
    file: "week-1.csv",
    expected: ["A1", "A2", "A3", "A4"],
    csv: `id,status,units
A1,completed,70
A2,cancelled,10
A3,completed,50
A4,cancelled,10`,
  },
  {
    file: "week-2.csv",
    expected: ["B1", "B2", "B3"],
    csv: `id,status,units
B1,completed,80
B2,cancelled,8
B3,completed,52`,
  },
] as const;

type Week = { file: string; expected: readonly string[]; csv: string };
type Row = { id: string; line: number; units: number; status: "completed" | "cancelled" };

function readWeek({ file, expected, csv }: Week) {
  const [header, ...lines] = csv.replace(/\r?\n$/, "").split(/\r?\n/);
  const issues: string[] = [];
  if (header !== "id,status,units")
    issues.push(file + " needs columns id, status and units in that order.");
  const rows: Row[] = [];
  const seen = new Set<string>();
  lines.forEach((text, index) => {
    const line = index + 2;
    const fields = text.split(",");
    const [id, status, count] = fields;
    const units = Number(count);
    if (
      fields.length !== 3 ||
      !expected.includes(id) ||
      (status !== "completed" && status !== "cancelled") ||
      !/^(0|[1-9]\d*)$/.test(count) ||
      !Number.isSafeInteger(units)
    ) {
      issues.push(`${file} row ${line} has invalid or unexpected data.`);
    } else if (seen.has(id)) {
      issues.push(`${file} row ${line} repeats ${id}. Resolve the duplicate first.`);
    } else {
      seen.add(id);
      rows.push({ id, status, units, line });
    }
  });
  for (const id of expected) if (!seen.has(id)) issues.push(`${file} is missing ${id}.`);
  const total = rows.reduce((sum, row) => sum + row.units, 0);
  if (!Number.isSafeInteger(total)) issues.push(file + " exceeds the safe total.");
  const cancelled = rows.reduce(
    (sum, row) => (row.status === "cancelled" ? sum + row.units : sum),
    0,
  );
  return { file, rows, issues, total, cancelled, completed: total - cancelled };
}

export function compareWeeks(input: readonly [Week, Week] = weeks) {
  const pair = [readWeek(input[0]), readWeek(input[1])] as const;
  const issues = pair.flatMap((w) => w.issues);
  if (issues.length) return { valid: false, issues } as const;
  function revision(metric: "total" | "completed") {
    const previous = pair[0][metric];
    const current = pair[1][metric];
    const delta = current - previous;
    return {
      metric,
      previous,
      current,
      delta,
      percent: previous === 0 ? null : (delta / previous) * 100,
    };
  }
  return {
    valid: true,
    pair,
    original: revision("total"),
    corrected: revision("completed"),
  } as const;
}
