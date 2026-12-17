import { useState } from "react";
import type { MemorySource } from "../../lib/memory-sources";
import { useChatStore } from "../../stores/chat-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useUIStore } from "../../stores/ui-store";
import type { MemorySummary } from "../memory/MemoryView";
import { useMemoryReview } from "../memory/useMemoryReview";

export function MemorySources({ sources }: { sources: MemorySource[] }) {
  const project = sources.every((source) => source.source === "project");
  return (
    <details className="mb-2 min-w-0 max-w-full rounded-lg border border-line text-sm">
      <summary className="cursor-pointer px-3 py-2 font-medium text-ink-secondary hover:text-ink">
        {sources.length} {project ? "project" : "memory"}{" "}
        {sources.length === 1 ? "result" : "results"}
      </summary>
      <p className="px-3 pb-2 text-xs text-ink-secondary">
        {project
          ? "These excerpts came from project files at the time of this reply."
          : "Returned by memory search at the time of this reply. Changes affect future searches. This transcript stays the same."}
      </p>
      <ul>
        {sources.map((source) => (
          <SourceRow
            key={JSON.stringify([source.path, source.line, source.snippet])}
            source={source}
          />
        ))}
      </ul>
      {!project && (
        <button
          type="button"
          onClick={() => useUIStore.getState().setActiveTab("memory")}
          className="px-3 py-2 text-link"
        >
          Manage memories
        </button>
      )}
    </details>
  );
}

function SourceRow({ source }: { source: MemorySource }) {
  const client = useGatewayStore((s) => s.client);
  const hello = useGatewayStore((s) => s.hello);
  const session = useChatStore((s) => s.sessionKey);
  const canReview =
    source.source === "memory" &&
    !source.superseded &&
    // Token-only connections have no device auth block. The gateway
    // advertises sessions.search exclusively to administrators.
    (hello?.auth
      ? hello.auth.scopes?.includes("operator.admin")
      : hello?.features?.methods?.includes("sessions.search")) &&
    ["sessions.resolve", "memory.list", "memory.get", "memory.forgetPreview"].every((method) =>
      hello?.features?.methods?.includes(method),
    );
  const [review, dialog] = useMemoryReview();
  const [current, setCurrent] = useState<(MemorySummary & { agentId?: string }) | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const action = "text-link disabled:opacity-50 hover:underline";
  const run = async (mode: "inspect" | "edit" | "forget") => {
    const gateway = useGatewayStore.getState();
    if (
      !client ||
      client !== gateway.client ||
      gateway.status !== "connected" ||
      busy ||
      !canReview
    )
      return;
    setBusy(true);
    setNotice("");
    try {
      const resolved = await client.request<{ key: string }>("sessions.resolve", { key: session });
      const agentId = /^agent:([^:]+):/.exec(resolved.key)?.[1];
      if (
        !resolved.key ||
        (resolved.key.startsWith("agent:") && !agentId) ||
        (current && current.agentId !== agentId) ||
        useChatStore.getState().sessionKey !== session
      )
        throw new Error();
      const scope = agentId ? { agentId } : {};
      // A transcript can contain arbitrary IDs. Resolve only a unique, live,
      // owner-editable exact match, even on a second click after inspection.
      const { memories, nextCursor } = await client.request<{
        memories: MemorySummary[];
        nextCursor: number | null;
      }>("memory.list", { kind: "own", q: source.snippet, limit: 2, ...scope });
      const item = memories[0];
      if (
        memories.length !== 1 ||
        nextCursor != null ||
        !item.editable ||
        item.kind !== "own" ||
        item.path !== source.path ||
        (current && current.id !== item.id)
      )
        throw new Error();
      const detail = await client.request<MemorySummary & { text: string }>("memory.get", {
        id: item.id,
        ...scope,
      });
      if (
        detail.id !== item.id ||
        !detail.editable ||
        detail.path !== source.path ||
        detail.text.trim() !== source.snippet ||
        client !== useGatewayStore.getState().client ||
        useChatStore.getState().sessionKey !== session
      )
        throw new Error();
      if (mode === "inspect") {
        setCurrent({ ...detail, agentId });
        return;
      }
      const text = mode === "edit" ? draft?.trim() : undefined;
      if (!current || (mode === "edit" && !text)) return;
      const approval = await review(item.id, text, agentId);
      if (
        !approval ||
        !("planHash" in approval) ||
        !approval.planHash ||
        client !== useGatewayStore.getState().client ||
        useChatStore.getState().sessionKey !== session
      )
        return;
      await client.request(mode === "edit" ? "memory.edit" : "memory.forget", {
        id: item.id,
        ...scope,
        ...(text ? { text } : {}),
        ...approval,
      });
      setNotice(mode === "edit" ? "Memory corrected." : "Memory forgotten.");
      setCurrent(null);
      setDraft(null);
    } catch {
      setNotice("Couldn’t verify the current memory. Open Manage memories to check it.");
      setCurrent(null);
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="space-y-2 border-t border-line px-3 py-3 [overflow-wrap:anywhere]">
      <p className="text-xs text-ink-secondary">
        {source.name || source.path}
        {source.line ? " · Line " + source.line : ""}
        {source.superseded ? " · Superseded" : ""}
      </p>
      <p className="whitespace-pre-wrap">{source.snippet}</p>
      {notice && (
        <p role="status" className="text-xs text-ink-secondary">
          {notice}
        </p>
      )}
      {canReview &&
        !notice &&
        (current ? (
          <>
            {current.updatedAt && (
              <p className="text-xs text-ink-secondary">
                Saved {new Date(current.updatedAt).toLocaleString()}
              </p>
            )}
            {draft !== null && (
              <textarea
                aria-label="Correct memory"
                className="min-h-24 w-full rounded-md border border-control bg-canvas p-2 text-base"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                disabled={busy}
              />
            )}
            <div className="flex flex-wrap gap-4">
              {draft === null ? (
                <>
                  <button
                    type="button"
                    className={action}
                    disabled={busy}
                    onClick={() => setDraft(source.snippet)}
                  >
                    Correct
                  </button>
                  <button
                    type="button"
                    className={action}
                    disabled={busy}
                    onClick={() => void run("forget")}
                  >
                    Forget
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className={action}
                    disabled={busy || !draft.trim() || draft.trim() === source.snippet}
                    onClick={() => void run("edit")}
                  >
                    Review change
                  </button>
                  <button
                    type="button"
                    className={action}
                    disabled={busy}
                    onClick={() => setDraft(null)}
                  >
                    Cancel
                  </button>
                </>
              )}
            </div>
          </>
        ) : (
          <button
            type="button"
            className={action}
            disabled={busy}
            onClick={() => void run("inspect")}
          >
            Check saved memory
          </button>
        ))}
      {dialog}
    </li>
  );
}
