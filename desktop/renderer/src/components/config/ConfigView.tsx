import { useCallback, useEffect, useRef } from "react";
import { cn } from "../../lib/utils";
import { useConfigStore, type ConfigSchema, type ConfigSnapshot } from "../../stores/config-store";
import { useGatewayStore } from "../../stores/gateway-store";
import { useConfirm } from "../ui/confirm-dialog";
import { LoadError } from "../ui/load-error";
import { SettingsForm } from "./SettingsForm";

function ConfigRawView({
  draft,
  onDraftChange,
  onSave,
  onRevert,
  saving,
  baseHash,
}: {
  draft: string;
  onDraftChange: (draft: string) => void;
  onSave: (raw: string, baseHash: string) => void;
  onRevert: () => void;
  saving: boolean;
  baseHash: string;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <button
          onClick={() => onSave(draft, baseHash)}
          disabled={saving}
          className={cn(
            "px-3 py-1.5 text-xs rounded-lg font-medium",
            "bg-brand text-brand-foreground hover:bg-brand/90",
            "disabled:opacity-50 transition-colors",
          )}
        >
          {saving ? "Saving…" : "Save & Apply"}
        </button>
        <button
          onClick={onRevert}
          className="px-3 py-1.5 text-xs rounded-lg bg-muted/30 text-muted-foreground hover:bg-muted/60 border border-border/20"
        >
          Revert
        </button>
      </div>
      <textarea
        aria-label="Raw gateway settings"
        ref={textareaRef}
        value={draft}
        onChange={(e) => onDraftChange(e.target.value)}
        className={cn(
          "w-full min-h-[400px] p-4 text-xs font-mono rounded-xl border",
          "bg-black/20 text-foreground/90",
          "border-border/20 focus:border-brand/50 focus:outline-none",
          "resize-y",
        )}
        spellCheck={false}
      />
    </div>
  );
}

