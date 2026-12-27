import {
  Wallet,
  Copy,
  ExternalLink,
  ArrowUpRight,
  ArrowDownLeft,
  Fuel,
  Shield,
  KeyRound,
  Banknote,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import { useGatewayStore } from "../../stores/gateway-store";
import {
  useWalletStore,
  type WalletTransaction,
  type WalletConfig,
  type LedgerEntry,
  type MoneyView,
} from "../../stores/wallet-store";
import { EnableFlagButton } from "../config/EnableFlagButton";
import { LoadError } from "../ui/load-error";
import { Authorization } from "./Authorization";

function fmtUsd(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(n).toFixed(2)}`;
}

function copyToClipboard(text: string) {
  navigator.clipboard.writeText(text).catch(() => {});
}

function truncateHash(hash: string): string {
  if (hash.length <= 16) return hash;
  return `${hash.slice(0, 8)}...${hash.slice(-6)}`;
}

function formatBalance(raw: string, token: string): string {
  const num = parseFloat(raw);
  if (isNaN(num)) return raw;
  if (token === "USDC" || token === "USDT" || token === "DAI") {
    return `$${num.toFixed(2)}`;
  }
  if (num === 0) return "0";
  if (num < 0.0001) return "<0.0001";
  return num.toFixed(6);
}

function StatCard({
  label,
  value,
  sub,
  icon,
}: {
  label: string;
  value: string;
  sub?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-line bg-card p-4">
      <div className="flex items-center gap-2 mb-1">
        {icon}
        <p className="text-xs text-muted-foreground">{label}</p>
      </div>
      <p className="text-xl font-semibold text-foreground">{value}</p>
      {sub && <p className="text-xs text-ink-secondary mt-1">{sub}</p>}
    </div>
  );
}

function TransactionRow({ tx, network }: { tx: WalletTransaction; network: string | null }) {
  const isOutgoing = tx.type === "send" || tx.type === "trade" || tx.type === "x402_payment";
  const isX402 = tx.type === "x402_payment";
  const explorerBase =
    network === "base" ? "https://basescan.org/tx/" : "https://sepolia.basescan.org/tx/";
  const displayType = isX402 ? "x402 Payment" : tx.type;

  return (
    <div className="flex items-center justify-between px-4 py-3 border-b border-border/5 last:border-0 hover:bg-muted/30">
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={cn(
            "w-8 h-8 rounded-full flex items-center justify-center",
            isX402
              ? "bg-info/10 text-info"
              : isOutgoing
                ? "bg-warning/10 text-warning"
                : "bg-success/10 text-success",
          )}
        >
          {isOutgoing ? (
            <ArrowUpRight className="w-4 h-4" />
          ) : (
            <ArrowDownLeft className="w-4 h-4" />
          )}
        </div>
        <div className="min-w-0">
          <span className="text-sm text-foreground capitalize block">{displayType}</span>
          <a
            href={`${explorerBase}${tx.txHash}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-2xs text-ink-secondary hover:text-brand font-mono"
          >
            {truncateHash(tx.txHash)}
          </a>
        </div>
      </div>
      <div className="text-right flex-shrink-0">
        <span className={cn("text-sm font-medium", isOutgoing ? "text-warning" : "text-success")}>
          {isOutgoing ? "-" : "+"}
          {tx.amount} {tx.token}
        </span>
        {tx.timestamp > 0 && (
          <p className="text-badge text-ink-secondary">
            {new Date(tx.timestamp).toLocaleDateString()}
          </p>
        )}
      </div>
    </div>
  );
}

function relativeTime(ms: number): string {
  if (!ms) return "";
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(ms).toLocaleDateString();
}

function LedgerRow({ e }: { e: LedgerEntry }) {
  const inflow = e.kind === "funded" || e.kind === "earned";
  return (
    <div className="flex items-center justify-between px-4 py-3 border-b border-border/5 last:border-0">
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={cn(
            "w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0",
            inflow ? "bg-success/10 text-success" : "bg-warning/10 text-warning",
          )}
        >
          {inflow ? <ArrowDownLeft className="w-4 h-4" /> : <ArrowUpRight className="w-4 h-4" />}
        </div>
        <div className="min-w-0">
          <span className="text-sm text-foreground block truncate">{e.description}</span>
          <span className="text-2xs text-ink-secondary">
            {relativeTime(e.at)}
            {e.feeUsd ? ` · ${fmtUsd(e.feeUsd)} fee` : ""}
          </span>
          {!inflow && <Authorization reference={e.ref} amount={e.amountUsd} />}
        </div>
      </div>
      <span
        className={cn(
          "text-sm font-medium flex-shrink-0",
          inflow ? "text-success" : "text-warning",
        )}
      >
        {e.deltaUsd >= 0 ? "+" : ""}
        {fmtUsd(e.deltaUsd)}
      </span>
    </div>
  );
}

