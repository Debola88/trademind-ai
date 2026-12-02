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

type Mode = "signals" | "paper" | "broker";

const MODES: Array<{ id: Mode; title: string; body: string; icon: typeof Bell }> = [
  { id: "signals", title: "Signals only", body: "See every entry the moment a candle closes. Nothing is traded.", icon: Bell },
  { id: "paper", title: "Forward test (paper)", body: "Each signal opens a paper trade at the live price, with costs, and closes it by your rules. Trades show in Positions and Paper Trading.", icon: Wallet },
  { id: "broker", title: "Broker account", body: "Each signal becomes a real order on your connected account, within the limits you set.", icon: Landmark },
];

type Limits = { approval: "approve_each" | "auto"; maxRiskPercent: number; maxDailyLossPercent: number; maxOpenPositions: number; maxLeverage: number };

function NumberSetting({ label, value, min, max, step, onChange, suffix }: { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void; suffix?: string }) {
  return (
    <label className="block text-[11px] text-zinc-400">
      {label}
      <span className="mt-1 flex items-center gap-1.5">
        <input
          type="number"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(event) => onChange(Math.min(max, Math.max(min, Number(event.target.value) || min)))}
          className="h-8 w-full rounded-md border border-zinc-700 bg-zinc-950/80 px-2 text-right font-mono text-xs text-zinc-100 tabular-nums"
        />
        {suffix && <span className="text-zinc-500">{suffix}</span>}
      </span>
    </label>
  );
}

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
  const [connections, setConnections] = useState<ConnectionView[] | null>(null);
  const [connectionId, setConnectionId] = useState("");
  const [limits, setLimits] = useState<Limits>({ approval: "approve_each", maxRiskPercent: 1, maxDailyLossPercent: 3, maxOpenPositions: 2, maxLeverage: 10 });
  const [agreed, setAgreed] = useState(false);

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
                No broker is connected. <Link href="/settings#connections" className="text-brand-300 hover:underline">Connect one in Settings</Link>, starting with a practice account.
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
                <fieldset className="grid gap-2 sm:grid-cols-2">
                  <legend className="mb-1 text-[11px] text-zinc-400">Placing orders</legend>
                  {([
                    ["approve_each", "Ask me each time", "You get a notification and approve or reject before the order is sent."],
                    ["auto", "Automatically", "Orders are sent as soon as a signal appears, within the limits below."],
                  ] as const).map(([id, title, body]) => (
                    <label key={id} className={cn("flex cursor-pointer gap-2 rounded-md border p-2.5 text-[11px]", limits.approval === id ? "border-brand-300/50" : "border-zinc-800")}>
                      <input type="radio" checked={limits.approval === id} onChange={() => setLimits((current) => ({ ...current, approval: id }))} className="mt-0.5 accent-brand-300" />
                      <span><span className="block text-zinc-100">{title}</span><span className="text-zinc-500">{body}</span></span>
                    </label>
                  ))}
                </fieldset>
                <div className="grid gap-3 sm:grid-cols-4">
                  <NumberSetting label="Max risk per trade" value={limits.maxRiskPercent} min={0.1} max={5} step={0.1} suffix="%" onChange={(value) => setLimits((current) => ({ ...current, maxRiskPercent: value }))} />
                  <NumberSetting label="Max loss per day" value={limits.maxDailyLossPercent} min={0.5} max={20} step={0.5} suffix="%" onChange={(value) => setLimits((current) => ({ ...current, maxDailyLossPercent: value }))} />
                  <NumberSetting label="Max open positions" value={limits.maxOpenPositions} min={1} max={20} step={1} onChange={(value) => setLimits((current) => ({ ...current, maxOpenPositions: Math.round(value) }))} />
                  <NumberSetting label="Max leverage" value={limits.maxLeverage} min={1} max={100} step={1} suffix=":1" onChange={(value) => setLimits((current) => ({ ...current, maxLeverage: value }))} />
                </div>
                <p className="text-[10px] leading-4 text-zinc-500">
                  Every order carries the strategy&apos;s stop loss. The strategy&apos;s own risk applies, never more than your maximum. Requires a completed test of these exact rules.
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

        {error && <p className="mt-3 text-[11px] text-rose-300" role="alert">{error}</p>}

        <DialogFooter className="mt-5">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            size="sm"
            onClick={() => void start()}
            disabled={busy || instruments.length === 0 || cfdBlocked || (mode === "broker" && (!connectionId || (live && !agreed)))}
          >
            {busy ? "Starting…" : mode === "paper" ? "Start paper trading" : mode === "broker" ? (limits.approval === "auto" ? "Start trading" : "Start with approvals") : "Start signals"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
