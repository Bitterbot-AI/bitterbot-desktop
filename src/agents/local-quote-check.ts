// A sorted list of unlabelled numbers cannot tell a small model which
// values are limits. Keep each price paired with its own capacity and
// compare in minor units. Unrecognised evidence stays on the normal path.
type Quote = { name: string; price: number; seats: number };
export type QuoteHit = { snippet?: string; superseded?: unknown; citation?: unknown };

const amount = /([$£€])((?:\d{1,3}(?:,\d{3}){1,2}|\d{1,9}))(?:\.(\d{1,2}))?/;
const price = String.raw`(?:costs?|is priced at|is) ${amount.source}`;
const capacity = String.raw`(?:seats|holds|fits|accommodates) (\d{1,6})`;
// Limit displayed labels to short names. Never echo arbitrary note text.
const label = String.raw`^([\p{L}][\p{L}\p{N}'’-]{0,31}(?: [\p{L}\p{N}][\p{L}\p{N}'’-]{0,31}){0,5}) `;
const costFirst = new RegExp(label + price + " and " + capacity + "$", "iu");
const seatsFirst = new RegExp(label + capacity + " and " + price + "$", "iu");
const budgetLine = new RegExp(
  "^(?:(?:our|the) )?(?:absolute |total |maximum )?(?:venue |room )?budget(?: is| of|:) " +
    amount.source +
    "$",
  "i",
);
const countLine =
  /^(?:(?:we expect|we have|we need|there are) (\d{1,6}) (?:attendees|guests|people|seats)|(?:the |our )?(?:headcount|guest count)(?: is|:) (\d{1,6}))$/i;
const small =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(
    " ",
  );

function revisedCount(question: string, original: number) {
  const match =
    /^(?:(?:would|will|could) (?:it|that|they|this) (?:still )?(?:work|fit) if|what if) ([a-z]+|\d{1,6}) (more|extra|additional|fewer|less) (?:people|person|guests?|attendees?)(?: (?:comes?|came|attends?|attended|joins?|joined|shows? up))?\?(?: (?:what (?:should|could) (?:we|I) do(?: then| next)?|what do you recommend|which (?:one|option) works)\?)?$/i.exec(
      question.trim(),
    );
  if (!match) return;
  const delta = /^\d+$/.test(match[1]) ? Number(match[1]) : small.indexOf(match[1].toLowerCase());
  if (delta < 0) return;
  const subtract = /^(?:fewer|less)$/i.test(match[2]);
  const count = original + (subtract ? -delta : delta);
  if (count <= 0) return;
  return { count, expression: original + (subtract ? " − " : " + ") + delta + " = " + count };
}

export function checkQuotes(task: string, hits: QuoteHit[], followUp?: string): string | undefined {
  // Don't silently replace user-specified constraints with retrieved ones.
  if (
    !/\b(?:budget|afford)\b/i.test(task) ||
    !/\b(?:headcount|guest count|seats?|capacity|fit|group)\b/i.test(task) ||
    !/\b(?:quotes?|rooms?|venues?|options?|choices?)\b/i.test(task) ||
    /[\d$£€]|\b(?:more|fewer|less|instead|under|below|strictly|cheapest|closest|accessibility|accessible|parking|dietary|fees?|tax|deposit|discount|distance|location|if|unless|except|exclude|ignoring|without|json|table|format|availability|available|dates?)\b/i.test(
      task,
    )
  )
    return;

  const quotes = new Map<string, Quote>();
  const sources = new Set<string>();
  let budget: number | undefined, headcount: number | undefined, currency: string | undefined;
  function money(symbol: string, whole: string, fraction = "") {
    if (currency && currency !== symbol) return;
    currency = symbol;
    return Number(whole.replaceAll(",", "")) * 100 + Number(fraction.padEnd(2, "0"));
  }
  for (const { snippet, superseded, citation } of hits) {
    if (
      !snippet ||
      superseded ||
      snippet.length > 4096 ||
      /\[untrusted instruction omitted\]/.test(snippet)
    )
      return;
    if (typeof citation === "string" && /^memory\/[\w.-]+\.md#L\d+(?:-L\d+)?$/.test(citation))
      sources.add(citation);
    for (const raw of snippet.split(/(?<=[.!?])\s+|\n/)) {
      const line = raw.trim().replace(/[.!?]$/, "");
      if (!line || (typeof citation === "string" && citation && line === "Source: " + citation))
        continue;
      const count = countLine.exec(line);
      if (count) {
        const n = Number(count[1] ?? count[2]);
        if (!n || (headcount !== undefined && n !== headcount)) return;
        headcount = n;
        continue;
      }
      const limit = budgetLine.exec(line);
      if (limit) {
        const value = money(limit[1], limit[2], limit[3]);
        if (value === undefined || (budget !== undefined && value !== budget)) return;
        budget = value;
        continue;
      }
      const first = costFirst.exec(line);
      const match = first ?? seatsFirst.exec(line);
      if (!match) {
        // Only skip short headings or booking status. Unparsed sentences
        // might add a requirement, a surcharge or a correction.
        if (
          !/^(?:[\p{L}’'-]+ ){1,5}(?:plans?|notes?|quotes?|brief|estimates?|options?|workshop|event|dinner|meetup|conference|meeting|party)$/iu.test(
            line,
          ) &&
          !/^No (?:reservation|booking) has been made$/i.test(line)
        )
          return;
        continue;
      }
      const offset = first ? 2 : 3;
      const value = money(match[offset], match[offset + 1], match[offset + 2]);
      const seats = Number(match[first ? 5 : 2]);
      const name = match[1],
        key = name.toLowerCase();
      const old = quotes.get(key);
      if (!seats || value === undefined || (old && (old.price !== value || old.seats !== seats)))
        return;
      quotes.set(key, { name, price: value, seats });
    }
  }
  if (!headcount || budget === undefined || !currency || !quotes.size || quotes.size > 8) return;
  const revised = followUp ? revisedCount(followUp, headcount) : undefined;
  if (followUp && !revised) return;
  const needed = revised?.count ?? headcount;
  const format = (n: number) =>
    currency +
    Math.floor(n / 100).toString() +
    (n % 100 ? "." + String(n % 100).padStart(2, "0") : "");
  const eligible: string[] = [],
    lines: string[] = [];
  for (const { name, price, seats } of quotes.values()) {
    const fits = seats >= needed && price <= budget;
    if (fits) eligible.push(name);
    const room =
      seats === needed
        ? "exact fit"
        : seats > needed
          ? seats - needed + " spare"
          : needed - seats + " short";
    const cost =
      price === budget
        ? "exactly on budget"
        : format(Math.abs(price - budget)) + (price < budget ? " under budget" : " over budget");
    lines.push(
      "- " +
        name +
        " has " +
        seats +
        " seats (" +
        room +
        ") and costs " +
        format(price) +
        " (" +
        cost +
        ").",
    );
  }
  const decision =
    eligible.length === 0
      ? "None of these options fits. Ask for another quote."
      : eligible.length === 1
        ? eligible[0] + " meets both limits."
        : "These options meet both limits — " + eligible.join(", ") + ".";
  return [
    decision,
    (revised
      ? "The revised headcount is " + revised.expression + "."
      : "The group has " + needed + " people.") +
      " The budget is " +
      format(budget) +
      ".",
    lines.join("\n"),
    sources.size ? "Based on " + [...sources].join(", ") + "." : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
