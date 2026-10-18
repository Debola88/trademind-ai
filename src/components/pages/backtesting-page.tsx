"use client";

import { AlertTriangle, FileChartColumn, Gauge, Target, TrendingDown, TrendingUp, Play } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { MetricCard, PanelTitle, money, cx } from "./shared";
import { useState } from "react";
import { runLondonMomentumPullback, type BacktestCandle, type BacktestResult } from "@/lib/backtest-engine";

export function Backtesting({
  run,
  setRun,
  period,
  setPeriod,
  rules,
  strategyName,
  strategyPair,
}: {
  run: BacktestResult | null;
  setRun: (result: BacktestResult) => void;
  period: string;
  setPeriod: (v: string) => void;
  rules: boolean[];
  strategyName: string;
  strategyPair: string;
}) {
  const [symbol, setSymbol] = useState(strategyPair);
  const [balance, setBalance] = useState("10000");
  const [spread, setSpread] = useState("0.4");
  const [slippage, setSlippage] = useState("0.2");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runBacktest() {
    const startingBalance = Number(balance);
    const spreadPips = Number(spread);
    const slippagePips = Number(slippage);
    if (
      !Number.isFinite(startingBalance) ||
      startingBalance <= 0 ||
      !Number.isFinite(spreadPips) ||
      spreadPips < 0 ||
      !Number.isFinite(slippagePips) ||
      slippagePips < 0
    ) {
      setError("Enter a positive starting balance and valid non-negative trading costs.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        symbol,
        timeframe: "1H",
        days: period.replace("D", ""),
      });
      const response = await fetch(`/api/market?${params.toString()}`, {
        cache: "no-store",
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const message =
          payload &&
          typeof payload === "object" &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : "Unable to load historical market data.";
        throw new Error(message);
      }
      if (
        !payload ||
        typeof payload !== "object" ||
        !("candles" in payload) ||
        !Array.isArray(payload.candles) ||
        !("source" in payload) ||
        typeof payload.source !== "string"
      ) {
        throw new Error("The market data provider returned an invalid response.");
      }
      const candles = payload.candles as BacktestCandle[];
      const validCandles = candles.every(
        (candle) =>
          candle &&
          typeof candle.time === "string" &&
          [candle.open, candle.high, candle.low, candle.close].every(
            (price) =>
              typeof price === "number" &&
              Number.isFinite(price) &&
              price > 0,
          ) &&
          candle.high >= Math.max(candle.open, candle.close, candle.low) &&
          candle.low <= Math.min(candle.open, candle.close, candle.high),
      );
      if (!validCandles) {
        throw new Error("The market data provider returned invalid candles.");
      }

      const days = Number(period.replace("D", ""));
      const toUtcTimestamp = (time: string) => {
        const isoTime = time.replace(" ", "T");
        const normalizedTime =
          /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoTime)
            ? isoTime
            : `${isoTime}Z`;
        return Date.parse(normalizedTime);
      };
      if (candles.some((candle) => !Number.isFinite(toUtcTimestamp(candle.time)))) {
        throw new Error("The market data provider returned an invalid timestamp.");
      }
      const orderedCandles = [...candles].sort(
        (left, right) =>
          toUtcTimestamp(left.time) - toUtcTimestamp(right.time),
      );
      const lastCandleTime = orderedCandles.at(-1)?.time;
      if (!lastCandleTime) {
        throw new Error("The market data provider returned no historical candles.");
      }
      const latestTimestamp = toUtcTimestamp(lastCandleTime);
      if (!Number.isFinite(latestTimestamp)) {
        throw new Error("The market data provider returned an invalid timestamp.");
      }
      const cutoff = latestTimestamp - days * 24 * 60 * 60 * 1000;
      const periodCandles = orderedCandles.filter(
        (candle) => toUtcTimestamp(candle.time) >= cutoff,
      );
      const firstTimestamp = periodCandles[0]
        ? toUtcTimestamp(periodCandles[0].time)
        : Number.NaN;
      const coverageDays =
        (latestTimestamp - firstTimestamp) / (24 * 60 * 60 * 1000);
      if (coverageDays < days - 2) {
        throw new Error(
          `The market data provider supplied only ${Math.max(0, coverageDays).toFixed(1)} days of history for the requested ${days}-day period.`,
        );
      }
      const result = runLondonMomentumPullback({
        symbol,
        source: payload.source,
        candles: periodCandles,
        requestedDays: days,
        startingBalance,
        spreadPips,
        slippagePips,
        enabledRules: rules,
      });
      setRun(result);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "An unexpected backtest error occurred.",
      );
    } finally {
      setLoading(false);
    }
  }

  const formattedReturn = run
    ? `${run.totalReturnPct >= 0 ? "+" : ""}${run.totalReturnPct.toFixed(2)}%`
    : "—";
  const tradeRows = run ? [...run.trades].reverse().slice(0, 10) : [];

  return (
    <div className="dashboard-stack">
      <section className="panel">
        <PanelTitle
          title="Backtest configuration"
          subtitle="Historical 1H candles · London-session pullback rules · no sample metrics"
        />
        <div className="backtest-fields">
          <div>
            <label className="field-label">STRATEGY</label>
            <input
              className="input-control"
              value={strategyName}
              readOnly
            />
          </div>
          <div>
            <label className="field-label">INSTRUMENT</label>
            <select
              className="input-control"
              value={symbol}
              onChange={(event) => setSymbol(event.target.value)}
            >
              <option>EUR/USD</option>
              <option>GBP/USD</option>
              <option>USD/JPY</option>
              <option>AUD/USD</option>
            </select>
          </div>
          <div>
            <label className="field-label">PERIOD</label>
            <select
              className="input-control"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
            >
              <option value="7D">7 days</option>
              <option value="30D">30 days</option>
              <option value="90D">90 days</option>
            </select>
          </div>
          <div>
            <label className="field-label">INITIAL BALANCE</label>
            <input
              className="input-control"
              type="number"
              min="1"
              value={balance}
              onChange={(event) => setBalance(event.target.value)}
            />
          </div>
          <div>
            <label className="field-label">SPREAD (PIPS)</label>
            <input
              className="input-control"
              type="number"
              min="0"
              step="0.1"
              value={spread}
              onChange={(event) => setSpread(event.target.value)}
            />
          </div>
          <div>
            <label className="field-label">SLIPPAGE (PIPS / SIDE)</label>
            <input
              className="input-control"
              type="number"
              min="0"
              step="0.1"
              value={slippage}
              onChange={(event) => setSlippage(event.target.value)}
            />
          </div>
        </div>
        <div className="backtest-actions">
          <span className="muted tiny">
            <AlertTriangle size={13} /> Risk is fixed at 1% of current equity per
            trade. Combined spread and round-trip slippage are charged.
          </span>
          <button
            className="button primary-button"
            disabled={loading}
            onClick={() => void runBacktest()}
          >
            <Play size={14} /> {loading ? "Running backtest..." : "Run backtest"}
          </button>
        </div>
      </section>
      {error && (
        <div role="alert" className="notice-box">
          <AlertTriangle size={17} />
          <p>{error}</p>
        </div>
      )}
      <div className="metrics-grid">
        <MetricCard
          label="Total return"
          value={formattedReturn}
          change={run ? `${run.trades.length} trades` : undefined}
          icon={TrendingUp}
          foot={run ? `Historical ${run.interval} data` : "Run a backtest to calculate"}
          tone="green"
        />
        <MetricCard
          label="Win rate"
          value={run ? `${run.winRatePct.toFixed(1)}%` : "—"}
          icon={Target}
          foot={run ? `${run.trades.length} completed trades` : "No run yet"}
          tone="blue"
        />
        <MetricCard
          label="Profit factor"
          value={
            !run ? "—" : run.profitFactor === null ? "∞" : run.profitFactor.toFixed(2)
          }
          icon={Gauge}
          foot={run ? "Gross profit / gross loss" : "No run yet"}
          tone="purple"
        />
        <MetricCard
          label="Max drawdown"
          value={run ? `−${run.maxDrawdownPct.toFixed(2)}%` : "—"}
          icon={TrendingDown}
          foot={run ? "Peak-to-trough equity drawdown" : "No run yet"}
          tone="red"
        />
      </div>
      <section className="panel">
        <PanelTitle
          title="Equity curve"
          subtitle={
            run
              ? `${run.symbol} · ${run.startTime.slice(0, 16)} to ${run.endTime.slice(0, 16)} · ${run.candleCount} hourly candles · ${run.source}`
              : "The curve will use the actual results of your next run"
          }
          action={
            run ? <span className="status-chip green">Historical simulation</span> : undefined
          }
        />
        <div className="backtest-chart">
          {run ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={run.equityCurve}>
                <defs>
                  <linearGradient id="btFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4e91ff" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="#4e91ff" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="#233349"
                  strokeDasharray="3 4"
                  vertical={false}
                />
                <XAxis
                  dataKey="time"
                  tick={{ fill: "#8292a8", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(time: string) => time.slice(5, 10)}
                />
                <YAxis
                  tick={{ fill: "#8292a8", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  domain={["dataMin - 50", "dataMax + 50"]}
                />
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
                  dataKey="value"
                  type="monotone"
                  stroke="#4e91ff"
                  fill="url(#btFill)"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="empty-state">
              <FileChartColumn size={24} />
              <strong>No backtest results yet</strong>
              <span>Configure Postgres and ingest historical candles to run the backtest.</span>
            </div>
          )}
        </div>
      </section>
      {run && (
        <section className="panel">
          <PanelTitle
            title="Recent trades"
            subtitle={`Starting balance $${run.startingBalance.toFixed(2)} · ending balance $${run.endingBalance.toFixed(2)}`}
          />
          {tradeRows.length > 0 ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Entry time</th>
                    <th>Side</th>
                    <th>Entry</th>
                    <th>Exit</th>
                    <th>Outcome</th>
                    <th className="align-right">Net P&L</th>
                  </tr>
                </thead>
                <tbody>
                  {tradeRows.map((trade, index) => (
                    <tr key={`${trade.time}-${index}`}>
                      <td>{trade.time}</td>
                      <td>{trade.side}</td>
                      <td className="mono">{trade.entry.toFixed(symbol.endsWith("JPY") ? 3 : 5)}</td>
                      <td className="mono">{trade.exit.toFixed(symbol.endsWith("JPY") ? 3 : 5)}</td>
                      <td>{trade.result} ({trade.netR.toFixed(2)}R)</td>
                      <td className={cx("align-right mono", trade.pnl >= 0 ? "green" : "red")}>
                        {money(trade.pnl)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted">No qualifying setups occurred in the selected data.</p>
          )}
        </section>
      )}
    </div>
  );
}