function MoneySection({ money, testnet }: { money: MoneyView; testnet: boolean }) {
  return (
    <>
      {/* Dollar balance hero */}
      <div className="rounded-xl border border-brand/20 bg-brand/5 p-6">
        <div className="flex items-center gap-2 mb-1">
          <Banknote className="w-4 h-4 text-brand" />
          <p className="text-xs text-muted-foreground">Balance</p>
          {testnet && (
            <span className="text-2xs font-medium px-2 py-0.5 rounded-full bg-warning/15 text-warning">
              Testnet · not real money
            </span>
          )}
        </div>
        <p className="text-4xl font-bold text-foreground">{fmtUsd(money.balanceUsd)}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs text-muted-foreground">
          {money.totals.spentUsd > 0 && <span>Spent {fmtUsd(money.totals.spentUsd)}</span>}
          {money.totals.earnedUsd > 0 && (
            <span className="text-success">Earned {fmtUsd(money.totals.earnedUsd)}</span>
          )}
          {money.totals.fundedUsd > 0 && <span>Added {fmtUsd(money.totals.fundedUsd)}</span>}
          {money.totals.feesUsd > 0 && <span>Fees {fmtUsd(money.totals.feesUsd)}</span>}
        </div>
      </div>

      {/* Plain-English activity */}
      <div className="rounded-xl border border-line bg-card overflow-hidden">
        <h3 className="text-sm font-medium text-foreground px-4 py-3 border-b border-border/10">
          Activity
        </h3>
        {money.entries.length > 0 ? (
          <div className="max-h-[360px] overflow-y-auto">
            {money.entries.map((e, i) => (
              <LedgerRow key={e.ref || i} e={e} />
            ))}
          </div>
        ) : (
          <div className="px-4 py-8 text-center">
            <p className="text-sm text-muted-foreground">No activity yet</p>
            <p className="text-xs text-ink-secondary mt-1">
              Add funds and your agent can start transacting
            </p>
          </div>
        )}
        {money.note && (
          <p className="text-2xs text-ink-secondary px-4 py-2 border-t border-border/5">
            {money.note}
          </p>
        )}
      </div>
    </>
  );
}

