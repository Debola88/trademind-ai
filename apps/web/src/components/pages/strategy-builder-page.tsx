"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ShieldCheck, BrainCircuit, FlaskConical } from "lucide-react";
import { PanelTitle } from "./shared";
import type { PageId, PaperRiskPolicy } from "@trademind/shared/trademind-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function StrategyBuilder({
  pair,
  setPair,
  strategy,
  setStrategy,
  maxStopAtrH1,
  maxStopAtrH4,
  setMaxStopAtrH1,
  setMaxStopAtrH4,
  go,
  paperRiskPolicy,
}: {
  pair: string;
  setPair: (v: string) => void;
  strategy: "trend-pullback" | "trend-trading";
  setStrategy: (v: "trend-pullback" | "trend-trading") => void;
  maxStopAtrH1: number;
  maxStopAtrH4: number;
  setMaxStopAtrH1: (v: number) => void;
  setMaxStopAtrH4: (v: number) => void;
  go: (p: PageId) => void;
  paperRiskPolicy: PaperRiskPolicy | null;
}) {
  const [h1LimitInput, setH1LimitInput] = useState(String(maxStopAtrH1));
  const [h4LimitInput, setH4LimitInput] = useState(String(maxStopAtrH4));
  const editing = useRef<"h1" | "h4" | null>(null);
  // The saved limits load from this browser just after the page opens (and can
  // change elsewhere): follow them, except while that box is being typed in.
  useEffect(() => {
    if (editing.current !== "h1") setH1LimitInput(String(maxStopAtrH1));
  }, [maxStopAtrH1]);
  useEffect(() => {
    if (editing.current !== "h4") setH4LimitInput(String(maxStopAtrH4));
  }, [maxStopAtrH4]);
  // Enter saves, like leaving the box.
  const commitOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") event.currentTarget.blur();
  };
  const isTrendTrading = strategy === "trend-trading";
  const strategyTitle = isTrendTrading ? "Trend Trading" : "Trend Pullback";

  function commitLimit(value: string, setLimit: (limit: number) => void, reset: () => void) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed >= 0.1 && parsed <= 10) {
      setLimit(parsed);
      return;
    }
    reset();
  }

  return (
    <div className="dashboard-stack">
      <div className="strategy-layout">
        <div className="dashboard-stack">
          <section className="panel">
            <PanelTitle
              title="Strategy selection"
              subtitle="Trend Pullback is the primary strategy. Trend Trading remains selectable; compare Trend Pullback with the retained London Momentum strategy in Backtesting."
              action={
                <span className="status-chip green">
                  PRIMARY: TREND PULLBACK
                </span>
              }
            />
            <label className="field-label">ACTIVE STRATEGY</label>
            <Select value={strategy} onValueChange={setStrategy}>
              <SelectTrigger className="input-control">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="trend-pullback">Trend Pullback</SelectItem>
                <SelectItem value="trend-trading">Trend Trading</SelectItem>
              </SelectContent>
            </Select>
            <div className="h-4" />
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
              title={`How ${strategyTitle} works`}
              subtitle="Only completed candles are used for strategy decisions"
            />
            <div className="rule-list">
              {isTrendTrading ? (
                <>
                  <div className="rule-row">
                    <div className="rule-copy">
                      <strong>Follow the prevailing trend</strong>
                      <span>Daily price and EMA 50/200 alignment set the bullish or bearish direction.</span>
                    </div>
                  </div>
                  <div className="rule-row">
                    <div className="rule-copy">
                      <strong>Confirm momentum</strong>
                      <span>H1 (or H4 when needed) EMA structure, RSI midpoint, and stochastic direction must agree. Overbought or oversold readings alone do not trigger reversals.</span>
                    </div>
                  </div>
                  <div className="rule-row">
                    <div className="rule-copy">
                      <strong>Defined risk and trend exit</strong>
                      <span>Stops use recent swing structure and ATR; setups wider than the configured H1/H4 limit return WAIT. Targets start at 2R, and trend backtests close on an opposite confirmed signal.</span>
                    </div>
                  </div>
                </>
              ) : (
                <>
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
                      <span>Stops use swing structure and ATR; setups wider than the configured H1/H4 limit return WAIT. Targets require a confirmed daily swing, at least 1.5R of room, and are capped at 3R.</span>
                    </div>
                  </div>
                </>
              )}
            </div>
            <div className="two-field-grid mt-4">
              <div>
                <label className="field-label" htmlFor="max-stop-atr-h1">
                  MAXIMUM H1 STOP (ATR)
                </label>
                <Input
                  id="max-stop-atr-h1"
                  className="input-control"
                  type="number"
                  min="0.1"
                  max="10"
                  step="0.1"
                  value={h1LimitInput}
                  onFocus={() => (editing.current = "h1")}
                  onKeyDown={commitOnEnter}
                  onChange={(event) => setH1LimitInput(event.target.value)}
                  onBlur={() => {
                    editing.current = null;
                    commitLimit(
                      h1LimitInput,
                      setMaxStopAtrH1,
                      () => setH1LimitInput(String(maxStopAtrH1)),
                    );
                  }}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="max-stop-atr-h4">
                  MAXIMUM H4 STOP (ATR)
                </label>
                <Input
                  id="max-stop-atr-h4"
                  className="input-control"
                  type="number"
                  min="0.1"
                  max="10"
                  step="0.1"
                  value={h4LimitInput}
                  onFocus={() => (editing.current = "h4")}
                  onKeyDown={commitOnEnter}
                  onChange={(event) => setH4LimitInput(event.target.value)}
                  onBlur={() => {
                    editing.current = null;
                    commitLimit(
                      h4LimitInput,
                      setMaxStopAtrH4,
                      () => setH4LimitInput(String(maxStopAtrH4)),
                    );
                  }}
                />
              </div>
            </div>
            <p className="micro-disclaimer">
              Setups requiring a wider stop return WAIT. Defaults: 2.0 ATR on H1 and 2.5 ATR on H4. Backtesting lets you compare H1 and H4 separately against their own historical candles.
            </p>
          </section>
        </div>
        <aside className="dashboard-stack">
          <section className="panel strategy-summary">
            <div className="summary-icon">
              <BrainCircuit size={19} />
            </div>
            <h2>Strategy readiness</h2>
            <p>
              Trend direction, strategy confirmation, entry freshness, and risk
              are evaluated before a setup is shown as actionable.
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
              <strong>{isTrendTrading ? "2R · exit on confirmed reversal" : "Daily swing · up to 3R"}</strong>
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
              Paper trade sizes follow your paper risk settings. Your paper
              balance is{" "}
              {paperRiskPolicy
                ? `$${paperRiskPolicy.accountBalanceUsd.toFixed(2)}`
                : "loading"}
              . Actual execution, spreads, swaps, and margin are not included.
            </p>
          </div>
          <div className="notice-box">
            <ShieldCheck size={17} />
            <p>
              Automated scheduled forward-paper testing still runs Trend Pullback;
              the strategy selection controls on-screen signals and backtests.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
