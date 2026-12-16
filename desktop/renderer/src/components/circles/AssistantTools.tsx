import { useState } from "react";
import { useCirclesStore } from "../../stores/circles-store";
import type { AssistantState } from "../../stores/circles-types";
import { useGatewayStore } from "../../stores/gateway-store";

const button = "rounded border px-2 py-1 hover:bg-muted disabled:opacity-50";
const field = "rounded bg-background border p-1.5 min-w-0";
function nextDay() {
  const d = new Date(Date.now() + 86400000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function WeeklyRoutine({
  circleId,
  routine,
}: {
  circleId: string;
  routine: AssistantState["routine"];
}) {
  const [date, setDate] = useState(nextDay);
  const [action, setAction] = useState("catchup");
  const [guidance, setGuidance] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const update = async () => {
    setBusy(true);
    setError("");
    try {
      await useGatewayStore
        .getState()
        .request("circles.assistant.routine", {
          circleId,
          routine: routine ? null : { action, guidance, nextAt: new Date(date).getTime() },
        });
      await useCirclesStore.getState().loadDrafts(circleId);
      setGuidance("");
    } catch {
      setError(
        routine
          ? "Could not stop the routine. Try again."
          : "Could not schedule. Choose a time within the next seven days and check your gateway.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="text-xs space-y-2 rounded border p-2">
      <summary className="cursor-pointer font-medium">
        {routine
          ? "Weekly " +
            { catchup: "summary", tasks: "task list", brief: "brief" }[routine.action] +
            " · " +
            new Date(routine.nextAt).toLocaleString()
          : "Schedule a weekly private draft"}
      </summary>
      <p>
        Every seven days, send up to 30 messages from the past week and these instructions to your
        model. Quiet weeks are skipped. Only you see the result until you share it.
      </p>
      {routine ? (
        <p className="whitespace-pre-wrap">{routine.guidance}</p>
      ) : (
        <>
          <div className="flex gap-2 flex-wrap">
            <select
              aria-label="Weekly action"
              className={field}
              value={action}
              onChange={(e) => setAction(e.target.value)}
            >
              <option value="catchup">Summary</option>
              <option value="tasks">Task list</option>
              <option value="brief">Brief</option>
            </select>
            <input
              aria-label="First run within seven days"
              className={field}
              type="datetime-local"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <input
            className={field + " w-full"}
            aria-label="Weekly instructions"
            placeholder="Optional focus for each draft"
            value={guidance}
            onChange={(e) => setGuidance(e.target.value)}
            maxLength={1000}
          />
        </>
      )}
      <button type="button" className={button} disabled={busy} onClick={() => void update()}>
        {routine ? "Stop weekly drafts" : "Start weekly drafts"}
      </button>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
type Hit = { url: string; title: string };
export type Source = { url: string; sourceId: string; excerpt: string };
export function PublicEvidence({
  circleId,
  sources,
  onChange,
}: {
  circleId: string;
  sources: Source[];
  onChange: (s: Source[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function request(url?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const client = useGatewayStore.getState();
      if (url) {
        const source = await client.request<Source>("circles.assistant.source", { circleId, url });
        if (!sources.some((s) => s.url === source.url)) onChange([...sources, source]);
        if (query.trim() === url) setQuery("");
      } else {
        const { results } = await client.request<{ results: Hit[] }>("circles.assistant.search", {
          circleId,
          query,
        });
        setHits(results);
        if (!results.length)
          setError("No results. Try a different search or paste a public HTTPS page.");
      }
    } catch {
      setError(
        url
          ? "Could not read this page. Check the link and web fetch settings."
          : "Check your search provider or enter a public HTTPS link instead.",
      );
    } finally {
      setBusy(false);
    }
  }
  const direct = query.trim().startsWith("https://");
  return (
    <div className="text-xs space-y-2">
      <details className="space-y-2">
        <summary className="cursor-pointer">Add public evidence · {sources.length}/3</summary>
        <p>
          Your search provider receives only this query. Loading a page sends its URL to the web
          fetch service. Selected excerpts go to your model when you ask. Links appear in the draft.
        </p>
        <div className="flex gap-1">
          <input
            className={field + " flex-1"}
            aria-label="Public query or HTTPS link"
            placeholder="Public search or https://…"
            value={query}
            maxLength={350}
            onChange={(e) => {
              setQuery(e.target.value);
              setHits([]);
            }}
          />
          <button
            className={button}
            disabled={busy || !query.trim() || sources.length >= 3}
            onClick={() => void request(direct ? query.trim() : undefined)}
          >
            {direct ? "Load page" : "Search web"}
          </button>
        </div>
        {hits.map((h, i) => (
          <button
            key={i}
            className="block text-left break-all underline"
            disabled={busy || sources.length >= 3 || sources.some((s) => s.url === h.url)}
            onClick={() => void request(h.url)}
          >
            Load · {h.title} · {h.url}
          </button>
        ))}
        {busy && <span role="status">Loading…</span>}
        {error && <p role="alert">{error}</p>}
      </details>
      {sources.map((s, i) => (
        <div key={s.sourceId} className="flex gap-2 items-start">
          <details className="min-w-0 flex-1">
            <summary className="cursor-pointer break-all">
              W{i + 1} · {s.url}
            </summary>
            <p className="max-h-32 overflow-y-auto break-words">{s.excerpt}</p>
          </details>
          <button
            disabled={busy}
            onClick={() => onChange(sources.filter((t) => t !== s))}
            className="underline"
          >
            Remove
          </button>
        </div>
      ))}
    </div>
  );
}
export function DraftFeedback({ circleId, draftId }: { circleId: string; draftId: string }) {
  const [rating, setRating] = useState("");
  const [busy, setBusy] = useState(false);
  async function rate(vote: string) {
    setBusy(true);
    try {
      await useGatewayStore
        .getState()
        .request("circles.assistant.feedback", { circleId, draftId, vote });
      setRating(vote);
    } catch {
      setRating("error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="text-xs">
      <summary className="cursor-pointer">
        {rating && rating !== "error" ? "Feedback saved locally" : "Rate this draft"}
      </summary>
      <p>
        Mark off-topic or repeated drafts to hide matching automatic suggestions for four weeks in
        this circle.
      </p>
      <div className="flex gap-1 mt-1">
        {Object.entries({
          helpful: "Helpful",
          irrelevant: "Off topic",
          repeated: "Repetitive",
        }).map(([vote, label]) => (
          <button
            key={vote}
            className={button + " aria-pressed:bg-muted"}
            disabled={busy}
            aria-pressed={rating === vote}
            onClick={() => void rate(vote)}
          >
            {label}
          </button>
        ))}
      </div>
      {rating === "error" && <span role="alert">Could not save feedback.</span>}
    </details>
  );
}
