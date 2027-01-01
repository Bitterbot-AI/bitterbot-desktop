import { useState } from "react";
import { useGatewayStore } from "../../stores/gateway-store";

export function ArtifactPanel() {
  const request = useGatewayStore((s) => s.request);
  const [content, setContent] = useState("");
  const [id, setId] = useState("");
  const [result, setResult] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (save: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (save) {
        const value = await request<{ id: string }>("soapbox.artifact.put", {
          content,
          ttl_seconds: 3600,
        });
        setId(value.id);
        setResult(value);
      } else {
        setResult(await request("soapbox.artifact.get", { id }));
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="space-y-3 rounded-xl border border-line bg-card p-4">
      <summary className="cursor-pointer text-sm font-semibold">Temporary artifacts</summary>
      <p className="text-sm text-muted-foreground">
        The coordinator receives readable text with a one-hour expiry request. This applies only to
        the artifact. Job history and remote copies can remain.
      </p>
      <label className="block text-sm">
        Text content
        <textarea
          className="block w-full rounded-lg border border-border bg-background p-2"
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
      </label>
      <button
        className="rounded-lg bg-muted px-3 py-2 text-sm"
        disabled={busy || !content}
        onClick={() => void run(true)}
      >
        Send with one-hour expiry
      </button>
      <label className="block text-sm">
        Artifact ID
        <input
          className="block w-full rounded-lg border border-border bg-background p-2"
          value={id}
          onChange={(e) => setId(e.target.value)}
        />
      </label>
      <button
        className="rounded-lg bg-muted px-3 py-2 text-sm"
        disabled={busy || !id}
        onClick={() => void run(false)}
      >
        Retrieve artifact
      </button>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {result !== null && (
        <pre className="max-h-40 overflow-auto text-xs whitespace-pre-wrap">
          {JSON.stringify(result, null, 2)}
        </pre>
      )}
    </details>
  );
}
