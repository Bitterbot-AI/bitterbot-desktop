import { Check, Coins, Fingerprint, RefreshCw, ShieldCheck, Trash2, X } from "lucide-react";
/**
 * PLAN-48: Spend Grants & Approvals — the human-facing consent surface.
 *
 * Pending escalations (out-of-scope spends the agent paused on) surface here for
 * one-tap approve/deny; the owner sets and revokes the standing spend budgets the
 * agent operates within. The "scope once, escalate out-of-scope" model, made
 * operable. Talks to the spendGrant.* gateway RPCs.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { describeError } from "../../lib/describe-error";
import { passkeyCeremony, type StepUpMethod } from "../../lib/step-up";
import { cn } from "../../lib/utils";
import { useGatewayStore } from "../../stores/gateway-store";
import {
  useSpendGrantsStore,
  type SpendApproval,
  type SpendGrantRow,
} from "../../stores/spend-grants-store";
import { EnableFlagButton } from "../config/EnableFlagButton";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "../ui/dialog";
import { LoadError } from "../ui/load-error";

const DAY = 86_400;

// D-4 conservative first-run defaults: require a grant for any spend (so an
// out-of-scope spend escalates instead of paying) and step up on spends at or
// above a small floor. "Can't spend much alone" — loosened later by choice.
const SAFE_DEFAULT_STEPUP_USD = 5;
const SAFE_DEFAULTS_PATCH = {
  a2a: {
    payment: {
      consent: { grantsRequired: true },
      escalation: { stepUpThresholdUsd: SAFE_DEFAULT_STEPUP_USD },
    },
  },
};
const FIRST_RUN_DISMISS_KEY = "bitterbot.spendGrants.firstRunDismissed";

function fmtUsd(amount: string | number): string {
  const n = typeof amount === "number" ? amount : Number.parseFloat(amount);
  return Number.isFinite(n) ? `$${n.toFixed(2)}` : "$?";
}
function fmtPeriod(sec: number): string {
  if (sec === DAY) return "day";
  if (sec === DAY * 7) return "week";
  if (sec === 3600) return "hour";
  if (sec % DAY === 0) return `${sec / DAY} days`;
  if (sec % 3600 === 0) return `${sec / 3600}h`;
  return `${sec}s`;
}
function fmtPayee(a: string): string {
  if (a === "*") return "any payee";
  return a;
}
function fmtDate(unixSec: number): string {
  return new Date(unixSec * 1000).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function fmtAgo(ms: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}

function ApprovalCard({
  approval,
  onApprove,
  onDeny,
  busy,
  stepUp,
}: {
  approval: SpendApproval;
  onApprove: () => void;
  onDeny: (id: string) => void;
  busy: boolean;
  /** True when this amount is at/above the step-up threshold. */
  stepUp: boolean;
}) {
  return (
    <div className="rounded-xl border border-warning/30 bg-warning/5 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-44 [overflow-wrap:anywhere]">
          <div className="text-lg font-semibold text-foreground">
            {fmtUsd(approval.amountUsd)}{" "}
            <span className="text-sm font-normal text-muted-foreground">
              to {fmtPayee(approval.payee)}
            </span>
          </div>
          <p className="text-sm text-ink-secondary">{approval.reason}</p>
          <p className="text-2xs text-ink-secondary mt-0.5">
            {fmtAgo(approval.createdAt)}
            {stepUp && (
              <span className="ml-2 inline-flex items-center gap-1 text-brand">
                <Fingerprint className="h-3 w-3" /> confirmation needed
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            onClick={onApprove}
            disabled={busy}
            className={cn(
              "flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg font-medium transition-colors",
              "bg-success text-success-foreground hover:bg-success/90 disabled:opacity-50",
            )}
          >
            <Check className="h-3.5 w-3.5" /> Approve
          </button>
          <button
            onClick={() => onDeny(approval.approvalId)}
            disabled={busy}
            className={cn(
              "flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg transition-colors",
              "bg-danger/10 text-danger hover:bg-danger/30 border border-danger/20 disabled:opacity-50",
            )}
          >
            <X className="h-3.5 w-3.5" /> Deny
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Step-up confirmation for a high-value approval (PLAN-48 Phase 2). On open it
 * runs the platform passkey/biometric ceremony; if that is unavailable or the
 * operator declines it, a typed "APPROVE" fallback keeps the approval reachable
 * (never hard-locked). Resolves with the method used so the server can record it.
 */
function StepUpModal({
  approval,
  onConfirm,
  onCancel,
}: {
  approval: SpendApproval;
  onConfirm: (method: StepUpMethod) => void;
  onCancel: () => void;
}) {
  const [phase, setPhase] = useState<"passkey" | "typed">("passkey");
  const [typed, setTyped] = useState("");
  const ceremony = useRef<Promise<boolean> | null>(null);
  const confirmRef = useRef(onConfirm);
  confirmRef.current = onConfirm;
  useEffect(() => {
    let active = true;
    ceremony.current ??= passkeyCeremony();
    void ceremony.current.then(
      (ok) => {
        if (!active) return;
        if (ok) confirmRef.current("passkey");
        else setPhase("typed");
      },
      () => {
        if (active) setPhase("typed");
      },
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent className="max-w-sm max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center gap-2">
          <Fingerprint className="h-5 w-5 text-brand" />
          <DialogTitle className="pr-5 text-base">Confirm a high-value spend</DialogTitle>
        </div>
        <DialogDescription className="break-all">
          Approve {fmtUsd(approval.amountUsd)} to {approval.payee}?
        </DialogDescription>
        <p className="text-sm text-ink-secondary [overflow-wrap:anywhere]">{approval.reason}</p>
        {phase === "passkey" ? (
          <p className="text-xs text-muted-foreground">Waiting for your passkey / biometric…</p>
        ) : (
          <div className="space-y-2">
            <label htmlFor="spend-approval" className="text-xs text-muted-foreground">
              Type <span className="font-semibold">APPROVE</span> to confirm.
            </label>
            <input
              id="spend-approval"
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="APPROVE"
              className={cn(
                "h-8 px-3 text-sm rounded-lg border bg-transparent w-full",
                "border-border/30 focus:border-brand focus:outline-none",
              )}
            />
          </div>
        )}
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={onCancel}
            className="px-3 py-1.5 text-xs rounded-lg border border-border/30 text-muted-foreground hover:bg-card/80"
          >
            Cancel
          </button>
          {phase === "typed" && (
            <button
              onClick={() => onConfirm("typed")}
              disabled={typed.trim().toUpperCase() !== "APPROVE"}
              className={cn(
                "px-3 py-1.5 text-xs rounded-lg font-medium transition-colors",
                "bg-success text-success-foreground hover:bg-success/90 disabled:opacity-50 disabled:cursor-not-allowed",
              )}
            >
              Confirm
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function GrantRow({
  grant,
  onRevoke,
  busy,
}: {
  grant: SpendGrantRow;
  onRevoke: (id: string) => void;
  busy: boolean;
}) {
  const payees = grant.scope.allowed_payees.map(fmtPayee).join(", ");
  return (
    <div className="rounded-xl border border-line bg-card p-4 flex items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <div className="text-sm font-medium text-foreground">
          {fmtUsd(grant.allowance.amount)}{" "}
          <span className="text-muted-foreground">/ {fmtPeriod(grant.period_seconds)}</span>
          {grant.per_tx_max && (
            <span className="text-xs text-muted-foreground">
              {" "}
              · max {fmtUsd(grant.per_tx_max.amount)}/tx
            </span>
          )}
        </div>
        <p className="text-xs text-ink-secondary [overflow-wrap:anywhere]">to {payees}</p>
        <p className="text-xs text-ink-secondary">
          {grant.exp * 1000 <= Date.now() ? "Expired" : "Expires"} {fmtDate(grant.exp)}
        </p>
        <details className="text-xs [overflow-wrap:anywhere]">
          <summary className="cursor-pointer py-1">Allowance and authority</summary>
          <p>Grant · {grant.grant_id}</p>
          {typeof grant.consumedUsd === "number" &&
          Number.isFinite(grant.consumedUsd) &&
          grant.measuredAt ? (
            <p className="tabular-nums">
              {fmtUsd(grant.consumedUsd)} counted in the period ·{" "}
              {fmtUsd(Math.max(0, Number(grant.allowance.amount) - grant.consumedUsd))} unused at{" "}
              {new Date(grant.measuredAt).toLocaleString()}
            </p>
          ) : (
            <p>Period usage unavailable.</p>
          )}
          <p>
            This limit can include reservations. The grant does not establish a wallet balance or
            settled payment. Each request is checked again.
          </p>
        </details>
      </div>
      <button
        onClick={() => onRevoke(grant.grant_id)}
        disabled={busy}
        className={cn(
          "flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-lg transition-colors flex-shrink-0",
          "bg-danger/10 text-danger hover:bg-danger/30 border border-danger/20 disabled:opacity-50",
        )}
      >
        <Trash2 className="h-3.5 w-3.5" /> Revoke
      </button>
    </div>
  );
}

export function AddGrantForm({
  onAdd,
  busy,
}: {
  onAdd: (p: Record<string, unknown>) => Promise<boolean>;
  busy: boolean;
}) {
  const [payees, setPayees] = useState("");
  const [allowanceUsd, setAllowanceUsd] = useState("");
  const [perTxUsd, setPerTxUsd] = useState("");
  const [periodDays, setPeriodDays] = useState("1");
  const [ttlDays, setTtlDays] = useState("30");

  const input = cn(
    "h-10 min-w-0 px-3 text-sm rounded-lg border bg-transparent w-full",
    "border-border/30 focus:border-brand focus:outline-none",
  );

  const [anyPayee, setAnyPayee] = useState(false);
  const [review, setReview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const list = payees.split(",").map((s) => s.trim().toLowerCase());
  const terms = {
    payees: anyPayee ? ["*"] : list,
    allowanceUsd: Number(allowanceUsd),
    periodSeconds: Number(periodDays) * DAY,
    ...(perTxUsd ? { perTxUsd: Number(perTxUsd) } : {}),
    ttlMs: Number(ttlDays) * DAY * 1000,
  };
  const valid =
    (anyPayee || list.every((p) => p.length > 0 && !p.includes("*"))) &&
    terms.allowanceUsd > 0 &&
    Number.isFinite(terms.allowanceUsd) &&
    (!perTxUsd || (Number(perTxUsd) > 0 && Number(perTxUsd) <= terms.allowanceUsd)) &&
    Number.isSafeInteger(terms.periodSeconds) &&
    terms.periodSeconds > 0 &&
    Number.isSafeInteger(terms.ttlMs) &&
    terms.ttlMs >= DAY * 1000;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || busy || inFlight.current || review) return;
    setReview(true);
  };

  const confirm = async () => {
    if (!valid || !review || busy || inFlight.current) return;
    inFlight.current = true;
    setError(null);
    try {
      if (await onAdd(terms)) {
        setAnyPayee(false);
        setPayees("");
        setAllowanceUsd("");
        setPerTxUsd("");
        setReview(false);
      } else {
        setError("Grant could not be confirmed. Check active grants before trying again.");
      }
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <form
      onSubmit={submit}
      onChange={() => {
        setReview(false);
        setError(null);
      }}
      className="rounded-xl border border-line bg-card p-4 space-y-3"
    >
      <h3 className="text-sm font-medium text-foreground">Create a spend grant</h3>
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        <label className="flex gap-2 items-center text-sm">
          <input
            type="checkbox"
            checked={anyPayee}
            onChange={(e) => setAnyPayee(e.target.checked)}
          />
          Allow any payee
        </label>
        <div>
          <label htmlFor="grant-payees" className="text-xs text-ink-secondary">
            Payees (comma-separated addresses)
          </label>
          <input
            id="grant-payees"
            disabled={anyPayee}
            required={!anyPayee}
            value={anyPayee ? "" : payees}
            onChange={(e) => setPayees(e.target.value)}
            placeholder="0x… , 0x…"
            className={input}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="grant-allowanceUsd" className="text-xs text-ink-secondary">
              Allowance (USD / period)
            </label>
            <input
              id="grant-allowanceUsd"
              value={allowanceUsd}
              onChange={(e) => setAllowanceUsd(e.target.value)}
              type="number"
              min="0.01"
              step="0.01"
              placeholder="5.00"
              className={input}
            />
          </div>
          <div>
            <label htmlFor="grant-perTxUsd" className="text-xs text-ink-secondary">
              Max per transaction (optional)
            </label>
            <input
              id="grant-perTxUsd"
              value={perTxUsd}
              onChange={(e) => setPerTxUsd(e.target.value)}
              type="number"
              min="0.01"
              step="0.01"
              placeholder="1.00"
              className={input}
            />
          </div>
          <div>
            <label htmlFor="grant-periodDays" className="text-xs text-ink-secondary">
              Period (days)
            </label>
            <input
              id="grant-periodDays"
              value={periodDays}
              onChange={(e) => setPeriodDays(e.target.value)}
              type="number"
              min="0.5"
              step="0.5"
              className={input}
            />
          </div>
          <div>
            <label htmlFor="grant-ttlDays" className="text-xs text-ink-secondary">
              Expires in (days)
            </label>
            <input
              id="grant-ttlDays"
              value={ttlDays}
              onChange={(e) => setTtlDays(e.target.value)}
              type="number"
              min="1"
              step="1"
              className={input}
            />
          </div>
        </div>
      </fieldset>
      {!anyPayee && payees.includes("*") && (
        <p role="alert">Use Allow any payee to grant unrestricted access.</p>
      )}
      {Number(perTxUsd) > terms.allowanceUsd && (
        <p role="alert">The transaction limit cannot exceed the allowance.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {review ? (
        <div
          className="space-y-2 rounded-lg border p-3 text-sm"
          role="region"
          aria-label="Review grant"
        >
          <p className="break-all">
            Payees · {anyPayee ? "Any current or future payee" : terms.payees.join(", ")}
          </p>
          <p>
            {terms.allowanceUsd} USDC every {Number(periodDays)} days, up to{" "}
            {terms.perTxUsd ?? terms.allowanceUsd} USDC per transaction. Expires {Number(ttlDays)}{" "}
            days after signing.
          </p>
          <p>
            This authorizes recurring agent payments in every category. The grant has no network
            restriction and can cover real funds. Revoke it in Spend Grants.
          </p>
          <button
            type="button"
            disabled={busy}
            className="px-3 py-2 rounded-lg bg-brand text-brand-foreground"
            onClick={() => void confirm()}
          >
            Create Grant
          </button>
          <button
            type="button"
            disabled={busy}
            className="px-3 py-2"
            onClick={() => setReview(false)}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="submit"
          disabled={busy || !valid}
          className={cn(
            "px-4 py-1.5 text-xs rounded-lg font-medium transition-colors",
            "bg-brand text-brand-foreground hover:bg-brand/90 disabled:opacity-50 disabled:cursor-not-allowed",
          )}
        >
          Review grant
        </button>
      )}
    </form>
  );
}

export function SpendGrantsView() {
  const gwStatus = useGatewayStore((s) => s.status);
  const request = useGatewayStore((s) => s.request);
  const grants = useSpendGrantsStore((s) => s.grants);
  const approvals = useSpendGrantsStore((s) => s.approvals);
  const grantsRequired = useSpendGrantsStore((s) => s.grantsRequired);
  const stepUpThresholdUsd = useSpendGrantsStore((s) => s.stepUpThresholdUsd);
  const loading = useSpendGrantsStore((s) => s.loading);
  const error = useSpendGrantsStore((s) => s.error);
  const {
    setGrants,
    setApprovals,
    setGrantsRequired,
    setStepUpThresholdUsd,
    setLoading,
    setError,
  } = useSpendGrantsStore.getState();
  const [busy, setBusy] = useState(false);
  const [stepUp, setStepUp] = useState<SpendApproval | null>(null);
  const [firstRunDismissed, setFirstRunDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(FIRST_RUN_DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const revision = useRef(0);
  const [ready, setReady] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const dismissFirstRun = useCallback(() => {
    setFirstRunDismissed(true);
    try {
      localStorage.setItem(FIRST_RUN_DISMISS_KEY, "1");
    } catch {
      // per-viewer convenience only; safe to ignore if storage is unavailable
    }
  }, []);

  // First run: no policy set yet (grants not required, none created, no step-up).
  const showFirstRun =
    gwStatus === "connected" &&
    !loading &&
    !firstRunDismissed &&
    !grantsRequired &&
    stepUpThresholdUsd === null &&
    grants.length === 0;

  const needsStepUp = useCallback(
    (amountUsd: number) =>
      typeof stepUpThresholdUsd === "number" &&
      stepUpThresholdUsd > 0 &&
      amountUsd >= stepUpThresholdUsd,
    [stepUpThresholdUsd],
  );

  const refresh = useCallback(async () => {
    if (gwStatus !== "connected") return;
    const ticket = ++revision.current;
    setLoading(true);
    try {
      const [gRes, aRes, cRes] = await Promise.allSettled([
        request("spendGrant.list", {}) as Promise<{ grants?: SpendGrantRow[] }>,
        request("spendGrant.approvals", { status: "pending" }) as Promise<{
          approvals?: SpendApproval[];
        }>,
        request("config.get", {}) as Promise<{ config?: Record<string, unknown> }>,
      ]);
      if (ticket !== revision.current) return;
      if (
        gRes.status !== "fulfilled" ||
        !Array.isArray(gRes.value?.grants) ||
        aRes.status !== "fulfilled" ||
        !Array.isArray(aRes.value?.approvals) ||
        cRes.status !== "fulfilled" ||
        !cRes.value?.config
      ) {
        throw new Error(
          "The gateway did not return all grants, requests and policy settings. Retry to review the current limits.",
        );
      }
      setGrants(gRes.value.grants);
      setApprovals(aRes.value.approvals);
      setStepUp((previous) =>
        previous &&
        aRes.value.approvals?.some(
          (a) =>
            a.approvalId === previous.approvalId &&
            a.amountUsd === previous.amountUsd &&
            a.payee === previous.payee &&
            a.status === "pending",
        )
          ? previous
          : null,
      );
      {
        const cfg = cRes.value?.config as
          | {
              a2a?: {
                payment?: {
                  consent?: { grantsRequired?: boolean };
                  escalation?: { stepUpThresholdUsd?: number };
                };
              };
            }
          | undefined;
        setGrantsRequired(cfg?.a2a?.payment?.consent?.grantsRequired === true);
        const threshold = cfg?.a2a?.payment?.escalation?.stepUpThresholdUsd;
        setStepUpThresholdUsd(typeof threshold === "number" && threshold > 0 ? threshold : null);
      }
      setError(null);
      setReady(true);
    } catch (err) {
      setReady(false);
      setStepUp(null);
      setError(err instanceof Error ? err.message : "Failed to load spend grants");
    } finally {
      if (ticket === revision.current) setLoading(false);
    }
  }, [
    gwStatus,
    request,
    setGrants,
    setApprovals,
    setGrantsRequired,
    setStepUpThresholdUsd,
    setLoading,
    setError,
  ]);

  useEffect(() => {
    setReady(false);
    void refresh();
    // Poll so a newly-raised escalation appears without a manual refresh.
    intervalRef.current = setInterval(() => void refresh(), 15_000);
    return () => {
      revision.current++;
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [refresh]);

  const act = useCallback(
    async (method: string, params: Record<string, unknown>, ok: string) => {
      setBusy(true);
      try {
        await request(method, params);
        toast.success(ok);
        await refresh();
        return true;
      } catch (err) {
        // Creation already reports an uncertain outcome beside the retained terms.
        // A second, floating error can cover the next screen's primary action.
        if (method !== "spendGrant.set")
          toast.error("Action failed", { description: describeError(err) });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [request, refresh],
  );

  const handleAdd = useCallback(
    (params: Record<string, unknown>) => act("spendGrant.set", params, "Grant created"),
    [act],
  );

  const doApprove = useCallback(
    (approval: SpendApproval, confirmation?: StepUpMethod) =>
      void act(
        "spendGrant.approve",
        {
          approvalId: approval.approvalId,
          expectedPayee: approval.payee,
          expectedAmountUsd: approval.amountUsd,
          ...(confirmation ? { confirmation } : {}),
        },
        "Approved — the agent can proceed",
      ),
    [act],
  );

  // High-value approvals route through the step-up modal; the rest are one-tap.
  const requestApprove = useCallback(
    (approval: SpendApproval) => {
      if (needsStepUp(approval.amountUsd)) setStepUp(approval);
      else doApprove(approval);
    },
    [needsStepUp, doApprove],
  );

  return (
    <div className="mx-auto h-full w-full max-w-6xl overflow-y-auto p-4 md:p-6 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground flex items-center gap-2">
            <Coins className="h-6 w-6 text-brand" /> Spend Grants
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Set the budget your agent spends within. Out-of-scope spends pause here for your
            approval.
          </p>
        </div>
        <button
          onClick={() => void refresh()}
          disabled={loading}
          className={cn(
            "flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg transition-colors",
            "bg-brand/10 text-brand hover:bg-brand/30 border border-brand/20",
            loading && "opacity-50",
          )}
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Refresh
        </button>
      </div>

      {error && <LoadError subject="spend grants" detail={error} retry={refresh} busy={loading} />}
      {!ready && !error && (
        <div role="status">
          {gwStatus === "connected"
            ? "Loading spend grants…"
            : "Connect to the gateway to review grants."}
        </div>
      )}
      {ready && !error && gwStatus === "connected" && (
        <>
          {/* First-run conservative defaults (D-4) */}
          {showFirstRun && (
            <div className="rounded-xl border border-brand/30 bg-brand/5 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-brand flex-shrink-0" />
                <h3 className="text-sm font-semibold text-foreground">Start safe</h3>
              </div>
              <p className="text-xs text-muted-foreground">
                No spend policy is set yet. Apply conservative defaults so your agent can’t spend
                unbidden: it must have a grant to pay (out-of-scope spends pause for your approval),
                and approvals of {fmtUsd(SAFE_DEFAULT_STEPUP_USD)}+ ask for a passkey confirmation.
                You can loosen this any time.
              </p>
              <div className="flex items-center gap-2">
                <EnableFlagButton
                  patch={SAFE_DEFAULTS_PATCH}
                  label="Apply safe defaults"
                  onDone={() => {
                    dismissFirstRun();
                    void refresh();
                  }}
                />
                <button
                  onClick={dismissFirstRun}
                  className="px-3 py-1.5 text-xs rounded-lg border border-border/30 text-muted-foreground hover:bg-card/80"
                >
                  Not now
                </button>
              </div>
            </div>
          )}

          {/* Enforcement status + toggle */}
          <div className="rounded-xl border border-line bg-card p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck
                className={cn(
                  "h-5 w-5 flex-shrink-0",
                  grantsRequired ? "text-success" : "text-muted-foreground",
                )}
              />
              <div>
                <p className="text-sm font-medium text-foreground">
                  {grantsRequired ? "Grants required" : "Grants optional"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {grantsRequired
                    ? "Spends without a covering grant are paused for your approval."
                    : "The agent may spend within its caps even without a grant. Turn this on to require approval for out-of-scope spends."}
                </p>
                {stepUpThresholdUsd !== null && (
                  <p className="text-2xs text-brand mt-0.5 flex items-center gap-1">
                    <Fingerprint className="h-3 w-3" /> Approvals of {fmtUsd(stepUpThresholdUsd)}+
                    require additional confirmation.
                  </p>
                )}
              </div>
            </div>
            <EnableFlagButton
              patch={{ a2a: { payment: { consent: { grantsRequired: !grantsRequired } } } }}
              label={grantsRequired ? "Make optional" : "Require grants"}
              onDone={() => void refresh()}
            />
          </div>

          {/* Pending approvals — the escalation surface, most urgent */}
          {approvals.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-sm font-semibold text-foreground">
                Awaiting your approval <span className="text-warning">({approvals.length})</span>
              </h2>
              {approvals.map((a) => (
                <ApprovalCard
                  key={a.approvalId}
                  approval={a}
                  busy={busy}
                  stepUp={needsStepUp(a.amountUsd)}
                  onApprove={() => requestApprove(a)}
                  onDeny={(id) => void act("spendGrant.deny", { approvalId: id }, "Denied")}
                />
              ))}
            </section>
          )}

          {/* Active grants */}
          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-foreground">Active grants</h2>
            {grants.length === 0 ? (
              <p className="text-sm text-muted-foreground rounded-xl border border-border/20 bg-card/40 p-4">
                No active grants. Create one below to let your agent spend autonomously within a
                budget.
              </p>
            ) : (
              grants.map((g) => (
                <GrantRow
                  key={g.grant_id}
                  grant={g}
                  busy={busy}
                  onRevoke={(id) => void act("spendGrant.revoke", { grantId: id }, "Grant revoked")}
                />
              ))
            )}
          </section>

          <AddGrantForm onAdd={handleAdd} busy={busy} />

          {stepUp && (
            <StepUpModal
              approval={stepUp}
              onConfirm={(method) => {
                setStepUp(null);
                doApprove(stepUp, method);
              }}
              onCancel={() => setStepUp(null)}
            />
          )}
        </>
      )}
    </div>
  );
}
