"use client";

import {
  AlertTriangle,
  FileChartColumn,
  Gauge,
  Target,
  TrendingDown,
  TrendingUp,
  Play,
  Layers,
  Dices,
  ShieldCheck,
  Split,
  Scale,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { MetricCard, PanelTitle, money, cx } from "./shared";
import { useState } from "react";
import {
  getBacktestHistoryDays,
  runLondonMomentumPullback,
  runPortfolioBacktest,
  type BacktestCandle,
  type BacktestResult,
  type BacktestTrade,
} from "@/lib/backtest-engine";
import {
  runTrendPullbackBacktest,
  type TrendBacktestSummary,
} from "@/lib/backtesting/trend-pullback-backtest";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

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
  setRun: (result: BacktestResult | null) => void;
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
  const [commission, setCommission] = useState("3.5");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toUtcTimestamp = (time: string) => {
    const isoTime = time.replace(" ", "T");
    const normalizedTime = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoTime)
      ? isoTime
      : `${isoTime}Z`;
    return Date.parse(normalizedTime);
  };

  const processCandles = (rawCandles: unknown[]): BacktestCandle[] => {
    const candles = rawCandles as BacktestCandle[];
    const valid = candles.every(
      (c) =>
        c &&
        typeof c.time === "string" &&
        [c.open, c.high, c.low, c.close].every(
          (p) => typeof p === "number" && Number.isFinite(p) && p > 0,
        ) &&
        c.high >= Math.max(c.open, c.close, c.low) &&
        c.low <= Math.min(c.open, c.close, c.high),
    );
    if (!valid) {
      throw new Error("Market data contains invalid candle values.");
    }
    const ordered = [...candles].sort(
      (a, b) => toUtcTimestamp(a.time) - toUtcTimestamp(b.time),
    );
    const now = Date.now();
    return ordered.filter(
      (c) => toUtcTimestamp(c.time) + 60 * 60 * 1000 <= now,
    );
  };

  async function fetchPairCandles(pairSymbol: string, historyDays: number) {
    const params = new URLSearchParams({
      symbol: pairSymbol,
      timeframe: "1H",
      days: String(historyDays),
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
          : `Unable to load historical market data for ${pairSymbol}.`;
      throw new Error(message);
    }
    if (
      !payload ||
      typeof payload !== "object" ||
      !("candles" in payload) ||
      !Array.isArray(payload.candles)
    ) {
      throw new Error(`Invalid response format from market API for ${pairSymbol}.`);
    }
    const data = payload as { candles: unknown[]; source?: string };
    const closed = processCandles(data.candles);
    return { candles: closed, source: data.source ?? "PostgreSQL" };
  }

  async function fetchPairMarketData(pairSymbol: string, historyDays: number) {
    const [hourlyResponse, dailyResponse] = await Promise.all([
      fetch(
        `/api/market?${new URLSearchParams({ symbol: pairSymbol, timeframe: "1H", days: String(historyDays) })}`,
        { cache: "no-store" },
      ),
      fetch(
        `/api/market?${new URLSearchParams({ symbol: pairSymbol, timeframe: "1D", days: String(historyDays) })}`,
        { cache: "no-store" },
      ),
    ]);

    const [hourlyPayload, dailyPayload] = await Promise.all([
      hourlyResponse.json() as Promise<unknown>,
      dailyResponse.json() as Promise<unknown>,
    ]);

    if (!hourlyResponse.ok || !dailyResponse.ok) {
      const message =
        (hourlyPayload && typeof hourlyPayload === "object" && "error" in hourlyPayload && typeof hourlyPayload.error === "string"
          ? hourlyPayload.error
          : "") ||
        (dailyPayload && typeof dailyPayload === "object" && "error" in dailyPayload && typeof dailyPayload.error === "string"
          ? dailyPayload.error
          : `Unable to load ${pairSymbol} trend-pullback market data.`);
      throw new Error(message || `Unable to load ${pairSymbol} trend-pullback market data.`);
    }

    if (
      !hourlyPayload ||
      typeof hourlyPayload !== "object" ||
      !("candles" in hourlyPayload) ||
      !Array.isArray(hourlyPayload.candles) ||
      !dailyPayload ||
      typeof dailyPayload !== "object" ||
      !("candles" in dailyPayload) ||
      !Array.isArray(dailyPayload.candles)
    ) {
      throw new Error(`Invalid market-data payload for ${pairSymbol}.`);
    }

    return {
      hourlyCandles: processCandles(hourlyPayload.candles),
      dailyCandles: processCandles(dailyPayload.candles),
      source: (hourlyPayload as { source?: string }).source ?? "PostgreSQL",
    };
  }

  function convertTrendPullbackSummaryToResult(
    summary: TrendBacktestSummary,
    requestedDays: number,
    startingBalance: number,
    spreadPips: number,
    slippagePips: number,
    commissionPerLotPerSideUsd: number,
    source: string,
  ): BacktestResult {
    const tradeRows: BacktestTrade[] = summary.trades.map((trade) => ({
      time: trade.exitTime ?? trade.entryTime,
      symbol: summary.symbol,
      side: trade.direction === "BUY" ? "Long" : "Short",
      entry: trade.entry,
      exit: trade.exit ?? trade.entry,
      lots: trade.lots,
      commissionUsd: trade.commissionUsd,
      netR: trade.netR,
      pnl: trade.pnl,
      unrealizedPnl: trade.unrealizedPnl,
      result: trade.result,
      exitTime: trade.exitTime,
    }));

    const closedTrades = tradeRows.filter((trade) => trade.result !== "Open");

    return {
      source,
      strategyName: "Trend Pullback",
      enabledRules: [true, true, true, true, true],
      symbol: summary.symbol,
      interval: "D1 + H1",
      requestedDays,
      startTime: summary.startTime,
      endTime: summary.endTime,
      candleCount: summary.outOfSampleCandleCount,
      inSampleCandleCount: summary.inSampleCandleCount,
      outOfSampleStartTime: summary.outOfSampleStartTime,
      outOfSampleCandleCount: summary.outOfSampleCandleCount,
      startingBalance,
      endingBalance: summary.endingBalance,
      endingEquity: summary.endingEquity,
      commissionPaidUsd: summary.commissionPaidUsd,
      commissionPerLotPerSideUsd,
      spreadPips,
      slippagePips,
      totalReturnPct: summary.totalReturnPct,
      winRatePct: summary.winRatePct,
      profitFactor: summary.profitFactor,
      maxDrawdownPct: summary.maxDrawdownPct,
      totalTrades: summary.totalTrades,
      closedTrades: summary.closedTrades,
      avgR: summary.avgR,
      sampleSizeWarning: summary.closedTrades < 30,
      trades: tradeRows,
      equityCurve: summary.equityCurve,
      holdoutAnalysis: {
        inSample: {
          candleCount: summary.inSampleCandleCount,
          startTime: "",
          endTime: "",
          tradeCount: 0,
          closedTradeCount: 0,
          winRatePct: 0,
          totalReturnPct: 0,
          avgR: 0,
          profitFactor: null,
          maxDrawdownPct: 0,
        },
        holdout: {
          candleCount: summary.outOfSampleCandleCount,
          startTime: summary.startTime,
          endTime: summary.endTime,
          tradeCount: tradeRows.length,
          closedTradeCount: closedTrades.length,
          winRatePct: summary.winRatePct,
          totalReturnPct: summary.totalReturnPct,
          avgR: summary.avgR,
          profitFactor: summary.profitFactor,
          maxDrawdownPct: summary.maxDrawdownPct,
        },
        holdoutRetentionPct: null,
        verdict: "Chronological D1 + H1 simulation; no separate training window",
        warning: summary.closedTrades < 30 ? "This test has too few closed trades for a statistically reliable conclusion." : undefined,
      },
      ruleAblation: [],
      randomBenchmark: {
        tradeCount: 0,
        winRatePct: 0,
        totalReturnPct: 0,
        avgR: 0,
        profitFactor: null,
        edgeOverRandomR: 0,
        verdict: "Not Evaluated",
      },
    };
  }

  async function runBacktest() {
    setRun(null);
    setError(null);
    const startingBalance = Number(balance);
    const spreadPips = Number(spread);
    const slippagePips = Number(slippage);
    const commissionPerLotPerSideUsd = Number(commission);
    if (
      !Number.isFinite(startingBalance) ||
      startingBalance <= 0 ||
      !Number.isFinite(spreadPips) ||
      spreadPips < 0 ||
      !Number.isFinite(slippagePips) ||
      slippagePips < 0 ||
      !Number.isFinite(commissionPerLotPerSideUsd) ||
      commissionPerLotPerSideUsd < 0
    ) {
      setError("Enter a positive starting balance and valid non-negative trading costs.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const days = Number(period.replace("D", ""));
      const historyDays = getBacktestHistoryDays(days);

      if (symbol === "ALL") {
        // Multi-pair portfolio mode across all 4 supported forex pairs
        const pairs = ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"];
        const pairsData: Record<string, BacktestCandle[]> = {};
        let providerSource = "Twelve Data · PostgreSQL";

        await Promise.all(
          pairs.map(async (sym) => {
            const { candles, source } = await fetchPairCandles(sym, historyDays);
            pairsData[sym] = candles;
            providerSource = source;
          }),
        );

        const availableDaysAcrossPairs = Object.entries(pairsData).map(
          ([, candles]) => {
            if (candles.length < 2) return 0;
            return (
              (toUtcTimestamp(candles[candles.length - 1].time) -
                toUtcTimestamp(candles[0].time)) /
              (24 * 60 * 60 * 1000)
            );
          },
        );
        const minCoverage = Math.min(...availableDaysAcrossPairs);
        if (minCoverage < Math.min(days, 7)) {
          throw new Error(
            `Stored pair data covers only ${minCoverage.toFixed(1)} days; at least ${days} days are needed to test this window. Backfill more historical candles first.`,
          );
        }

        const result = runPortfolioBacktest({
          strategyName,
          source: providerSource,
          pairsData,
          requestedDays: days,
          startingBalance,
          spreadPips,
          slippagePips,
          commissionPerLotPerSideUsd,
          enabledRules: rules,
        });
        setRun(result);
      } else {
        // Single currency pair mode. Prefer the trend-pullback engine when the active
        // strategy is specifically the new D1 + H1 validation system, while keeping the
        // legacy London Momentum backtest available for older rule configurations.
        const isTrendPullbackStrategy = strategyName.toLowerCase().includes("trend");

        if (isTrendPullbackStrategy) {
          const { hourlyCandles, dailyCandles, source } = await fetchPairMarketData(
            symbol,
            historyDays,
          );
          if (dailyCandles.length < 200 || hourlyCandles.length < 60) {
            throw new Error(
              `Trend-pullback signals require at least 200 daily candles and 60 hourly candles for ${symbol}. Backfill more historical data first.`,
            );
          }

          const summary = runTrendPullbackBacktest({
            symbol,
            dailyCandles,
            hourlyCandles,
            requestedDays: days,
            startingBalance,
            spreadPips,
            slippagePips,
            commissionPerLotPerSideUsd,
          });

          const result = convertTrendPullbackSummaryToResult(
            summary,
            days,
            startingBalance,
            spreadPips,
            slippagePips,
            commissionPerLotPerSideUsd,
            source,
          );
          setRun(result);
          return;
        }

        const { candles, source } = await fetchPairCandles(symbol, historyDays);
        if (candles.length < 2) {
          throw new Error("No completed hourly candles are available for backtesting.");
        }
        const firstTimestamp = toUtcTimestamp(candles[0].time);
        const latestTimestamp = toUtcTimestamp(candles[candles.length - 1].time);
        const coverageDays =
          (latestTimestamp - firstTimestamp) / (24 * 60 * 60 * 1000);

        if (coverageDays < Math.min(days, 7)) {
          throw new Error(
            `Stored market data covers only ${Math.max(0, coverageDays).toFixed(1)} days; at least ${days} days are needed to test this window. Backfill more historical candles first.`,
          );
        }

        const result = runLondonMomentumPullback({
          strategyName,
          symbol,
          source,
          candles,
          requestedDays: days,
          startingBalance,
          spreadPips,
          slippagePips,
          commissionPerLotPerSideUsd,
          enabledRules: rules,
        });
        setRun(result);
      }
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
  const formattedAvgR = run
    ? `${run.avgR >= 0 ? "+" : ""}${run.avgR.toFixed(2)}R`
    : "—";
  const tradeRows = run ? [...run.trades].reverse().slice(0, 10) : [];
  const closedTradeCount = run?.closedTrades ?? 0;
  const openTradeCount =
    run?.trades.filter((trade) => trade.result === "Open").length ?? 0;

  return (
    <div className="dashboard-stack">
      <section className="panel">
        <PanelTitle
          title="Backtest configuration"
          subtitle="Multi-window test periods · Portfolio aggregation · Holdout validation · Rule ablation"
        />
        <div className="backtest-fields">
          <div>
            <label className="field-label">STRATEGY</label>
            <Input className="input-control" value={strategyName} readOnly />
          </div>
          <div>
            <label className="field-label">INSTRUMENT / PORTFOLIO</label>
            <Select
              value={symbol}
              onValueChange={setSymbol}
            >
              <SelectTrigger className="input-control"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="EUR/USD">EUR/USD</SelectItem>
                <SelectItem value="GBP/USD">GBP/USD</SelectItem>
                <SelectItem value="USD/JPY">USD/JPY</SelectItem>
                <SelectItem value="AUD/USD">AUD/USD</SelectItem>
                <SelectItem value="ALL">All 4 pairs (Portfolio)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="field-label">TEST WINDOW</label>
            <Select
              value={period}
              onValueChange={setPeriod}
            >
              <SelectTrigger className="input-control"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="7D">7 days</SelectItem>
                <SelectItem value="30D">30 days (1 month)</SelectItem>
                <SelectItem value="90D">90 days (3 months)</SelectItem>
                <SelectItem value="180D">180 days (6 months)</SelectItem>
                <SelectItem value="365D">365 days (1 year)</SelectItem>
                <SelectItem value="730D">730 days (2 years)</SelectItem>
                <SelectItem value="1095D">1,095 days (~3 years / 20k candles)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="field-label">INITIAL BALANCE</label>
            <Input
              className="input-control"
              type="number"
              min="1"
              value={balance}
              onChange={(event) => setBalance(event.target.value)}
            />
          </div>
          <div>
            <label className="field-label">SPREAD (PIPS)</label>
            <Input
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
            <Input
              className="input-control"
              type="number"
              min="0"
              step="0.1"
              value={slippage}
              onChange={(event) => setSlippage(event.target.value)}
            />
          </div>
          <div>
            <label className="field-label">COMMISSION (USD / LOT / SIDE)</label>
            <Input
              className="input-control"
              type="number"
              min="0"
              step="0.1"
              value={commission}
              onChange={(event) => setCommission(event.target.value)}
            />
          </div>
        </div>
        <div className="backtest-actions">
          <span className="muted tiny">
            <AlertTriangle size={13} /> The selected window defines the test period.
            Costs include spread, two-sided slippage, and two-sided commission. Risk is 1% per trade.
            Selecting <strong>All 4 pairs</strong> aggregates trade count and portfolio equity.
          </span>
          <Button
            variant="default"
            className="button primary-button h-auto px-[12px] py-[9px] text-[11px]"
            disabled={loading}
            onClick={() => void runBacktest()}
          >
            <Play size={14} /> {loading ? "Running backtest..." : "Run backtest"}
          </Button>
        </div>
      </section>

      {error && (
        <div role="alert" className="notice-box">
          <AlertTriangle size={17} />
          <p>{error}</p>
        </div>
      )}

      {/* Low Sample Size Warning */}
      {run && run.sampleSizeWarning && (
        <div
          role="alert"
          className="notice-box"
          style={{
            borderColor: "#573d17",
            background: "#22170c",
            color: "#f5d493",
          }}
        >
          <AlertTriangle
            size={18}
            style={{ color: "var(--amber)", flexShrink: 0, marginTop: 2 }}
          />
          <div>
            <strong style={{ display: "block", fontSize: 12, marginBottom: 4 }}>
              Low trade sample size ({run.closedTrades} closed trade
              {run.closedTrades === 1 ? "" : "s"}): results are statistically unverified
            </strong>
            <p style={{ margin: 0, fontSize: 11, lineHeight: 1.55 }}>
              Trading strategies typically require at least <strong>30 to 100 trades</strong> to
              separate a genuine statistical edge from random luck. With fewer than 30 trades,
              return, win rate, and profit factor have very wide confidence intervals and are
              prone to small-sample bias. We recommend extending your test window (e.g. 180D to
              1,095D) or selecting <strong>All 4 pairs (Portfolio)</strong> to aggregate sample size.
            </p>
          </div>
        </div>
      )}

      {/* Metrics Grid */}
      <div className="metrics-grid">
        <MetricCard
          label="Total return"
          value={formattedReturn}
          change={run ? `${closedTradeCount} closed` : undefined}
          icon={TrendingUp}
          foot={run ? `Historical ${run.interval} data` : "Run a backtest to calculate"}
          tone="green"
        />
        <MetricCard
          label="Expectancy (Avg R)"
          value={formattedAvgR}
          change={run ? (run.avgR >= 0 ? "Positive R" : "Negative R") : undefined}
          icon={Scale}
          foot={run ? "Average R-multiple per closed trade" : "No run yet"}
          tone={run && run.avgR < 0 ? "red" : "cyan"}
        />
        <MetricCard
          label="Win rate"
          value={run ? `${run.winRatePct.toFixed(1)}%` : "—"}
          icon={Target}
          foot={
            run
              ? `${closedTradeCount} closed${openTradeCount ? ` · ${openTradeCount} open` : ""}`
              : "No run yet"
          }
          tone="blue"
        />
        <MetricCard
          label="Profit factor"
          value={
            !run
              ? "—"
              : run.profitFactor === null
                ? "∞"
                : run.profitFactor.toFixed(2)
          }
          icon={Gauge}
          foot={run ? "Gross profit / gross loss" : "No run yet"}
          tone="purple"
        />
        <MetricCard
          label="Trade sample size"
          value={run ? String(run.closedTrades) : "—"}
          change={
            run
              ? run.closedTrades >= 30
                ? "Reliable sample (≥30)"
                : "Low sample (<30)"
              : undefined
          }
          icon={Layers}
          foot={run ? (run.isPortfolio ? "Across 4 pairs" : run.symbol) : "No run yet"}
          tone={run && run.closedTrades < 30 ? "amber" : "blue"}
        />
        <MetricCard
          label="Max drawdown"
          value={run ? `−${run.maxDrawdownPct.toFixed(2)}%` : "—"}
          icon={TrendingDown}
          foot={run ? "Peak-to-trough equity drawdown" : "No run yet"}
          tone="red"
        />
      </div>

      {/* Multi-Pair Breakdown Panel (When Portfolio Mode is Selected) */}
      {run && run.isPortfolio && run.pairBreakdown && run.pairBreakdown.length > 0 && (
        <section className="panel">
          <PanelTitle
            title="Portfolio performance breakdown"
            subtitle="Individual currency pair contributions to aggregate portfolio return and trade sample size"
            action={<span className="status-chip green">4-PAIR AGGREGATION</span>}
          />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Pair</th>
                  <th>Closed Trades</th>
                  <th>Win Rate</th>
                  <th>Total Return</th>
                  <th>Avg R (Expectancy)</th>
                  <th>Profit Factor</th>
                  <th className="align-right">Max Drawdown</th>
                </tr>
              </thead>
              <tbody>
                {run.pairBreakdown.map((item) => (
                  <tr key={item.symbol}>
                    <td>
                      <strong className="table-pair">{item.symbol}</strong>
                    </td>
                    <td className="mono">{item.tradeCount}</td>
                    <td className="mono">{item.winRatePct.toFixed(1)}%</td>
                    <td
                      className={cx(
                        "mono",
                        item.totalReturnPct >= 0 ? "green" : "red",
                      )}
                    >
                      {item.totalReturnPct >= 0 ? "+" : ""}
                      {item.totalReturnPct.toFixed(2)}%
                    </td>
                    <td
                      className={cx(
                        "mono",
                        item.avgR >= 0 ? "green" : "red",
                      )}
                    >
                      {item.avgR >= 0 ? "+" : ""}
                      {item.avgR.toFixed(2)}R
                    </td>
                    <td className="mono">
                      {item.profitFactor === null
                        ? "∞"
                        : item.profitFactor.toFixed(2)}
                    </td>
                    <td className="align-right mono red">
                      −{item.maxDrawdownPct.toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Equity Curve Panel */}
      <section className="panel">
        <PanelTitle
          title="Equity curve"
          subtitle={
            run
              ? `${run.strategyName} · ${run.symbol} · ${run.requestedDays} days · ${run.enabledRules.filter(Boolean).length}/5 rules · ${run.outOfSampleCandleCount} candles · spread ${run.spreadPips} pips · slippage ${run.slippagePips} pips/side · commission $${run.commissionPerLotPerSideUsd}/lot/side · ${run.source}`
              : "The curve will use the actual results of your next run"
          }
          action={
            run ? (
              <span className="status-chip green">
                {run.isPortfolio ? "PORTFOLIO CURVE" : "OOS WINDOW"}
              </span>
            ) : undefined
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
                  formatter={(val) => [`$${Number(val).toFixed(2)}`, "Equity"]}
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
              <span>Configure your assumptions and run a backtest to view results.</span>
            </div>
          )}
        </div>
      </section>

      {/* Holdout Validation Panel */}
      {run && run.holdoutAnalysis && (
        <section className="panel">
          <PanelTitle
            title={
              run.interval === "D1 + H1"
                ? "Selected-window evaluation"
                : "True holdout validation"
            }
            subtitle={
              run.interval === "D1 + H1"
                ? "Chronological simulation over the selected period; this is not a separate untouched holdout."
                : "Formulate rules on older in-sample history, then judge on an untouched holdout window"
            }
            action={
              <span
                className={cx(
                  "status-chip",
                  run.holdoutAnalysis.verdict.includes("Edge confirmed")
                    ? "green"
                    : "amber",
                )}
              >
                <ShieldCheck size={12} style={{ marginRight: 4 }} />
                {run.holdoutAnalysis.verdict}
              </span>
            }
          />
          {run.interval === "D1 + H1" ? (
            <div className="notice-box" style={{ marginBottom: 14 }}>
              <ShieldCheck size={16} style={{ color: "var(--cyan)", flexShrink: 0 }} />
              <p style={{ margin: 0, fontSize: 11, lineHeight: 1.5 }}>
                Earlier candles provide indicator context only. The D1 + H1 engine
                does not report an in-sample training result or claim that the selected
                evaluation window is an independently untouched holdout.
              </p>
            </div>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                gap: 14,
                marginBottom: 14,
              }}
            >
            {/* In-Sample Card */}
            <div
              style={{
                border: "1px solid #1f3248",
                background: "#091523",
                borderRadius: 7,
                padding: 14,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 10,
                }}
              >
                <strong style={{ fontSize: 12, color: "var(--cyan)" }}>
                  IN-SAMPLE (TRAINING PERIOD)
                </strong>
                <span className="tiny muted">Rule formulation window</span>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 8,
                  fontSize: 11,
                }}
              >
                <div>
                  <span className="muted">Closed Trades:</span>{" "}
                  <strong>{run.holdoutAnalysis.inSample.closedTradeCount}</strong>
                </div>
                <div>
                  <span className="muted">Win Rate:</span>{" "}
                  <strong>
                    {run.holdoutAnalysis.inSample.winRatePct.toFixed(1)}%
                  </strong>
                </div>
                <div>
                  <span className="muted">Expectancy:</span>{" "}
                  <strong
                    className={
                      run.holdoutAnalysis.inSample.avgR >= 0 ? "green" : "red"
                    }
                  >
                    {run.holdoutAnalysis.inSample.avgR >= 0 ? "+" : ""}
                    {run.holdoutAnalysis.inSample.avgR.toFixed(2)}R
                  </strong>
                </div>
                <div>
                  <span className="muted">Total Return:</span>{" "}
                  <strong
                    className={
                      run.holdoutAnalysis.inSample.totalReturnPct >= 0
                        ? "green"
                        : "red"
                    }
                  >
                    {run.holdoutAnalysis.inSample.totalReturnPct >= 0 ? "+" : ""}
                    {run.holdoutAnalysis.inSample.totalReturnPct.toFixed(2)}%
                  </strong>
                </div>
              </div>
            </div>

            {/* True Holdout Card */}
            <div
              style={{
                border: "1px solid #1f3248",
                background: "#091523",
                borderRadius: 7,
                padding: 14,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 10,
                }}
              >
                <strong style={{ fontSize: 12, color: "var(--green)" }}>
                  TRUE HOLDOUT (UNTOUCHED EVALUATION)
                </strong>
                <span className="tiny muted">Final evaluation window</span>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 8,
                  fontSize: 11,
                }}
              >
                <div>
                  <span className="muted">Closed Trades:</span>{" "}
                  <strong>{run.holdoutAnalysis.holdout.closedTradeCount}</strong>
                </div>
                <div>
                  <span className="muted">Win Rate:</span>{" "}
                  <strong>
                    {run.holdoutAnalysis.holdout.winRatePct.toFixed(1)}%
                  </strong>
                </div>
                <div>
                  <span className="muted">Expectancy:</span>{" "}
                  <strong
                    className={
                      run.holdoutAnalysis.holdout.avgR >= 0 ? "green" : "red"
                    }
                  >
                    {run.holdoutAnalysis.holdout.avgR >= 0 ? "+" : ""}
                    {run.holdoutAnalysis.holdout.avgR.toFixed(2)}R
                  </strong>
                </div>
                <div>
                  <span className="muted">Total Return:</span>{" "}
                  <strong
                    className={
                      run.holdoutAnalysis.holdout.totalReturnPct >= 0
                        ? "green"
                        : "red"
                    }
                  >
                    {run.holdoutAnalysis.holdout.totalReturnPct >= 0 ? "+" : ""}
                    {run.holdoutAnalysis.holdout.totalReturnPct.toFixed(2)}%
                  </strong>
                </div>
              </div>
            </div>
            </div>
          )}

          <div
            className="notice-box"
            style={{
              borderColor: "#1d3a4e",
              background: "#0c1d2d",
              color: "#a4cde0",
            }}
          >
            <ShieldCheck size={16} style={{ color: "var(--cyan)", flexShrink: 0 }} />
            <p style={{ margin: 0, fontSize: 11, lineHeight: 1.5 }}>
              {run.interval === "D1 + H1" ? (
                <>
                  <strong>Interpretation:</strong> A fixed historical window is useful
                  for measuring past behavior, but inspecting its results and then changing
                  strategy rules makes it no longer an untouched test.
                </>
              ) : (
                <>
                  <strong>Scientific Holdout Principle:</strong> Labeling a recent period
                  "out-of-sample" is only mathematically valid if you never adjust rules after
                  inspecting its performance. If you tweak rules to improve test results, that window
                  degrades into in-sample data. A trustworthy edge must survive on true holdout data
                  without further adjustment.
                </>
              )}
              {run.holdoutAnalysis.warning && (
                <span style={{ display: "block", marginTop: 4, color: "#f2bf68" }}>
                  <strong>Note:</strong> {run.holdoutAnalysis.warning}
                </span>
              )}
            </p>
          </div>
        </section>
      )}

      {/* Rule-Removal Ablation Analysis Panel */}
      {run && run.ruleAblation && run.ruleAblation.length > 0 && (
        <section className="panel">
          <PanelTitle
            title="Rule-removal test (Ablation study)"
            subtitle="Disables each rule in turn to isolate true alpha drivers from ineffective or detrimental filters"
            action={
              <span className="status-chip green">
                <Split size={12} style={{ marginRight: 4 }} />
                5-RULE ABLATION
              </span>
            }
          />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Rule</th>
                  <th>Current State</th>
                  <th>Trades Without Rule</th>
                  <th>Win Rate</th>
                  <th>Total Return</th>
                  <th>Avg R (Expectancy)</th>
                  <th>Δ Expectancy (vs. Baseline)</th>
                  <th className="align-right">Impact Assessment</th>
                </tr>
              </thead>
              <tbody>
                {run.ruleAblation.map((ablation) => (
                  <tr key={ablation.ruleIndex}>
                    <td>
                      <strong style={{ color: "#dbe7f5" }}>
                        Rule {ablation.ruleIndex + 1}: {ablation.ruleName}
                      </strong>
                    </td>
                    <td>
                      <span
                        className={cx(
                          "direction-pill",
                          ablation.wasEnabled ? "buy" : "wait",
                        )}
                      >
                        {ablation.wasEnabled ? "ENABLED" : "DISABLED"}
                      </span>
                    </td>
                    <td className="mono">{ablation.tradeCount}</td>
                    <td className="mono">{ablation.winRatePct.toFixed(1)}%</td>
                    <td
                      className={cx(
                        "mono",
                        ablation.totalReturnPct >= 0 ? "green" : "red",
                      )}
                    >
                      {ablation.totalReturnPct >= 0 ? "+" : ""}
                      {ablation.totalReturnPct.toFixed(2)}%
                    </td>
                    <td
                      className={cx(
                        "mono",
                        ablation.avgR >= 0 ? "green" : "red",
                      )}
                    >
                      {ablation.avgR >= 0 ? "+" : ""}
                      {ablation.avgR.toFixed(2)}R
                    </td>
                    <td
                      className={cx(
                        "mono",
                        ablation.deltaAvgR >= 0 ? "green" : "red",
                      )}
                    >
                      {ablation.deltaAvgR >= 0 ? "+" : ""}
                      {ablation.deltaAvgR.toFixed(2)}R
                    </td>
                    <td className="align-right">
                      <span
                        className={cx(
                          "status-chip",
                          ablation.impact === "Edge Driver"
                            ? "green"
                            : ablation.impact === "Detrimental"
                              ? "red"
                              : "amber",
                        )}
                      >
                        {ablation.impact === "Edge Driver"
                          ? "✓ Essential Edge Driver"
                          : ablation.impact === "Detrimental"
                            ? "⚠ Detrimental Filter (Drag)"
                            : "○ Neutral / Minor Effect"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Random-Entry Benchmark (Edge vs Luck) Panel */}
      {run && run.randomBenchmark && (
        <section className="panel">
          <PanelTitle
            title="Random-entry benchmark (Edge vs. Luck)"
            subtitle={
              run.randomBenchmark.verdict === "Not Evaluated"
                ? "A random-entry comparison has not been run for the D1 + H1 engine."
                : "Compares pseudo-random entries under the same execution friction."
            }
            action={
              <span
                className={cx(
                  "status-chip",
                  run.randomBenchmark.verdict === "Not Evaluated"
                    ? "amber"
                    : run.randomBenchmark.verdict === "Significant Edge"
                    ? "green"
                    : run.randomBenchmark.verdict === "Marginal Edge"
                      ? "amber"
                      : "red",
                )}
              >
                <Dices size={12} style={{ marginRight: 4 }} />
                {run.randomBenchmark.verdict}
              </span>
            }
          />
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: 12,
              marginBottom: 14,
            }}
          >
            <div
              style={{
                border: "1px solid #1f3248",
                background: "#091523",
                borderRadius: 7,
                padding: 12,
              }}
            >
              <span className="tiny muted">STRATEGY EXPECTANCY</span>
              <div
                className={cx("mono", run.avgR >= 0 ? "green" : "red")}
                style={{ fontSize: 18, fontWeight: 600, marginTop: 4 }}
              >
                {run.avgR >= 0 ? "+" : ""}
                {run.avgR.toFixed(2)}R
              </div>
              <small className="tiny muted">
                Win Rate: {run.winRatePct.toFixed(1)}% · {run.closedTrades} trades
              </small>
            </div>

            <div
              style={{
                border: "1px solid #1f3248",
                background: "#091523",
                borderRadius: 7,
                padding: 12,
              }}
            >
              <span className="tiny muted">RANDOM ENTRY BASELINE</span>
              <div
                className={cx(
                  "mono",
                  run.randomBenchmark.verdict === "Not Evaluated"
                    ? "muted"
                    : run.randomBenchmark.avgR >= 0
                      ? "green"
                      : "red",
                )}
                style={{ fontSize: 18, fontWeight: 600, marginTop: 4 }}
              >
                {run.randomBenchmark.verdict === "Not Evaluated"
                  ? "Not evaluated"
                  : `${run.randomBenchmark.avgR >= 0 ? "+" : ""}${run.randomBenchmark.avgR.toFixed(2)}R`}
              </div>
              <small className="tiny muted">
                {run.randomBenchmark.verdict === "Not Evaluated"
                  ? "No random baseline was simulated"
                  : `Win Rate: ${run.randomBenchmark.winRatePct.toFixed(1)}% · ${run.randomBenchmark.tradeCount} simulated trades`}
              </small>
            </div>

            <div
              style={{
                border: "1px solid #1f3248",
                background: "#091523",
                borderRadius: 7,
                padding: 12,
              }}
            >
              <span className="tiny muted">NET ALPHA (EDGE OVER RANDOM)</span>
              <div
                className={cx(
                  "mono",
                  run.randomBenchmark.verdict === "Not Evaluated"
                    ? "muted"
                    : run.randomBenchmark.edgeOverRandomR >= 0
                      ? "green"
                      : "red",
                )}
                style={{ fontSize: 18, fontWeight: 600, marginTop: 4 }}
              >
                {run.randomBenchmark.verdict === "Not Evaluated"
                  ? "Not evaluated"
                  : `${run.randomBenchmark.edgeOverRandomR >= 0 ? "+" : ""}${run.randomBenchmark.edgeOverRandomR.toFixed(2)}R`}
              </div>
              <small className="tiny muted">
                {run.randomBenchmark.verdict === "Not Evaluated"
                  ? "No edge claim is made without a valid comparison"
                  : "Excess return over random entries after friction"}
              </small>
            </div>
          </div>

          <div
            className="notice-box"
            style={{
              borderColor: "#1d3246",
              background: "#0c1827",
              color: "#a0b4cc",
            }}
          >
            <Dices size={16} style={{ color: "var(--cyan)", flexShrink: 0 }} />
            <p style={{ margin: 0, fontSize: 11, lineHeight: 1.55 }}>
              <strong>Why compare against random entries?</strong> A matched random-entry
              baseline can help assess whether a strategy adds value beyond its execution
              assumptions. It must use comparable entry timing, risk, exits, and costs; this
              D1 + H1 run does not currently calculate that baseline.
            </p>
          </div>
        </section>
      )}

      {/* Recent Trades Table */}
      {run && (
        <section className="panel">
          <PanelTitle
            title="Recent trades"
            subtitle={`Starting $${run.startingBalance.toFixed(2)} · realized balance $${run.endingBalance.toFixed(2)} · ending equity $${run.endingEquity.toFixed(2)} · commission $${run.commissionPaidUsd.toFixed(2)} · spread ${run.spreadPips} pips · slippage ${run.slippagePips} pips/side · average expectancy ${formattedAvgR}`}
          />
          {tradeRows.length > 0 ? (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Entry time</th>
                    {run.isPortfolio && <th>Pair</th>}
                    <th>Side</th>
                    <th>Entry</th>
                    <th>Exit / mark</th>
                    <th>Outcome</th>
                    <th className="align-right">P&L / unrealized</th>
                  </tr>
                </thead>
                <tbody>
                  {tradeRows.map((trade, index) => {
                    const tradePairSymbol = trade.symbol ?? symbol;
                    const isJpy = tradePairSymbol.endsWith("JPY");
                    return (
                      <tr key={`${trade.time}-${index}`}>
                        <td>{trade.time}</td>
                        {run.isPortfolio && (
                          <td>
                            <strong className="mono" style={{ color: "var(--cyan)" }}>
                              {tradePairSymbol}
                            </strong>
                          </td>
                        )}
                        <td>{trade.side}</td>
                        <td className="mono">{trade.entry.toFixed(isJpy ? 3 : 5)}</td>
                        <td className="mono">{trade.exit.toFixed(isJpy ? 3 : 5)}</td>
                        <td>
                          {trade.result === "Open"
                            ? `Open · ${trade.netR.toFixed(2)}R`
                            : `${trade.result} · ${trade.netR.toFixed(2)}R`}
                        </td>
                        <td
                          className={cx(
                            "align-right mono",
                            (trade.result === "Open"
                              ? trade.unrealizedPnl
                              : trade.pnl) >= 0
                              ? "green"
                              : "red",
                          )}
                        >
                          {trade.result === "Open"
                            ? `Unrealized ${money(trade.unrealizedPnl)}`
                            : money(trade.pnl)}
                        </td>
                      </tr>
                    );
                  })}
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
