"use client";

import { Activity, ChevronRight, CircleHelp, Clock3, SlidersHorizontal, Sparkles, Target, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { MetricCard, PanelTitle, CandlestickChartView, SignalRow, PositionsTable, demoMarketData, demoPairDetails, equityData } from "./shared";
import type { PageId, Signal, Position } from "@/lib/trademind-types";
import type { CSSProperties } from "react";

export function Dashboard({
  go,
  timeframe,
  setTimeframe,
  pair,
  setPair,
  signals,
  setSelectedSignal,
  positions,
  period,
  setPeriod,
}: {
  go: (p: PageId) => void;
  timeframe: string;
  setTimeframe: (v: string) => void;
  pair: string;
  setPair: (v: string) => void;
  signals: Signal[];
  setSelectedSignal: (v: Signal) => void;
  positions: Position[];
  period: string;
  setPeriod: (v: string) => void;
}) {
  const market = demoMarketData[pair] ?? demoMarketData["EUR/USD"];
  const marketSignal = signals.find((signal) => signal.pair === pair);
  return (
    <div className="dashboard-stack">
      <div className="metrics-grid">
        <MetricCard
          label="Paper balance"
          value="$10,000.00"
          change="0.0%"
          icon={Wallet}
          foot="Starting simulated balance"
          tone="blue"
        />
        <MetricCard
          label="Today's simulated P&L"
          value="+$124.50"
          change="+1.24%"
          icon={TrendingUp}
          foot="Illustrative daily result"
          tone="green"
        />
        <MetricCard
          label="Open positions"
          value={String(positions.length).padStart(2, "0")}
          change="Paper only"
          icon={Activity}
          foot="No live broker connection"
          tone="purple"
        />
        <MetricCard
          label="Strategy win rate"
          value="64.8%"
          change="54 demo trades"
          icon={Target}
          foot="Illustrative backtest metric"
          tone="cyan"
        />
      </div>
      <div className="dashboard-main-grid">
        <section className="panel chart-panel">
          <div className="chart-panel-head">
            <div className="pair-title">
              <div className="pair-icon">
                {demoPairDetails[pair]?.symbol ?? "¤"}
              </div>
              <div>
                <div className="pair-select-row">
                  <select
                    aria-label="Currency pair"
                    value={pair}
                    onChange={(e) => setPair(e.target.value)}
                  >
                    <option>EUR/USD</option>
                    <option>GBP/USD</option>
                    <option>USD/JPY</option>
                    <option>AUD/USD</option>
                  </select>
                  <span className="market-tag">SPOT FX</span>
                </div>
                <span className="muted small">
                  {demoPairDetails[pair]?.label ?? pair} · illustrative quote
                </span>
              </div>
            </div>
            <div className="quote">
              <strong>{market.current}</strong>
              <span className="muted small">
                <CircleHelp size={13} /> Demo quote
              </span>
            </div>
          </div>
          <div className="chart-toolbar">
            <div className="segmented">
              {["15m", "1H", "4H", "1D"].map((t) => (
                <button
                  key={t}
                  className={timeframe === t ? "selected" : ""}
                  onClick={() => setTimeframe(t)}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="chart-indicators">
              <span>
                <i className="legend-dot cyan" /> EMA 20
              </span>
              <span>
                <i className="legend-dot blue" /> EMA 50
              </span>
              <span className="optional-indicator">ATR 14</span>
            </div>
            <button className="icon-button" title="Chart options">
              <SlidersHorizontal size={15} />
            </button>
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
              <i className="legend-dot cyan" /> AI candidate zone
            </span>
            <span className="chart-note">
              <CircleHelp size={13} /> Demo chart · not live pricing
            </span>
          </div>
        </section>
        <section className="panel intelligence-panel">
          <PanelTitle
            title="AI market intelligence"
            subtitle={`${pair} · Illustrative model interpretation`}
            action={
              <span className="live-indicator">
                <span className="status-dot" /> DEMO
              </span>
            }
          />
          <div className="bias-row">
            <div>
              <span className="label-muted">CURRENT BIAS</span>
              <div className="bias-value">
                {marketSignal?.direction === "SELL" ? (
                  <>
                    <TrendingDown size={18} /> Bearish
                  </>
                ) : marketSignal?.direction === "WAIT" ? (
                  <>
                    <Clock3 size={18} /> Await confirmation
                  </>
                ) : (
                  <>
                    <TrendingUp size={18} /> Bullish
                  </>
                )}
              </div>
            </div>
            <div
              className="probability-ring"
              style={
                {
                  "--progress": `${marketSignal?.probability ?? 0}%`,
                } as CSSProperties
              }
            >
              <div>
                <strong>
                  {marketSignal?.probability ?? "—"}
                  <span>%</span>
                </strong>
                <small>MODEL EST.</small>
              </div>
            </div>
          </div>
          <div className="intelligence-facts">
            <div>
              <span>Market regime</span>
              <strong>{marketSignal?.regime ?? "Unavailable"}</strong>
            </div>
            <div>
              <span>Momentum</span>
              <strong
                className={
                  marketSignal?.direction === "SELL"
                    ? "red"
                    : marketSignal?.direction === "WAIT"
                      ? "amber"
                      : "green"
                }
              >
                {marketSignal?.direction === "SELL"
                  ? "Negative"
                  : marketSignal?.direction === "WAIT"
                    ? "Mixed"
                    : "Positive"}
              </strong>
            </div>
            <div>
              <span>Volatility</span>
              <strong>Not calculated</strong>
            </div>
            <div>
              <span>News risk</span>
              <strong className="amber">Not connected</strong>
            </div>
          </div>
          <div className="ai-explanation">
            <div className="ai-explanation-title">
              <Sparkles size={14} /> MODEL SUMMARY
            </div>
            <p>
              {marketSignal?.note ??
                "No illustrative signal is configured for this pair."}
            </p>
          </div>
          <div className="strategy-alignment">
            <div className="alignment-head">
              <span>Human strategy alignment</span>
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
              Illustrative rule counts only; live rule evaluation is not
              connected.
            </span>
          </div>
          <button
            className="button primary-button full-width"
            onClick={() => go("market-analysis")}
          >
            View full analysis <ChevronRight size={15} />
          </button>
          <p className="micro-disclaimer">
            Experimental model estimate. Not a verified probability of profit.
          </p>
        </section>
      </div>
      <div className="lower-grid">
        <section className="panel signal-panel">
          <PanelTitle
            title="Recent AI signals"
            subtitle="Candidate setups awaiting review"
            action={
              <button className="text-button" onClick={() => go("ai-signals")}>
                View all <ChevronRight size={14} />
              </button>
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
            subtitle="Illustrative equity curve"
            action={
              <div className="segmented compact">
                {["7D", "30D", "90D"].map((v) => (
                  <button
                    className={period === v ? "selected" : ""}
                    onClick={() => setPeriod(v)}
                    key={v}
                  >
                    {v}
                  </button>
                ))}
              </div>
            }
          />
          <div className="performance-summary">
            <strong>+$264.00</strong>
            <span className="positive">
              <TrendingUp size={13} /> +2.64%
            </span>
            <small>Simulated return · {period}</small>
          </div>
          <div className="equity-chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={equityData}>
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
                  dataKey="day"
                  tick={{ fill: "#8292a8", fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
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
                  formatter={(v) => [`$${Number(v).toFixed(2)}`, "Balance"]}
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
              <strong>1.84</strong>
            </div>
            <div>
              <span>Max drawdown</span>
              <strong className="red">−3.2%</strong>
            </div>
            <div>
              <span>Trades</span>
              <strong>54</strong>
            </div>
          </div>
        </section>
      </div>
      <section className="panel positions-panel">
        <PanelTitle
          title="Open paper positions"
          subtitle="Simulated exposure · no real orders"
          action={
            <button className="text-button" onClick={() => go("paper-trading")}>
              Manage positions <ChevronRight size={14} />
            </button>
          }
        />
        <PositionsTable positions={positions.slice(0, 4)} />
      </section>
    </div>
  );
}
