import { evaluateLondonMomentumRules } from "@trademind/shared/london-momentum-rules";

export type BacktestCandle = {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type BacktestTrade = {
  time: string;
  exitTime?: string | null;
  symbol?: string;
  side: "Long" | "Short";
  entry: number;
  exit: number;
  lots: number;
  commissionUsd: number;
  netR: number;
  pnl: number;
  unrealizedPnl: number;
  result: "Target" | "Stop" | "Reversal" | "Open";
};

export type HoldoutMetrics = {
  candleCount: number;
  startTime: string;
  endTime: string;
  tradeCount: number;
  closedTradeCount: number;
  winRatePct: number;
  totalReturnPct: number;
  avgR: number;
  profitFactor: number | null;
  maxDrawdownPct: number;
};

export type HoldoutAnalysis = {
  inSample: HoldoutMetrics;
  holdout: HoldoutMetrics;
  holdoutRetentionPct: number | null;
  verdict: string;
  warning?: string;
};

export type RuleRemovalResult = {
  ruleIndex: number;
  ruleName: string;
  wasEnabled: boolean;
  tradeCount: number;
  winRatePct: number;
  totalReturnPct: number;
  avgR: number;
  deltaReturnPct: number;
  deltaAvgR: number;
  deltaTrades: number;
  impact: "Edge Driver" | "Detrimental" | "Neutral";
};

export type RandomBenchmarkResult = {
  tradeCount: number;
  winRatePct: number;
  totalReturnPct: number;
  avgR: number;
  profitFactor: number | null;
  edgeOverRandomR: number;
  verdict:
    | "Significant Edge"
    | "Marginal Edge"
    | "No Edge (Random Noise)"
    | "Not Evaluated";
};

export type PairPerformance = {
  symbol: string;
  tradeCount: number;
  winRatePct: number;
  totalReturnPct: number;
  avgR: number;
  profitFactor: number | null;
  maxDrawdownPct: number;
};

export type RuleComparisonMetrics = {
  totalTrades: number;
  closedTrades: number;
  winRatePct: number;
  avgR: number;
  maxDrawdownPct: number;
  targetsReached: number;
  targetReachPct: number;
};

export type RuleComparison = {
  baseline: RuleComparisonMetrics;
  revised: RuleComparisonMetrics;
  maxStopAtrByTimeframe: { H1: number; H4: number };
};

export type BacktestResult = {
  source: string;
  strategyName: string;
  enabledRules: boolean[];
  symbol: string;
  interval: string;
  requestedDays: number;
  startTime: string;
  endTime: string;
  candleCount: number;
  inSampleCandleCount: number;
  outOfSampleStartTime: string;
  outOfSampleCandleCount: number;
  startingBalance: number;
  endingBalance: number;
  endingEquity: number;
  commissionPaidUsd: number;
  commissionPerLotPerSideUsd: number;
  spreadPips: number;
  slippagePips: number;
  totalReturnPct: number;
  winRatePct: number;
  profitFactor: number | null;
  maxDrawdownPct: number;
  totalTrades: number;
  closedTrades: number;
  avgR: number;
  sampleSizeWarning: boolean;
  trades: BacktestTrade[];
  equityCurve: Array<{ time: string; value: number }>;
  holdoutAnalysis: HoldoutAnalysis;
  ruleAblation: RuleRemovalResult[];
  randomBenchmark: RandomBenchmarkResult;
  isPortfolio?: boolean;
  pairBreakdown?: PairPerformance[];
  ruleComparison?: RuleComparison;
};

export type BacktestOptions = {
  strategyName: string;
  symbol: string;
  source: string;
  candles: BacktestCandle[];
  requestedDays: number;
  startingBalance: number;
  spreadPips: number;
  slippagePips: number;
  commissionPerLotPerSideUsd: number;
  enabledRules: boolean[];
};

export type PortfolioBacktestOptions = {
  strategyName: string;
  source: string;
  pairsData: Record<string, BacktestCandle[]>;
  requestedDays: number;
  startingBalance: number;
  spreadPips: number;
  slippagePips: number;
  commissionPerLotPerSideUsd: number;
  enabledRules: boolean[];
};

export const LONDON_MOMENTUM_RULE_NAMES = [
  "Trend Direction (EMA 20 vs EMA 50)",
  "London Session Window (07:00–10:00 UTC)",
  "EMA 20 Pullback Retest",
  "Rejection Wick Pattern",
  "Directional Candle Close",
] as const;

export function getBacktestHistoryDays(outOfSampleDays: number): number {
  if (!Number.isFinite(outOfSampleDays) || outOfSampleDays <= 0) {
    throw new Error("Choose a supported out-of-sample window.");
  }
  // Maintain backward-compatible history mappings for standard test intervals:
  // 7 -> 24 days, 30 -> 100 days, 90 -> 300 days
  if ([7, 30, 90].includes(outOfSampleDays)) {
    return Math.ceil(outOfSampleDays / 0.3);
  }
  // For longer windows (180D, 365D, 730D, 1095D), allocate required test days plus
  // necessary indicator warm-up and in-sample buffer without exceeding database capacity:
  return Math.min(Math.ceil(outOfSampleDays / 0.7), outOfSampleDays + 120);
}

export function resolveCandleExit(
  side: "Long" | "Short",
  candle: BacktestCandle,
  stop: number,
  target: number,
): { exit: number; result: "Stop" | "Target" } | null {
  const stopGapped = side === "Long" ? candle.open <= stop : candle.open >= stop;
  const targetGapped =
    side === "Long" ? candle.open >= target : candle.open <= target;
  const stopTouched =
    stopGapped ||
    (side === "Long" ? candle.low <= stop : candle.high >= stop);
  const targetTouched =
    targetGapped ||
    (side === "Long" ? candle.high >= target : candle.low <= target);

  if (stopTouched) {
    return { exit: stopGapped ? candle.open : stop, result: "Stop" };
  }
  if (targetTouched) {
    return { exit: targetGapped ? candle.open : target, result: "Target" };
  }
  return null;
}

function ema(values: number[], period: number) {
  const result = Array<number>(values.length).fill(Number.NaN);
  const multiplier = 2 / (period + 1);
  let average = 0;

  for (let i = 0; i < values.length; i += 1) {
    if (i === period - 1) {
      average =
        values.slice(0, period).reduce((sum, value) => sum + value, 0) /
        period;
      result[i] = average;
    } else if (i >= period) {
      average = (values[i] - average) * multiplier + average;
      result[i] = average;
    }
  }

  return result;
}

function pipSize(symbol: string) {
  return symbol.endsWith("JPY") ? 0.01 : 0.0001;
}

const timestampMs = (time: string) => {
  const isoTime = time.replace(" ", "T");
  const normalizedTime =
    /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoTime)
      ? isoTime
      : `${isoTime}Z`;
  return Date.parse(normalizedTime);
};

