"use client";

import { Activity, Check, ShieldCheck, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { MetricCard, PanelTitle, PositionsTable, estimateFxRiskUsd, money } from "./shared";
import type { PaperRiskPolicy, Position } from "@/lib/trademind-types";

export function PaperTrading({
  positions,
  side,
  setSide,
  pair,
  setPair,
  size,
  setSize,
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
  const stopValue = Number(stop);
  const targetValue = Number(target);
  const sizeValue = Number(size);
  const estimatesValid =
    [entryValue, stopValue, targetValue, sizeValue].every(Number.isFinite) &&
    entryValue > 0 &&
    stopValue > 0 &&
    targetValue > 0 &&
    sizeValue > 0;
  const risk = estimatesValid
    ? estimateFxRiskUsd(pair, entryValue, stopValue, sizeValue)
    : null;
  const reward = estimatesValid
    ? estimateFxRiskUsd(pair, entryValue, targetValue, sizeValue)
    : null;
  return (
    <div className="dashboard-stack">
      <div className="metrics-grid">
        <MetricCard
          label="Paper trade ledger"
          value="Database-backed"
          icon={Wallet}
          foot="Trades and journals persisted in PostgreSQL"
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
            <button
              className={side === "BUY" ? "buy-selected" : ""}
              onClick={() => setSide("BUY")}
            >
              <TrendingUp size={16} /> Buy / Long
            </button>
            <button
              className={side === "SELL" ? "sell-selected" : ""}
              onClick={() => setSide("SELL")}
            >
              <TrendingDown size={16} /> Sell / Short
            </button>
          </div>
          <label className="field-label">CURRENCY PAIR</label>
          <select
            className="input-control full-input"
            value={pair}
            onChange={(e) => setPair(e.target.value)}
          >
            <option>EUR/USD</option>
            <option>GBP/USD</option>
            <option>USD/JPY</option>
            <option>AUD/USD</option>
          </select>
          <div className="two-field-grid">
            <div>
              <label className="field-label">POSITION SIZE (LOTS)</label>
              <input
                className="input-control"
                type="number"
                min="0.01"
                step="0.01"
                value={size}
                onChange={(e) => setSize(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">ENTRY PRICE</label>
              <input
                className="input-control"
                type="number"
                step={pair.endsWith("JPY") ? "0.001" : "0.00001"}
                value={entry}
                onChange={(e) => setEntry(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">STOP LOSS</label>
              <input
                className="input-control"
                type="number"
                step={pair.endsWith("JPY") ? "0.001" : "0.00001"}
                value={stop}
                onChange={(e) => setStop(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">TAKE PROFIT</label>
              <input
                className="input-control"
                type="number"
                step={pair.endsWith("JPY") ? "0.001" : "0.00001"}
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              />
            </div>
          </div>
          <p className="micro-disclaimer">
            Levels are blank by default. Selecting an actionable candle-based
            signal fills its historical entry, stop, and target; manual entries
            are your responsibility.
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
          </div>
          <p className="micro-disclaimer">
            *Estimated stop loss uses the server risk calculation. The API
            rejects orders above the configured limit
            {riskPolicy
              ? ` of $${riskPolicy.maxRiskUsd.toFixed(2)} (${riskPolicy.maxRiskPercent}% of $${riskPolicy.accountBalanceUsd.toFixed(2)})`
              : ""}
            . USD/JPY converts JPY exposure at entry; gaps, spreads, swaps,
            margin and slippage are excluded.
          </p>
          <button
            className="button primary-button full-width"
            onClick={onPlace}
          >
            <Check size={15} /> Place paper trade
          </button>
          <p className="micro-disclaimer centered">
            This action persists a paper position in PostgreSQL. It never
            contacts a broker.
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
              Paper positions are isolated to this browser session and update
              when new hourly candles are stored. Candle-level evaluation
              assumes a stop fills first if both barriers are hit.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
