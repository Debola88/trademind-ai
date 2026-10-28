"use client";

import { ShieldCheck, BrainCircuit, FlaskConical } from "lucide-react";
import { PanelTitle } from "./shared";
import type { PageId, PaperRiskPolicy } from "@trademind/shared/trademind-types";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function StrategyBuilder({
  pair,
  setPair,
  go,
  paperRiskPolicy,
}: {
  pair: string;
  setPair: (v: string) => void;
  go: (p: PageId) => void;
  paperRiskPolicy: PaperRiskPolicy | null;
}) {
  return (
    <div className="dashboard-stack">
      <div className="strategy-layout">
        <div className="dashboard-stack">
          <section className="panel">
            <PanelTitle
              title="Trend Pullback strategy"
              subtitle="The same fixed rules power signals, backtests, and automated paper trades"
            />
            <label className="field-label">BACKTEST PAIR</label>
            <Select value={pair} onValueChange={setPair}>
              <SelectTrigger className="input-control">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="EUR/USD">EUR/USD</SelectItem>
                <SelectItem value="GBP/USD">GBP/USD</SelectItem>
                <SelectItem value="USD/JPY">USD/JPY</SelectItem>
                <SelectItem value="AUD/USD">AUD/USD</SelectItem>
              </SelectContent>
            </Select>
          </section>
          <section className="panel">
            <PanelTitle
              title="How Trend Pullback works"
              subtitle="Only completed candles are used for strategy decisions"
            />
            <div className="rule-list">
              <div className="rule-row">
                <div className="rule-copy">
                  <strong>Daily trend filter</strong>
                  <span>Price and EMA 50/200 alignment define bullish or bearish bias.</span>
                </div>
              </div>
              <div className="rule-row">
                <div className="rule-copy">
                  <strong>Pullback confirmation</strong>
                  <span>Wait for price action to confirm a pullback on H1, or H4 when H1 history is unavailable.</span>
                </div>
              </div>
              <div className="rule-row">
                <div className="rule-copy">
                  <strong>Defined risk and target</strong>
                  <span>Stops use swing structure and ATR; targets use daily swings with a 1.5R minimum and 3R cap.</span>
                </div>
              </div>
            </div>
          </section>
        </div>
        <aside className="dashboard-stack">
          <section className="panel strategy-summary">
            <div className="summary-icon">
              <BrainCircuit size={19} />
            </div>
            <h2>Strategy readiness</h2>
            <p>
              Trend, pullback, entry freshness, and risk are evaluated before a
              setup is shown as actionable.
            </p>
            <div className="summary-line">
              <span>Trend timeframe</span>
              <strong>Daily</strong>
            </div>
            <div className="summary-line">
              <span>Entry timeframe</span>
              <strong>H1 · H4 fallback</strong>
            </div>
            <div className="summary-line">
              <span>Max paper risk / trade</span>
              <strong>
                {paperRiskPolicy
                  ? `${paperRiskPolicy.maxRiskPercent}% · $${paperRiskPolicy.maxRiskUsd.toFixed(2)}`
                  : "Loading server policy"}
              </strong>
            </div>
            <div className="summary-line">
              <span>Target</span>
              <strong>Daily swing · up to 3R</strong>
            </div>
            <div className="summary-line">
              <span>Drawdown stop</span>
              <strong className="red">Not implemented</strong>
            </div>
            <div className="summary-line">
              <span>Live execution</span>
              <strong className="red">Disabled</strong>
            </div>
            <Button
              variant="secondary"
              className="button secondary-button full-width h-auto px-[12px] py-[9px] text-[11px]"
              onClick={() => go("backtesting")}
            >
              <FlaskConical size={14} /> Backtest strategy
            </Button>
          </section>
          <div className="notice-box">
            <ShieldCheck size={17} />
            <p>
              Paper-trade sizing follows the server risk policy. The configured
              paper balance is{" "}
              {paperRiskPolicy
                ? `$${paperRiskPolicy.accountBalanceUsd.toFixed(2)}`
                : "loading"}
              . Actual execution, spreads, swaps, and margin are not included.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