export function WalletView() {
  const gwStatus = useGatewayStore((s) => s.status);
  const request = useGatewayStore((s) => s.request);
  const address = useWalletStore((s) => s.address);
  const network = useWalletStore((s) => s.network);
  const balances = useWalletStore((s) => s.balances);
  const transactions = useWalletStore((s) => s.transactions);
  const moneyView = useWalletStore((s) => s.moneyView);
  const error = useWalletStore((s) => s.error);
  const loading = useWalletStore((s) => s.loading);
  const setAddress = useWalletStore((s) => s.setAddress);
  const setBalances = useWalletStore((s) => s.setBalances);
  const setTransactions = useWalletStore((s) => s.setTransactions);
  const setMoneyView = useWalletStore((s) => s.setMoneyView);
  const setLoading = useWalletStore((s) => s.setLoading);
  const setError = useWalletStore((s) => s.setError);

  const [walletConfig, setWalletConfig] = useState<WalletConfig | null>(null);
  const [copied, setCopied] = useState(false);
  const [showCrypto, setShowCrypto] = useState(false);
  const [failReason, setFailReason] = useState<"disabled" | "unconfigured" | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Dollars-first unless explicitly turned off (payments.fiat.uiDollars).
  const uiDollars = walletConfig?.uiDollars !== false;
  // The crypto-native details (address, token balances, raw tx) are always shown
  // in crypto mode, and behind a toggle in dollars mode.
  const cryptoOpen = !uiDollars || showCrypto;

  const refresh = useCallback(async () => {
    if (gwStatus !== "connected") return;
    setLoading(true);
    setError(null);
    setFailReason(null);
    try {
      // Config endpoint reads static config — works even when wallet is disabled
      const configRes = await request<WalletConfig>("wallet.getConfig");
      setWalletConfig(configRes);

      if (!configRes.enabled) {
        setFailReason("disabled");
        return;
      }

      const addrRes = await request<{ address: string; network: string }>("wallet.getAddress");
      setAddress(addrRes.address, addrRes.network);

      const [ethBal, usdcBal, historyRes, moneyRes] = await Promise.allSettled([
        request<{ token: string; balance: string; usdValue?: string }>("wallet.getBalance", {
          token: "ETH",
        }),
        request<{ token: string; balance: string; usdValue?: string }>("wallet.getBalance", {
          token: "USDC",
        }),
        request<{ transactions: WalletTransaction[] }>("wallet.getHistory", {
          limit: 20,
        }),
        request<MoneyView>("wallet.getMoneyView", { limit: 50 }),
      ]);

      if ([ethBal, usdcBal, historyRes, moneyRes].some((res) => res.status === "rejected"))
        setError(
          "Some balances or activity could not be refreshed. Last known values may be out of date.",
        );
      const bals = [];
      if (ethBal.status === "fulfilled") bals.push(ethBal.value);
      if (usdcBal.status === "fulfilled") bals.push(usdcBal.value);
      setBalances(bals);

      if (historyRes.status === "fulfilled") {
        setTransactions(historyRes.value.transactions);
      }
      if (moneyRes.status === "fulfilled") {
        setMoneyView(moneyRes.value);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("disabled")) {
        setFailReason("disabled");
      } else if (/not configured|missing .*key|credentials|unconfigured/i.test(msg)) {
        setFailReason("unconfigured");
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [
    gwStatus,
    request,
    setAddress,
    setBalances,
    setTransactions,
    setMoneyView,
    setLoading,
    setError,
  ]);

  useEffect(() => {
    refresh();
    intervalRef.current = setInterval(refresh, 30_000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [refresh]);

  const handleCopyAddress = () => {
    if (!address) return;
    copyToClipboard(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleFundWallet = async () => {
    try {
      const res = await request<{ fundingUrl: string; network: string }>("wallet.fund");
      if (res.fundingUrl) {
        // wallet.fund returns a relative path (e.g. `/wallet/fund`) when the
        // gateway serves the Stripe Onramp widget locally. window.open()
        // resolves relative paths against the renderer's origin (Vite at
        // :5173), which just renders the SPA and lands us on chat. Resolve
        // against the gateway HTTP origin instead.
        let targetUrl = res.fundingUrl;
        if (targetUrl.startsWith("/")) {
          const wsUrl = import.meta.env.VITE_GATEWAY_URL ?? "ws://127.0.0.1:19001";
          const httpOrigin = wsUrl.replace(/^wss:/, "https:").replace(/^ws:/, "http:");
          targetUrl = httpOrigin.replace(/\/+$/, "") + targetUrl;
        }
        window.open(targetUrl, "_blank");
        return;
      }
    } catch {
      // Fallback: construct URL client-side
    }
    if (address) {
      let url: string;
      if (network === "base-sepolia") {
        url = `https://portal.cdp.coinbase.com/products/faucet?address=${address}&network=base-sepolia`;
      } else {
        const params = new URLSearchParams({
          addresses: JSON.stringify({ [address]: ["base"] }),
          assets: JSON.stringify(["USDC"]),
        });
        url = `https://pay.coinbase.com/buy?${params.toString()}`;
      }
      window.open(url, "_blank");
    }
  };

  const explorerBase =
    network === "base" ? "https://basescan.org/address/" : "https://sepolia.basescan.org/address/";

  if (error && !failReason && !address)
    return (
      <div className="mx-auto h-full max-w-6xl space-y-4 p-4 md:p-6">
        <h1 className="text-2xl font-semibold">Wallet</h1>
        <LoadError subject="wallet" detail={error} retry={refresh} busy={loading} />
      </div>
    );
  // Empty state: wallet disabled or provider failed to initialize
  if (!loading && failReason) {
    const isDisabled = failReason === "disabled";
    return (
      <div className="mx-auto h-full w-full max-w-6xl overflow-y-auto p-4 md:p-6 space-y-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Wallet</h1>
          <p className="text-sm text-muted-foreground mt-1">Coinbase AgentKit wallet on Base L2</p>
        </div>
        <div className="rounded-xl border border-line bg-card p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-warning/10 flex items-center justify-center">
              <KeyRound className="w-5 h-5 text-warning" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-foreground">
                {isDisabled ? "Wallet Disabled" : "Setup Required"}
              </h2>
              <p className="text-sm text-muted-foreground">
                {isDisabled
                  ? "The wallet has been disabled in your configuration."
                  : "Configure your CDP API keys to enable the wallet."}
              </p>
            </div>
          </div>
          {isDisabled ? (
            <div className="pl-2">
              <EnableFlagButton
                patch={{ tools: { wallet: { enabled: true } } }}
                label="Enable wallet"
                onDone={() => void refresh()}
              />
            </div>
          ) : (
            <ol className="list-decimal list-inside text-sm text-muted-foreground space-y-2 pl-2">
              <li>
                Go to{" "}
                <a
                  href="https://portal.cdp.coinbase.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-brand hover:underline"
                >
                  portal.cdp.coinbase.com
                </a>{" "}
                and create a Secret API Key (no workspace) plus a Wallet Secret
              </li>
              <li>
                Add all three to your environment:{" "}
                <code className="text-xs bg-muted/40 px-1 py-0.5 rounded">CDP_API_KEY_ID</code>,{" "}
                <code className="text-xs bg-muted/40 px-1 py-0.5 rounded">CDP_API_KEY_SECRET</code>,{" "}
                <code className="text-xs bg-muted/40 px-1 py-0.5 rounded">CDP_WALLET_SECRET</code>
              </li>
              <li>Restart the gateway</li>
            </ol>
          )}
          <button
            onClick={refresh}
            className={cn(
              "px-4 py-2 text-sm rounded-lg mt-2",
              "bg-brand/10 text-brand hover:bg-brand/30",
              "border border-brand/20 transition-colors",
            )}
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto h-full w-full max-w-6xl overflow-y-auto p-4 md:p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-foreground">Wallet</h1>
            {network && (
              <span
                className={cn(
                  "text-xs font-medium px-2 py-0.5 rounded-full",
                  network === "base" ? "bg-success/15 text-success" : "bg-warning/15 text-warning",
                )}
              >
                {network === "base" ? "Base Mainnet" : "Base Sepolia"}
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {uiDollars ? "Your agent's spending balance" : "Coinbase AgentKit wallet on Base L2"}
          </p>
        </div>
        <button
          onClick={refresh}
          disabled={loading}
          className={cn(
            "px-3 py-1.5 text-xs rounded-lg",
            "bg-brand/10 text-brand hover:bg-brand/30",
            "border border-brand/20 transition-colors",
            loading && "opacity-50",
          )}
        >
          {loading ? "Loading..." : "Refresh"}
        </button>
      </div>

      {error && (
        <LoadError subject="wallet details" detail={error} retry={refresh} busy={loading} />
      )}
      {/* Dollars-first money view (PLAN-49 Phase 1) */}
      {uiDollars && moneyView && (
        <MoneySection money={moneyView} testnet={network === "base-sepolia"} />
      )}

      {/* Fund action */}
      <div className="flex gap-3">
        <button
          onClick={handleFundWallet}
          className={cn(
            "flex items-center gap-2 px-4 py-2 text-sm rounded-lg",
            "bg-success/10 text-success hover:bg-success/30",
            "border border-success/20 transition-colors",
          )}
        >
          <Fuel className="w-4 h-4" />
          {network === "base-sepolia" ? "Get Testnet Tokens" : "Add Funds"}
        </button>
        {walletConfig?.onrampEnabled && walletConfig.fundingMonthlyCeilingUsd !== undefined && (
          <span className="self-center text-xs text-muted-foreground">
            Monthly funding limit: {fmtUsd(walletConfig.fundingMonthlyCeilingUsd)}
          </span>
        )}
      </div>

      {/* Show crypto details toggle (dollars mode only) */}
      {uiDollars && (
        <button
          onClick={() => setShowCrypto((v) => !v)}
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          {cryptoOpen ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
          {cryptoOpen ? "Hide crypto details" : "Show crypto details"}
        </button>
      )}

      {/* Address card */}
      {cryptoOpen && address && (
        <div className="rounded-xl border border-line bg-card p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-brand/10 flex items-center justify-center">
                <Wallet className="w-5 h-5 text-brand" />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Wallet Address</p>
                <p className="text-sm font-mono text-foreground">{address}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleCopyAddress}
                className="p-2 rounded-lg hover:bg-muted/40 text-muted-foreground hover:text-foreground transition-colors"
                title="Copy address"
              >
                <Copy className="w-4 h-4" />
              </button>
              <a
                href={`${explorerBase}${address}`}
                target="_blank"
                rel="noopener noreferrer"
                className="p-2 rounded-lg hover:bg-muted/40 text-muted-foreground hover:text-foreground transition-colors"
                title="View on BaseScan"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            </div>
          </div>
          {copied && <p className="text-xs text-success mt-2">Address copied!</p>}
          {gwStatus === "connected" &&
            !loading &&
            !error &&
            walletConfig?.enabled &&
            walletConfig.network === "base" &&
            network === "base" &&
            /^0x(?!0{40}$)[0-9a-f]{40}$/i.test(address) && (
              <details className="mt-3 border-t border-border/10 pt-3 text-xs text-muted-foreground">
                <summary className="cursor-pointer text-foreground">Bring USDC to Base</summary>
                <p className="mt-2">
                  Send native USDC on Base to the address above. If you need to convert funds first,
                  you can review a route on Bitpont, a third party that may charge a fee. Check the
                  destination and amount received. Your wallet address is not included in the link.
                </p>
                <div className="mt-2 flex flex-wrap gap-3">
                  <a
                    className="text-brand underline"
                    href="https://www.bitpont.com/swap/base/eth/usdc/"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Swap ETH on Base for USDC
                  </a>
                  <a
                    className="text-brand underline"
                    href="https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Bridge USDC from Arbitrum
                  </a>
                </div>
              </details>
            )}
        </div>
      )}

      {/* Balance cards */}
      {cryptoOpen && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {balances.map((bal) => (
            <StatCard
              key={bal.token}
              label={bal.token}
              value={formatBalance(bal.balance, bal.token)}
              sub={bal.usdValue ? `$${bal.usdValue}` : undefined}
            />
          ))}
          {/* Spend caps */}
          {walletConfig && (
            <>
              <StatCard
                label="Session Cap"
                value={`$${walletConfig.sessionSpendCapUsd}`}
                sub="per session limit"
                icon={<Shield className="w-3.5 h-3.5 text-warning" />}
              />
              <StatCard
                label="Per-TX Cap"
                value={`$${walletConfig.perTransactionCapUsd}`}
                sub="per transaction limit"
                icon={<Shield className="w-3.5 h-3.5 text-warning" />}
              />
              <StatCard
                label="Daily Limit"
                value={`$${walletConfig.dailySpendLimitUsd}`}
                sub="24-hour rolling cap"
                icon={<Shield className="w-3.5 h-3.5 text-warning" />}
              />
              <StatCard
                label="x402"
                value={
                  walletConfig.x402Enabled
                    ? `$${walletConfig.x402MaxPerRequestUsd}/req`
                    : "Disabled"
                }
                sub={walletConfig.x402Enabled ? "micropayment protocol" : "enable in config"}
                icon={<Shield className="w-3.5 h-3.5 text-info" />}
              />
            </>
          )}
        </div>
      )}

      {/* Transaction history (raw, crypto view) */}
      {cryptoOpen && (
        <div className="rounded-xl border border-line bg-card overflow-hidden">
          <h3 className="text-sm font-medium text-foreground px-4 py-3 border-b border-border/10">
            Transaction History
          </h3>
          {transactions.length > 0 ? (
            <div className="max-h-[400px] overflow-y-auto">
              {transactions.map((tx, i) => (
                <TransactionRow key={tx.txHash || i} tx={tx} network={network} />
              ))}
            </div>
          ) : (
            <div className="px-4 py-8 text-center">
              <p className="text-sm text-muted-foreground">No transactions yet</p>
              <p className="text-xs text-ink-secondary mt-1">
                Fund your wallet and start transacting
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
