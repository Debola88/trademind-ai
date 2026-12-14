"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Bell, Landmark, Wallet } from "lucide-react";
import Link from "next/link";
import { LIVE_TRADING_AGREEMENT } from "@trademind/shared/execution/agreement";
import { brokersApi, type ConnectionView } from "@/lib/client/brokers-api";
import { isCfd } from "@trademind/shared/instruments/registry";
import { cfdAccessReady, useMarkets } from "@/lib/client/use-markets";
import { strategiesApi, type StrategyRow } from "@/lib/client/strategies-api";
import { Button, cn } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { CfdAccess } from "../markets/cfd-access";
import { InstrumentPicker } from "../markets/instrument-picker";
import { DEFAULT_BROKER_LIMITS, LimitsFields, type BrokerLimits } from "./limits-fields";
import { GraduationPanel } from "./graduation-panel";
import { useErrorToast } from "@/lib/client/use-error-toast";

type Mode = "signals" | "paper" | "broker";

const MODES: Array<{ id: Mode; title: string; body: string; icon: typeof Bell }> = [
  { id: "signals", title: "Signals only", body: "See every entry the moment a candle closes. Nothing is traded.", icon: Bell },
  { id: "paper", title: "Forward test (paper)", body: "Each signal opens a paper trade at the live price, with costs, and closes it by your rules. Trades show in Positions and Paper Trading.", icon: Wallet },
  { id: "broker", title: "Broker account", body: "Each signal becomes a real order on your connected account, within the limits you set.", icon: Landmark },
];