// Deterministic pseudorandom number generator (Mulberry32) for reproducible random benchmarks
function createPrng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type SimulationParams = {
  candles: BacktestCandle[];
  startIndex: number;
  endIndex: number;
  fastEma: number[];
  slowEma: number[];
  enabledRules: boolean[];
  symbol: string;
  startingBalance: number;
  spreadPips: number;
  slippagePips: number;
  commissionPerLotPerSideUsd: number;
};

type SimulationOutput = {
  trades: BacktestTrade[];
  equityCurve: Array<{ time: string; value: number }>;
  endingBalance: number;
  endingEquity: number;
  commissionPaidUsd: number;
  totalReturnPct: number;
  winRatePct: number;
  profitFactor: number | null;
  maxDrawdownPct: number;
  totalTrades: number;
  closedTrades: number;
  avgR: number;
  sampleSizeWarning: boolean;
};

function runSimulation(params: SimulationParams): SimulationOutput {
  const {
    candles,
    startIndex,
    endIndex,
    fastEma,
    slowEma,
    enabledRules,
    symbol,
    startingBalance,
    spreadPips,
    slippagePips,
    commissionPerLotPerSideUsd,
  } = params;

  const pip = pipSize(symbol);
  const transactionCostPips = spreadPips + slippagePips * 2;
  const trades: BacktestTrade[] = [];
  const equityCurve: Array<{ time: string; value: number }> = [
    { time: candles[startIndex].time, value: startingBalance },
  ];
  let balance = startingBalance;
  let peak = startingBalance;
  let maxDrawdownPct = 0;

  for (let signalIndex = startIndex; signalIndex < endIndex; ) {
    const ruleDecision = evaluateLondonMomentumRules({
      candles,
      signalIndex,
      ema20: fastEma[signalIndex],
      ema50: slowEma[signalIndex],
      enabledRules,
    });
    const longSignal = ruleDecision.direction === "BUY";
    const shortSignal = ruleDecision.direction === "SELL";

    if (longSignal === shortSignal) {
      signalIndex += 1;
      continue;
    }

    const side = longSignal ? "Long" : "Short";
    const entryIndex = signalIndex + 1;
    if (entryIndex >= endIndex) break;

    const entry = candles[entryIndex].open;
    const stopBuffer = pip;
    const swingStart = Math.max(0, signalIndex - 4);
    const swing = candles.slice(swingStart, signalIndex + 1);
    const stop =
      side === "Long"
        ? Math.min(...swing.map((candle) => candle.low)) - stopBuffer
        : Math.max(...swing.map((candle) => candle.high)) + stopBuffer;
    const riskDistance = Math.abs(entry - stop);

    if (!Number.isFinite(riskDistance) || riskDistance < pip) {
      signalIndex += 1;
      continue;
    }

    const riskPips = riskDistance / pip;
    const target =
      side === "Long"
        ? entry + riskDistance * 2
        : entry - riskDistance * 2;
    const pipValueUsdPerLot = symbol.endsWith("JPY")
      ? (100_000 * pip) / entry
      : 100_000 * pip;
    const positionRisk = balance * 0.01;
    const lots = positionRisk / (riskPips * pipValueUsdPerLot);
    const commissionUsd = commissionPerLotPerSideUsd * 2 * lots;
    const netRAt = (price: number) =>
      ((side === "Long" ? price - entry : entry - price) / pip -
        transactionCostPips -
        commissionUsd / (lots * pipValueUsdPerLot)) /
      riskPips;

    let exitIndex = entryIndex;
    let exit = candles[entryIndex].close;
    let result: BacktestTrade["result"] = "Open";

    for (let i = entryIndex; i < endIndex; i += 1) {
      const candle = candles[i];
      const candleExit = resolveCandleExit(side, candle, stop, target);
      if (candleExit) {
        exit = candleExit.exit;
        exitIndex = i;
        result = candleExit.result;
      } else {
        exit = candle.close;
        exitIndex = i;
      }

      const markedEquity = balance + positionRisk * netRAt(exit);
      equityCurve.push({ time: candle.time, value: markedEquity });
      peak = Math.max(peak, markedEquity);
      maxDrawdownPct = Math.max(
        maxDrawdownPct,
        ((peak - markedEquity) / peak) * 100,
      );
      if (result !== "Open") break;
    }

    const netR = netRAt(exit);
    const pnl = result === "Open" ? 0 : positionRisk * netR;
    const unrealizedPnl = result === "Open" ? positionRisk * netR : 0;
    balance += pnl;

    trades.push({
      time: candles[entryIndex].time,
      symbol,
      side,
      entry,
      exit,
      lots,
      commissionUsd,
      netR,
      pnl,
      unrealizedPnl,
      result,
    });
    trades[trades.length - 1].exitTime =
      result === "Open" ? null : candles[exitIndex].time;
    signalIndex = exitIndex + 1;
  }

  const closedTradesList = trades.filter((trade) => trade.result !== "Open");
  const closedCount = closedTradesList.length;
  const grossProfit = closedTradesList
    .filter((trade) => trade.pnl > 0)
    .reduce((sum, trade) => sum + trade.pnl, 0);
  const grossLoss = Math.abs(
    closedTradesList
      .filter((trade) => trade.pnl < 0)
      .reduce((sum, trade) => sum + trade.pnl, 0),
  );
  const endingEquity =
    balance +
    trades
      .filter((trade) => trade.result === "Open")
      .reduce((sum, trade) => sum + trade.unrealizedPnl, 0);
  const commissionPaidUsd = trades.reduce(
    (sum, trade) => sum + trade.commissionUsd,
    0,
  );

  const lastCandle = candles[endIndex - 1];
  if (lastCandle && equityCurve[equityCurve.length - 1]?.time !== lastCandle.time) {
    equityCurve.push({
      time: lastCandle.time,
      value: endingEquity,
    });
  }

  const avgR =
    closedCount === 0
      ? 0
      : closedTradesList.reduce((sum, trade) => sum + trade.netR, 0) / closedCount;

  return {
    trades,
    equityCurve,
    endingBalance: balance,
    endingEquity,
    commissionPaidUsd,
    totalReturnPct: ((endingEquity - startingBalance) / startingBalance) * 100,
    winRatePct:
      closedCount === 0
        ? 0
        : (closedTradesList.filter((trade) => trade.pnl > 0).length / closedCount) *
          100,
    profitFactor:
      grossLoss === 0 ? (grossProfit > 0 ? null : 0) : grossProfit / grossLoss,
    maxDrawdownPct,
    totalTrades: trades.length,
    closedTrades: closedCount,
    avgR,
    sampleSizeWarning: closedCount < 30,
  };
}

