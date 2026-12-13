"use client";

import { Activity, ChevronRight, CircleHelp, Clock3, SlidersHorizontal, Sparkles, Target, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ExperimentalNotice, MetricCard, PanelTitle, CandlestickChartView, SignalRow, PositionsTable, pairDetails, money, priceDigits } from "./shared";
import type { PageId, Signal, Position } from "@trademind/shared/trademind-types";
import type { BacktestResult } from "@/lib/backtest-engine";
import { Button } from "@/components/ui/button";
import { PRICE_CHART_COLORS } from "@/components/charts/price-chart";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function Dashboard({
  go,
  timeframe,
  setTimeframe,
  pair,
  setPair,
  signals,
  setSelectedSignal,
  positions,
  backtestRun,
}: {
  go: (p: PageId) => void;
  timeframe: string;
  setTimeframe: (v: string) => void;
  pair: string;
  setPair: (v: string) => void;
  signals: Signal[];
  setSelectedSignal: (v: Signal) => void;
  positions: Position[];
  backtestRun: BacktestResult | null;
}) {
  const marketSignal = signals.find((signal) => signal.pair === pair);
  const actionableSignals = signals.filter((signal) => signal.direction !== "WAIT").length;
  const openPnl = positions.reduce((total, position) => total + position.pnl, 0);
  return (
    <div className="dashboard-stack">
      <ExperimentalNotice subject="the signals and trades shown here" />
      <div className="metrics-grid">
        <MetricCard
          label="Open paper positions"
          value={String(positions.length).padStart(2, "0")}
          change="Paper only"
          icon={Wallet}
          foot="Practice trades, no real money"
          tone="blue"
        />
        <MetricCard
          label="Open paper P&L"
          value={money(openPnl)}
          icon={Activity}
          foot="Marked from stored hourly candles"
          tone={openPnl < 0 ? "red" : "green"}
        />
        <MetricCard
          label="Setups found"
          value={String(actionableSignals).padStart(2, "0")}
          icon={Target}
          foot="By the official strategy, on closed candles"
          tone="cyan"
        />
        <MetricCard
          label="Latest test return"
          value={backtestRun ? `${backtestRun.totalReturnPct >= 0 ? "+" : ""}${backtestRun.totalReturnPct.toFixed(2)}%` : "—"}
          icon={backtestRun && backtestRun.totalReturnPct < 0 ? TrendingDown : TrendingUp}
          foot={backtestRun ? `${backtestRun.symbol} · ${backtestRun.outOfSampleCandleCount} holdout candles` : "Run an out-of-sample backtest"}
          tone={backtestRun && backtestRun.totalReturnPct < 0 ? "red" : "purple"}
        />
      </div>
      <div className="dashboard-main-grid">
        <section className="panel chart-panel">
          <div className="chart-panel-head">
            <div className="pair-title">
              <div className="pair-icon">
                {pairDetails[pair]?.symbol ?? "¤"}
              </div>
              <div>
                <div className="pair-select-row">
                  <Select
                    value={pair}
                    onValueChange={setPair}
                  >
                    <SelectTrigger aria-label="Currency pair">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="EUR/USD">EUR/USD</SelectItem>
                      <SelectItem value="GBP/USD">GBP/USD</SelectItem>
                      <SelectItem value="USD/JPY">USD/JPY</SelectItem>
                      <SelectItem value="AUD/USD">AUD/USD</SelectItem>
                    </SelectContent>
                  </Select>
                  <span className="market-tag">FOREX</span>
                </div>
                <span className="muted small">
                  {pairDetails[pair]?.label ?? pair} · stored candle data
                </span>
              </div>
            </div>
            <div className="quote">
                <strong>
                  {marketSignal?.dataFreshness?.storedPrice?.toFixed(priceDigits(pair)) ?? "—"}
                </strong>
                <span className="muted small">
                  <CircleHelp size={13} />
                  {marketSignal?.dataFreshness?.status === "STALE"
                    ? marketSignal.dataFreshness.storedPrice != null
                      ? "DATA STALE · stored price only"
                      : "DATA STALE · no stored 15m close available"
                    : marketSignal?.dataFreshness?.storedPriceAt
                      ? `Latest closed 15m candle · ${new Intl.DateTimeFormat("en-NG", {
                          timeZone: "Africa/Lagos",
                          hour: "2-digit",
                          minute: "2-digit",
                          hourCycle: "h23",
                        }).format(new Date(marketSignal.dataFreshness.storedPriceAt))} WAT · not live`
                      : "Stored 15m close unavailable · not live"}
                </span>
            </div>
          </div>
          <div className="chart-toolbar">
            <div className="segmented">
              {["15m", "1H", "4H", "1D"].map((t) => (
                <Button
                  variant="ghost"
                  size="sm"
                  key={t}
                  className={`h-auto rounded-sm px-2 py-1.25 text-[10px] ${timeframe === t ? "selected bg-zinc-800 text-brand-300" : "text-zinc-400"}`}
                  aria-pressed={timeframe === t}
                  onClick={() => setTimeframe(t)}
                >
                  {t}
                </Button>
              ))}
            </div>
            <div className="chart-indicators">
              <span>
                <i className="legend-dot" style={{ backgroundColor: PRICE_CHART_COLORS.ema20 }} /> EMA 20
              </span>
              <span>
                <i className="legend-dot" style={{ backgroundColor: PRICE_CHART_COLORS.ema50 }} /> EMA 50
              </span>
              <span className="optional-indicator">ATR 14</span>
            </div>
            <Button variant="ghost" size="icon" className="icon-button h-7.75 min-w-7.75 w-auto px-1.75" title="Chart options" aria-label="Chart options">
              <SlidersHorizontal size={15} />
            </Button>
          </div>
          <CandlestickChartView pair={pair} timeframe={timeframe} />
          <div className="chart-legend">
            <span>
              <i className="legend-dot green" /> Bullish candle
            </span>
            <span>
              <i className="legend-dot red" /> Bearish candle
            </span>
            <span>
              <i className="legend-dot cyan" /> Rule-based candidate zone
            </span>
            <span className="chart-note">
              <CircleHelp size={13} /> Stored historical candles · not live pricing
            </span>
          </div>
        </section>
        <section className="panel intelligence-panel">
          <PanelTitle
            title="Official strategy check"
            subtitle={`${pair} · Stored hourly candles`}
            action={
              <span className="live-indicator">
                <span className={`status-dot ${marketSignal?.dataFreshness?.status === "STALE" ? "stale" : ""}`} />
                {marketSignal?.dataFreshness?.status === "STALE" ? "DATA STALE" : "STORED DATA"}
              </span>
            }
          />
          <div className="bias-row">
            <div>
              <span className="label-muted">DIRECTIONAL SETUP</span>
              <div className="bias-value">
                {!marketSignal ? (
                  <>
                    <Clock3 size={18} /> No signal data
                  </>
                ) : marketSignal.dataFreshness?.status === "STALE" ? (
                  <>
                    <Clock3 size={18} /> DATA STALE — NO NEW TRADE
                  </>
                ) : marketSignal.direction === "SELL" ? (
                  <>
                    <TrendingDown size={18} /> Bearish setup
                  </>
                ) : marketSignal.direction === "WAIT" ? (
                  <>
                    <Clock3 size={18} /> {marketSignal.dailyTrend === "Neutral"
                      ? "No qualified setup"
                      : `${marketSignal.dailyTrend} bias · ${marketSignal.pullbackDetected === "Not evaluated" ? "pullback data unavailable" : "awaiting pullback"}`}
                  </>
                ) : (
                  <>
                    <TrendingUp size={18} /> Bullish setup
                  </>
                )}
              </div>
            </div>
            <div className="probability-ring"><div><strong>{marketSignal?.ruleGrade ?? "—"}</strong><small>setup grade</small></div></div>
          </div>
          <div className="signal-stage-grid">
            <div>
              <span>Daily trend</span>
              <strong>{marketSignal?.dailyTrend ?? "Neutral"}</strong>
            </div>
            <div>
              <span>Pullback</span>
              <strong>{marketSignal?.pullbackDetected ?? "Not detected"}</strong>
            </div>
            <div>
              <span>Entry</span>
              <strong>{marketSignal?.entryConfirmation ?? "Unavailable"}</strong>
            </div>
            <div>
              <span>Risk</span>
              <strong>{marketSignal?.riskValidation ?? "Failed"}</strong>
            </div>
          </div>
          <div className="intelligence-facts">
            <div>
              <span>Market regime</span>
              <strong>{marketSignal?.regime ?? "Unavailable"}</strong>
            </div>
            <div>
              <span>RSI momentum</span>
              <strong className={
                !marketSignal
                  ? ""
                  : marketSignal.rsi14 >= 70 || marketSignal.rsi14 <= 30
                    ? "amber"
                    : marketSignal.rsi14 >= 55
                      ? "green"
                      : marketSignal.rsi14 <= 45
                        ? "red"
                        : "amber"
              }>
                {!marketSignal
                  ? "Unavailable"
                  : marketSignal.rsi14 >= 70
                    ? "Overbought"
                    : marketSignal.rsi14 <= 30
                      ? "Oversold"
                      : marketSignal.rsi14 >= 55
                        ? "Positive"
                        : marketSignal.rsi14 <= 45
                          ? "Negative"
                          : "Neutral"}
              </strong>
            </div>
            <div>
              <span>Volatility</span>
              <strong>{marketSignal?.atr14.toFixed(5) ?? "—"} ATR</strong>
            </div>
            <div>
              <span>Track record</span>
              <strong>See forward outcomes</strong>
            </div>
            <div>
              <span>Final decision</span>
              <strong>{marketSignal?.finalDecision ?? "WAIT"}</strong>
            </div>
          </div>
          <div className="ai-explanation">
            <div className="ai-explanation-title">
              <Sparkles size={14} /> RULE SUMMARY
            </div>
            <p>
              {marketSignal?.note ??
                "No stored candle signal is available for this pair."}
            </p>
          </div>
          <div className="strategy-alignment">
            <div className="alignment-head">
              <span>Rules passed</span>
              <strong>
                {marketSignal
                  ? `${marketSignal.passed}/${marketSignal.total} passed`
                  : "No signal"}
              </strong>
            </div>
            <div className="alignment-track">
              <span
                style={{
                  width: `${marketSignal && marketSignal.total > 0 ? (marketSignal.passed / marketSignal.total) * 100 : 0}%`,
                }}
              />
            </div>
            <span className="muted tiny">
              Current-candle strategy checks; historical evidence is not a
              forecast.
            </span>
          </div>
          <Button
            variant="default"
            className="button primary-button full-width h-auto px-3 py-2.25 text-[11px]"
            onClick={() => go("market-analysis")}
          >
            View full analysis <ChevronRight size={15} />
          </Button>
          <p className="micro-disclaimer">
            Technical indicators are not predictions or verified probabilities.
          </p>
        </section>
      </div>
      <div className="lower-grid">
        <section className="panel signal-panel">
          <PanelTitle
            title="Recent technical signals"
            subtitle="The official strategy's latest setups, from closed candles"
            action={
              <Button variant="ghost" size="sm" className="text-button h-auto p-0 text-[10px]" onClick={() => go("ai-signals")}>
                View all <ChevronRight size={14} />
              </Button>
            }
          />
          <div className="signal-list">
            {signals.slice(0, 3).map((signal) => (
              <SignalRow
                key={signal.pair}
                signal={signal}
                onClick={() => setSelectedSignal(signal)}
              />
            ))}
          </div>
        </section>
        <section className="panel performance-panel">
          <PanelTitle
            title="Strategy performance"
            subtitle={backtestRun ? `${backtestRun.symbol} · out-of-sample historical results` : "Run a backtest to display measured results"}
          />
          {backtestRun ? (
            <>
              <div className="performance-summary">
                <strong>{money(backtestRun.endingEquity - backtestRun.startingBalance)}</strong>
                <span className={backtestRun.totalReturnPct < 0 ? "red" : "positive"}>
                  {backtestRun.totalReturnPct < 0 ? <TrendingDown size={13} /> : <TrendingUp size={13} />}
                  {backtestRun.totalReturnPct >= 0 ? "+" : ""}{backtestRun.totalReturnPct.toFixed(2)}%
                </span>
                <small>Out-of-sample · {backtestRun.symbol} · {backtestRun.interval}</small>
              </div>
              <div className="equity-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={backtestRun.equityCurve}>
                <defs>
                  <linearGradient id="equityFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#36d6b0" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="#36d6b0" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="#233349"
                  strokeDasharray="3 4"
                  vertical={false}
                />
                <XAxis
                  dataKey="time"
                  tick={{ fill: "#8292a8", fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(time: string) => time.slice(5, 10)}
                />
                <YAxis domain={["dataMin - 30", "dataMax + 30"]} hide />
                <Tooltip
                  contentStyle={{
                    background: "#101d2c",
                    border: "1px solid #2a3b50",
                    borderRadius: 8,
                    color: "#e7effb",
                    fontSize: 12,
                  }}
                  formatter={(value) => [`$${Number(value).toFixed(2)}`, "Equity"]}
                />
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke="#36d6b0"
                  strokeWidth={2}
                  fill="url(#equityFill)"
                />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="performance-stats">
                <div>
                  <span>Profit factor</span>
                  <strong>{backtestRun.profitFactor === null ? "∞" : backtestRun.profitFactor.toFixed(2)}</strong>
                </div>
                <div>
                  <span>Max drawdown</span>
                  <strong className="red">−{backtestRun.maxDrawdownPct.toFixed(2)}%</strong>
                </div>
                <div>
                  <span>Trades</span>
                  <strong>{backtestRun.trades.length}</strong>
                </div>
              </div>
            </>
          ) : (
            <div className="empty-state">
              <Target size={24} />
              <strong>No test results yet</strong>
              <span>Run a Classic Backtest to see how the official strategy did on history it was not tuned on.</span>
            </div>
          )}
        </section>
      </div>
      <section className="panel positions-panel">
        <PanelTitle
          title="Open paper positions"
          subtitle={positions.length > 4 ? `Paper trades · no real money · showing 4 of ${positions.length}` : "Paper trades · no real money"}
          action={
            <Button variant="ghost" size="sm" className="text-button h-auto p-0 text-[10px]" onClick={() => go("paper-trading")}>
              Manage positions <ChevronRight size={14} />
            </Button>
          }
        />
        {positions.length === 0 ? (
          <div className="empty-state">
            <Wallet size={24} />
            <strong>No open paper positions</strong>
            <span>Practice trades you open from a signal, or that a forward-tested strategy opens, appear here.</span>
          </div>
        ) : (
          <PositionsTable positions={positions.slice(0, 4)} />
        )}
      </section>
    </div>
  );
}
