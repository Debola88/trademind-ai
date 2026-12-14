"use client";

import { useState } from "react";
import { OverrideNotice } from "@/components/journal/override-notice";
import { useOverrideWarnings } from "@/lib/client/use-override-warnings";
import { Activity, Check, ShieldCheck, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { ExperimentalNotice, MetricCard, PanelTitle, PositionsTable, estimateFxRiskUsd, money } from "./shared";
import type { PaperRiskPolicy, Position } from "@trademind/shared/trademind-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function PaperTrading({
  positions,
  side,
  setSide,
  pair,
  setPair,
  size,
  setSize,
  autoSize,
  onAutoSize,
  entry,
  setEntry,
  stop,
  setStop,
  target,
  setTarget,
  riskPolicy,
  onPlace,
  onClose,
  onJournal,
}: {
  positions: Position[];
  side: "BUY" | "SELL";
  setSide: (v: "BUY" | "SELL") => void;
  pair: string;
  setPair: (v: string) => void;
  size: string;
  setSize: (v: string) => void;
  autoSize: boolean;
  onAutoSize: () => void;
  entry: string;
  setEntry: (v: string) => void;
  stop: string;
  setStop: (v: string) => void;
  target: string;
  setTarget: (v: string) => void;
  riskPolicy: PaperRiskPolicy | null;
  onPlace: () => void;
  onClose: (id: string) => void;
  onJournal: (id: string, journal: string) => void;
}) {
  const entryValue = Number(entry);
  const warnings = useOverrideWarnings();
  const [confirmPlace, setConfirmPlace] = useState(false);
  const stopValue = Number(stop);
  const targetValue = Number(target);
  const sizeValue = Number(size);
  const estimatesValid =
    [entryValue, stopValue, targetValue, sizeValue].every(Number.isFinite) &&
    entryValue > 0 &&
    stopValue > 0 &&
    targetValue > 0 &&
    sizeValue > 0;
  const riskSizingUnavailable =
    autoSize &&
    riskPolicy !== null &&
    Number.isFinite(entryValue) &&
    Number.isFinite(stopValue) &&
    entryValue > 0 &&
    stopValue > 0 &&
    entryValue !== stopValue &&
    sizeValue === 0;
  const risk = estimatesValid
    ? estimateFxRiskUsd(pair, entryValue, stopValue, sizeValue)
    : null;
  const reward = estimatesValid
    ? estimateFxRiskUsd(pair, entryValue, targetValue, sizeValue)
    : null;
  return (
    <div className="dashboard-stack">
      <ExperimentalNotice subject="automated forward-test trades" />
      <div className="metrics-grid">
        <MetricCard
          label="Paper trade ledger"
          value="Database-backed"
          icon={Wallet}
          foot="Trades and notes are saved to your account"
          tone="blue"
        />
        <MetricCard
          label="Open positions"
          value={String(positions.length).padStart(2, "0")}
          icon={Activity}
          foot="No live exposure"
          tone="purple"
        />
        <MetricCard
          label="Open P&L"
          value={money(positions.reduce((a, p) => a + p.pnl, 0))}
          icon={TrendingUp}
          foot="Marked from latest stored hourly candles"
          tone="green"
        />
        <MetricCard
          label="Execution mode"
          value="PAPER"
          icon={ShieldCheck}
          foot="Broker execution disabled"
          tone="cyan"
        />
      </div>
      <div className="paper-layout">
        <section className="panel">
          <PanelTitle
            title="Simulated order ticket"
            subtitle="Validate levels before persisting a simulated order"
          />
          <div className="side-selector">
            <Button
              variant="ghost"
              className={`h-auto w-full border border-zinc-700 bg-zinc-900/80 px-1.5 py-2.75 text-[11px] ${side === "BUY" ? "buy-selected border-emerald-500/50 bg-emerald-950/60 text-emerald-300" : "text-zinc-400"}`}
              onClick={() => setSide("BUY")}
            >
              <TrendingUp size={16} /> Buy / Long
            </Button>
            <Button
              variant="ghost"
              className={`h-auto w-full border border-zinc-700 bg-zinc-900/80 px-1.5 py-2.75 text-[11px] ${side === "SELL" ? "sell-selected border-rose-500/50 bg-rose-950/60 text-rose-300" : "text-zinc-400"}`}
              onClick={() => setSide("SELL")}
            >
              <TrendingDown size={16} /> Sell / Short
            </Button>
          </div>
          <label className="field-label">CURRENCY PAIR</label>
          <Select
            value={pair}
            onValueChange={setPair}
          >
            <SelectTrigger className="input-control full-input">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="EUR/USD">EUR/USD</SelectItem>
              <SelectItem value="GBP/USD">GBP/USD</SelectItem>
              <SelectItem value="USD/JPY">USD/JPY</SelectItem>
              <SelectItem value="AUD/USD">AUD/USD</SelectItem>
            </SelectContent>
          </Select>
          <div className="two-field-grid">
            <div>
              <label className="field-label">
                POSITION SIZE (LOTS) {autoSize ? "· RISK-BASED" : "· MANUAL"}
              </label>
              <Input
                className="input-control"
                type="number"
                min="0"
                step="0.01"
                value={size}
                onChange={(e) => setSize(e.target.value)}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mt-1 h-auto px-0 py-1 text-[10px] text-brand-300"
                onClick={onAutoSize}
              >
                Calculate from risk limit and stop
              </Button>
            </div>
            <div>
              <label className="field-label">ENTRY PRICE</label>
              <Input
                className="input-control"
                type="number"
                step={pair.endsWith("JPY") ? "0.001" : "0.00001"}
                value={entry}
                onChange={(e) => setEntry(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">STOP LOSS</label>
              <Input
                className="input-control"
                type="number"
                step={pair.endsWith("JPY") ? "0.001" : "0.00001"}
                value={stop}
                onChange={(e) => setStop(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">TAKE PROFIT</label>
              <Input
                className="input-control"
                type="number"
                step={pair.endsWith("JPY") ? "0.001" : "0.00001"}
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              />
            </div>
          </div>
          <p className="micro-disclaimer">
            Open a signal and choose to load it here to fill in its entry, stop
            and target, with a lot size worked out from your risk limit. Typing
            your own lot size turns that off until you press calculate again.
          </p>
          <div className="order-estimates">
            <div>
              <span>Estimated risk at stop*</span>
              <strong className="red">
                {risk === null
                  ? "—"
                  : `$${risk.toFixed(2)}${riskPolicy ? ` / $${riskPolicy.maxRiskUsd.toFixed(2)}` : ""}`}
              </strong>
            </div>
            <div>
              <span>Potential reward*</span>
              <strong className="green">
                {reward === null ? "—" : `${reward.toFixed(2)}`}
              </strong>
            </div>
            <div>
              <span>Reward / risk</span>
              <strong>
                {risk !== null && reward !== null && risk > 0
                  ? (reward / risk).toFixed(2)
                  : "—"}{" "}
                : 1
              </strong>
            </div>
            {riskSizingUnavailable && (
              <p role="status" className="micro-disclaimer red">
                The configured risk limit is too small for the minimum 0.01 lot
                at this stop distance. Tighten the stop or review the risk policy.
              </p>
            )}
          </div>
          <p className="micro-disclaimer">
            *Estimates. A paper trade that would lose more than your limit
            {riskPolicy
              ? ` of $${riskPolicy.maxRiskUsd.toFixed(2)} (${riskPolicy.maxRiskPercent}% of $${riskPolicy.accountBalanceUsd.toFixed(2)})`
              : ""}{" "}
            at its stop is refused. Gaps, spreads, swaps and slippage are not
            included.
          </p>
          <Button
            variant="default"
            className="button primary-button full-width h-auto px-3 py-2.25 text-[11px]"
            onClick={() => (warnings.manual ? setConfirmPlace(true) : onPlace())}
          >
            <Check size={15} /> Place paper trade
          </Button>
          {confirmPlace && warnings.manual && (
            <OverrideNotice warning={warnings.manual} stopLabel="Don't place it" goLabel="Place it anyway" onStop={() => setConfirmPlace(false)} onGo={() => { setConfirmPlace(false); onPlace(); }} />
          )}
          <p className="micro-disclaimer centered">
            This places a practice trade on paper. Nothing is sent to your
            broker.
          </p>
        </section>
        <section className="panel">
          <PanelTitle
            title="Open positions"
            subtitle={`${positions.length} simulated position${positions.length === 1 ? "" : "s"}`}
          />
          {positions.length ? (
            <PositionsTable
              positions={positions}
              onClose={onClose}
              onJournal={onJournal}
            />
          ) : (
            <div className="empty-state">
              <Wallet size={24} />
              <strong>No open positions</strong>
              <span>Place a paper trade to populate this list.</span>
            </div>
          )}
          <div className="notice-box compact-notice">
            <ShieldCheck size={17} />
            <p>
              Paper trades are saved to your account and update as each hourly
              candle closes. If a candle touches both the stop and the target,
              the stop is assumed to have been hit first.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