function calculateHoldoutMetrics(
  sim: SimulationOutput,
  candles: BacktestCandle[],
  startIndex: number,
  endIndex: number,
): HoldoutMetrics {
  return {
    candleCount: endIndex - startIndex,
    startTime: candles[startIndex]?.time ?? "",
    endTime: candles[endIndex - 1]?.time ?? "",
    tradeCount: sim.totalTrades,
    closedTradeCount: sim.closedTrades,
    winRatePct: sim.winRatePct,
    totalReturnPct: sim.totalReturnPct,
    avgR: sim.avgR,
    profitFactor: sim.profitFactor,
    maxDrawdownPct: sim.maxDrawdownPct,
  };
}

function performHoldoutAnalysis(params: SimulationParams): HoldoutAnalysis {
  const { startIndex, candles } = params;
  const warmUpIndex = 50;
  const inSampleCount = startIndex - warmUpIndex;

  let inSampleSim: SimulationOutput;
  let inSampleStartIndex: number;
  if (inSampleCount >= 60) {
    inSampleStartIndex = warmUpIndex;
    inSampleSim = runSimulation({
      ...params,
      startIndex: inSampleStartIndex,
      endIndex: startIndex,
    });
  } else {
    // If historical prior data is small, use warm-up period as baseline
    inSampleStartIndex = Math.max(0, startIndex - 50);
    inSampleSim = runSimulation({
      ...params,
      startIndex: inSampleStartIndex,
      endIndex: startIndex,
    });
  }

  const holdoutSim = runSimulation(params);
  const inSample = calculateHoldoutMetrics(
    inSampleSim,
    candles,
    inSampleStartIndex,
    startIndex,
  );
  const holdout = calculateHoldoutMetrics(
    holdoutSim,
    candles,
    startIndex,
    candles.length,
  );

  const holdoutRetentionPct =
    inSample.avgR !== 0 ? (holdout.avgR / inSample.avgR) * 100 : 0;

  // With few trades the average R is mostly luck, so the verdict depends on a
  // 95% confidence range for the holdout average R, not on its sign alone.
  const holdoutR = holdoutSim.trades
    .filter((trade) => trade.result !== "Open")
    .map((trade) => trade.netR);
  const holdoutCount = holdoutR.length;
  const holdoutMean =
    holdoutCount === 0
      ? 0
      : holdoutR.reduce((sum, value) => sum + value, 0) / holdoutCount;
  const holdoutStdDev =
    holdoutCount < 2
      ? 0
      : Math.sqrt(
          holdoutR.reduce((sum, value) => sum + (value - holdoutMean) ** 2, 0) /
            (holdoutCount - 1),
        );
  const holdoutMargin =
    holdoutCount < 2 ? 0 : (1.96 * holdoutStdDev) / Math.sqrt(holdoutCount);
  const holdoutLower = holdoutMean - holdoutMargin;
  const holdoutUpper = holdoutMean + holdoutMargin;
  const holdoutRange = `${holdoutLower.toFixed(2)}R to ${holdoutUpper.toFixed(2)}R`;

  let verdict: string;
  let warning: string | undefined;

  if (holdoutCount < 30) {
    verdict = "Holdout sample limited (< 30 trades in holdout window)";
    warning = `The holdout window produced only ${holdoutCount} closed trade(s)${
      holdoutCount >= 2
        ? `, so its average R could be anywhere from about ${holdoutRange} (95% range)`
        : ""
    }. Increase the holdout window or test across all pairs before trusting any result.`;
  } else if (
    holdoutLower > 0 &&
    (inSample.avgR <= 0 || holdout.avgR >= inSample.avgR * 0.6)
  ) {
    verdict = "Edge confirmed in true holdout";
  } else if (holdoutLower > 0) {
    verdict = "Partial expectancy retention in holdout";
    warning =
      "Expectancy decayed in the holdout period compared to in-sample training data. Monitor for rule over-fitting.";
  } else if (holdoutMean > 0) {
    verdict = "Promising, but not statistically proven";
    warning = `Average R is positive in the holdout, but with ${holdoutCount} trades it could still be luck (95% range ${holdoutRange}). More trades are needed before treating this as an edge.`;
  } else {
    verdict = "Overfitting detected — edge collapsed in holdout";
    warning =
      "The strategy did not make money in the untouched holdout stretch. Adjusting rules to fit past data often creates false confidence.";
  }

  return {
    inSample,
    holdout,
    holdoutRetentionPct,
    verdict,
    warning,
  };
}