/** Start running a saved strategy: choose how, and on which markets. */
export function ActivateDialog({
  strategy,
  initialMode = "signals",
  onClose,
  onActivated,
}: {
  strategy: StrategyRow;
  /** "paper" when arriving from "Forward test this strategy". */
  initialMode?: Mode;
  onClose: () => void;
  onActivated: () => void;
}) {
  const markets = useMarkets();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [instruments, setInstruments] = useState<string[]>(["EUR/USD"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useErrorToast(error);
  const [connections, setConnections] = useState<ConnectionView[] | null>(null);
  const [connectionId, setConnectionId] = useState("");
  const [limits, setLimits] = useState<BrokerLimits>(DEFAULT_BROKER_LIMITS);
  const [agreed, setAgreed] = useState(false);
  // Rules that have not graduated can only risk a small amount per trade on a live account.
  const [probationBlocked, setProbationBlocked] = useState(false);

  useEffect(() => {
    brokersApi.overview().then((result) => {
      const usable = result.connections.filter((item) => item.status === "active");
      setConnections(usable);
      setConnectionId(usable[0]?.id ?? "");
    }).catch(() => setConnections([]));
  }, []);

  const connection = connections?.find((item) => item.id === connectionId) ?? null;
  const live = mode === "broker" && connection?.environment === "live";
  const unmapped = mode === "broker" && connection ? instruments.filter((symbol) => !connection.symbolMap[symbol]) : [];

  const wantsCfds = instruments.some((symbol) => isCfd(symbol));
  const cfdBlocked = wantsCfds && (markets.status.name !== "ready" || !cfdAccessReady(markets.status.data));
  const untested = strategy.status === "draft";

  async function start() {
    setBusy(true);
    setError("");
    try {
      await strategiesApi.activate({
        strategyId: strategy.id,
        instruments,
        mode,
        ...(mode === "broker" ? { brokerConnectionId: connectionId, limits, acceptLiveAgreement: live ? agreed : undefined } : {}),
      });
      onActivated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The strategy could not be started.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-170">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">Run “{strategy.name}”</DialogTitle>
          <DialogDescription className="text-[11px] leading-5 text-zinc-400">
            The rules are evaluated on every closed {strategy.entryTimeframe ?? ""} candle, exactly as in the tester. You can pause, change markets or publish edited rules at any time.
          </DialogDescription>
        </DialogHeader>

        <fieldset className="mt-4 grid gap-2 sm:grid-cols-3">
          <legend className="sr-only">How to run</legend>
          {MODES.map((item) => (
            <label
              key={item.id}
              className={cn(
                "flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors",
                mode === item.id ? "border-brand-300/50 bg-brand-300/[0.04]" : "border-zinc-800 hover:border-zinc-700",
              )}
            >
              <input type="radio" name="mode" value={item.id} checked={mode === item.id} onChange={() => setMode(item.id)} className="sr-only" />
              <item.icon size={16} className={mode === item.id ? "mt-0.5 text-brand-300" : "mt-0.5 text-zinc-500"} aria-hidden="true" />
              <span>
                <span className="block text-[12px] font-medium text-zinc-100">{item.title}</span>
                <span className="mt-0.5 block text-[11px] leading-4 text-zinc-400">{item.body}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <div className="mt-4">
          {markets.status.name === "ready" ? (
            <InstrumentPicker state={markets.status.data} value={instruments} onChange={setInstruments} disabled={busy} />
          ) : markets.status.name === "loading" ? (
            <div className="h-64 animate-pulse rounded-lg border border-zinc-800 bg-zinc-900/40" aria-label="Loading markets" />
          ) : (
            <p className="text-xs text-rose-200" role="alert">{markets.status.message}</p>
          )}
        </div>

        {wantsCfds && markets.status.name === "ready" && !cfdAccessReady(markets.status.data) && (
          <div className="mt-3"><CfdAccess state={markets.status.data} update={markets.update} /></div>
        )}

        {mode === "broker" && (
          <section className="mt-4 space-y-3 rounded-lg border border-zinc-800 p-3" aria-label="Broker settings">
            {connections && connections.length === 0 ? (
              <p className="text-[11px] text-zinc-400">
                No broker is connected. <Link href="/settings#connections" className="text-brand-300 hover:underline">Connect one in Settings</Link>.
              </p>
            ) : (
              <>
                <label className="block text-[11px] text-zinc-400">
                  Account
                  <select value={connectionId} onChange={(event) => setConnectionId(event.target.value)} className="mt-1 h-8 w-full rounded-md border border-zinc-700 bg-zinc-950/80 px-2 text-xs text-zinc-100">
                    {connections?.map((item) => (
                      <option key={item.id} value={item.id}>{item.label} · {item.environment === "live" ? "LIVE" : "practice"} · {item.accountCurrency}</option>
                    ))}
                  </select>
                </label>
                {live && <GraduationPanel strategyId={strategy.id} maxRiskPercent={limits.maxRiskPercent} onStatus={(blocked) => setProbationBlocked(blocked)} />}
                <LimitsFields value={limits} onChange={setLimits} disabled={busy} />
                <p className="text-[10px] leading-4 text-zinc-500">
                  Every order carries the strategy&apos;s stop loss. The strategy&apos;s own risk applies, never more than your maximum. Live accounts need a completed test of these exact rules; practice accounts do not.
                </p>
                {unmapped.length > 0 && <p className="text-[11px] text-amber-200">Not available on this account: {unmapped.join(", ")}. Signals on these markets will be skipped.</p>}
                {live && (
                  <label className="flex items-start gap-2 rounded-md border border-rose-400/30 bg-rose-950/20 p-2.5 text-[11px] leading-5 text-rose-100">
                    <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} className="mt-1 accent-rose-300" />
                    <span>{LIVE_TRADING_AGREEMENT}</span>
                  </label>
                )}
              </>
            )}
          </section>
        )}

        {(untested || strategy.testOutdated) && (
          <p className="mt-3 flex gap-2 rounded-md border border-amber-500/25 bg-amber-950/20 p-2.5 text-[11px] leading-5 text-amber-100">
            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-300" aria-hidden="true" />
            {untested
              ? "These rules have not been tested. You can still watch signals or paper trade, but a test shows what to expect first."
              : "These rules changed since their last test. Consider testing them again."}
          </p>
        )}


        <DialogFooter className="mt-5">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            size="sm"
            onClick={() => void start()}
            disabled={busy || instruments.length === 0 || cfdBlocked || (mode === "broker" && (!connectionId || (live && (!agreed || probationBlocked))))}
          >
            {busy ? "Starting…" : mode === "paper" ? "Start forward test" : mode === "broker" ? (limits.approval === "auto" ? "Start trading" : "Start with approvals") : "Start signals"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