export function ConfigView() {
  const gwStatus = useGatewayStore((s) => s.status);
  const request = useGatewayStore((s) => s.request);
  const snapshot = useConfigStore((s) => s.snapshot);
  const schema = useConfigStore((s) => s.schema);
  const rawMode = useConfigStore((s) => s.rawMode);
  const rawDraft = useConfigStore((s) => s.rawDraft);
  const loading = useConfigStore((s) => s.loading);
  const saving = useConfigStore((s) => s.saving);
  const error = useConfigStore((s) => s.error);
  const setSnapshot = useConfigStore((s) => s.setSnapshot);
  const setSchema = useConfigStore((s) => s.setSchema);
  const setRawMode = useConfigStore((s) => s.setRawMode);
  const setRawDraft = useConfigStore((s) => s.setRawDraft);
  const setLoading = useConfigStore((s) => s.setLoading);
  const setSaving = useConfigStore((s) => s.setSaving);
  const setError = useConfigStore((s) => s.setError);

  const [confirm, modal] = useConfirm();
  const client = useGatewayStore((s) => s.client);
  const methods = useGatewayStore((s) => s.hello?.features?.methods);
  const edits = useConfigStore((s) => s.form);
  const stale = useConfigStore((s) => s.stale);
  const notice = useConfigStore((s) => s.notice);
  const changed = rawDraft !== (snapshot?.raw ?? "");
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    if (gwStatus !== "connected") return;
    const seq = ++sequence.current;
    const valid = () => seq === sequence.current && client === useGatewayStore.getState().client;
    setLoading(true);
    try {
      const res = (await request("config.get", {})) as ConfigSnapshot;
      if (!valid()) return;
      const prev = useConfigStore.getState();
      const baseHash = res.hash ?? res.baseHash;
      if (prev.snapshot && (prev.form.size || prev.rawDraft !== (prev.snapshot.raw ?? ""))) {
        useConfigStore.setState({ stale: prev.snapshot.baseHash !== baseHash });
      } else {
        setSnapshot({ ...res, baseHash });
        setRawDraft(res.raw ?? "");
        useConfigStore.setState({ stale: false });
      }
      setError(null);
    } catch {
      if (valid()) setError("Configuration unavailable. Existing edits have been kept.");
    } finally {
      if (valid()) setLoading(false);
    }
    // The schema (uiHints + reload rules) drives the form; fetched once per
    // connect — it only changes when plugins/channels change (p0-15: this
    // wires the store's previously-empty schema slot).
    try {
      const schemaRes = (await request("config.schema", {})) as ConfigSchema;
      if (valid()) setSchema(schemaRes);
    } catch {
      /* form falls back to fewer rows; raw mode unaffected */
    }
  }, [client, gwStatus, request, setSnapshot, setRawDraft, setLoading, setError, setSchema]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const submit = async (
    method: "config.apply" | "config.patch",
    raw: string,
    baseHash: string,
    needsRestart: boolean,
  ): Promise<false | "scheduled" | "applied"> => {
    if (
      stale ||
      saving ||
      !client ||
      gwStatus !== "connected" ||
      loading ||
      client !== useGatewayStore.getState().client ||
      (methods && !methods.includes(method))
    )
      return false;
    if (snapshot?.exists && !baseHash) {
      setError("Missing configuration revision. Refresh before saving.");
      return false;
    }
    if (
      needsRestart &&
      !(await confirm({
        title: "Apply settings and allow a restart?",
        description:
          "The gateway may disconnect active clients and interrupt running work. Check Overview after reconnecting.",
        actionLabel: "Apply settings",
      }))
    )
      return false;
    if (
      client !== useGatewayStore.getState().client ||
      useConfigStore.getState().snapshot !== snapshot ||
      useConfigStore.getState().stale
    )
      return false;
    setSaving(true);
    try {
      const res = await client.request<{ ok?: boolean; restart?: unknown }>(method, {
        raw,
        baseHash,
      });
      if (client !== useGatewayStore.getState().client) return false;
      if (!res?.ok) throw new Error();
      const restart = Boolean(res.restart);
      useConfigStore.setState({
        notice: restart
          ? "Saved. Restart scheduled. Verify gateway health after reconnecting."
          : "Saved. Check the refreshed values and service status.",
        snapshot: null,
        rawDraft: "",
        form: new Map(),
        error: null,
      });
      await refresh();
      return restart ? "scheduled" : "applied";
    } catch {
      if (client === useGatewayStore.getState().client)
        setError("Save unconfirmed. Refresh to check the revision. Your edits are still here.");
      return false;
    } finally {
      if (client === useGatewayStore.getState().client) setSaving(false);
    }
  };
  const disabled =
    (rawMode && snapshot?.exists && typeof snapshot.raw !== "string") ||
    stale ||
    saving ||
    loading ||
    gwStatus !== "connected" ||
    Boolean(methods && !methods.includes(rawMode ? "config.apply" : "config.patch"));
  return (
    <div className="mx-auto h-full w-full max-w-6xl overflow-y-auto p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Settings</h1>
          <p className="text-sm text-muted-foreground mt-1 [overflow-wrap:anywhere]">
            {snapshot?.path ?? "Gateway configuration"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg overflow-hidden border border-border/20">
            <button
              disabled={changed || saving}
              onClick={() => setRawMode(false)}
              className={cn(
                "px-3 py-1 text-xs transition-colors",
                !rawMode ? "bg-brand/20 text-brand" : "text-muted-foreground hover:bg-muted/40",
              )}
            >
              Form
            </button>
            <button
              disabled={edits.size > 0 || saving}
              onClick={() => setRawMode(true)}
              className={cn(
                "px-3 py-1 text-xs transition-colors",
                rawMode ? "bg-brand/20 text-brand" : "text-muted-foreground hover:bg-muted/40",
              )}
            >
              Raw JSON
            </button>
          </div>
          <button
            onClick={refresh}
            disabled={loading || saving}
            className={cn(
              "px-3 py-1.5 text-xs rounded-lg",
              "bg-brand/10 text-brand hover:bg-brand/30",
              "border border-brand/20 transition-colors",
              loading && "opacity-50",
            )}
          >
            {loading ? "Loading…" : "Refresh"}
          </button>
        </div>
      </div>

      {modal}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      {stale && (
        <p role="alert" className="text-sm">
          Settings changed elsewhere. Your edits are preserved on their original revision. Copy them
          before discarding and refreshing.
        </p>
      )}
      {methods && !methods.includes(rawMode ? "config.apply" : "config.patch") && (
        <p>Editing is unavailable with the current gateway permissions.</p>
      )}
      {error && <LoadError subject="settings" detail={error} retry={refresh} />}

      {!snapshot?.valid && snapshot?.exists && (
        <div className="p-3 rounded-lg bg-warning/10 border border-warning/20 text-warning text-sm">
          The gateway could not validate the file. Repair it on the host if redacted text is
          unavailable.
        </div>
      )}

      {snapshot && (
        <fieldset disabled={disabled} className="min-w-0">
          {rawMode ? (
            <ConfigRawView
              draft={rawDraft}
              onDraftChange={setRawDraft}
              onSave={(raw, base) => void submit("config.apply", raw, base, true)}
              onRevert={() => {
                setRawDraft(snapshot.raw ?? "");
              }}
              saving={saving}
              baseHash={snapshot.baseHash ?? ""}
            />
          ) : (
            <SettingsForm
              snapshot={snapshot}
              schema={schema}
              saving={saving}
              edits={edits}
              onEdits={(form) => useConfigStore.setState({ form })}
              onPatch={(patch, restart) =>
                submit("config.patch", JSON.stringify(patch), snapshot.baseHash ?? "", restart)
              }
            />
          )}
        </fieldset>
      )}
      {stale && (
        <button
          className="text-link py-2"
          onClick={async () => {
            if (
              await confirm({
                title: "Discard these unsaved edits?",
                description: "Refresh with the latest saved settings.",
                actionLabel: "Discard edits",
                destructive: true,
              })
            ) {
              useConfigStore.setState({
                snapshot: null,
                form: new Map(),
                rawDraft: "",
                stale: false,
              });
              void refresh();
            }
          }}
        >
          Discard edits and refresh
        </button>
      )}
    </div>
  );
}