function performRuleAblation(
  baseParams: SimulationParams,
  baseline: SimulationOutput,
): RuleRemovalResult[] {
  const results: RuleRemovalResult[] = [];

  for (let ruleIndex = 0; ruleIndex < 5; ruleIndex += 1) {
    const ruleName = LONDON_MOMENTUM_RULE_NAMES[ruleIndex];
    const wasEnabled = baseParams.enabledRules[ruleIndex] ?? true;
    const toggledRules = [...baseParams.enabledRules];
    toggledRules[ruleIndex] = !wasEnabled;

    const ablatedSim = runSimulation({
      ...baseParams,
      enabledRules: toggledRules,
    });

    const deltaReturnPct = ablatedSim.totalReturnPct - baseline.totalReturnPct;
    const deltaAvgR = ablatedSim.avgR - baseline.avgR;
    const deltaTrades = ablatedSim.closedTrades - baseline.closedTrades;

    let impact: RuleRemovalResult["impact"] = "Neutral";
    if (wasEnabled) {
      if (deltaAvgR < -0.04 || deltaReturnPct < -1.0) {
        impact = "Edge Driver"; // Disabling it hurt performance -> it is a crucial edge driver
      } else if (deltaAvgR > 0.04 || deltaReturnPct > 1.0) {
        impact = "Detrimental"; // Disabling it helped performance -> it was causing drag
      }
    } else {
      if (deltaAvgR > 0.04 || deltaReturnPct > 1.0) {
        impact = "Edge Driver"; // Enabling it improves performance
      } else if (deltaAvgR < -0.04 || deltaReturnPct < -1.0) {
        impact = "Detrimental";
      }
    }

    results.push({
      ruleIndex,
      ruleName,
      wasEnabled,
      tradeCount: ablatedSim.closedTrades,
      winRatePct: ablatedSim.winRatePct,
      totalReturnPct: ablatedSim.totalReturnPct,
      avgR: ablatedSim.avgR,
      deltaReturnPct,
      deltaAvgR,
      deltaTrades,
      impact,
    });
  }

  return results;
}

