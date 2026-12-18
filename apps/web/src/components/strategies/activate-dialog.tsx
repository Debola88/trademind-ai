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
import { toast } from "sonner";
import { describeCoverage, testCoverage } from "@trademind/shared/tester/coverage";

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
  const [conflicts, setConflicts] = useState<Array<{ id: string; name: string; markets: string[] }>>([]);
  useErrorToast(error);
  const [connections, setConnections] = useState<ConnectionView[] | null>(null);
  const [connectionId, setConnectionId] = useState("");
  const [limits, setLimits] = useState<BrokerLimits>(DEFAULT_BROKER_LIMITS);
  const [agreed, setAgreed] = useState(false);
  // A different choice of markets, mode or account may no longer clash: ask again on the next start.
  useEffect(() => setConflicts([]), [instruments, mode, connectionId]);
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
  // A test covers the markets it ran on. Markets it did not cover (or lost on) are a guess, and a broker acts on guesses with money.
  const testByMarket = strategy.latestTest?.byMarket ?? [];
  const coverage = testCoverage(testByMarket, instruments);
  const coverageGap = !untested && testByMarket.length > 0 && (coverage.untested.length > 0 || coverage.losing.length > 0);
  const [gapAccepted, setGapAccepted] = useState(false);
  useEffect(() => setGapAccepted(false), [instruments, mode]);

  /** Running strategies that already use one of these markets on the same place (paper, signals or this broker account). */
  async function findConflicts() {
    const { strategies, orphanedDeployments } = await strategiesApi.overview();
    return [...strategies.map((row) => row.deployment), ...orphanedDeployments.map((row) => row.deployment)]
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .filter(
        (item) =>
          item.status !== "stopped" &&
          item.strategyId !== strategy.id &&
          item.mode === mode &&
          (mode !== "broker" || item.brokerConnectionId === connectionId) &&
          item.instruments.some((symbol) => instruments.includes(symbol)),
      );
  }

  async function start(replace: boolean = false) {
    setBusy(true);
    setError("");
    let endedNames: string[] = [];
    try {
      const conflicts = await findConflicts();
      if (conflicts.length > 0 && !replace) {
        setConflicts(conflicts.map((item) => ({ id: item.id, name: item.name, markets: item.instruments.filter((symbol) => instruments.includes(symbol)) })));
        toast.warning(`${conflicts[0].name} is already running on ${conflicts[0].instruments.filter((symbol) => instruments.includes(symbol)).join(", ")}.`, { id: "market-in-use" });
        return;
      }
      // Stopping keeps any trade that is already open managed to its exit; only new entries stop.
      for (const item of conflicts) await strategiesApi.change(item.id, { action: "stop" });
      setConflicts([]);
      endedNames = conflicts.map((item) => item.name);
      await strategiesApi.activate({
        strategyId: strategy.id,
        instruments,
        mode,
        ...(mode === "broker" ? { brokerConnectionId: connectionId, limits, acceptLiveAgreement: live ? agreed : undefined } : {}),
      });
      onActivated();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The strategy could not be started.";
      // Ending the old strategy cannot be undone, so say plainly if the new one then failed to start.
      setError(endedNames.length > 0 ? `${endedNames.map((name) => `“${name}”`).join(", ")} was ended, but this strategy could not start: ${message}` : message);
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


        {coverageGap && mode !== "signals" && (
          <div role="alert" className="mt-4 rounded-lg border border-amber-400/30 bg-amber-400/[0.06] p-3 text-[12px] leading-5 text-amber-100">
            <p>
              The test of these rules covered {testByMarket.map((item) => item.market).join(", ")}. {describeCoverage(coverage, { passed: strategy.latestTest?.gatePassed ?? null })} Passing the check on other markets says nothing about these ones.
            </p>
            {mode === "broker" && (
              <label className="mt-2 flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={gapAccepted} onChange={(event) => setGapAccepted(event.target.checked)} />
                <span>I understand these markets were not proven by the test and want to trade them anyway.</span>
              </label>
            )}
            <p className="mt-1 text-amber-100/80">Test these markets in the Strategy Tester first, or start in Forward test (paper) to watch it with no money at risk.</p>
          </div>
        )}

        {conflicts.length > 0 && (
          <div role="alert" className="mt-4 rounded-lg border border-amber-400/30 bg-amber-400/[0.06] p-3 text-[12px] leading-5 text-amber-100">
            <p>
              {conflicts.map((item) => `“${item.name}” is already running on ${item.markets.join(", ")}`).join("; ")}. A market can only run one strategy at a time here.
            </p>
            <p className="mt-1 text-amber-100/80">Ending it stops new entries and cancels orders still waiting for your approval. Trades it already has open stay open and are managed to their exit. Ending cannot be undone; you would start it again from Strategies.</p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => void start(true)}>End it and start this one</Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConflicts([])}>Keep it, choose other markets</Button>
            </div>
          </div>
        )}

        <DialogFooter className="mt-5">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            size="sm"
            onClick={() => void start()}
            disabled={busy || instruments.length === 0 || cfdBlocked || (mode === "broker" && (!connectionId || (coverageGap && !gapAccepted) || (live && (!agreed || probationBlocked))))}
          >
            {busy ? "Starting…" : mode === "paper" ? "Start forward test" : mode === "broker" ? (limits.approval === "auto" ? "Start trading" : "Start with approvals") : "Start signals"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
