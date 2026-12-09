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
import { useEffect, useState } from "react";
import {
  getBacktestHistoryDays,
  runLondonMomentumPullback,
  type BacktestCandle,
  type BacktestResult,
  type BacktestTrade,
  type RuleComparisonMetrics,
} from "@/lib/backtest-engine";
import {
  runTrendPullbackBacktest,
  type TrendBacktestSummary,
} from "@/lib/backtesting/trend-pullback-backtest";
import {
  chooseStrategyComparisonWinner,
  summarizeStrategyComparison,
  type ComparisonTrade,
  type StrategyComparisonMetrics,
} from "@/lib/backtesting/strategy-comparison";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StackTable } from "../ui/stack-table";

export function Backtesting({
  run,
  setRun,
  period,
  setPeriod,
  strategyPair,
  strategy,
  setStrategy,
  maxStopAtrByTimeframe,
}: {
  run: BacktestResult | null;
  setRun: (result: BacktestResult | null) => void;
  period: string;
  setPeriod: (v: string) => void;
  strategyPair: string;
  strategy: "trend-pullback" | "trend-trading";
  setStrategy: (v: "trend-pullback" | "trend-trading") => void;
  maxStopAtrByTimeframe: { H1: number; H4: number };
}) {
  const [symbol, setSymbol] = useState(strategyPair);
  // The saved pair (Official Signal Settings) loads from this browser just after
  // the page opens, and can change there: start from it whenever it changes.
  useEffect(() => {
    setSymbol(strategyPair);
  }, [strategyPair]);
  const [entryTimeframe, setEntryTimeframe] = useState<"H1" | "H4">("H1");
  const [balance, setBalance] = useState("10000");
  const [spread, setSpread] = useState("0.4");
  const [slippage, setSlippage] = useState("0.2");
  const [commission, setCommission] = useState("3.5");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<{
    symbol: string;
    requestedDays: number;
    spreadPips: number;
    slippagePips: number;
    commissionPerLotPerSideUsd: number;
    trendPullback: StrategyComparisonMetrics;
    londonMomentum: StrategyComparisonMetrics;
    winner: "Trend Pullback" | "London Momentum" | null;
    decision: string;
  } | null>(null);
  const [comparisonError, setComparisonError] = useState<string | null>(null);

  const toUtcTimestamp = (time: string) => {
    const isoTime = time.replace(" ", "T");
    const normalizedTime = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoTime)
      ? isoTime
      : `${isoTime}Z`;
    return Date.parse(normalizedTime);
  };

  const processCandles = (
    rawCandles: unknown[],
    durationMs = 60 * 60 * 1000,
  ): BacktestCandle[] => {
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
      (c) => toUtcTimestamp(c.time) + durationMs <= now,
    );
  };

  async function fetchPairMarketData(
    pairSymbol: string,
    historyDays: number,
    timeframe: "H1" | "H4",
  ) {
    // The daily trend needs 200 completed daily candles before the window
    // starts. Markets trade about 5 days in 7, so 200 trading days is about 290
    // calendar days; 220 calendar days gave only ~188 candles and every forex
    // backtest failed.
    const dailyHistoryDays = historyDays + 300;
    const [entryResponse, dailyResponse] = await Promise.all([
      fetch(
        `/api/market?${new URLSearchParams({ symbol: pairSymbol, timeframe, days: String(historyDays) })}`,
        { cache: "no-store" },
      ),
      fetch(
        `/api/market?${new URLSearchParams({ symbol: pairSymbol, timeframe: "1D", days: String(dailyHistoryDays) })}`,
        { cache: "no-store" },
      ),
    ]);

    const [entryPayload, dailyPayload] = await Promise.all([
      entryResponse.json() as Promise<unknown>,
      dailyResponse.json() as Promise<unknown>,
    ]);

    if (!entryResponse.ok || !dailyResponse.ok) {
      const message =
        (entryPayload && typeof entryPayload === "object" && "error" in entryPayload && typeof entryPayload.error === "string"
          ? entryPayload.error
          : "") ||
        (dailyPayload && typeof dailyPayload === "object" && "error" in dailyPayload && typeof dailyPayload.error === "string"
          ? dailyPayload.error
          : `Unable to load ${pairSymbol} ${timeframe} market data.`);
      throw new Error(message || `Unable to load ${pairSymbol} ${timeframe} market data.`);
    }

    if (
      !entryPayload ||
      typeof entryPayload !== "object" ||
      !("candles" in entryPayload) ||
      !Array.isArray(entryPayload.candles) ||
      !dailyPayload ||
      typeof dailyPayload !== "object" ||
      !("candles" in dailyPayload) ||
      !Array.isArray(dailyPayload.candles)
    ) {
      throw new Error(`Invalid market-data payload for ${pairSymbol}.`);
    }

    return {
      entryCandles: processCandles(
        entryPayload.candles,
        timeframe === "H1" ? 60 * 60 * 1000 : 4 * 60 * 60 * 1000,
      ),
      dailyCandles: processCandles(dailyPayload.candles, 24 * 60 * 60 * 1000),
      source: (entryPayload as { source?: string }).source ?? "stored candles",
    };
  }

  function aggregateTrendPullbackResults(
    results: BacktestResult[],
    requestedDays: number,
    startingBalance: number,
  ): BacktestResult {
    const trades = results.flatMap((result) => result.trades);
    const closedTrades = trades.filter((trade) => trade.result !== "Open");
    const grossProfit = closedTrades
      .filter((trade) => trade.pnl > 0)
      .reduce((sum, trade) => sum + trade.pnl, 0);
    const grossLoss = Math.abs(
      closedTrades
        .filter((trade) => trade.pnl < 0)
        .reduce((sum, trade) => sum + trade.pnl, 0),
    );
    const endingBalance = results.reduce(
      (sum, result) => sum + result.endingBalance,
      0,
    );
    const endingEquity = results.reduce(
      (sum, result) => sum + result.endingEquity,
      0,
    );
    const timestamps = [
      ...new Set(results.flatMap((result) => result.equityCurve.map((point) => point.time))),
    ].sort((a, b) => toUtcTimestamp(a) - toUtcTimestamp(b));
    const curveIndexes = results.map(() => 0);
    const latestValues = results.map((result) => result.startingBalance);
    const equityCurve = timestamps.map((time) => {
      const timestamp = toUtcTimestamp(time);
      results.forEach((result, index) => {
        while (
          curveIndexes[index] < result.equityCurve.length &&
          toUtcTimestamp(result.equityCurve[curveIndexes[index]].time) <= timestamp
        ) {
          latestValues[index] = result.equityCurve[curveIndexes[index]].value;
          curveIndexes[index] += 1;
        }
      });
      return {
        time,
        value: latestValues.reduce((sum, value) => sum + value, 0),
      };
    });
    let peak = startingBalance;
    let maxDrawdownPct = 0;
    for (const point of equityCurve) {
      peak = Math.max(peak, point.value);
      if (peak > 0) {
        maxDrawdownPct = Math.max(
          maxDrawdownPct,
          ((peak - point.value) / peak) * 100,
        );
      }
    }

    const closedTradeCount = closedTrades.length;
    const winRatePct =
      closedTradeCount === 0
        ? 0
        : (closedTrades.filter((trade) => trade.pnl > 0).length /
            closedTradeCount) *
          100;
    const totalReturnPct =
      ((endingBalance - startingBalance) / startingBalance) * 100;
    const avgR =
      closedTradeCount === 0
        ? 0
        : closedTrades.reduce((sum, trade) => sum + trade.netR, 0) /
          closedTradeCount;
    const profitFactor =
      grossLoss === 0 ? (grossProfit > 0 ? null : 0) : grossProfit / grossLoss;
    const startTime = results
      .map((result) => result.startTime)
      .filter(Boolean)
      .sort((a, b) => toUtcTimestamp(a) - toUtcTimestamp(b))[0] ?? "";
    const endTime = results
      .map((result) => result.endTime)
      .filter(Boolean)
      .sort((a, b) => toUtcTimestamp(b) - toUtcTimestamp(a))[0] ?? "";
    const outOfSampleStartTime = results
      .map((result) => result.outOfSampleStartTime)
      .filter(Boolean)
      .sort((a, b) => toUtcTimestamp(a) - toUtcTimestamp(b))[0] ?? "";
    const sampleSizeWarning = closedTradeCount < 30;

    return {
      source: results[0]?.source ?? "stored candles",
      strategyName: results[0]?.strategyName ?? "Trend Pullback",
      enabledRules: [true, true, true, true, true],
      symbol: "ALL",
      interval: results[0]?.interval ?? "D1 + H1",
      requestedDays,
      startTime,
      endTime,
      candleCount: results.reduce((sum, result) => sum + result.candleCount, 0),
      inSampleCandleCount: results.reduce(
        (sum, result) => sum + result.inSampleCandleCount,
        0,
      ),
      outOfSampleStartTime,
      outOfSampleCandleCount: results.reduce(
        (sum, result) => sum + result.outOfSampleCandleCount,
        0,
      ),
      startingBalance,
      endingBalance,
      endingEquity,
      commissionPaidUsd: results.reduce(
        (sum, result) => sum + result.commissionPaidUsd,
        0,
      ),
      commissionPerLotPerSideUsd:
        results[0]?.commissionPerLotPerSideUsd ?? 0,
      spreadPips: results[0]?.spreadPips ?? 0,
      slippagePips: results[0]?.slippagePips ?? 0,
      totalReturnPct,
      winRatePct,
      profitFactor,
      maxDrawdownPct,
      totalTrades: results.reduce((sum, result) => sum + result.totalTrades, 0),
      closedTrades: closedTradeCount,
      avgR,
      sampleSizeWarning,
      trades: trades.sort(
        (a, b) => toUtcTimestamp(a.time) - toUtcTimestamp(b.time),
      ),
      equityCurve,
      holdoutAnalysis: {
        inSample: {
          candleCount: 0,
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
          candleCount: results.reduce(
            (sum, result) => sum + result.outOfSampleCandleCount,
            0,
          ),
          startTime,
          endTime,
          tradeCount: trades.length,
          closedTradeCount,
          winRatePct,
          totalReturnPct,
          avgR,
          profitFactor,
          maxDrawdownPct,
        },
        holdoutRetentionPct: null,
        verdict: `Chronological D1 + ${results[0]?.interval.replace("D1 + ", "") ?? "H1"} portfolio simulation`,
        warning: sampleSizeWarning
          ? "This test has too few closed trades for a statistically reliable conclusion."
          : undefined,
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
      isPortfolio: true,
      pairBreakdown: results.map((result) => ({
        symbol: result.symbol,
        tradeCount: result.totalTrades,
        winRatePct: result.winRatePct,
        totalReturnPct: result.totalReturnPct,
        avgR: result.avgR,
        profitFactor: result.profitFactor,
        maxDrawdownPct: result.maxDrawdownPct,
      })),
    };
  }

  function getSummaryComparisonMetrics(
    summary: TrendBacktestSummary,
  ): RuleComparisonMetrics {
    const closedTrades = summary.trades.filter(
      (trade) => trade.result !== "Open",
    );
    const targetsReached = closedTrades.filter(
      (trade) => trade.result === "Target",
    ).length;
    return {
      totalTrades: summary.totalTrades,
      closedTrades: closedTrades.length,
      winRatePct: summary.winRatePct,
      avgR: summary.avgR,
      maxDrawdownPct: summary.maxDrawdownPct,
      targetsReached,
      targetReachPct:
        closedTrades.length === 0
          ? 0
          : (targetsReached / closedTrades.length) * 100,
    };
  }

  function getResultComparisonMetrics(
    result: BacktestResult,
  ): RuleComparisonMetrics {
    const closedTrades = result.trades.filter(
      (trade) => trade.result !== "Open",
    );
    const targetsReached = closedTrades.filter(
      (trade) => trade.result === "Target",
    ).length;
    return {
      totalTrades: result.totalTrades,
      closedTrades: result.closedTrades,
      winRatePct: result.winRatePct,
      avgR: result.avgR,
      maxDrawdownPct: result.maxDrawdownPct,
      targetsReached,
      targetReachPct:
        closedTrades.length === 0
          ? 0
          : (targetsReached / closedTrades.length) * 100,
    };
  }

  function convertTrendPullbackSummaryToResult(
    summary: TrendBacktestSummary,
    baselineSummary: TrendBacktestSummary,
    requestedDays: number,
    startingBalance: number,
    spreadPips: number,
    slippagePips: number,
    commissionPerLotPerSideUsd: number,
    source: string,
    strategyName: string,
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
      strategyName,
      enabledRules: [true, true, true, true, true],
      symbol: summary.symbol,
      interval: `D1 + ${summary.entryTimeframe}`,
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
        verdict: `Chronological D1 + ${summary.entryTimeframe} simulation; no separate training window`,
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
      ruleComparison: {
        baseline: getSummaryComparisonMetrics(baselineSummary),
        revised: getSummaryComparisonMetrics(summary),
        maxStopAtrByTimeframe,
      },
    };
  }

  async function runBacktest() {
    setRun(null);
    setError(null);
    setComparison(null);
    setComparisonError(null);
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
      if (entryTimeframe === "H4" && days > 180) {
        throw new Error(
          "The retained H4 history supports backtests up to 180 days. Choose a shorter window or run the H1 backtest.",
        );
      }
      const historyDays = getBacktestHistoryDays(days);
      const pairs =
        symbol === "ALL"
          ? ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"]
          : [symbol];
      const pairData = await Promise.all(
        pairs.map(async (pairSymbol) => ({
          pairSymbol,
          ...(await fetchPairMarketData(pairSymbol, historyDays, entryTimeframe)),
        })),
      );
      const pairStartingBalance = startingBalance / pairData.length;
      const results = pairData.map(
        ({ pairSymbol, entryCandles, dailyCandles, source }) => {
          if (dailyCandles.length < 200 || entryCandles.length < 60) {
            throw new Error(
              `${strategy === "trend-trading" ? "Trend Trading" : "Trend Pullback"} requires at least 200 completed daily candles and 60 completed ${entryTimeframe} candles for ${pairSymbol}. Backfill more historical data first.`,
            );
          }
          const coverageDays =
            (toUtcTimestamp(entryCandles.at(-1)!.time) -
              toUtcTimestamp(entryCandles[0].time) +
              (entryTimeframe === "H1" ? 60 * 60 * 1000 : 4 * 60 * 60 * 1000)) /
            (24 * 60 * 60 * 1000);
          if (coverageDays < days) {
            throw new Error(
              `Stored ${entryTimeframe} market data for ${pairSymbol} covers only ${Math.max(0, coverageDays).toFixed(1)} days; ${days} days are required for this test.`,
            );
          }

          const backtestOptions = {
            symbol: pairSymbol,
            dailyCandles,
            hourlyCandles: entryCandles,
            entryTimeframe,
            strategy,
            requestedDays: days,
            startingBalance: pairStartingBalance,
            spreadPips,
            slippagePips,
            commissionPerLotPerSideUsd,
            maxStopAtrByTimeframe,
          };
          const revisedSummary = runTrendPullbackBacktest(backtestOptions);
          const baselineSummary = runTrendPullbackBacktest({
            ...backtestOptions,
            maxStopAtrByTimeframe: null,
          });
          const strategyName =
            strategy === "trend-trading" ? "Trend Trading" : "Trend Pullback";
          return {
            revised: convertTrendPullbackSummaryToResult(
              revisedSummary,
              baselineSummary,
              days,
              pairStartingBalance,
              spreadPips,
              slippagePips,
              commissionPerLotPerSideUsd,
              source,
              strategyName,
            ),
            baseline: convertTrendPullbackSummaryToResult(
              baselineSummary,
              revisedSummary,
              days,
              pairStartingBalance,
              spreadPips,
              slippagePips,
              commissionPerLotPerSideUsd,
              source,
              `${strategyName} · baseline`,
            ),
          };
        },
      );

      if (results.length === 1) {
        setRun({ ...results[0].revised, startingBalance });
      } else {
        const revised = aggregateTrendPullbackResults(
          results.map((item) => item.revised),
          days,
          startingBalance,
        );
        const baseline = aggregateTrendPullbackResults(
          results.map((item) => item.baseline),
          days,
          startingBalance,
        );
        setRun({
          ...revised,
          ruleComparison: {
            baseline: getResultComparisonMetrics(baseline),
            revised: getResultComparisonMetrics(revised),
            maxStopAtrByTimeframe,
          },
        });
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

  async function runStrategyComparison() {
    setComparison(null);
    setComparisonError(null);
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
      setComparisonError(
        "Enter a positive starting balance and valid non-negative trading costs.",
      );
      return;
    }

    setLoading(true);
    try {
      const days = Number(period.replace("D", ""));
      const historyDays = getBacktestHistoryDays(days);
      const pairs =
        symbol === "ALL"
          ? ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"]
          : [symbol];
      const fetchedPairData = await Promise.all(
        pairs.map(async (pairSymbol) => ({
          pairSymbol,
          ...(await fetchPairMarketData(pairSymbol, historyDays, "H1")),
        })),
      );
      if (
        fetchedPairData.some(
          ({ entryCandles, dailyCandles }) =>
            entryCandles.length < 200 || dailyCandles.length < 200,
        )
      ) {
        throw new Error(
          "The head-to-head comparison requires at least 200 completed H1 and D1 candles for every selected pair. Backfill more market data first.",
        );
      }

      const commonEndTimestamp = Math.min(
        ...fetchedPairData.map(
          ({ entryCandles }) =>
            toUtcTimestamp(entryCandles.at(-1)!.time) + 60 * 60 * 1000,
        ),
      );
      const pairStartingBalance = startingBalance / fetchedPairData.length;
      const trendPullbackTrades: ComparisonTrade[] = [];
      const londonMomentumTrades: ComparisonTrade[] = [];
      const trendPullbackEquityCurves: Array<{
        symbol: string;
        points: Array<{ time: string; value: number }>;
      }> = [];
      const londonMomentumEquityCurves: Array<{
        symbol: string;
        points: Array<{ time: string; value: number }>;
      }> = [];

      for (const pairData of fetchedPairData) {
        const entryCandles = pairData.entryCandles.filter(
          (candle) =>
            toUtcTimestamp(candle.time) + 60 * 60 * 1000 <=
            commonEndTimestamp,
        );
        const dailyCandles = pairData.dailyCandles.filter(
          (candle) =>
            toUtcTimestamp(candle.time) + 24 * 60 * 60 * 1000 <=
            commonEndTimestamp,
        );
        const latestEntry = entryCandles.at(-1);
        const earliestEntry = entryCandles[0];
        if (
          !latestEntry ||
          !earliestEntry ||
          dailyCandles.length < 200 ||
          entryCandles.length < 200
        ) {
          throw new Error(
            `Insufficient shared H1/D1 history for ${pairData.pairSymbol}.`,
          );
        }
        const coverageDays =
          (toUtcTimestamp(latestEntry.time) -
            toUtcTimestamp(earliestEntry.time) +
            60 * 60 * 1000) /
          (24 * 60 * 60 * 1000);
        if (coverageDays < days) {
          throw new Error(
            `${pairData.pairSymbol} H1 history covers only ${coverageDays.toFixed(1)} days; ${days} days are required for comparison.`,
          );
        }

        const trendPullbackSummary = runTrendPullbackBacktest({
          symbol: pairData.pairSymbol,
          dailyCandles,
          hourlyCandles: entryCandles,
          entryTimeframe: "H1",
          strategy: "trend-pullback",
          requestedDays: days,
          startingBalance: pairStartingBalance,
          spreadPips,
          slippagePips,
          commissionPerLotPerSideUsd,
          maxStopAtrByTimeframe,
        });
        const londonMomentumSummary = runLondonMomentumPullback({
          strategyName: "London Momentum",
          symbol: pairData.pairSymbol,
          source: pairData.source,
          candles: entryCandles,
          requestedDays: days,
          startingBalance: pairStartingBalance,
          spreadPips,
          slippagePips,
          commissionPerLotPerSideUsd,
          enabledRules: [true, true, true, true, true],
        });

        trendPullbackTrades.push(
          ...trendPullbackSummary.trades.map((trade) => ({
            result: trade.result,
            pnl: trade.pnl,
            netR: trade.netR,
            time: trade.entryTime,
            exitTime: trade.exitTime,
          })),
        );
        londonMomentumTrades.push(...londonMomentumSummary.trades);
        trendPullbackEquityCurves.push({
          symbol: pairData.pairSymbol,
          points: trendPullbackSummary.equityCurve,
        });
        londonMomentumEquityCurves.push({
          symbol: pairData.pairSymbol,
          points: londonMomentumSummary.equityCurve,
        });
      }

      const comparisonEndTime = new Date(commonEndTimestamp).toISOString();
      const comparisonStartTime = new Date(
        commonEndTimestamp - days * 24 * 60 * 60 * 1000,
      ).toISOString();
      const trendPullback = summarizeStrategyComparison(
        trendPullbackTrades,
        trendPullbackEquityCurves,
        startingBalance,
        comparisonStartTime,
        comparisonEndTime,
      );
      const londonMomentum = summarizeStrategyComparison(
        londonMomentumTrades,
        londonMomentumEquityCurves,
        startingBalance,
        comparisonStartTime,
        comparisonEndTime,
      );
      const selection = chooseStrategyComparisonWinner(
        trendPullback,
        londonMomentum,
      );
      setComparison({
        symbol,
        requestedDays: days,
        spreadPips,
        slippagePips,
        commissionPerLotPerSideUsd,
        trendPullback,
        londonMomentum,
        winner: selection.winner,
        decision: selection.reason,
      });
    } catch (caught) {
      setComparisonError(
        caught instanceof Error
          ? caught.message
          : "An unexpected strategy comparison error occurred.",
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
          subtitle={`${strategy === "trend-trading" ? "Trend Trading" : "Trend Pullback"} · D1 + ${entryTimeframe} · Single-pair or four-pair portfolio`}
        />
        <div className="backtest-fields">
          <div>
            <label className="field-label">STRATEGY</label>
            <Select value={strategy} onValueChange={setStrategy}>
              <SelectTrigger className="input-control"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="trend-pullback">Trend Pullback</SelectItem>
                <SelectItem value="trend-trading">Trend Trading</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="field-label">ENTRY TIMEFRAME</label>
            <Select
              value={entryTimeframe}
              onValueChange={(value) => {
                const timeframe = value === "H4" ? "H4" : "H1";
                setEntryTimeframe(timeframe);
                if (timeframe === "H4" && Number.parseInt(period, 10) > 180) {
                  setPeriod("180D");
                }
              }}
            >
              <SelectTrigger className="input-control"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="H1">H1</SelectItem>
                <SelectItem value="H4">H4</SelectItem>
              </SelectContent>
            </Select>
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
                <SelectItem value="365D" disabled={entryTimeframe === "H4"}>365 days (1 year)</SelectItem>
                <SelectItem value="730D" disabled={entryTimeframe === "H4"}>730 days (2 years)</SelectItem>
                <SelectItem value="1095D" disabled={entryTimeframe === "H4"}>1,095 days (~3 years / 20k candles)</SelectItem>
              </SelectContent>
            </Select>
            {entryTimeframe === "H4" && <p className="mt-1 text-[10px] text-zinc-500">H4 history supports windows up to 180 days.</p>}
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
            <AlertTriangle size={13} className="shrink-0" />
            {/* One text block, so the bold words wrap with the sentence. */}
            <span className="min-w-0">
              The selected window defines the test period. Costs include spread, two-sided slippage, and two-sided commission. Risk
              is 1% per trade.
              {strategy === "trend-trading" && " Trend Trading backtests also close on a confirmed opposite trend signal."} Selecting{" "}
              <strong>All 4 pairs</strong> aggregates trade count and portfolio equity.
            </span>
          </span>
          <div className="backtest-buttons">
          <Button
            variant="default"
            className="button primary-button h-auto px-3 py-2.25 text-[11px]"
            disabled={loading}
            onClick={() => void runBacktest()}
          >
            <Play size={14} /> {loading ? "Running backtest..." : "Run backtest"}
          </Button>
          <Button
            variant="outline"
            className="h-auto px-3 py-2.25 text-[11px]"
            disabled={loading}
            onClick={() => void runStrategyComparison()}
          >
            <Scale size={14} />{" "}
            {loading ? "Comparing..." : "Compare Trend Pullback vs London Momentum"}
          </Button>
          </div>
        </div>
      </section>

      {comparisonError && (
        <div role="alert" className="notice-box">
          <AlertTriangle size={17} />
          <p>{comparisonError}</p>
        </div>
      )}

      {comparison && (
        <section className="panel">
          <PanelTitle
            title="Primary strategy vs London Momentum"
            subtitle={`Same completed H1 data, ${comparison.requestedDays}-day window, and starting balance for ${comparison.symbol === "ALL" ? "the four-pair portfolio" : comparison.symbol}.`}
            action={
              <span
                className={cx(
                  "status-chip",
                  comparison.winner ? "green" : "amber",
                )}
              >
                {comparison.winner
                  ? `${comparison.winner} leads`
                  : "No winner selected"}
              </span>
            }
          />
          <p className="micro-disclaimer">
            Both runs include the same spread ({comparison.spreadPips} pips),
            two-sided slippage ({comparison.slippagePips} pips per side), and
            two-sided commission ($
            {comparison.commissionPerLotPerSideUsd} per lot per side). Net
            expectancy is average after-cost P&amp;L per closed trade; consistency
            is the share of active months that ended profitable. Signal count is
            shown only as sample context, not as a performance criterion.
          </p>
          <div className="table-wrap">
            <StackTable>
              <thead>
                <tr>
                  <th>Strategy</th>
                  <th>Net expectancy / trade</th>
                  <th>Max drawdown</th>
                  <th>Profitable months</th>
                  <th>Closed sample</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["Trend Pullback · Primary", comparison.trendPullback],
                    ["London Momentum", comparison.londonMomentum],
                  ] as const
                ).map(([name, metrics]) => (
                  <tr key={name}>
                    <td>{name}</td>
                    <td className="mono">
                      {metrics.expectancyUsd >= 0 ? "+" : "−"}$
                      {Math.abs(metrics.expectancyUsd).toFixed(2)} ·{" "}
                      {metrics.expectancyR >= 0 ? "+" : ""}
                      {metrics.expectancyR.toFixed(2)}R
                    </td>
                    <td className="mono">−{metrics.maxDrawdownPct.toFixed(2)}%</td>
                    <td className="mono">
                      {metrics.profitableMonthsPct.toFixed(1)}% ·{" "}
                      {metrics.profitableMonths}/{metrics.activeMonths} active
                    </td>
                    <td className="mono">{metrics.closedTrades} trades</td>
                  </tr>
                ))}
              </tbody>
            </StackTable>
          </div>
          <div
            className="notice-box"
            style={{ marginTop: 12, marginBottom: 0 }}
          >
            <Scale size={16} style={{ color: "var(--accent)", flexShrink: 0 }} />
            <p style={{ margin: 0, fontSize: 11, lineHeight: 1.5 }}>
              {comparison.decision} This comparison always uses H1 so London
              Momentum and Trend Pullback are tested on the same entry candles.
              A winner is only named when both strategies have at least 30
              closed trades and the winner has positive expectancy, with no
              worse drawdown or profitable-month consistency.
            </p>
          </div>
        </section>
      )}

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
          label="Targets reached"
          value={
            run && run.closedTrades > 0
              ? `${(
                  (run.trades.filter((trade) => trade.result === "Target").length /
                    run.closedTrades) *
                  100
                ).toFixed(1)}%`
              : "—"
          }
          icon={Target}
          foot={
            run
              ? `${run.trades.filter((trade) => trade.result === "Target").length} of ${closedTradeCount} closed trades`
              : "No run yet"
          }
          tone="cyan"
        />
        <MetricCard
          label="Max drawdown"
          value={run ? `−${run.maxDrawdownPct.toFixed(2)}%` : "—"}
          icon={TrendingDown}
          foot={run ? "Peak-to-trough equity drawdown" : "No run yet"}
          tone="red"
        />
      </div>

      {run?.ruleComparison && (
        <section className="panel">
          <PanelTitle
            title="Before vs revised rules"
            subtitle={`Same ${run.interval} candles, date range, and costs. Revised limit: ${run.ruleComparison.maxStopAtrByTimeframe[run.interval.endsWith("H4") ? "H4" : "H1"]} ATR.`}
          />
          <p className="micro-disclaimer">
            Baseline disables the ATR stop cap and allows the old 2R fallback when Trend Pullback has no confirmed daily swing. Revised rules return WAIT in either case. Choose H1 or H4 above to evaluate that timeframe's ATR limit.
          </p>
          <div className="table-wrap">
            <StackTable>
              <thead>
                <tr>
                  <th>Rules</th>
                  <th>Closed trades</th>
                  <th>Win rate</th>
                  <th>Average R</th>
                  <th>Max drawdown</th>
                  <th>Targets reached</th>
                </tr>
              </thead>
              <tbody>
                {([
                  ["Baseline", run.ruleComparison.baseline],
                  ["Revised", run.ruleComparison.revised],
                ] as const).map(([label, metrics]) => (
                  <tr key={label}>
                    <td>{label}</td>
                    <td className="mono">{metrics.closedTrades}</td>
                    <td className="mono">{metrics.winRatePct.toFixed(1)}%</td>
                    <td className="mono">{metrics.avgR >= 0 ? "+" : ""}{metrics.avgR.toFixed(2)}R</td>
                    <td className="mono">−{metrics.maxDrawdownPct.toFixed(2)}%</td>
                    <td className="mono">
                      {metrics.targetsReached}/{metrics.closedTrades} · {metrics.targetReachPct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </StackTable>
          </div>
        </section>
      )}

      {/* Multi-Pair Breakdown Panel (When Portfolio Mode is Selected) */}
      {run && run.isPortfolio && run.pairBreakdown && run.pairBreakdown.length > 0 && (
        <section className="panel">
          <PanelTitle
            title="Portfolio performance breakdown"
            subtitle="Individual currency pair contributions to aggregate portfolio return and trade sample size"
            action={<span className="status-chip green">4-PAIR AGGREGATION</span>}
          />
          <div className="table-wrap">
            <StackTable>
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
            </StackTable>
          </div>
        </section>
      )}

      {/* Equity Curve Panel */}
      <section className="panel">
        <PanelTitle
          title="Equity curve"
          subtitle={
            run
              ? `${run.strategyName} · ${run.symbol} · ${run.requestedDays} days · ${run.outOfSampleCandleCount} candles · spread ${run.spreadPips} pips · slippage ${run.slippagePips} pips/side · commission $${run.commissionPerLotPerSideUsd}/lot/side · ${run.source}`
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
                  // The padded range lands on long decimals ("9991.842293919"); show whole dollars.
                  tickFormatter={(value: number) => `$${Math.round(value).toLocaleString("en-US")}`}
                  width={64}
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
              run.interval.startsWith("D1 + H")
                ? "Selected-window evaluation"
                : "True holdout validation"
            }
            subtitle={
              run.interval.startsWith("D1 + H")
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
          {run.interval.startsWith("D1 + H") ? (
            <div className="notice-box" style={{ marginBottom: 14 }}>
              <ShieldCheck size={16} style={{ color: "var(--accent)", flexShrink: 0 }} />
              <p style={{ margin: 0, fontSize: 11, lineHeight: 1.5 }}>
                Earlier candles provide indicator context only. The D1 + entry-timeframe engine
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
                <strong style={{ fontSize: 12, color: "var(--accent)" }}>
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
            <ShieldCheck size={16} style={{ color: "var(--accent)", flexShrink: 0 }} />
            <p style={{ margin: 0, fontSize: 11, lineHeight: 1.5 }}>
              {run.interval.startsWith("D1 + H") ? (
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
            <StackTable>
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
            </StackTable>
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
                ? `A random-entry comparison has not been run for the ${run.interval} engine.`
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
              background: "#0d0f13",
              color: "#a0b4cc",
            }}
          >
            <Dices size={16} style={{ color: "var(--accent)", flexShrink: 0 }} />
            <p style={{ margin: 0, fontSize: 11, lineHeight: 1.55 }}>
              <strong>Why compare against random entries?</strong> A matched random-entry
              baseline can help assess whether a strategy adds value beyond its execution
              assumptions. It must use comparable entry timing, risk, exits, and costs; this
              {run.interval} run does not currently calculate that baseline.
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
              <StackTable>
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
                            <strong className="mono" style={{ color: "var(--accent)" }}>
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
              </StackTable>
            </div>
          ) : (
            <p className="muted">No qualifying setups occurred in the selected data.</p>
          )}
        </section>
      )}
    </div>
  );
}