function performRandomBenchmark(
  params: SimulationParams,
  baselineAvgR: number,
): RandomBenchmarkResult {
  const {
    candles,
    startIndex,
    endIndex,
    symbol,
    startingBalance,
    spreadPips,
    slippagePips,
    commissionPerLotPerSideUsd,
  } = params;

  const pip = pipSize(symbol);
  const transactionCostPips = spreadPips + slippagePips * 2;
  // Seed PRNG deterministically based on symbol and start time
  const seed = (startIndex * 1009 + candles.length) >>> 0;
  const rng = createPrng(seed);

  const trades: BacktestTrade[] = [];
  let balance = startingBalance;

  for (let i = startIndex; i < endIndex - 2; ) {
    // Generate pseudo-random entry every 10-25 bars
    const skip = 10 + Math.floor(rng() * 15);
    i += skip;
    if (i >= candles.length - 1) break;

    const side: "Long" | "Short" = rng() > 0.5 ? "Long" : "Short";
    const entryIndex = i + 1;
    if (entryIndex >= endIndex) break;

    const entry = candles[entryIndex].open;
    const stopBuffer = pip;
    const swingStart = Math.max(0, i - 4);
    const swing = candles.slice(swingStart, i + 1);
    const stop =
      side === "Long"
        ? Math.min(...swing.map((c) => c.low)) - stopBuffer
        : Math.max(...swing.map((c) => c.high)) + stopBuffer;
    const riskDistance = Math.abs(entry - stop);

    if (!Number.isFinite(riskDistance) || riskDistance < pip) {
      continue;
    }

    const riskPips = riskDistance / pip;
    const target =
      side === "Long"
        ? entry + riskDistance * 2
        : entry - riskDistance * 2;
    const pipValueUsdPerLot = symbol.endsWith("JPY")
      ? (100_000 * pip) / entry
      : 100_000 * pip;
    const positionRisk = balance * 0.01;
    const lots = positionRisk / (riskPips * pipValueUsdPerLot);
    const commissionUsd = commissionPerLotPerSideUsd * 2 * lots;
    const netRAt = (price: number) =>
      ((side === "Long" ? price - entry : entry - price) / pip -
        transactionCostPips -
        commissionUsd / (lots * pipValueUsdPerLot)) /
      riskPips;

    let exitIndex = entryIndex;
    let exit = candles[entryIndex].close;
    let result: BacktestTrade["result"] = "Open";

    for (let c = entryIndex; c < endIndex; c += 1) {
      const candle = candles[c];
      const candleExit = resolveCandleExit(side, candle, stop, target);
      if (candleExit) {
        exit = candleExit.exit;
        exitIndex = c;
        result = candleExit.result;
        break;
      } else {
        exit = candle.close;
        exitIndex = c;
      }
    }

    const netR = netRAt(exit);
    const pnl = result === "Open" ? 0 : positionRisk * netR;
    balance += pnl;

    trades.push({
      time: candles[entryIndex].time,
      symbol,
      side,
      entry,
      exit,
      lots,
      commissionUsd,
      netR,
      pnl,
      unrealizedPnl: 0,
      result,
    });
    trades[trades.length - 1].exitTime =
      result === "Open" ? null : candles[exitIndex].time;

    i = exitIndex + 1;
  }

  const closedTrades = trades.filter((t) => t.result !== "Open");
  const closedCount = closedTrades.length;
  const grossProfit = closedTrades
    .filter((t) => t.pnl > 0)
    .reduce((sum, t) => sum + t.pnl, 0);
  const grossLoss = Math.abs(
    closedTrades
      .filter((t) => t.pnl < 0)
      .reduce((sum, t) => sum + t.pnl, 0),
  );
  const winRatePct =
    closedCount === 0
      ? 0
      : (closedTrades.filter((t) => t.pnl > 0).length / closedCount) * 100;
  const totalReturnPct = ((balance - startingBalance) / startingBalance) * 100;
  const avgR =
    closedCount === 0
      ? 0
      : closedTrades.reduce((sum, t) => sum + t.netR, 0) / closedCount;
  const profitFactor =
    grossLoss === 0 ? (grossProfit > 0 ? null : 0) : grossProfit / grossLoss;
  const edgeOverRandomR = baselineAvgR - avgR;

  let verdict: RandomBenchmarkResult["verdict"] = "No Edge (Random Noise)";
  if (edgeOverRandomR >= 0.15) {
    verdict = "Significant Edge";
  } else if (edgeOverRandomR > 0) {
    verdict = "Marginal Edge";
  }

  return {
    tradeCount: closedCount,
    winRatePct,
    totalReturnPct,
    avgR,
    profitFactor,
    edgeOverRandomR,
    verdict,
  };
}

