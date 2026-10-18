"use client";

import { Activity, Check, ShieldCheck, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { MetricCard, PanelTitle, PositionsTable, getDemoOrderDefaults, estimateFxRiskUsd, money } from "./shared";
import type { Position } from "@/lib/trademind-types";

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
  onPlace,
  notify,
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
  onPlace: () => void;
  notify: (v: string) => void;
}) {
  function updateOrderDefaults(nextPair: string, nextSide: "BUY" | "SELL") {
    const defaults = getDemoOrderDefaults(nextPair, nextSide);
    setEntry(defaults.entry);
    setStop(defaults.stop);
    setTarget(defaults.target);
  }

  function handlePairChange(nextPair: string) {
    setPair(nextPair);
    updateOrderDefaults(nextPair, side);
  }

  function handleSideChange(nextSide: "BUY" | "SELL") {
    setSide(nextSide);
    updateOrderDefaults(pair, nextSide);
  }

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
          label="Paper balance"
          value="$10,000.00"
          icon={Wallet}
          foot="Simulated starting equity"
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
          foot="Illustrative only"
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
            subtitle="Validate levels before placing a demo order"
          />
          <div className="side-selector">
            <button
              className={side === "BUY" ? "buy-selected" : ""}
              onClick={() => handleSideChange("BUY")}
            >
              <TrendingUp size={16} /> Buy / Long
            </button>
            <button
              className={side === "SELL" ? "sell-selected" : ""}
              onClick={() => handleSideChange("SELL")}
            >
              <TrendingDown size={16} /> Sell / Short
            </button>
          </div>
          <label className="field-label">CURRENCY PAIR</label>
          <select
            className="input-control full-input"
            value={pair}
            onChange={(e) => handlePairChange(e.target.value)}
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
          <div className="order-estimates">
            <div>
              <span>Estimated risk*</span>
              <strong className="red">
                {risk === null ? "—" : `${risk.toFixed(2)}`}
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
            *Approximate demo estimates. USD/JPY converts JPY exposure at the
            entry rate; spreads, swaps, margin and slippage are excluded.
          </p>
          <button
            className="button primary-button full-width"
            onClick={onPlace}
          >
            <Check size={15} /> Place paper trade
          </button>
          <p className="micro-disclaimer centered">
            This action only adds a local simulated position. It never contacts
            a broker.
          </p>
        </section>
        <section className="panel">
          <PanelTitle
            title="Open positions"
            subtitle={`${positions.length} simulated position${positions.length === 1 ? "" : "s"}`}
          />
          {positions.length ? (
            <PositionsTable positions={positions} />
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
              Paper trading is for interface testing only. Demo positions do not
              model real spreads, swaps, margin calls, or slippage.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