export function runLondonMomentumPullback(
  options: BacktestOptions,
): BacktestResult {
  const {
    symbol,
    strategyName,
    source,
    startingBalance,
    spreadPips,
    slippagePips,
    commissionPerLotPerSideUsd,
    enabledRules,
    requestedDays,
  } = options;

  const candles = [...options.candles].sort(
    (a, b) => timestampMs(a.time) - timestampMs(b.time),
  );

  if (!Number.isFinite(requestedDays) || requestedDays <= 0) {
    throw new Error("Choose a supported out-of-sample window.");
  }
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
    throw new Error("Balance, spread, or slippage assumptions are invalid.");
  }
  if (
    candles.some(
      (candle) =>
        !candle.time ||
        !Number.isFinite(timestampMs(candle.time)) ||
        ![candle.open, candle.high, candle.low, candle.close].every(
          (price) => Number.isFinite(price) && price > 0,
        ) ||
        candle.high < Math.max(candle.open, candle.close, candle.low) ||
        candle.low > Math.min(candle.open, candle.close, candle.high),
    )
  ) {
    throw new Error("Historical data contains invalid candle values.");
  }
  if (candles.length === 0) {
    throw new Error("No historical candles are available.");
  }

  const holdoutCutoff =
    timestampMs(candles[candles.length - 1].time) - requestedDays * 86_400_000;
  const testStartIndex = candles.findIndex(
    (candle) => timestampMs(candle.time) >= holdoutCutoff,
  );
  const outOfSampleCandleCount = candles.length - testStartIndex;

  if (
    candles.length < 200 ||
    testStartIndex < 60 ||
    outOfSampleCandleCount < 60
  ) {
    throw new Error(
      `Need at least 200 total hourly candles, including 60 prior candles and 60 completed candles in the ${requestedDays}-day out-of-sample window; received ${candles.length} total, ${Math.max(0, testStartIndex)} prior, and ${Math.max(0, outOfSampleCandleCount)} out-of-sample candles.`,
    );
  }

  const closes = candles.map((candle) => candle.close);
  const fastEma = ema(closes, 20);
  const slowEma = ema(closes, 50);

  const simParams: SimulationParams = {
    candles,
    startIndex: testStartIndex,
    endIndex: candles.length,
    fastEma,
    slowEma,
    enabledRules: Array.from(
      { length: 5 },
      (_, index) => enabledRules[index] ?? true,
    ),
    symbol,
    startingBalance,
    spreadPips,
    slippagePips,
    commissionPerLotPerSideUsd,
  };

  const sim = runSimulation(simParams);
  const holdoutAnalysis = performHoldoutAnalysis(simParams);
  const ruleAblation = performRuleAblation(simParams, sim);
  const randomBenchmark = performRandomBenchmark(simParams, sim.avgR);

  return {
    source,
    strategyName,
    enabledRules: simParams.enabledRules,
    symbol,
    interval: "1H",
    requestedDays,
    startTime: candles[testStartIndex].time,
    endTime: candles[candles.length - 1].time,
    candleCount: candles.length - testStartIndex,
    inSampleCandleCount: testStartIndex,
    outOfSampleStartTime: candles[testStartIndex].time,
    outOfSampleCandleCount,
    startingBalance,
    endingBalance: sim.endingBalance,
    endingEquity: sim.endingEquity,
    commissionPaidUsd: sim.commissionPaidUsd,
    commissionPerLotPerSideUsd,
    spreadPips,
    slippagePips,
    totalReturnPct: sim.totalReturnPct,
    winRatePct: sim.winRatePct,
    profitFactor: sim.profitFactor,
    maxDrawdownPct: sim.maxDrawdownPct,
    totalTrades: sim.totalTrades,
    closedTrades: sim.closedTrades,
    avgR: sim.avgR,
    sampleSizeWarning: sim.sampleSizeWarning,
    trades: sim.trades,
    equityCurve: sim.equityCurve,
    holdoutAnalysis,
    ruleAblation,
    randomBenchmark,
  };
}

export function runPortfolioBacktest(
  options: PortfolioBacktestOptions,
): BacktestResult {
  const {
    strategyName,
    source,
    pairsData,
    requestedDays,
    startingBalance,
    spreadPips,
    slippagePips,
    commissionPerLotPerSideUsd,
    enabledRules,
  } = options;

  const pairSymbols = Object.keys(pairsData);
  if (pairSymbols.length === 0) {
    throw new Error("No currency pair data provided for portfolio backtest.");
  }

  // Run backtests individually on each pair with equal initial allocation
  const pairResults: Record<string, BacktestResult> = {};
  const allTrades: BacktestTrade[] = [];
  const pairBreakdown: PairPerformance[] = [];

  for (const sym of pairSymbols) {
    const pairCandles = pairsData[sym];
    if (!pairCandles || pairCandles.length < 200) {
      continue;
    }
    const res = runLondonMomentumPullback({
      strategyName,
      symbol: sym,
      source,
      candles: pairCandles,
      requestedDays,
      startingBalance: startingBalance / pairSymbols.length,
      spreadPips,
      slippagePips,
      commissionPerLotPerSideUsd,
      enabledRules,
    });
    pairResults[sym] = res;
    allTrades.push(...res.trades);
    pairBreakdown.push({
      symbol: sym,
      tradeCount: res.closedTrades,
      winRatePct: res.winRatePct,
      totalReturnPct: res.totalReturnPct,
      avgR: res.avgR,
      profitFactor: res.profitFactor,
      maxDrawdownPct: res.maxDrawdownPct,
    });
  }

  if (Object.keys(pairResults).length === 0) {
    throw new Error("No currency pair has sufficient history for the portfolio backtest.");
  }

  allTrades.sort(
    (a, b) =>
      timestampMs(a.exitTime ?? a.time) -
      timestampMs(b.exitTime ?? b.time),
  );

  const allocation = startingBalance / pairSymbols.length;
  const pairEquities = new Map(
    pairSymbols.map((sym) => [sym, allocation] as const),
  );
  const equityEvents = Object.entries(pairResults).flatMap(([sym, result]) =>
    result.equityCurve.map((point) => ({
      symbol: sym,
      time: point.time,
      value: point.value,
    })),
  );
  equityEvents.sort((a, b) => timestampMs(a.time) - timestampMs(b.time));

  const equityCurve: Array<{ time: string; value: number }> = [];
  let peak = startingBalance;
  let maxDrawdownPct = 0;
  for (let index = 0; index < equityEvents.length; ) {
    const time = equityEvents[index].time;
    while (index < equityEvents.length && equityEvents[index].time === time) {
      pairEquities.set(equityEvents[index].symbol, equityEvents[index].value);
      index += 1;
    }
    const value = [...pairEquities.values()].reduce(
      (sum, pairEquity) => sum + pairEquity,
      0,
    );
    equityCurve.push({ time, value });
    peak = Math.max(peak, value);
    maxDrawdownPct = Math.max(
      maxDrawdownPct,
      peak > 0 ? ((peak - value) / peak) * 100 : 0,
    );
  }

  const balance = pairSymbols.reduce(
    (sum, sym) => sum + (pairResults[sym]?.endingBalance ?? allocation),
    0,
  );
  const endingEquity = pairSymbols.reduce(
    (sum, sym) => sum + (pairResults[sym]?.endingEquity ?? allocation),
    0,
  );

  const closedTrades = allTrades.filter((t) => t.result !== "Open");
  const closedCount = closedTrades.length;
  const grossProfit = closedTrades
    .filter((t) => t.pnl > 0)
    .reduce((sum, t) => sum + t.pnl, 0);
  const grossLoss = Math.abs(
    closedTrades
      .filter((t) => t.pnl < 0)
      .reduce((sum, t) => sum + t.pnl, 0),
  );
  const winRatePct =
    closedCount === 0
      ? 0
      : (closedTrades.filter((t) => t.pnl > 0).length / closedCount) * 100;
  const totalReturnPct =
    ((endingEquity - startingBalance) / startingBalance) * 100;
  const profitFactor =
    grossLoss === 0 ? (grossProfit > 0 ? null : 0) : grossProfit / grossLoss;
  const avgR =
    closedCount === 0
      ? 0
      : closedTrades.reduce((sum, t) => sum + t.netR, 0) / closedCount;
  const commissionPaidUsd = allTrades.reduce(
    (sum, t) => sum + t.commissionUsd,
    0,
  );

  // Take holdout, ablation, and random benchmark from the most active pair or aggregated
  const representativeResult =
    Object.values(pairResults).sort((a, b) => b.totalTrades - a.totalTrades)[0] ??
    Object.values(pairResults)[0];

  return {
    source,
    strategyName,
    enabledRules: Array.from(
      { length: 5 },
      (_, index) => enabledRules[index] ?? true,
    ),
    symbol: "ALL (4 pairs)",
    interval: "1H",
    requestedDays,
    startTime: representativeResult?.startTime ?? "",
    endTime: representativeResult?.endTime ?? "",
    candleCount: representativeResult?.candleCount ?? 0,
    inSampleCandleCount: representativeResult?.inSampleCandleCount ?? 0,
    outOfSampleStartTime: representativeResult?.outOfSampleStartTime ?? "",
    outOfSampleCandleCount: representativeResult?.outOfSampleCandleCount ?? 0,
    startingBalance,
    endingBalance: balance,
    endingEquity,
    commissionPaidUsd,
    commissionPerLotPerSideUsd,
    spreadPips,
    slippagePips,
    totalReturnPct,
    winRatePct,
    profitFactor,
    maxDrawdownPct,
    totalTrades: allTrades.length,
    closedTrades: closedCount,
    avgR,
    sampleSizeWarning: closedCount < 30,
    trades: allTrades,
    equityCurve,
    holdoutAnalysis: representativeResult?.holdoutAnalysis ?? {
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
        candleCount: 0,
        startTime: "",
        endTime: "",
        tradeCount: closedCount,
        closedTradeCount: closedCount,
        winRatePct,
        totalReturnPct,
        avgR,
        profitFactor,
        maxDrawdownPct,
      },
      holdoutRetentionPct: 100,
      verdict: "Portfolio validation across 4 pairs",
    },
    ruleAblation: representativeResult?.ruleAblation ?? [],
    randomBenchmark: representativeResult?.randomBenchmark ?? {
      tradeCount: 0,
      winRatePct: 0,
      totalReturnPct: 0,
      avgR: 0,
      profitFactor: null,
      edgeOverRandomR: 0,
      verdict: "Not Evaluated",
    },
    isPortfolio: true,
    pairBreakdown,
  };
}